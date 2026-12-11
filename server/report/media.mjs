// 证据与报告文件下载（T07 草稿，T23 补全报告相关能力）。
// 运行目录固定为 <stateDir>/projects/<projectId>/review/runs/<runId>/，
// 所有路径先做字符串校验，再用 realpath 做第二次校验，防止符号链接越界。
import { createReadStream } from 'node:fs'
import { open, readFile, readdir, realpath, stat } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'

import { AppError } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { projectDir, projectFile } from '../paths.mjs'
import { reportDirOf } from '../store/mode-paths.mjs'
import { pythonArgv, run } from '../process.mjs'
import { pythonPath, scriptPath } from '../python/runtime.mjs'
import { readJson } from '../store/json-file.mjs'

// 单段 Range 的最大返回块；同时限制整文件缓冲的阈值。
const MAX_RANGE_CHUNK_BYTES = 4 * 1024 * 1024
const MAX_BUFFERED_MEDIA_BYTES = 16 * 1024 * 1024
// 内嵌 HTML 报告时的默认体积上限，超过上限由调用方标记为“无内嵌”。
export const MAX_INLINE_EVIDENCE_BYTES = 120 * 1024 * 1024

const RUN_ID_PATTERN = /^[a-zA-Z0-9_-]{4,80}$/

const MIME_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
}

const BAD_PATH = '下载路径不合法。'
const BAD_PATH_HINT = '请从评审记录里重新打开证据文件。'
const NOT_FOUND = '找不到该证据文件。'
const NOT_FOUND_HINT = '请确认该次运行是否已经生成该文件，或重新执行后再试。'

function validateRunId(runId) {
  if (typeof runId !== 'string' || !RUN_ID_PATTERN.test(runId)) {
    throw new AppError('BAD_INPUT', '评审任务编号不合法。', '请从评审记录重新打开该次运行。')
  }
  return runId
}

/** 是否位于 root 之内（不含 root 本身） */
function inside(root, candidate) {
  const part = relative(root, candidate)
  return part !== '' && !isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep)
}

function runDirFor(stateDir, projectId, runId) {
  // 先用 projectDir 校验项目 ID 格式，再决定是否用调用方显式传入的状态目录。
  const defaultRunDir = join(projectDir(projectId), 'review', 'runs', validateRunId(runId))
  if (!stateDir) return defaultRunDir
  return join(resolve(stateDir), 'projects', projectId, 'review', 'runs', runId)
}

function normalizeRelPath(relPath) {
  if (typeof relPath !== 'string' || !relPath.trim() || relPath.includes('\0')) {
    throw new AppError('BAD_INPUT', BAD_PATH, BAD_PATH_HINT)
  }
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '')
  if (!normalized || basename(normalized).startsWith('.')) {
    throw new AppError('BAD_INPUT', BAD_PATH, BAD_PATH_HINT)
  }
  return normalized
}

async function resolveEvidencePath({ stateDir, projectId, runId, relPath } = {}) {
  const runDir = runDirFor(stateDir, projectId, runId)
  const candidate = resolve(runDir, normalizeRelPath(relPath))
  if (!inside(runDir, candidate)) {
    throw new AppError('BAD_INPUT', BAD_PATH, BAD_PATH_HINT)
  }

  const mimeType = MIME_TYPES[extname(candidate).toLowerCase()]
  if (!mimeType) {
    throw new AppError('BAD_INPUT', '不支持该类型的证据文件。', '只能下载 png、jpg、webm、txt 证据文件。')
  }

  // realpath 双重校验：即使目录里放了指向外部的链接，最终路径也必须落在运行目录内。
  let realRunDir
  let realTarget
  try {
    realRunDir = await realpath(runDir)
    realTarget = await realpath(candidate)
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new AppError('NOT_FOUND', NOT_FOUND, NOT_FOUND_HINT)
    }
    throw error
  }
  if (!inside(realRunDir, realTarget)) {
    throw new AppError('BAD_INPUT', BAD_PATH, BAD_PATH_HINT)
  }
  return { realTarget, mimeType }
}

function baseHeaders(mimeType) {
  return {
    'Content-Type': mimeType,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  }
}

