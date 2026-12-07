const {
  createElement: h, cloneElement, isValidElement, Fragment,
  useCallback, useEffect, useMemo, useRef, useState,
} = require("react");
// 核心：React hooks、常量、统一请求、后台任务轮询与格式化。
// 本文件与其它 client/src 源文件由构建脚本拼进同一个 factory 作用域，各自不单独导出。

/** 主面板 key：T27 注册面板时沿用，保证用户已有的入口继续有效。 */
const PANEL_KEY = "dumate-test-pipeline";
/** 唯一业务路由：所有同步操作都 POST 到这里。 */
const ROUTE = "/api/dumate-workbench";

/** 用例 / 接口结果状态（7.2 节状态映射一致）。 */
const STATUS_LABELS = Object.freeze({
  not_run: "未执行",
  running: "执行中",
  passed: "通过",
  conditional: "有条件通过",
  failed: "失败",
  skipped: "跳过",
  blocked: "阻塞",
});

/** 项目阶段状态。 */
const STAGE_LABELS = Object.freeze({
  locked: "未解锁",
  todo: "待开始",
  in_progress: "进行中",
  done: "已完成",
  stale: "需更新",
});

/** 后台任务状态（5.6 节 TaskStatus）。 */
const STEP_LABELS = Object.freeze({
  queued: "排队中",
  running: "运行中",
  succeeded: "已完成",
  partial: "部分完成",
  failed: "失败",
  cancelled: "已取消",
  interrupted: "已中断",
});

/** 进入这些状态后不再轮询。 */
const TERMINAL_TASK_STATUSES = Object.freeze([
  "succeeded",
  "partial",
  "failed",
  "cancelled",
  "interrupted",
]);

function isTaskTerminal(status) {
  return TERMINAL_TASK_STATUSES.indexOf(status) >= 0;
}

/**
 * 后端错误对象。
 * code 取 6.2 节错误码；hint 写"该怎么做"；status 是 HTTP 状态码（网络错误为 0）。
 */
class ZcApiError extends Error {
  constructor(code, message, hint, status, details) {
    super(message);
    this.name = "ZcApiError";
    this.code = code || "INTERNAL";
    this.hint = hint || "";
    this.status = typeof status === "number" ? status : 0;
    this.details = details && typeof details === "object" ? details : {};
  }
}

function isZcApiError(error) {
  if (error instanceof ZcApiError) return true;
  return Boolean(error && error.name === "ZcApiError" && typeof error.code === "string");
}

/**
 * 统一请求入口：POST ROUTE，按 6.2 节解析 { ok, data } / { ok, error }。
 * 失败时抛出 ZcApiError；调用方用 apiErrorMessage() 转成用户可见文案。
 */
async function api(action, params = {}) {
  let response;
  try {
    response = await fetch(ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...params }),
    });
  } catch (error) {
    throw new ZcApiError("NETWORK", "连接不到智测工坊后端，请确认插件已启用。", "");
  }

  let body = null;
  try {
    body = await response.json();
  } catch (error) {
    throw new ZcApiError(
      "INTERNAL",
      "后端返回的内容无法解析。",
      "请重试；如果反复出现，请查看插件日志。",
      response.status,
    );
  }

  if (!body || body.ok !== true) {
    const detail = body && body.error ? body.error : {};
    throw new ZcApiError(
      detail.code || "INTERNAL",
      detail.message || "请求失败。",
      detail.hint || "",
      response.status,
      detail.details,
    );
  }
  return body.data;
}

/**
 * 6.2 节错误码 → 附录 C 的标准文案，API 错误优先按这里说（R8）。
 * 带 {占位符} 的模板只有在 details 里能取到对应值时才会使用，
 * 否则回落到后端返回的 message（后端文案已带上下文，避免界面上出现花括号）。
 */
