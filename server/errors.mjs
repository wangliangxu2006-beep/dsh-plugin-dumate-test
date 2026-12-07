// 统一错误类型与错误码（说明书 6.2 / T03）。
// AppError 表示可预期的业务错误；其他异常一律转 INTERNAL，并把堆栈写入日志。
// 注意：本文件不顶层 import log.mjs，避免 errors -> log -> paths -> errors 的循环依赖。

/** 错误码到 HTTP 状态码的映射（6.2 节全部错误码）。 */
export const HTTP_STATUS = Object.freeze({
  BAD_INPUT: 400,
  NOT_FOUND: 404,
  TASK_BUSY: 409,
  STAGE_LOCKED: 409,
  GATE_BLOCKED: 409,
  RUNTIME_MISSING: 409,
  CONFIRM_REQUIRED: 428,
  SAFETY_BLOCKED: 403,
  LIMIT_REACHED: 429,
  MODEL_UNAVAILABLE: 503,
  TARGET_UNREACHABLE: 502,
  INTERNAL: 500,
})

// 兼容 T02 已有的导出名：ERROR_CODES 与 HTTP_STATUS 是同一张表。
export const ERROR_CODES = HTTP_STATUS

const INTERNAL_HINT = '请稍后重试；如果反复出现，请把日志文件提供给开发者。'

export class AppError extends Error {
  constructor(code, message, hint = '') {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.hint = hint
  }
}

/** 判断一个异常是否为业务错误 */
export function isAppError(err) {
  return err instanceof AppError
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

// 注入的日志实现可能没有 currentLogFile，此时按本地日期给出兜底文件名。
function fallbackLogFileName(date = new Date()) {
  return `zhice-${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}.log`
}

function readLogFileName(logger) {
  if (logger && typeof logger.currentLogFile === 'function') {
    try {
      const name = logger.currentLogFile()
      if (typeof name === 'string' && name) return name
    } catch (error) {
      console.error('[zhice] 读取日志文件名失败：', error)
    }
  }
  return fallbackLogFileName()
}

function appErrorResponse(error) {
  const code = typeof error.code === 'string' && error.code ? error.code : 'INTERNAL'
  // 未登记的错误码沿用 INTERNAL 的 HTTP 状态，响应体仍保留调用方传入的 code。
  const status = HTTP_STATUS[code] ?? HTTP_STATUS.INTERNAL
  return {
    status,
    body: {
      ok: false,
      error: {
        code,
        message: String(error.message ?? ''),
        hint: String(error.hint ?? ''),
      },
    },
  }
}

async function writeInternalLog(logger, error) {
  const line = `未预料的错误：${error.message || error.name || '未知错误'}`
  if (!logger || typeof logger.err !== 'function') {
    console.error('[zhice] 未预料的错误：', error)
    return
  }
  try {
    await logger.err('errors', line, { stack: error.stack })
  } catch (logError) {
    // 日志写不进去时也要让开发者看到原因；toResponse 仍返回可用的响应。
    console.error('[zhice] 记录未预料错误失败：', logError)
    console.error('[zhice] 未预料的错误：', error)
  }
}

/**
 * 把任意异常转成 6.2 节格式：{ status, body: { ok: false, error: { code, message, hint } } }。
 * AppError 使用自身的错误码、消息与提示；其他异常统一 INTERNAL，并把堆栈写入日志。
 * deps.log 可注入日志实现（测试用）；默认动态 import log.mjs，避免顶层循环依赖。
 */
export async function toResponse(err, deps = {}) {
  if (err instanceof AppError) return appErrorResponse(err)

  const logger = deps.log ?? await import('./log.mjs')
  const error = err instanceof Error ? err : new Error(String(err))
  await writeInternalLog(logger, error)
  const fileName = readLogFileName(logger)

  return {
    status: HTTP_STATUS.INTERNAL,
    body: {
      ok: false,
      error: {
        code: 'INTERNAL',
        message: `内部错误，详情已写入日志 ${fileName}。`,
        hint: INTERNAL_HINT,
      },
    },
  }
}
