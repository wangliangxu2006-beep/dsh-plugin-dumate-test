// 统一错误类型与错误码。
// T02 先提供 AppError、isAppError 与 BAD_INPUT；T03 再补全 6.2 节全部错误码与 toResponse。
export class AppError extends Error {
  constructor(code, message, hint = '') {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.hint = hint
  }
}

// 错误码到 HTTP 状态码的映射（后续任务继续扩展）。
export const ERROR_CODES = {
  BAD_INPUT: 400,
}

/** 判断一个异常是否为业务错误 */
export function isAppError(err) {
  return err instanceof AppError
}
