// 证据文件下载与内嵌（T07 草稿，T23 继续补全报告相关能力）。
// 运行目录固定为 <stateDir>/projects/<projectId>/review/runs/<runId>/，
// 所有路径先做字符串校验，再用 realpath 做第二次校验，防止符号链接越界。
import { createReadStream } from 'node:fs'
import { open, readFile, realpath, stat } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'

import { AppError } from '../errors.mjs'
import { projectDir } from '../paths.mjs'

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
