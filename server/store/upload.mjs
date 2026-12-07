// 项目源码 ZIP 上传（说明书 6.1 / T08）。
// 流程：流式写入 tmp/uploads/<uploadId>/source.zip → 调用 unpack_project.py 解压到同目录 source/ → 删除 zip。
// 上传目录只由 project.create 消费；超过 1 小时未消费的目录由 cleanupUploads 删除。
import { randomBytes } from 'node:crypto'
import { cp, mkdir, open, readdir, rename, rm, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'

import { AppError, toResponse } from '../errors.mjs'
import { log as defaultLog } from '../log.mjs'
import { ensureDir, projectDir, tmpDir } from '../paths.mjs'
import { pythonArgv, run } from '../process.mjs'
import { pythonPath, scriptPath } from '../python/runtime.mjs'

/** 上传大小上限：1 GiB */
export const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024
/** 未消费上传目录的保留时长：1 小时 */
export const UPLOAD_MAX_AGE_MS = 60 * 60 * 1000
/** 解压超时：5 分钟 */
const UNPACK_TIMEOUT_MS = 5 * 60 * 1000
const UPLOAD_ID_PATTERN = /^up_[a-z0-9]{10}$/
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const NO_STORE = { 'Cache-Control': 'no-store' }

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

function newUploadId() {
  const bytes = randomBytes(10)
  let id = 'up_'
  for (const byte of bytes) id += ID_ALPHABET[byte % ID_ALPHABET.length]
  return id
}

function uploadsRoot() {
  return join(tmpDir(), 'uploads')
}

function uploadDirOf(uploadId) {
  if (typeof uploadId !== 'string' || !UPLOAD_ID_PATTERN.test(uploadId)) {
    throw new AppError('BAD_INPUT', '上传编号不合法。', '请重新上传源码 ZIP。')
  }
  return join(uploadsRoot(), uploadId)
}

async function removeUploadDir(dir) {
  try {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  } catch (error) {
    // R3 的例外：删除临时上传目录失败只记 debug，不影响用户操作。
    await defaultLog.debug('upload', `清理上传临时目录失败：${dir}`, { error: describeError(error) })
  }
}

/** 创建唯一的上传目录；目录已存在时换一个编号重试。 */
async function allocateUploadDir() {
  await ensureDir(uploadsRoot())
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const uploadId = newUploadId()
    const dir = join(uploadsRoot(), uploadId)
    try {
      await mkdir(dir)
      return { uploadId, dir }
    } catch (error) {
      if (error && error.code === 'EEXIST') continue
      throw error
    }
  }
  throw new AppError('INTERNAL', '无法创建上传目录。', '请稍后重试。')
}

/** 把请求体流式写入文件，返回字节数；超过上限时中止并清理。 */
async function writeRequestBody(request, zipPath, maxBytes) {
  const handle = await open(zipPath, 'w')
  try {
    const reader = request.body.getReader()
    let total = 0
    while (true) {
      const step = await reader.read()
      if (step.done) break
      const chunk = step.value
      if (!chunk || chunk.byteLength === 0) continue
      total += chunk.byteLength
      if (total > maxBytes) {
        try {
          await reader.cancel()
        } catch (error) {
          await defaultLog.warn('upload', '中止上传时取消读取失败。', { error: describeError(error) })
        }
        throw new AppError(
          'BAD_INPUT',
          '上传文件超过 1 GiB。',
          '请压缩后重新上传，单个 ZIP 不超过 1 GiB。',
        )
      }
      await handle.write(chunk)
    }
    return total
  } finally {
    await handle.close()
  }
}

function summarizeUnpackFailure(result) {
  if (result?.timedOut) return '解压超时'
  const text = String(result?.stderr || result?.stdout || '').trim()
  const last = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).at(-1) || ''
  return last.slice(0, 300) || `退出码 ${String(result?.code)}`
}

function decodeFileName(header) {
  let decoded
  try {
    decoded = decodeURIComponent(header)
  } catch {
    throw new AppError(
      'BAD_INPUT',
      '上传文件名不是合法的 URL 编码。',
      '请重新选择文件后上传。',
    )
  }
  const fileName = String(decoded || '').replace(/\\/g, '/').split('/').pop().trim()
  if (!fileName) throw new AppError('BAD_INPUT', '缺少上传文件名。', '请重新选择文件后上传。')
  return fileName
}

/**
 * 接收一次上传：校验文件名与大小，落盘、解压，返回 { uploadId, fileName, sizeBytes }。
 * request 为 Fetch API 的 Request，body 必须是可流式读取的二进制内容。
 */