const ERROR_HINTS = Object.freeze({
  TASK_BUSY: "「{任务名}」正在运行。等它结束，或在底部任务栏点\"停止\"。",
  STAGE_LOCKED: "{步骤名}还不能开始：{原因}。",
  GATE_BLOCKED: "接口测试有 {n} 个失败，门禁为严格模式，评审已锁定。可以修复后重跑接口测试，或填写放行理由。",
  RUNTIME_MISSING: "没有找到可用的浏览器运行环境。打开\"设置 → 运行环境\"一键安装。",
  CONFIRM_REQUIRED: "确认已过期，请重新打开确认框。",
  SAFETY_BLOCKED: "已拦截：{原因}。可以在\"设置 → 安全规则\"中查看规则。",
  LIMIT_REACHED: "所有可用模型都已达到用量上限。可以在\"设置 → 模型\"里调高上限或添加模型。",
  MODEL_UNAVAILABLE: "没有可用的模型：{每个模型的失败原因}。请在\"设置 → 模型\"中检查。",
  TARGET_UNREACHABLE: "打不开被测系统 {地址}。请确认它已启动，地址填写正确。",
  INTERNAL: "内部错误，详情已写入日志 {文件名}。",
});

/** 取错误码对应的标准文案；占位符补不齐时返回空串，交给后端文案。 */
function errorHintText(error) {
  const template = error && error.code ? ERROR_HINTS[error.code] : "";
  if (!template) return "";
  if (template.indexOf("{") < 0) return template;
  const details = error.details && typeof error.details === "object" ? error.details : {};
  const filled = template.replace(/\{([^}]+)\}/g, (match, key) => (
    details[key] === undefined || details[key] === null || details[key] === ""
      ? match
      : String(details[key])
  ));
  return filled.indexOf("{") >= 0 ? "" : filled;
}

/** 句末已有中文标点时不再插空格，避免"…。 等它结束"这种断句。 */
function joinErrorHint(text, hint) {
  const body = String(text || "");
  const extra = String(hint || "");
  if (!extra) return body;
  if (body.indexOf(extra) >= 0) return body;
  return /[。！？]$/.test(body) ? `${body}${extra}` : `${body} ${extra}`;
}

/** 把错误转成"出了什么问题 + 该怎么做"的中文提示。 */
function apiErrorMessage(error) {
  if (!error) return "操作没有成功，请重试。";
  if (isZcApiError(error)) {
    const message = errorHintText(error) || error.message || "请求失败。";
    return joinErrorHint(message, error.hint);
  }
  const message = typeof error === "string" ? error : error.message || "未知错误。";
  return `${message} 请重试；如果反复出现，请查看插件日志。`;
}

/** 拼出 GET 下载地址（下载参数见 6.5 节）。 */
function downloadUrl(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "fileName") continue;
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `${ROUTE}?${query}` : ROUTE;
}