function rangeNotSatisfiable(fileSize) {
  return new Response(null, {
    status: 416,
    headers: {
      'Content-Range': `bytes */${fileSize}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  })
}

/** 解析单段 Range；返回 null 表示应回 416。 */
function parseRange(rangeHeader, fileSize) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim())
  if (!match || fileSize === 0) return null
  const [, startText, endText] = match
  let start
  let end
  if (!startText && endText) {
    const suffix = Number.parseInt(endText, 10)
    if (!Number.isFinite(suffix) || suffix <= 0) return null
    start = Math.max(0, fileSize - suffix)
    end = fileSize - 1
  } else {
    start = Number.parseInt(startText, 10)
    end = endText
      ? Math.min(fileSize - 1, Number.parseInt(endText, 10))
      : Math.min(fileSize - 1, start + MAX_RANGE_CHUNK_BYTES - 1)
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || end >= fileSize) {
    return null
  }
  return { start, end }
}

async function readRange(realTarget, start, chunkSize) {
  const handle = await open(realTarget, 'r')
  try {
    const buffer = Buffer.allocUnsafe(chunkSize)
    let offset = 0
    while (offset < chunkSize) {
      const { bytesRead } = await handle.read(buffer, offset, chunkSize - offset, start + offset)
      if (bytesRead === 0) break
      offset += bytesRead
    }
    return buffer.subarray(0, offset)
  } finally {
    await handle.close()
  }
}

/**
 * 下载或预览一份证据文件。
 * rangeHeader 为原始 Range 值；支持单段 bytes=start-end 与 bytes=-suffix。
 * 返回 Response：200 完整内容、206 分段、416 范围无效。
 */
export async function serveEvidence({ stateDir, projectId, runId, relPath, rangeHeader } = {}) {
  const { realTarget, mimeType } = await resolveEvidencePath({ stateDir, projectId, runId, relPath })
  const info = await stat(realTarget)
  if (!info.isFile()) {
    throw new AppError('NOT_FOUND', NOT_FOUND, NOT_FOUND_HINT)
  }
  const fileSize = info.size
  const headers = baseHeaders(mimeType)

  const rangeText = typeof rangeHeader === 'string' ? rangeHeader.trim() : ''
  if (rangeText) {
    const range = parseRange(rangeText, fileSize)
    if (!range) return rangeNotSatisfiable(fileSize)
    const { start, end } = range
    const chunkSize = end - start + 1
    const rangeHeaders = {
      ...headers,
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Content-Length': String(chunkSize),
    }
    if (chunkSize <= MAX_RANGE_CHUNK_BYTES) {
      const buffer = await readRange(realTarget, start, chunkSize)
      return new Response(buffer, { status: 206, headers: rangeHeaders })
    }
    const stream = Readable.toWeb(createReadStream(realTarget, { start, end }))
    return new Response(stream, { status: 206, headers: rangeHeaders })
  }

  headers['Content-Length'] = String(fileSize)
  if (fileSize === 0) {
    return new Response(new Uint8Array(0), { status: 200, headers })
  }
  if (fileSize <= MAX_BUFFERED_MEDIA_BYTES) {
    const content = await readFile(realTarget)
    return new Response(content, { status: 200, headers })
  }
  const stream = Readable.toWeb(createReadStream(realTarget))
  return new Response(stream, { status: 200, headers })
}

/**
 * 读取证据文件并转成 base64 data URI，供 T23 生成离线单文件报告。
 * 超过 maxBytes（默认 120MB）时不读取文件，返回 dataUri: '' 和 tooLarge: true。
 */
export async function readEvidenceFile({ stateDir, projectId, runId, relPath, maxBytes } = {}) {
  const { realTarget, mimeType } = await resolveEvidencePath({ stateDir, projectId, runId, relPath })
  const info = await stat(realTarget)
  if (!info.isFile()) {
    throw new AppError('NOT_FOUND', NOT_FOUND, NOT_FOUND_HINT)
  }
  const limit = Number.isFinite(maxBytes) && maxBytes >= 0 ? maxBytes : MAX_INLINE_EVIDENCE_BYTES
  if (info.size > limit) {
    return { mimeType, dataUri: '', size: info.size, tooLarge: true }
  }
  const content = await readFile(realTarget)
  return {
    mimeType,
    dataUri: `data:${mimeType};base64,${content.toString('base64')}`,
    size: content.byteLength,
    tooLarge: false,
  }
}

/** 只取 data URI 的便捷写法；超过上限时返回空串。 */
export async function toDataUri(options = {}) {
  const result = await readEvidenceFile(options)
  return result.dataUri
}

// 报告编号格式见 5.3 节：rp_ + UTC 时间戳 + 4 位十六进制随机。
const REPORT_ID_PATTERN = /^rp_[0-9]{8}T[0-9]{6}_[a-f0-9]{4}$/
const ZIP_TIMEOUT_MS = 5 * 60 * 1000
// 同一报告的 ZIP 生成按目录串行，避免并发下载同时写 <out>.tmp。
const zipTasks = new Map()
const REPORT_NOT_FOUND = '报告不存在。'
const REPORT_NOT_FOUND_HINT = '请刷新报告列表后重试。'

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function lastLines(text, count = 3) {
  return String(text || '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .slice(-count)
    .join(' / ')
}

/** 同一个 key 上的任务排队执行；前一个失败也继续跑下一个。 */
function withZipLock(key, task) {
  const previous = zipTasks.get(key) || Promise.resolve()
  const next = previous.then(() => task())
  const tail = next.then(() => undefined, () => undefined)
  zipTasks.set(key, tail)
  return next.finally(() => {
    if (zipTasks.get(key) === tail) zipTasks.delete(key)
  })
}

/** 递归列出目录下的文件，返回相对目录的 POSIX 路径；目录不存在返回空数组。 */
async function listFilesRelative(dir, prefix = '') {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return []
    throw error
  }
  const files = []
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...await listFilesRelative(join(dir, entry.name), rel))
    else if (entry.isFile()) files.push(rel)
  }
  return files.sort()
}

/**
 * 收集一次运行的全部证据并转成 data URI，总量不超过 maxTotalBytes。
 * 视频排在最后，超上限时优先进入 omitted；返回 { files, totalBytes, omitted }。
 */
export async function collectInlineEvidence(projectId, runId, options = {}) {
  const log = options.log ?? defaultLog
  const limit = Number.isFinite(options.maxTotalBytes) && options.maxTotalBytes >= 0
    ? Math.floor(options.maxTotalBytes)
    : MAX_INLINE_EVIDENCE_BYTES
  const stateDir = options.stateDir
  const runDir = runDirFor(stateDir, projectId, runId)
  const evidenceDir = join(runDir, 'evidence')
  const relFiles = await listFilesRelative(evidenceDir)
  const candidates = []
  const omitted = []

  for (const rel of relFiles) {
    if (basename(rel).startsWith('.')) continue
    const mimeType = MIME_TYPES[extname(rel).toLowerCase()]
    if (!mimeType) continue
    const relPath = `evidence/${rel}`
    try {
      const resolved = await resolveEvidencePath({ stateDir, projectId, runId, relPath })
      const info = await stat(resolved.realTarget)
      if (!info.isFile()) continue
      candidates.push({ relPath, size: info.size, video: mimeType.startsWith('video/') })
    } catch (error) {
      await log.warn('report', `读取证据文件信息失败，已跳过：${relPath}`, { error: describeError(error) })
      omitted.push(relPath)
    }
  }

  // 非视频在前、视频在后：预算先给截图和日志，视频优先被略过。
  candidates.sort((left, right) => (Number(left.video) - Number(right.video))
    || left.relPath.localeCompare(right.relPath))

  const files = {}
  let totalBytes = 0
  for (const item of candidates) {
    if (totalBytes + item.size > limit) {
      omitted.push(item.relPath)
      continue
    }
    try {
      const embedded = await readEvidenceFile({
        stateDir,
        projectId,
        runId,
        relPath: item.relPath,
        maxBytes: limit - totalBytes,
      })
      if (!embedded.dataUri) {
        omitted.push(item.relPath)
        continue
      }
      files[item.relPath] = embedded.dataUri
      totalBytes += embedded.size
    } catch (error) {
      await log.warn('report', `内嵌证据失败，已跳过：${item.relPath}`, { error: describeError(error) })
      omitted.push(item.relPath)
    }
  }
  omitted.sort()
  return { files, totalBytes, omitted }
}

function assertReportId(reportId) {
  const id = typeof reportId === 'string' ? reportId.trim() : ''
  if (!REPORT_ID_PATTERN.test(id)) {
    throw new AppError('NOT_FOUND', REPORT_NOT_FOUND, REPORT_NOT_FOUND_HINT)
  }
  return id
}

/** 生成或复用 reports/<reportId>/report.zip，返回读回的 Buffer。 */
async function zipReport({ projectId, reportId, reportDir, report, options, log }) {
  const htmlPath = join(reportDir, 'report.html')
  const zipPath = join(reportDir, 'report.zip')
  let htmlInfo
  try {
    htmlInfo = await stat(htmlPath)
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      throw new AppError('NOT_FOUND', '报告文件不存在。', '请先重新生成报告。')
    }
    throw error
  }

  let needBuild = true
  try {
    const zipInfo = await stat(zipPath)
    needBuild = !(zipInfo.isFile() && zipInfo.size > 0 && zipInfo.mtimeMs >= htmlInfo.mtimeMs)
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error
  }

  if (needBuild) {
    const python = pythonPath({ stateDir: options.stateDir })
    if (!python) {
      throw new AppError(
        'RUNTIME_MISSING',
        '还没有安装 Python 运行环境，暂时无法打包 ZIP 报告。',
        '请先在设置里一键安装运行环境，或改用 HTML 报告。',
      )
    }
    const runId = typeof report?.run?.id === 'string' ? report.run.id.trim() : ''
    if (!runId) {
      throw new AppError('BAD_INPUT', '这份报告缺少运行记录，无法打包证据。', '请重新生成报告。')
    }
    const runDir = runDirFor(options.stateDir, projectId, runId)
    const script = scriptPath('make_zip.py')
    const result = await run(python, pythonArgv(script, [runDir, reportDir, zipPath]), {
      timeoutMs: ZIP_TIMEOUT_MS,
    })
    if (result.cancelled) {
      throw new AppError('INTERNAL', '打包报告 ZIP 已取消。', '请重新发起下载。')
    }
    if (result.timedOut) {
      throw new AppError('INTERNAL', '打包报告 ZIP 超时。', '请稍后重试；证据很多时可以改用 HTML 报告。')
    }
    if (result.code !== 0) {
      const detail = lastLines(result.stderr) || lastLines(result.stdout) || `退出码 ${result.code}`
      await log.err('report', `打包报告 ZIP 失败：${reportId}`, { detail })
      throw new AppError(
        'INTERNAL',
        `打包报告 ZIP 失败：${detail}`,
        '请稍后重试；如果反复出现，请把日志文件提供给开发者。',
      )
    }
  }

  let body
  try {
    body = await readFile(zipPath)
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new AppError('INTERNAL', '打包报告 ZIP 后没有找到文件。', '请稍后重试。')
    }
    throw error
  }
  return body
}

/**
 * 读取报告文件：format 为 html 或 zip。
 * zip 由 python/make_zip.py 打包，已存在且比 report.html 新时复用。
 * 返回 { body, contentType, fileName }。
 */
export async function readReportFile(projectId, reportId, format, options = {}) {
  const log = options.log ?? defaultLog
  const id = assertReportId(reportId)
  const reportDir = await reportDirOf(projectId, id)
  const report = await readJson(join(reportDir, 'report.json'), null, { log })
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    throw new AppError('NOT_FOUND', REPORT_NOT_FOUND, REPORT_NOT_FOUND_HINT)
  }
  const kind = String(format ?? 'html').toLowerCase()

  if (kind === 'html') {
    let body
    try {
      body = await readFile(join(reportDir, 'report.html'))
    } catch (error) {
      if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
        throw new AppError('NOT_FOUND', '报告文件不存在。', '请先重新生成报告。')
      }
      throw error
    }
    return {
      body,
      contentType: 'text/html; charset=utf-8',
      fileName: `report-${id}.html`,
    }
  }

  if (kind === 'zip') {
    const body = await withZipLock(
      join(reportDir, 'report.zip'),
      () => zipReport({ projectId, reportId: id, reportDir, report, options, log }),
    )
    return { body, contentType: 'application/zip', fileName: `report-${id}.zip` }
  }

  throw new AppError('BAD_INPUT', '报告格式只能是 html 或 zip。', '请选择 HTML 或 ZIP 后重试。')
}

/** 统一 6.5 节下载响应头：附件下载、nosniff、no-store。 */
export function downloadResponse({ kind, body, contentType, fileName } = {}) {
  const name = String(fileName || kind || 'download')
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  const encoded = encodeURIComponent(name)
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': contentType || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Content-Length': String(Buffer.byteLength(body ?? '')),
    },
  })
}