export async function createUpload(request) {
  if (!request || typeof request.headers?.get !== 'function') {
    throw new AppError('BAD_INPUT', '上传请求不完整。', '请重新选择文件后上传。')
  }
  const header = request.headers.get('x-zhice-upload-name')
  if (typeof header !== 'string' || !header.trim()) {
    throw new AppError('BAD_INPUT', '缺少上传文件名头 X-Zhice-Upload-Name。', '请重新选择文件后上传。')
  }
  const fileName = decodeFileName(header)

  const declaredLength = Number(request.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > MAX_UPLOAD_BYTES) {
    throw new AppError(
      'BAD_INPUT',
      '上传文件超过 1 GiB。',
      '请压缩后重新上传，单个 ZIP 不超过 1 GiB。',
    )
  }
  if (!request.body || typeof request.body.getReader !== 'function') {
    throw new AppError('BAD_INPUT', '上传请求没有文件内容。', '请重新选择文件后上传。')
  }

  const { uploadId, dir } = await allocateUploadDir()
  const zipPath = join(dir, 'source.zip')
  const sourceDir = join(dir, 'source')
  try {
    const sizeBytes = await writeRequestBody(request, zipPath, MAX_UPLOAD_BYTES)
    if (sizeBytes === 0) {
      throw new AppError('BAD_INPUT', '上传内容为空。', '请选择要上传的 ZIP 文件。')
    }
    const python = pythonPath()
    if (!python) {
      throw new AppError(
        'RUNTIME_MISSING',
        '没有可用的 Python 运行环境，暂时无法解压上传的源码。',
        '请到「设置 → 运行环境」完成一键安装后重试。',
      )
    }
    await mkdir(sourceDir, { recursive: true })
    const result = await run(
      python,
      pythonArgv(scriptPath('unpack_project.py'), [zipPath, sourceDir]),
      { timeoutMs: UNPACK_TIMEOUT_MS },
    )
    if (result.cancelled) {
      throw new AppError('BAD_INPUT', '解压已取消，请重新上传。', '请重新上传源码 ZIP。')
    }
    if (result.code !== 0) {
      throw new AppError(
        'BAD_INPUT',
        `解压失败：${summarizeUnpackFailure(result)}`,
        '请确认上传的是 ZIP 文件。',
      )
    }
    try {
      await unlink(zipPath)
    } catch (error) {
      // R3 的例外：删除临时 ZIP 失败只记 debug，解压结果已经可用。
      await defaultLog.debug('upload', `删除上传 ZIP 失败：${zipPath}`, { error: describeError(error) })
    }
    return { uploadId, fileName, sizeBytes }
  } catch (error) {
    await removeUploadDir(dir)
    throw error
  }
}

/** 校验上传目录里已有解压后的 source/，返回它的绝对路径。 */
export async function assertUploadAvailable(uploadId) {
  const sourceDir = join(uploadDirOf(uploadId), 'source')
  let info
  try {
    info = await stat(sourceDir)
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new AppError('BAD_INPUT', '上传文件不存在或已过期。', '请重新上传源码 ZIP。')
    }
    throw error
  }
  if (!info.isDirectory()) {
    throw new AppError('BAD_INPUT', '上传内容不是文件夹。', '请重新上传源码 ZIP。')
  }
  return sourceDir
}

/**
 * 把上传的源码移动到 projects/<projectId>/source，随后删除上传目录。
 * 跨盘移动（EXDEV）时改为复制后删除。
 */
export async function consumeUpload(uploadId, projectId) {
  const sourceDir = await assertUploadAvailable(uploadId)
  const targetDir = join(projectDir(projectId), 'source')
  try {
    await rename(sourceDir, targetDir)
  } catch (error) {
    if (!error || error.code !== 'EXDEV') throw error
    await cp(sourceDir, targetDir, { recursive: true, force: false, errorOnExist: true })
    await rm(sourceDir, { recursive: true, force: true, maxRetries: 3 })
  }
  await removeUploadDir(uploadDirOf(uploadId))
  return targetDir
}

/**
 * 删除超过 maxAgeMs 未被消费的上传目录，返回 { removed, failed }。
 * 目录不存在时返回 0；单个目录删除失败只记 debug 并计入 failed。
 */
export async function cleanupUploads(maxAgeMs = UPLOAD_MAX_AGE_MS) {
  const root = uploadsRoot()
  const age = Number.isFinite(maxAgeMs) && maxAgeMs > 0 ? maxAgeMs : UPLOAD_MAX_AGE_MS
  const cutoff = Date.now() - age
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === 'ENOENT') return { removed: 0, failed: 0 }
    await defaultLog.warn('upload', `读取上传临时目录失败：${root}`, { error: describeError(error) })
    return { removed: 0, failed: 0 }
  }

  const result = { removed: 0, failed: 0 }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const dir = join(root, entry.name)
    let info
    try {
      info = await stat(dir)
    } catch (error) {
      if (error && error.code === 'ENOENT') continue
      result.failed += 1
      await defaultLog.debug('upload', `读取上传目录状态失败：${dir}`, { error: describeError(error) })
      continue
    }
    if (info.mtimeMs >= cutoff) continue
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 })
      result.removed += 1
    } catch (error) {
      result.failed += 1
      await defaultLog.debug('upload', `删除过期上传目录失败：${dir}`, { error: describeError(error) })
    }
  }
  return result
}

/** 上传路由的处理函数：统一响应格式与错误码。 */
export async function handleUpload(request) {
  try {
    const data = await createUpload(request)
    return Response.json({ ok: true, data }, { status: 200, headers: { ...NO_STORE } })
  } catch (error) {
    const { status, body } = await toResponse(error, { log: defaultLog })
    return Response.json(body, { status, headers: { ...NO_STORE } })
  }
}