/** 触发浏览器下载：创建隐藏的 a 元素并点击。 */
function triggerDownload(params = {}) {
  if (typeof document === "undefined") return;
  const link = document.createElement("a");
  link.href = downloadUrl(params);
  link.download = params.fileName ? String(params.fileName) : "";
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/**
 * 后台任务轮询（8.4.9 节）：
 * - 1 秒一次；任务运行超过 30 秒后改为 3 秒；
 * - document.hidden 时暂停，恢复可见时立即拉一次；
 * - 任务进入终态后停止；
 * - 只在 progress.done 变化或任务结束时调用 onUpdate，避免每次轮询都刷新全部数据。
 * options 可以写成函数（等价于 { onUpdate }）。
 */
function useTask(taskId, options = {}) {
  const [task, setTask] = useState(null);
  const [error, setError] = useState(null);
  const timerRef = useRef(null);
  const mountedRef = useRef(false);
  const taskIdRef = useRef(taskId || "");
  const taskRef = useRef(null);
  const lastDoneRef = useRef(null);
  const terminalRef = useRef(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const stopPolling = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const notifyUpdate = useCallback(current => {
    const optionValue = optionsRef.current;
    const handler = typeof optionValue === "function" ? optionValue : optionValue && optionValue.onUpdate;
    if (typeof handler !== "function") return;
    try {
      handler(current);
    } catch (error) {
      // 回调里的异常也要变成用户可见的错误，不能静默吞掉（R3）。
      setError(apiErrorMessage(error));
    }
  }, []);

  const fetchTask = useCallback(async () => {
    if (!taskId) return null;
    try {
      const current = await api("task.get", { taskId });
      if (!mountedRef.current || taskIdRef.current !== taskId) return current;
      taskRef.current = current;
      setTask(current);
      setError(null);
      const done = current && current.progress ? current.progress.done : undefined;
      const finished = Boolean(current) && isTaskTerminal(current.status);
      if (done !== lastDoneRef.current || finished) {
        lastDoneRef.current = done;
        notifyUpdate(current);
      }
      if (finished) {
        terminalRef.current = true;
        stopPolling();
      }
      return current;
    } catch (requestError) {
      if (mountedRef.current && taskIdRef.current === taskId) {
        setError(apiErrorMessage(requestError));
      }
      return null;
    }
  }, [taskId, notifyUpdate, stopPolling]);

  const scheduleNext = useCallback(() => {
    if (!mountedRef.current || !taskIdRef.current || terminalRef.current) return;
    if (typeof document !== "undefined" && document.hidden) return;
    stopPolling();
    const current = taskRef.current;
    const started = current && current.startedAt ? Date.parse(current.startedAt) : NaN;
    const elapsed = Number.isFinite(started) ? Date.now() - started : 0;
    const delay = elapsed > 30000 ? 3000 : 1000;
    timerRef.current = setTimeout(async () => {
      timerRef.current = null;
      await fetchTask();
      scheduleNext();
    }, delay);
  }, [fetchTask, stopPolling]);

  useEffect(() => {
    mountedRef.current = true;
    taskIdRef.current = taskId || "";
    taskRef.current = null;
    lastDoneRef.current = null;
    terminalRef.current = false;
    setTask(null);
    setError(null);
    stopPolling();
    if (!taskId) {
      return () => {
        mountedRef.current = false;
        stopPolling();
      };
    }

    const pollNow = () => {
      if (!mountedRef.current) return;
      if (typeof document !== "undefined" && document.hidden) return;
      fetchTask().then(() => scheduleNext());
    };
    pollNow();

    const onVisibilityChange = () => {
      if (typeof document === "undefined") return;
      if (document.hidden) {
        stopPolling();
        return;
      }
      if (terminalRef.current) return;
      pollNow();
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    return () => {
      mountedRef.current = false;
      stopPolling();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    };
  }, [taskId, fetchTask, scheduleNext, stopPolling]);

  const refresh = useCallback(async () => {
    const current = await fetchTask();
    scheduleNext();
    return current;
  }, [fetchTask, scheduleNext]);

  return { task, error, refresh };
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function toDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** 本地时间 YYYY-MM-DD HH:mm。 */
function formatTime(iso) {
  const date = toDate(iso);
  if (!date) return "—";
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} `
    + `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** 本地时间 YYYY-MM-DD HH:mm:ss。 */
function formatDateTime(iso) {
  const date = toDate(iso);
  if (!date) return "—";
  return `${formatTime(date)}:${pad2(date.getSeconds())}`;
}

/** 千分位数字；空值显示破折号。 */
function formatNumber(value) {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return number.toLocaleString("zh-CN");
}

/** 时长：不足 1 分钟保留 1 位小数，超过后按分、秒显示。 */
function formatDuration(ms) {
  const number = Number(ms);
  if (!Number.isFinite(number) || number < 0) return "—";
  if (number < 60000) return `${(number / 1000).toFixed(1)} 秒`;
  const totalSeconds = Math.round(number / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const restMinutes = minutes % 60;
    return restMinutes > 0 ? `${hours} 小时 ${restMinutes} 分` : `${hours} 小时`;
  }
  return seconds > 0 ? `${minutes} 分 ${seconds} 秒` : `${minutes} 分`;
}

/** 文件大小：B / KB / MB / GB。 */
function formatBytes(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return "—";
  if (number < 1024) return `${Math.round(number)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let size = number / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(1)} ${units[unitIndex]}`;
}

/** 通过率：传入 0~1 的比例；没有可执行结果时显示破折号。 */
function formatPassRate(value) {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return `${Math.round(number * 100)}%`;
}
