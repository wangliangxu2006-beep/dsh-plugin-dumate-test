// 此文件由 scripts/build-client.mjs 生成，请勿手改。
window.__ModuleLoader__.load({
  id: "@dumate/harness-test-workbench",
  factory(require) {
    // ---- 00-core.js ----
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

    // ---- 01-styles.js ----
    // 设计令牌与全部基础组件样式（R9：仅本文件令牌定义允许字面颜色）。
    var ZC_STYLES = `
    [data-zc] {
      /* ---- 检定台配色：冷纸、墨、松、赭、砖 ----
         只在纸张/墨线这一层建立识别度，状态色仍保留语义。
         另有 --zc-bg / --zc-text 等旧名做兼容，其它文件继续引用旧名。 */
      --zc-paper: #eceee9; --zc-card: #fafbf8; --zc-paper-2: #f4f6f1;
      --zc-ink: #151a19; --zc-ink-2: #58625b;
      --zc-rule: #d2d7cf; --zc-rule-2: #e2e6de;
      --zc-teal: #0f6b6d; --zc-pine: #1c6b4a; --zc-amber: #8d5a12; --zc-brick: #9c3527;
      --zc-term-bg: #121817; --zc-term-text: #dfe6df;
      --zc-log-bg: #f6f4ed; --zc-log-ink: #2a3632; --zc-log-rule: #d9d5c7;
      --zc-chrome: #e3e6dc; --zc-chrome-2: #d5d9cb; --zc-on-chrome: #1a1f18; --zc-oxide: #b8491b;
      --zc-card-shadow: none;
      /* 兼容层 */
      --zc-bg: var(--zc-paper); --zc-panel-bg: var(--zc-card);
      --zc-text: var(--dsw-alias-label-primary, var(--zc-ink, CanvasText)); --zc-text-2: var(--dsw-alias-label-secondary, var(--zc-ink-2, GrayText));
      --zc-border: var(--zc-rule); --zc-border-2: var(--zc-rule-2);
      --zc-surface: var(--zc-paper); --zc-surface-2: var(--zc-paper-2);
      --zc-accent: var(--zc-teal, #0f6b6d); --zc-ok: var(--zc-pine, #1c6b4a);
      --zc-warn: var(--zc-amber, #8d5a12); --zc-err: var(--zc-brick, #9c3527);
      --zc-accent-soft: color-mix(in srgb, var(--zc-teal) 12%, transparent); --zc-ok-soft: color-mix(in srgb, var(--zc-pine) 12%, transparent);
      --zc-warn-soft: color-mix(in srgb, var(--zc-amber) 13%, transparent); --zc-err-soft: color-mix(in srgb, var(--zc-brick) 12%, transparent);
      /* 形状：近乎直角，靠线不靠影 */
      --zc-radius:    2px;
      --zc-radius-lg: 3px;
      --zc-shadow:    none;
      --zc-transparent: transparent;
      /* 字号与间距 */
      --zc-fs-xs: 12px; --zc-fs-sm: 13px; --zc-fs-md: 14px; --zc-fs-lg: 16px; --zc-fs-xl: 20px;
      --zc-sp-1: 4px; --zc-sp-2: 8px; --zc-sp-3: 12px; --zc-sp-4: 16px; --zc-sp-5: 24px; --zc-sp-6: 32px;
      --zc-mono: ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
      color: var(--zc-text);
      background: var(--zc-bg);
      font-size: var(--zc-fs-md);
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }
    @media (prefers-color-scheme: dark) {
      [data-zc] {
        --zc-paper: #0f1312; --zc-card: #161b19; --zc-paper-2: #1b201e;
        --zc-ink: #e6e9e3; --zc-ink-2: #9aa59c;
        --zc-rule: #2a312d; --zc-rule-2: #212723;
        --zc-teal: #4fb3b5; --zc-pine: #57bd8c; --zc-amber: #d3a05a; --zc-brick: #d97767;
        --zc-term-bg: #0a0e0d; --zc-term-text: #dfe6df;
        --zc-log-bg: #131917; --zc-log-ink: #cfd8cf; --zc-log-rule: #2a3330;
        --zc-chrome: #202420; --zc-chrome-2: #2a2f29; --zc-on-chrome: #e9ece2; --zc-oxide: #d9814b;
        --zc-accent: var(--zc-teal, #4fb3b5); --zc-ok: var(--zc-pine, #57bd8c);
        --zc-warn: var(--zc-amber, #d3a05a); --zc-err: var(--zc-brick, #d97767);
      }
    }
    [data-zc] [class^="zc-"], [data-zc] [class*=" zc-"] { box-sizing: border-box; }
    [data-zc] [class^="zc-"]:focus-visible, [data-zc] [class*=" zc-"]:focus-visible {
      outline: 2px solid var(--zc-accent);
      outline-offset: 2px;
    }
    /* 布局与工具类样式见 02-layout-styles.js，由 ensureStyles() 合并注入。 */
    /* ---- 按钮 ---- */
    .zc-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--zc-sp-1);
      min-height: 32px;
      padding: 0 var(--zc-sp-3);
      border: 1px solid var(--zc-border);
      border-radius: var(--zc-radius);
      background: var(--zc-surface);
      color: var(--zc-text);
      font: inherit;
      font-size: var(--zc-fs-sm);
      line-height: 1.4;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .zc-btn:hover:not(:disabled) { background: var(--zc-surface-2); }
    .zc-btn:focus-visible { outline: 2px solid var(--zc-accent); outline-offset: 2px; }
    .zc-btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .zc-btn--primary {
      border-color: var(--zc-accent);
      background: var(--zc-accent);
      color: var(--zc-bg);
    }
    .zc-btn--primary:hover:not(:disabled) {
      background: color-mix(in srgb, var(--zc-accent) 88%, var(--zc-text));
    }
    .zc-btn--danger {
      border-color: var(--zc-err);
      background: var(--zc-err);
      color: var(--zc-bg);
    }
    .zc-btn--danger:hover:not(:disabled) {
      background: color-mix(in srgb, var(--zc-err) 88%, var(--zc-text));
    }
    .zc-btn--text {
      border-color: transparent;
      background: transparent;
      color: var(--zc-accent);
      padding: 0 var(--zc-sp-2);
    }
    .zc-btn--text:hover:not(:disabled) { background: var(--zc-accent-soft); }
    .zc-icon-btn { min-width: 28px; padding: 0 var(--zc-sp-1); font-size: var(--zc-fs-lg); }
    /* ---- 字段与输入 ---- */
    .zc-field { display: flex; flex-direction: column; gap: var(--zc-sp-1); min-width: 0; }
    .zc-field__label { display: flex; flex-direction: column; gap: var(--zc-sp-1); color: var(--zc-text); font-size: var(--zc-fs-sm); }
    .zc-field__label-text { font-weight: 600; }
    .zc-field__required { color: var(--zc-text-2); font-weight: 400; }
    .zc-field__hint { margin: 0; color: var(--zc-text-2); font-size: var(--zc-fs-xs); }
    .zc-field__error { margin: 0; color: var(--zc-err); font-size: var(--zc-fs-xs); }
    .zc-input,
    .zc-select {
      width: -webkit-fill-available;
      width: -moz-available;
      width: stretch;
      min-height: 32px;
      padding: 0 var(--zc-sp-2);
      border: 1px solid var(--zc-border);
      border-radius: var(--zc-radius);
      background: var(--zc-bg);
      color: var(--zc-text);
      font: inherit;
      font-size: var(--zc-fs-sm);
    }
    .zc-input::placeholder { color: var(--zc-text-2); }
    .zc-input:focus-visible,
    .zc-select:focus-visible { outline: 2px solid var(--zc-accent); outline-offset: 2px; border-color: var(--zc-accent); }
    .zc-input:disabled,
    .zc-select:disabled {
      background: var(--zc-surface);
      color: var(--zc-text-2);
      cursor: not-allowed;
    }
    .zc-check { display: inline-flex; align-items: center; gap: var(--zc-sp-2); font-size: var(--zc-fs-sm); }
    .zc-check__input { width: 15px; height: 15px; accent-color: var(--zc-accent); cursor: pointer; }
    .zc-check__input:disabled { cursor: not-allowed; }
    .zc-check__label { color: var(--zc-text); }
    .zc-switch {
      display: inline-flex;
      align-items: center;
      gap: var(--zc-sp-2);
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--zc-text);
      font: inherit;
      font-size: var(--zc-fs-sm);
      cursor: pointer;
    }
    .zc-switch:disabled { opacity: 0.55; cursor: not-allowed; }
    .zc-switch:focus-visible { outline: 2px solid var(--zc-accent); outline-offset: 2px; }
    .zc-switch__track {
      position: relative;
      display: inline-block;
      width: 36px;
      height: 20px;
      border-radius: 999px;
      background: var(--zc-surface-2);
      border: 1px solid var(--zc-border);
      transition: background 0.15s ease;
    }
    .zc-switch__thumb {
      position: absolute;
      top: 2px;
      left: 2px;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: var(--zc-text-2);
      transition: transform 0.15s ease, background 0.15s ease;
    }
    .zc-switch[aria-checked="true"] .zc-switch__track { background: var(--zc-accent-soft); border-color: var(--zc-accent); }
    .zc-switch[aria-checked="true"] .zc-switch__thumb { transform: translateX(16px); background: var(--zc-accent); }
    .zc-switch__label { color: var(--zc-text); }
    /* ---- 状态芯片（7.2 状态映射表） ---- */
    .zc-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 0 8px;
      border: 1px solid transparent;
      border-radius: 999px;
      font-size: var(--zc-fs-xs);
      line-height: 1.7;
      white-space: nowrap;
    }
    .zc-chip--not_run { color: var(--zc-text-2); background: var(--zc-surface-2); }
    .zc-chip--running { color: var(--zc-accent); background: var(--zc-accent-soft); }
    .zc-chip--passed { color: var(--zc-ok); background: var(--zc-ok-soft); }
    .zc-chip--conditional { color: var(--zc-warn); background: var(--zc-warn-soft); }
    .zc-chip--failed { color: var(--zc-err); background: var(--zc-err-soft); }
    .zc-chip--skipped { color: var(--zc-text-2); background: transparent; border-style: dashed; border-color: var(--zc-border); }
    .zc-chip--blocked { color: var(--zc-err); background: transparent; border-color: var(--zc-err); }
    .zc-chip__dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
      animation: zc-pulse 1.2s ease-in-out infinite;
    }
    .zc-chip__text { color: inherit; }
    /* ---- 阶段徽章（7.2 阶段映射表） ---- */
    .zc-stage {
      display: inline-flex;
      align-items: center;
      padding: 0 8px;
      border: 1px solid transparent;
      border-radius: var(--zc-radius);
      font-size: var(--zc-fs-xs);
      line-height: 1.7;
      white-space: nowrap;
    }
    .zc-stage--locked { color: var(--zc-text-2); border-style: dashed; border-color: var(--zc-border); }
    .zc-stage--todo { color: var(--zc-text-2); }
    .zc-stage--in_progress { color: var(--zc-accent); background: var(--zc-accent-soft); }
    .zc-stage--done { color: var(--zc-ok); background: var(--zc-ok-soft); }
    .zc-stage--stale { color: var(--zc-warn); background: var(--zc-warn-soft); }
    /* ---- 进度条 ---- */
    .zc-progress { display: flex; flex-direction: column; gap: var(--zc-sp-1); min-width: 120px; }
    .zc-progress__head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--zc-sp-2); font-size: var(--zc-fs-xs); }
    .zc-progress__label { color: var(--zc-text); }
    .zc-progress__count { color: var(--zc-text-2); font-variant-numeric: tabular-nums; }
    .zc-progress__track {
      position: relative;
      height: 6px;
      overflow: hidden;
      border-radius: 999px;
      background: var(--zc-surface-2);
    }
    .zc-progress__bar {
      position: absolute;
      inset-block: 0;
      left: 0;
      border-radius: inherit;
      background: var(--zc-accent);
      transition: width 0.2s ease;
    }

    /* ---- 空状态 / 错误框 / 提示条 ---- */
    .zc-empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--zc-sp-2);
      padding: var(--zc-sp-5);
      color: var(--zc-text-2);
      text-align: center;
    }
    .zc-empty__title { color: var(--zc-text); font-size: var(--zc-fs-md); font-weight: 600; }
    .zc-empty__desc { margin: 0; max-width: 420px; font-size: var(--zc-fs-sm); }
    .zc-empty__action { margin-top: var(--zc-sp-1); }

    .zc-errorbox {
      display: flex;
      flex-direction: column;
      gap: var(--zc-sp-2);
      padding: var(--zc-sp-3);
      border: 1px solid var(--zc-err);
      border-radius: var(--zc-radius);
      background: var(--zc-err-soft);
      color: var(--zc-text);
    }
    .zc-errorbox__title { color: var(--zc-err); font-weight: 600; }
    .zc-errorbox__message { margin: 0; font-size: var(--zc-fs-sm); line-height: 1.6; }

    .zc-notice {
      display: flex;
      align-items: flex-start;
      gap: var(--zc-sp-2);
      padding: var(--zc-sp-2) var(--zc-sp-3);
      border: 1px solid var(--zc-border);
      border-left-width: 3px;
      border-radius: var(--zc-radius);
      background: var(--zc-surface);
      color: var(--zc-text);
      font-size: var(--zc-fs-sm);
    }
    .zc-notice--info { border-left-color: var(--zc-accent); background: var(--zc-accent-soft); }
    .zc-notice--ok { border-left-color: var(--zc-ok); background: var(--zc-ok-soft); }
    .zc-notice--warn { border-left-color: var(--zc-warn); background: var(--zc-warn-soft); }
    .zc-notice--err { border-left-color: var(--zc-err); background: var(--zc-err-soft); }
    .zc-notice__content { display: flex; flex: 1 1 auto; flex-direction: column; gap: var(--zc-sp-1); min-width: 0; }
    .zc-notice__title { font-weight: 600; line-height: 1.4; }
    .zc-notice__body { min-width: 0; font-size: var(--zc-fs-sm); line-height: 1.5; }
    .zc-notice__body p { margin: 0; }
    .zc-notice__action { flex: 0 0 auto; align-self: center; }

    /* ---- Toast ---- */
    .zc-toast-viewport {
      position: fixed;
      right: var(--zc-sp-4);
      bottom: var(--zc-sp-4);
      z-index: 1200;
      display: flex;
      flex-direction: column;
      gap: var(--zc-sp-2);
      width: min(360px, calc(100vw - 32px));
      pointer-events: none;
    }
    .zc-toast {
      display: flex;
      align-items: flex-start;
      gap: var(--zc-sp-2);
      padding: var(--zc-sp-2) var(--zc-sp-3);
      border: 1px solid var(--zc-border);
      border-left-width: 3px;
      border-radius: var(--zc-radius);
      background: var(--zc-bg);
      color: var(--zc-text);
      box-shadow: var(--zc-shadow);
      font-size: var(--zc-fs-sm);
      pointer-events: auto;
      animation: zc-rise 0.16s ease-out;
    }
    .zc-toast--info { border-left-color: var(--zc-accent); }
    .zc-toast--ok { border-left-color: var(--zc-ok); }
    .zc-toast--warn { border-left-color: var(--zc-warn); }
    .zc-toast--err { border-left-color: var(--zc-err); }
    .zc-toast__text { flex: 1 1 auto; min-width: 0; }

    /* ---- 遮罩、对话框、抽屉、菜单 ---- */
    .zc-overlay { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: var(--zc-sp-4); background: color-mix(in srgb, var(--zc-text) 32%, transparent); }
    .zc-overlay__panel {
      display: flex;
      flex-direction: column;
      width: min(520px, calc(100vw - 32px));
      max-height: calc(100vh - 64px);
      border: 1px solid var(--zc-border);
      border-radius: var(--zc-radius-lg);
      background: var(--zc-bg);
      color: var(--zc-text);
      box-shadow: var(--zc-shadow);
      outline: none;
      animation: zc-rise 0.16s ease-out;
    }
    .zc-dialog__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--zc-sp-3);
      padding: var(--zc-sp-3) var(--zc-sp-4);
      border-bottom: 1px solid var(--zc-border-2);
    }
    .zc-dialog__title { margin: 0; font-size: var(--zc-fs-lg); font-weight: 600; }
    .zc-dialog__body { flex: 1 1 auto; overflow: auto; padding: var(--zc-sp-4); }
    .zc-dialog__foot {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: var(--zc-sp-2);
      padding: var(--zc-sp-3) var(--zc-sp-4);
      border-top: 1px solid var(--zc-border-2);
    }
    .zc-drawer {
      align-self: stretch;
      max-height: 100vh;
      max-width: calc(100vw - 32px);
      margin-left: auto;
      border-radius: 0;
      border-top: 0;
      border-bottom: 0;
      border-right: 0;
      animation: zc-slide-in 0.18s ease-out;
    }

    .zc-menu {
      position: absolute;
      z-index: 1100;
      display: flex;
      flex-direction: column;
      min-width: 180px;
      padding: var(--zc-sp-1);
      border: 1px solid var(--zc-border);
      border-radius: var(--zc-radius);
      background: var(--zc-bg);
      box-shadow: var(--zc-shadow);
    }
    .zc-menu__item {
      display: block;
      align-self: stretch;
      padding: var(--zc-sp-1) var(--zc-sp-2);
      border: 0;
      border-radius: calc(var(--zc-radius) - 2px);
      background: transparent;
      color: var(--zc-text);
      font: inherit;
      font-size: var(--zc-fs-sm);
      text-align: left;
      cursor: pointer;
    }
    .zc-menu__item.zc-is-active { background: var(--zc-accent-soft); color: var(--zc-accent); }
    .zc-menu__item--danger { color: var(--zc-err); }
    .zc-menu__item:disabled { color: var(--zc-text-2); cursor: not-allowed; opacity: 0.7; }

    /* ---- 表格 ---- */
    .zc-table-wrap {
      overflow: auto;
      border: 1px solid var(--zc-border);
      border-radius: var(--zc-radius);
      background: var(--zc-bg);
    }
    .zc-table { width: -webkit-fill-available; width: -moz-available; width: stretch; border-collapse: collapse; font-size: var(--zc-fs-sm); }
    .zc-table thead th {
      position: sticky;
      top: 0;
      z-index: 1;
      padding: var(--zc-sp-2) var(--zc-sp-3);
      border-bottom: 1px solid var(--zc-border);
      background: var(--zc-surface);
      color: var(--zc-text-2);
      font-weight: 600;
      text-align: left;
      white-space: nowrap;
    }
    .zc-table__cell {
      padding: var(--zc-sp-2) var(--zc-sp-3);
      border-bottom: 1px solid var(--zc-border-2);
      color: var(--zc-text);
      vertical-align: middle;
    }
    .zc-table__cell--check { width: 44px; text-align: center; }
    .zc-table__cell--num { text-align: right; font-variant-numeric: tabular-nums; }
    .zc-table tbody tr:nth-child(even) .zc-table__cell { background: var(--zc-surface); }
    .zc-table__row.zc-is-selected .zc-table__cell { background: var(--zc-accent-soft); }
    .zc-table__row.zc-is-clickable { cursor: pointer; }
    .zc-table__row.zc-is-clickable:hover .zc-table__cell { background: var(--zc-surface-2); }
    .zc-table__row.zc-is-clickable:focus-visible { outline: 2px solid var(--zc-accent); outline-offset: -2px; }
    .zc-table__sort {
      display: inline-flex;
      align-items: center;
      gap: var(--zc-sp-1);
      padding: 0;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      font-weight: inherit;
      cursor: pointer;
    }
    .zc-table__sort-mark { color: var(--zc-accent); font-size: var(--zc-fs-xs); }
    .zc-table__empty-cell { padding: var(--zc-sp-4); }
    .zc-table__skeleton-row .zc-table__cell { background: transparent; }
    .zc-skeleton {
      display: block;
      height: 12px;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--zc-surface) 25%, var(--zc-surface-2) 37%, var(--zc-surface) 63%);
      background-size: 400% auto;
      animation: zc-shimmer 1.4s ease infinite;
    }
    .zc-skeleton--check { width: 14px; height: 14px; }

    @keyframes zc-pulse {
      from, to { opacity: 1; transform: scale(1); }
      50% { opacity: 0.35; transform: scale(0.8); }
    }
    @keyframes zc-shimmer {
      from { background-position: right 50%; }
      to { background-position: left 50%; }
    }
    @keyframes zc-rise {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes zc-slide-in {
      from { opacity: 0; transform: translateX(16px); }
      to { opacity: 1; transform: translateX(0); }
    }

    @media (prefers-reduced-motion: reduce) {
      [data-zc] *, [data-zc] *::before, [data-zc] *::after {
        animation: none !important;
        transition: none !important;
        scroll-behavior: auto !important;
      }
    }
    `;

    var zcStylesInserted = false;

    /** 注入样式与根标记；重复调用只生效一次。 */
    function ensureStyles() {
      if (typeof document === 'undefined') return;
      document.documentElement.setAttribute('data-zc', '');
      if (zcStylesInserted) return;
      const existing = document.querySelector('style[data-zc-styles]');
      if (existing) {
        zcStylesInserted = true;
        return;
      }
      const css = ZC_STYLES + (typeof ZC_LAYOUT_CSS === 'string' ? ZC_LAYOUT_CSS : '')
        + (typeof ZC_VISUAL_CSS === 'string' ? ZC_VISUAL_CSS : '')
        + (typeof ZC_DETAIL_CSS === 'string' ? ZC_DETAIL_CSS : '')
        + (typeof ZC_WORKBENCH_CSS === 'string' ? ZC_WORKBENCH_CSS : '') + (typeof ZC_CONFIG_LAYOUT_CSS === 'string' ? ZC_CONFIG_LAYOUT_CSS : '');
      const style = document.createElement('style');
      style.setAttribute('data-zc-styles', '');
      style.textContent = css;
      document.head.appendChild(style);
      zcStylesInserted = true;
    }

    // ---- 02-layout-styles.js ----
    // 外壳布局、布局工具类与响应式规则（T27）。
    // R9：本文件只使用 var(--zc-*) 令牌与 color-mix()，不出现任何字面颜色。
    var ZC_LAYOUT_CSS = `
    /* ---- 三栏布局：顶栏、提示横幅、任务栏在上方，项目列表在左 ---- */
    .zc-app {
      display: grid;
      grid-template-columns: 220px minmax(0, 1fr);
      grid-template-rows: auto auto auto minmax(0, 1fr);
      grid-template-areas: "top top" "banner banner" "task task" "side main";
      width: -webkit-fill-available;
      width: stretch;
      overflow: hidden;
      height: -webkit-fill-available;
      height: stretch;
      min-height: 420px;
      background: var(--zc-surface);
      color: var(--zc-text);
    }
    .zc-app--single {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: "top" "banner" "task" "main";
    }
    .zc-legacy-banner {
      grid-area: banner;
      padding: var(--zc-sp-2) var(--zc-sp-4);
      border-bottom: 1px solid var(--zc-border);
      background: var(--zc-bg);
    }
    .zc-topbar {
      grid-area: top;
      display: flex;
      align-items: center;
      gap: var(--zc-sp-3);
      min-height: 48px;
      padding: 0 var(--zc-sp-4);
      border-bottom: 1px solid var(--zc-border);
      background: var(--zc-surface);
    }
    .zc-sidebar {
      grid-area: side;
      display: flex;
      flex-direction: column;
      gap: var(--zc-sp-3);
      min-height: 0;
      padding: var(--zc-sp-3);
      border-right: 1px solid var(--zc-border);
      overflow: auto;
    }
    .zc-main {
      grid-area: main;
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
    }
    .zc-main--center {
      align-items: center;
      justify-content: center;
      padding: var(--zc-sp-5);
    }
    .zc-workspace {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      gap: var(--zc-sp-3);
      min-height: 0;
      padding: var(--zc-sp-4);
      overflow: auto;
    }
    .zc-workspace__head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: var(--zc-sp-3);
    }
    .zc-workspace__heading { min-width: 0; }
    .zc-workspace__title { margin: 0; font-size: var(--zc-fs-xl); font-weight: 600; }
    .zc-workspace__desc { margin: var(--zc-sp-1) 0 0; font-size: var(--zc-fs-sm); }
    .zc-workspace__actions { display: flex; flex: 0 0 auto; flex-wrap: wrap; align-items: center; gap: var(--zc-sp-2); }
    .zc-workspace__body { display: flex; flex-direction: column; gap: var(--zc-sp-3); min-height: 0; }
    .zc-drawer-area {
      width: 420px;
      flex: 0 0 420px;
      min-height: 0;
      border-left: 1px solid var(--zc-border);
      overflow: auto;
    }

    /* ---- 布局工具类 ---- */
    .zc-row { display: flex; align-items: center; gap: var(--zc-sp-2); flex-wrap: wrap; }
    .zc-col { display: flex; flex-direction: column; gap: var(--zc-sp-2); }
    .zc-stack { display: flex; flex-direction: column; gap: var(--zc-sp-3); }
    .zc-actions { display: flex; align-items: center; justify-content: flex-end; gap: var(--zc-sp-2); }
    .zc-spacer { flex: 1 1 auto; }
    .zc-muted { color: var(--zc-text-2); }
    .zc-mono { font-family: var(--zc-mono); }
    .zc-truncate { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .zc-scroll { min-height: 0; overflow: auto; }
    .zc-gap-1 { gap: var(--zc-sp-1); }
    .zc-gap-2 { gap: var(--zc-sp-2); }
    .zc-gap-3 { gap: var(--zc-sp-3); }
    .zc-gap-4 { gap: var(--zc-sp-4); }

    /* ---- 顶栏 ---- */
    .zc-topbar__brand { display: flex; align-items: baseline; gap: var(--zc-sp-2); min-width: 0; }
    .zc-topbar__title { font-size: var(--zc-fs-lg); font-weight: 700; white-space: nowrap; }
    .zc-topbar__project { min-width: 0; overflow: hidden; color: var(--zc-text-2); font-size: var(--zc-fs-sm); text-overflow: ellipsis; white-space: nowrap; }
    .zc-topbar__project-wrap { position: relative; }
    .zc-project-popover { position: absolute; top: 38px; left: 0; z-index: 1100; min-width: 220px; }
    .zc-runtime--warn { border-color: var(--zc-warn); color: var(--zc-warn); }

    /* ---- 项目列表 ---- */
    .zc-sidebar__head { display: flex; align-items: center; justify-content: space-between; gap: var(--zc-sp-2); }
    .zc-sidebar__title { margin: 0; color: var(--zc-text-2); font-size: var(--zc-fs-sm); font-weight: 600; }
    .zc-project-list { display: flex; flex-direction: column; gap: var(--zc-sp-1); margin: 0; padding: 0; list-style: none; }
    .zc-project-item { position: relative; }
    .zc-project-item__row { display: flex; align-items: flex-start; gap: var(--zc-sp-1); }
    .zc-project-item__main {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      min-width: 0;
      padding: var(--zc-sp-2);
      border: 1px solid var(--zc-transparent);
      border-radius: var(--zc-radius);
      background: var(--zc-transparent);
      color: var(--zc-text);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .zc-project-item__main:hover { background: var(--zc-surface); }
    .zc-project-item--active .zc-project-item__main { border-color: var(--zc-accent); background: var(--zc-accent-soft); }
    .zc-project-item__name { display: block; align-self: stretch; font-size: var(--zc-fs-sm); font-weight: 600; }
    .zc-project-item__meta { display: block; align-self: stretch; color: var(--zc-text-2); font-size: var(--zc-fs-xs); }
    .zc-project-item .zc-menu { top: 34px; right: 0; left: auto; }

    /* ---- 步骤导航 ---- */
    .zc-stepnav {
      display: flex;
      align-items: stretch;
      gap: var(--zc-sp-1);
      padding: var(--zc-sp-2) var(--zc-sp-4);
      border-bottom: 1px solid var(--zc-border);
      background: var(--zc-bg);
      overflow-x: auto;
    }
    .zc-stepnav__item {
      display: flex;
      flex: 0 0 auto;
      align-items: center;
      gap: var(--zc-sp-1);
      padding: var(--zc-sp-1) var(--zc-sp-2);
      border: 1px solid var(--zc-transparent);
      border-radius: var(--zc-radius);
      background: var(--zc-transparent);
      color: var(--zc-text);
      font: inherit;
      font-size: var(--zc-fs-sm);
      white-space: nowrap;
      cursor: pointer;
    }
    .zc-stepnav__item:hover { background: var(--zc-surface); }
    .zc-stepnav__item--active { border-color: var(--zc-accent); background: var(--zc-accent-soft); }
    .zc-stepnav__num {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: var(--zc-surface-2);
      color: var(--zc-text-2);
      font-size: var(--zc-fs-xs);
    }
    .zc-stepnav__item--active .zc-stepnav__num { background: var(--zc-accent); color: var(--zc-bg); }
    .zc-stepnav__optional { font-size: var(--zc-fs-xs); }

    /* ---- 欢迎页 ---- */
    .zc-welcome {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--zc-sp-3);
      padding: var(--zc-sp-6);
      text-align: center;
    }
    .zc-welcome__title { margin: 0; font-size: var(--zc-fs-xl); font-weight: 600; }
    .zc-welcome__desc { max-width: 560px; margin: 0; color: var(--zc-text-2); font-size: var(--zc-fs-md); }
    .zc-welcome__actions { display: flex; align-items: center; gap: var(--zc-sp-2); margin-top: var(--zc-sp-2); }

    /* ---- 任务栏与日志 ---- */
    .zc-taskbar {
      grid-area: task;
      display: flex;
      align-items: center;
      gap: var(--zc-sp-3);
      padding: var(--zc-sp-2) var(--zc-sp-4);
      border-bottom: 1px solid var(--zc-border);
      background: var(--zc-surface);
    }
    .zc-taskbar__main { display: flex; flex: 1 1 auto; flex-direction: column; gap: var(--zc-sp-1); min-width: 0; }
    .zc-taskbar__row { display: flex; align-items: center; gap: var(--zc-sp-2); min-width: 0; }
    .zc-taskbar__label { font-size: var(--zc-fs-sm); font-weight: 600; }
    .zc-taskbar__status,
    .zc-taskbar__count,
    .zc-taskbar__current { color: var(--zc-text-2); font-size: var(--zc-fs-xs); }
    .zc-taskbar__summary { font-size: var(--zc-fs-sm); }
    .zc-taskbar__actions { display: flex; flex: 0 0 auto; align-items: center; gap: var(--zc-sp-2); }
    .zc-taskbar .zc-progress { min-width: 220px; }
    .zc-taskbar__pulse { width: 8px; height: 8px; border-radius: 50%; background: var(--zc-accent); flex: 0 0 auto; animation: zc-pulse 1.2s ease-in-out infinite; }
    .zc-task-split { display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: var(--zc-sp-4); align-items: stretch; }
    .zc-task-split__left { display: flex; flex-direction: column; gap: var(--zc-sp-2); }
    .zc-task-split__right .zc-task-log { height: 300px; max-height: 50vh; }
    @media (max-width: 720px) { .zc-task-split { grid-template-columns: minmax(0, 1fr); } }
    @keyframes zc-pulse { from, to { opacity: 1; transform: scale(1); } 50% { opacity: 0.35; transform: scale(0.75); } }
    .zc-task-log {
      max-height: 50vh;
      padding: var(--zc-sp-2);
      border: 1px solid var(--zc-border-2);
      border-radius: var(--zc-radius);
      background: var(--zc-surface);
      overflow: auto;
      font-size: var(--zc-fs-xs);
    }
    .zc-task-log__line { white-space: pre-wrap; word-break: break-all; }

    /* ---- 窄屏：项目列表收进顶栏下拉，抽屉全屏 ---- */
    @media (max-width: 899px) {
      .zc-app {
        grid-template-columns: minmax(0, 1fr);
        grid-template-areas: "top" "banner" "task" "main";
      }
      .zc-sidebar--narrow { display: none; }
      .zc-project-popover { display: block; }
      .zc-drawer-area { display: none; }
      .zc-overlay:has(> .zc-drawer) { padding: 0; }
      .zc-drawer {
        width: 100vw !important;
        height: 100vh;
        max-width: 100vw;
        max-height: 100vh;
        border: 0;
      }
    }
    @media (min-width: 900px) {
      .zc-project-popover { display: none; }
    }

    /* ---- 更窄：步骤导航横向滚动，表格改卡片 ---- */
    @media (max-width: 599px) {
      .zc-topbar { padding: 0 var(--zc-sp-2); }
      .zc-stepnav { padding: var(--zc-sp-2); }
      .zc-workspace { padding: var(--zc-sp-2); }
      .zc-table--cards thead { display: none; }
      .zc-table--cards tbody tr {
        display: block;
        margin-bottom: var(--zc-sp-2);
        border: 1px solid var(--zc-border);
        border-radius: var(--zc-radius);
        overflow: hidden;
      }
      .zc-table--cards .zc-table__cell {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--zc-sp-2);
        border-bottom: 1px solid var(--zc-border-2);
        text-align: right;
      }
      .zc-table--cards .zc-table__cell::before {
        content: attr(data-label);
        color: var(--zc-text-2);
        text-align: left;
      }
      .zc-table--cards tbody tr .zc-table__cell:last-child { border-bottom: 0; }
    }

    @media (prefers-reduced-motion: reduce) {
      .zc-app *,
      .zc-app *::before,
      .zc-app *::after {
        animation: none !important;
        transition: none !important;
        scroll-behavior: auto !important;
      }
    }

    /* ---- 视觉优化：实心弹窗、卡片分组、双列网格与紧凑筛选栏 ---- */
    .zc-overlay__panel {
      background: var(--zc-panel-bg);
      box-shadow: 0 12px 36px color-mix(in srgb, var(--zc-text) 18%, transparent);
    }
    .zc-card-section {
      display: flex;
      flex-direction: column;
      gap: var(--zc-sp-3);
      padding: var(--zc-sp-4);
      border: 1px solid var(--zc-border-2);
      border-radius: var(--zc-radius-lg);
      background: var(--zc-surface);
    }
    .zc-card-section__title {
      margin: 0;
      font-size: var(--zc-fs-md);
      font-weight: 600;
      color: var(--zc-text);
    }
    .zc-grid-2 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--zc-sp-3);
      align-items: start;
    }
    .zc-inline-input-row {
      display: flex;
      align-items: center;
      gap: var(--zc-sp-2);
    }
    .zc-inline-input-row .zc-input {
      flex: 1 1 auto;
      min-width: 0;
    }
    .zc-inline-input-row .zc-btn {
      flex: 0 0 auto;
      white-space: nowrap;
    }
    .zc-toolbar-filters {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--zc-sp-2);
    }
    .zc-toolbar-filters .zc-input {
      flex: 1.3 1 110px;
      width: auto;
      min-width: 90px;
    }
    .zc-toolbar-filters .zc-select {
      flex: 1 1 82px;
      width: auto;
      min-width: 76px;
      padding: 0 var(--zc-sp-2);
    }
    .zc-readonly-box {
      padding: var(--zc-sp-2) var(--zc-sp-3);
      border: 1px solid var(--zc-border-2);
      border-radius: var(--zc-radius);
      background: var(--zc-surface-2);
      color: var(--zc-text-2);
      font-family: var(--zc-mono);
      font-size: var(--zc-fs-sm);
      word-break: break-all;
    }
    .zc-details {
      border: 1px solid var(--zc-border-2);
      border-radius: var(--zc-radius-lg);
      background: var(--zc-surface);
      padding: var(--zc-sp-3) var(--zc-sp-4);
    }
    .zc-details__summary {
      cursor: pointer;
      font-size: var(--zc-fs-sm);
      font-weight: 600;
      color: var(--zc-text-2);
      user-select: none;
    }
    .zc-details[open] .zc-details__summary {
      margin-bottom: var(--zc-sp-3);
      color: var(--zc-text);
    }
    .zc-settings-scroll-pad { padding-bottom: var(--zc-sp-5); }
    .zc-design-split {
      display: grid;
      grid-template-columns: 260px minmax(0, 1fr);
      gap: var(--zc-sp-3);
      align-items: start;
    }
    .zc-design-pages-scroll {
      max-height: 480px;
      overflow: auto;
    }
    .zc-cases-table-wrap .zc-table-wrap {
      max-height: 480px;
      overflow: auto;
    }
    @media (min-width: 600px) {
      .zc-cases-table-wrap .zc-table { min-width: 720px; }
    }
    @media (max-width: 899px) {
      .zc-design-split { grid-template-columns: minmax(0, 1fr); }
    }

    /* ---- 全面视觉精装：立体白卡片、现代 Stepper、光晕焦点、暗黑极客终端 ---- */
    .zc-topbar { background: var(--zc-panel-bg); box-shadow: var(--zc-card-shadow); z-index: 2; }
    .zc-sidebar { background: var(--zc-panel-bg); }
    .zc-workspace { background: var(--zc-surface); }
    .zc-card-section {
      background: var(--zc-panel-bg);
      box-shadow: var(--zc-card-shadow);
      border-color: var(--zc-border-2);
    }
    .zc-details {
      background: var(--zc-panel-bg);
      box-shadow: var(--zc-card-shadow);
    }
    .zc-input,
    .zc-select {
      min-height: 36px;
      padding: 0 var(--zc-sp-3);
      border-radius: var(--zc-radius);
      background: var(--zc-panel-bg);
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    .zc-input:focus-visible,
    .zc-select:focus-visible {
      outline: none;
      border-color: var(--zc-accent);
      box-shadow: 0 0 0 3px var(--zc-accent-soft);
    }
    .zc-btn {
      min-height: 34px;
      border-radius: var(--zc-radius);
      font-weight: 500;
      transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
    }
    .zc-btn--primary {
      box-shadow: 0 1px 2px color-mix(in srgb, var(--zc-accent) 28%, transparent);
    }
    .zc-stepnav {
      flex: 0 0 auto;
      gap: var(--zc-sp-2);
      padding: 6px var(--zc-sp-4);
      background: var(--zc-panel-bg);
    }
    .zc-stepnav__item {
      border-radius: 999px;
      min-height: 32px;
      padding: 4px 12px;
      line-height: 1.2;
      transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    }
    .zc-stepnav__num { flex-shrink: 0; }
    .zc-stepnav__item--active {
      background: var(--zc-accent-soft);
      border-color: color-mix(in srgb, var(--zc-accent) 45%, transparent);
      color: var(--zc-accent);
      font-weight: 600;
    }
    .zc-stepnav__item--done .zc-stepnav__num {
      background: var(--zc-ok);
      color: var(--zc-panel-bg);
    }
    .zc-stepnav__item--locked { opacity: 0.6; }
    .zc-stepnav .zc-stage {
      border: 0;
      background: transparent;
      padding: 0;
      font-size: var(--zc-fs-xs);
      opacity: 0.85;
    }
    .zc-task-log {
      border-color: var(--zc-log-rule);
      border-radius: var(--zc-radius-lg);
      padding: var(--zc-sp-3);
      background: var(--zc-log-bg);
      color: var(--zc-log-ink);
      line-height: 1.55;
    }
    .zc-project-item__main {
      border-radius: var(--zc-radius);
      transition: background 0.15s ease, border-color 0.15s ease;
    }
    .zc-project-item--active .zc-project-item__main {
      box-shadow: var(--zc-card-shadow);
    }
    `;

    // ---- 03-visual-styles.js ----
    // 03 · 视觉层：检定台 / 台账。
    // 语言：冷纸底 + 墨线 + 近乎直角 + 等宽数字 + 证据带；不靠阴影和圆角堆层次。
    // 约束：只引用 01 的令牌与 color-mix 派生，不写字面颜色（R9）。
    var ZC_VISUAL_CSS = `
    [data-zc] {
      --zc-hair: color-mix(in srgb, var(--zc-ink) 10%, transparent);
      --zc-hair-2: color-mix(in srgb, var(--zc-ink) 6%, transparent);
      --zc-grid: color-mix(in srgb, var(--zc-ink) 3%, transparent);
      --zc-ring: 0 0 0 1px var(--zc-teal);
      --zc-mono-sm: 10.5px;
      --zc-track: 0.12em;
    }

    /* ---------- 1. 底：纸面与格线 ---------- */
    [data-zc] .zc-app { background: var(--zc-paper); }
    [data-zc] .zc-workspace {
      padding: var(--zc-sp-5);
      background-color: var(--zc-paper);
      background-image:
        repeating-linear-gradient(to bottom, transparent 0 31px, var(--zc-grid) 31px 32px),
        repeating-linear-gradient(to right, transparent 0 31px, var(--zc-grid) 31px 32px);
      background-size: 32px 32px;
    }
    [data-zc] .zc-workspace__title {
      margin: 0;
      font-size: 22px;
      font-weight: 650;
      letter-spacing: -0.01em;
      line-height: 1.2;
    }
    [data-zc] .zc-workspace__desc { max-width: 60ch; color: var(--zc-ink-2); }

    /* ---------- 2. 顶栏与侧栏 ---------- */
    [data-zc] .zc-topbar {
      min-height: 46px;
      padding: 0 var(--zc-sp-5);
      border-bottom: 1px solid var(--zc-hair);
      background: var(--zc-card);
      box-shadow: none;
    }
    [data-zc] .zc-topbar__brand { gap: var(--zc-sp-2); align-items: center; }
    [data-zc] .zc-topbar__brand::before {
      content: "";
      width: 9px; height: 9px;
      background: var(--zc-teal);
      box-shadow: 3px 3px 0 color-mix(in srgb, var(--zc-teal) 30%, transparent);
    }
    [data-zc] .zc-topbar__title { font-size: var(--zc-fs-sm); font-weight: 650; letter-spacing: 0.06em; }
    [data-zc] .zc-sidebar {
      padding: var(--zc-sp-4) var(--zc-sp-3);
      border-right: 1px solid var(--zc-hair);
      background: var(--zc-card);
    }
    [data-zc] .zc-sidebar__title {
      font-family: var(--zc-mono);
      font-size: var(--zc-mono-sm);
      letter-spacing: var(--zc-track);
      text-transform: uppercase;
      color: var(--zc-ink-2);
    }
    [data-zc] .zc-project-item__main {
      padding: 8px 10px;
      border-radius: 1px;
      border-left: 2px solid transparent;
      background: transparent;
    }
    [data-zc] .zc-project-item__main:hover { background: var(--zc-paper-2); }
    [data-zc] .zc-project-item--active .zc-project-item__main {
      border-left-color: var(--zc-teal);
      background: var(--zc-paper-2);
      box-shadow: none;
    }
    [data-zc] .zc-project-item__name { font-size: var(--zc-fs-sm); font-weight: 600; }
    [data-zc] .zc-project-item__meta {
      font-family: var(--zc-mono);
      font-size: var(--zc-mono-sm);
      letter-spacing: 0.02em;
      color: var(--zc-ink-2);
    }

    /* ---------- 3. 步骤导航：刻度尺 ---------- */
    [data-zc] .zc-stepnav {
      gap: 0;
      padding: 0 var(--zc-sp-4);
      border-bottom: 1px solid var(--zc-hair);
      background: var(--zc-card);
    }
    [data-zc] .zc-stepnav__item {
      position: relative;
      min-height: 46px;
      padding: 0 14px;
      gap: 8px;
      border: 0;
      border-radius: 0;
      color: var(--zc-ink-2);
      font-weight: 500;
      box-shadow: none;
    }
    [data-zc] .zc-stepnav__item + .zc-stepnav__item::before {
      content: "";
      position: absolute;
      left: 0; top: 50%;
      width: 1px; height: 14px;
      margin-top: -7px;
      background: var(--zc-hair);
    }
    [data-zc] .zc-stepnav__item:hover { background: var(--zc-paper-2); color: var(--zc-ink); }
    [data-zc] .zc-stepnav__num {
      width: 20px; height: 20px;
      border: 1px solid var(--zc-rule);
      border-radius: 1px;
      background: transparent;
      color: var(--zc-ink-2);
      font-family: var(--zc-mono);
      font-size: 11px;
      font-weight: 600;
    }
    [data-zc] .zc-stepnav__item--done { color: var(--zc-ink); border: 0; background: transparent; }
    [data-zc] .zc-stepnav__item--done .zc-stepnav__num {
      border-color: var(--zc-pine);
      background: var(--zc-pine);
      color: var(--zc-card);
    }
    [data-zc] .zc-stepnav__item--active {
      color: var(--zc-ink);
      font-weight: 650;
      background: transparent;
      border: 0;
      box-shadow: none;
    }
    [data-zc] .zc-stepnav__item--active::after {
      content: "";
      position: absolute;
      left: 12px; right: 12px; bottom: 0;
      height: 2px;
      background: var(--zc-teal);
    }
    [data-zc] .zc-stepnav__item--active .zc-stepnav__num {
      border-color: var(--zc-teal);
      color: var(--zc-teal);
      background: color-mix(in srgb, var(--zc-teal) 12%, transparent);
    }
    [data-zc] .zc-stepnav__item--locked { opacity: 0.55; }
    [data-zc] .zc-stepnav__item--locked .zc-stepnav__num { border-style: dashed; }
    [data-zc] .zc-stepnav__item--optional { margin-left: 10px; border-left: 1px dashed var(--zc-rule); }
    [data-zc] .zc-stepnav__optional {
      padding: 0 5px;
      border: 1px solid var(--zc-rule);
      border-radius: 1px;
      font-family: var(--zc-mono);
      font-size: var(--zc-mono-sm);
      letter-spacing: var(--zc-track);
      line-height: 1.5;
      color: var(--zc-ink-2);
    }
    /* 尺上只保留“非待开始”的状态字，避免五段文字挤成噪音 */
    [data-zc] .zc-stepnav .zc-stage { border: 0; background: transparent; padding: 0; font-size: 10px; letter-spacing: 0.06em; opacity: 0.85; }
    [data-zc] .zc-stepnav .zc-stage--todo,
    [data-zc] .zc-stepnav .zc-stage--locked { display: none; }

    /* ---------- 4. 卡片与分区：线代替影 ---------- */
    [data-zc] .zc-card-section,
    [data-zc] .zc-details,
    [data-zc] .zc-req,
    [data-zc] .zc-table-wrap {
      border: 1px solid var(--zc-hair);
      border-radius: 2px;
      background: var(--zc-card);
      box-shadow: none;
    }
    [data-zc] .zc-card-section { padding: var(--zc-sp-4); }
    [data-zc] .zc-card-section__title {
      margin: 0 0 var(--zc-sp-3);
      font-size: var(--zc-fs-sm);
      font-weight: 650;
      letter-spacing: 0.02em;
    }
    [data-zc] .zc-section-head {
      display: flex; align-items: center; gap: var(--zc-sp-3);
      padding: 10px var(--zc-sp-4);
      border-bottom: 1px solid var(--zc-hair);
    }
    [data-zc] .zc-section-head__title { margin: 0; font-size: var(--zc-fs-sm); font-weight: 650; }
    [data-zc] .zc-section-head__sub { color: var(--zc-ink-2); font-size: var(--zc-fs-xs); }
    [data-zc] .zc-hairline { height: 1px; border: 0; margin: var(--zc-sp-3) 0; background: var(--zc-hair); }

    /* ---------- 5. 表格 + 证据带 ---------- */
    [data-zc] .zc-table { font-size: var(--zc-fs-sm); }
    [data-zc] .zc-table thead th {
      padding: 8px var(--zc-sp-3);
      border-bottom: 1px solid var(--zc-rule);
      background: var(--zc-paper-2);
      color: var(--zc-ink-2);
      font-family: var(--zc-mono);
      font-size: var(--zc-mono-sm);
      font-weight: 500;
      letter-spacing: var(--zc-track);
      text-transform: uppercase;
    }
    [data-zc] .zc-table__cell {
      padding: 9px var(--zc-sp-3);
      border-bottom: 1px solid var(--zc-hair-2);
    }
    [data-zc] .zc-table tbody tr:nth-child(even) .zc-table__cell { background: transparent; }
    [data-zc] .zc-table__row.zc-is-clickable:hover .zc-table__cell { background: var(--zc-paper-2); }
    [data-zc] .zc-table__row.zc-is-selected .zc-table__cell {
      background: color-mix(in srgb, var(--zc-teal) 7%, var(--zc-card));
      box-shadow: inset 2px 0 0 var(--zc-teal);
    }
    [data-zc] .zc-table tbody tr:last-child .zc-table__cell { border-bottom: 0; }
    [data-zc] .zc-table tbody td:first-child {
      font-family: var(--zc-mono);
      font-size: 12px;
      letter-spacing: 0.02em;
      color: var(--zc-ink-2);
    }
    [data-zc] .zc-strip { display: inline-flex; align-items: center; gap: 2px; vertical-align: middle; }
    [data-zc] .zc-strip__bar {
      display: block; width: 3px; height: 12px;
      background: var(--zc-rule);
      border-radius: 0;
    }
    [data-zc] .zc-strip__bar--ok { background: var(--zc-pine); }
    [data-zc] .zc-strip__bar--relaxed { background: var(--zc-amber); }
    [data-zc] .zc-strip__bar--failed { background: var(--zc-brick); }
    [data-zc] .zc-strip__bar--not_run { background: var(--zc-rule); }
    [data-zc] .zc-strip__more {
      margin-left: 4px;
      font-family: var(--zc-mono);
      font-size: var(--zc-mono-sm);
      color: var(--zc-ink-2);
    }

    /* ---------- 6. 按钮：墨色主按钮 ---------- */
    [data-zc] .zc-btn {
      min-height: 30px;
      padding: 0 11px;
      border: 1px solid var(--zc-rule);
      border-radius: 2px;
      background: transparent;
      color: var(--zc-ink);
      font-size: var(--zc-fs-sm);
      font-weight: 500;
      box-shadow: none;
      transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
    }
    [data-zc] .zc-btn:hover:not(:disabled) { background: var(--zc-paper-2); border-color: var(--zc-ink-2); }
    [data-zc] .zc-btn:focus-visible { outline: 2px solid var(--zc-teal); outline-offset: 1px; box-shadow: none; }
    [data-zc] .zc-btn:disabled { opacity: 0.45; }
    [data-zc] .zc-btn--primary {
      border-color: var(--zc-ink);
      background: var(--zc-ink);
      color: var(--zc-card);
      font-weight: 600;
      letter-spacing: 0.01em;
    }
    [data-zc] .zc-btn--primary:hover:not(:disabled) {
      background: color-mix(in srgb, var(--zc-ink) 84%, var(--zc-teal));
      border-color: color-mix(in srgb, var(--zc-ink) 84%, var(--zc-teal));
    }
    [data-zc] .zc-btn--primary:disabled { background: color-mix(in srgb, var(--zc-ink) 38%, var(--zc-paper)); border-color: transparent; }
    [data-zc] .zc-btn--text { border-color: transparent; color: var(--zc-teal); }
    [data-zc] .zc-btn--text:hover:not(:disabled) { background: color-mix(in srgb, var(--zc-teal) 9%, transparent); border-color: transparent; }
    [data-zc] .zc-btn--danger { border-color: var(--zc-brick); background: var(--zc-brick); color: var(--zc-card); }
    [data-zc] .zc-icon-btn { min-width: 26px; padding: 0 5px; }

    /* ---------- 7. 表单 ---------- */
    [data-zc] .zc-field { gap: 5px; }
    [data-zc] .zc-field__label-text { font-size: var(--zc-fs-sm); font-weight: 600; letter-spacing: 0.01em; }
    [data-zc] .zc-field__hint { font-size: var(--zc-fs-xs); line-height: 1.55; color: var(--zc-ink-2); }
    [data-zc] .zc-input,
    [data-zc] .zc-select {
      min-height: 32px;
      border: 1px solid var(--zc-rule);
      border-radius: 2px;
      background: var(--zc-card);
      color: var(--zc-ink);
      transition: border-color 0.12s ease, box-shadow 0.12s ease;
    }
    [data-zc] .zc-input:hover:not(:disabled),
    [data-zc] .zc-select:hover:not(:disabled) { border-color: var(--zc-ink-2); }
    [data-zc] .zc-input:focus-visible,
    [data-zc] .zc-select:focus-visible {
      outline: 2px solid var(--zc-teal);
      outline-offset: 1px;
      border-color: var(--zc-teal);
      box-shadow: none;
    }
    [data-zc] .zc-input[aria-invalid="true"] { border-color: var(--zc-brick); background: color-mix(in srgb, var(--zc-brick) 4%, var(--zc-card)); }
    [data-zc] .zc-check__input { accent-color: var(--zc-teal); }

    /* ---------- 8. 印章与标记 ---------- */
    [data-zc] .zc-chip {
      gap: 5px;
      padding: 1px 7px;
      border: 1px solid currentColor;
      border-radius: 1px;
      background: transparent;
      font-family: var(--zc-mono);
      font-size: var(--zc-mono-sm);
      letter-spacing: 0.06em;
      line-height: 1.6;
    }
    [data-zc] .zc-chip--passed { color: var(--zc-pine); background: color-mix(in srgb, var(--zc-pine) 8%, transparent); }
    [data-zc] .zc-chip--conditional { color: var(--zc-amber); background: color-mix(in srgb, var(--zc-amber) 9%, transparent); }
    [data-zc] .zc-chip--failed { color: var(--zc-brick); background: color-mix(in srgb, var(--zc-brick) 9%, transparent); }
    [data-zc] .zc-chip--skipped { color: var(--zc-ink-2); border-style: dashed; border-color: var(--zc-rule); background: transparent; }
    [data-zc] .zc-chip--not_run { color: var(--zc-ink-2); background: transparent; border-color: transparent; }
    [data-zc] .zc-chip--running { color: var(--zc-teal); background: transparent; border-color: var(--zc-teal); }
    [data-zc] .zc-chip--blocked { color: var(--zc-brick); background: transparent; }
    [data-zc] .zc-stage {
      border: 1px solid transparent;
      border-radius: 1px;
      font-family: var(--zc-mono);
      font-size: var(--zc-mono-sm);
      letter-spacing: 0.06em;
    }
    [data-zc] .zc-stage--done { color: var(--zc-pine); background: color-mix(in srgb, var(--zc-pine) 8%, transparent); }
    [data-zc] .zc-stage--in_progress { color: var(--zc-teal); background: color-mix(in srgb, var(--zc-teal) 8%, transparent); }
    [data-zc] .zc-stage--stale { color: var(--zc-amber); background: color-mix(in srgb, var(--zc-amber) 9%, transparent); }
    [data-zc] .zc-mark {
      gap: 6px;
      padding: 0 6px;
      border: 1px solid var(--zc-rule);
      border-radius: 1px;
      background: transparent;
      font-family: var(--zc-mono);
      font-size: var(--zc-mono-sm);
      letter-spacing: 0.04em;
      line-height: 1.7;
    }
    [data-zc] .zc-mark::before {
      content: "";
      width: 5px; height: 5px;
      border-radius: 0;
      background: currentColor;
      opacity: 0.9;
    }
    [data-zc] .zc-mark--ac { border-color: color-mix(in srgb, var(--zc-teal) 45%, transparent); color: var(--zc-teal); background: transparent; }
    [data-zc] .zc-mark--dom { border-color: color-mix(in srgb, var(--zc-pine) 45%, transparent); color: var(--zc-pine); background: transparent; }
    [data-zc] .zc-mark--heuristic { border-color: color-mix(in srgb, var(--zc-amber) 45%, transparent); color: var(--zc-amber); background: transparent; }
    [data-zc] .zc-mark--none { border-style: dashed; color: var(--zc-ink-2); background: transparent; }
    [data-zc] .zc-mark--none::before { opacity: 0.4; }
    [data-zc] .zc-mark--ok { border-color: color-mix(in srgb, var(--zc-pine) 45%, transparent); color: var(--zc-pine); background: transparent; }
    [data-zc] .zc-mark--err { border-color: color-mix(in srgb, var(--zc-brick) 45%, transparent); color: var(--zc-brick); background: transparent; }
    [data-zc] .zc-mark--mute { border-style: dashed; color: var(--zc-ink-2); background: transparent; }
    [data-zc] .zc-mark__hint { opacity: 0.7; }
    [data-zc] .zc-authslot { display: inline-flex; align-items: center; gap: var(--zc-sp-1); }
    [data-zc] .zc-casemeta { gap: var(--zc-sp-2); row-gap: var(--zc-sp-1); }

    /* ---------- 9. 提示条 ---------- */
    [data-zc] .zc-notice {
      border: 1px solid var(--zc-hair);
      border-left: 3px solid var(--zc-rule);
      border-radius: 2px;
      background: var(--zc-card);
      padding: 10px 12px;
    }
    [data-zc] .zc-notice--info { border-left-color: var(--zc-teal); background: color-mix(in srgb, var(--zc-teal) 5%, var(--zc-card)); }
    [data-zc] .zc-notice--warn { border-left-color: var(--zc-amber); background: color-mix(in srgb, var(--zc-amber) 6%, var(--zc-card)); }
    [data-zc] .zc-notice--err { border-left-color: var(--zc-brick); background: color-mix(in srgb, var(--zc-brick) 5%, var(--zc-card)); }
    [data-zc] .zc-notice--ok { border-left-color: var(--zc-pine); background: color-mix(in srgb, var(--zc-pine) 5%, var(--zc-card)); }
    [data-zc] .zc-notice__title { font-size: var(--zc-fs-sm); font-weight: 650; }
    `;

    // ---- 04-visual-details.js ----
    // 04 · 视觉层续：统计、空状态、需求区、报告与深色。与 03 同一套令牌，拆开只为守住 500 行上限。
    var ZC_DETAIL_CSS = `
    /* ---------- 10. 统计：数字是主角 ---------- */
    [data-zc] .zc-statstrip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(126px, 1fr));
      gap: 0;
      border: 1px solid var(--zc-hair);
      border-radius: 2px;
      background: var(--zc-card);
      overflow: hidden;
    }
    [data-zc] .zc-stat {
      position: static;
      padding: 12px 14px 13px;
      border: 0;
      border-right: 1px solid var(--zc-hair);
      border-radius: 0;
      background: transparent;
      box-shadow: none;
      overflow: visible;
    }
    [data-zc] .zc-stat:last-child { border-right: 0; }
    [data-zc] .zc-stat::before { content: none; }
    [data-zc] .zc-stat__k {
      font-family: var(--zc-mono);
      font-size: var(--zc-mono-sm);
      letter-spacing: var(--zc-track);
      text-transform: uppercase;
      color: var(--zc-ink-2);
    }
    [data-zc] .zc-stat__v {
      margin-top: 4px;
      font-family: var(--zc-mono);
      font-size: 28px;
      font-weight: 600;
      letter-spacing: -0.03em;
      line-height: 1.05;
      font-variant-numeric: tabular-nums;
      color: var(--zc-ink);
    }
    [data-zc] .zc-stat--ok .zc-stat__v { color: var(--zc-pine); }
    [data-zc] .zc-stat--warn .zc-stat__v { color: var(--zc-amber); }
    [data-zc] .zc-stat--err .zc-stat__v { color: var(--zc-brick); }
    [data-zc] .zc-stat--accent .zc-stat__v { color: var(--zc-teal); }
    [data-zc] .zc-stat__d { margin-top: 3px; color: var(--zc-ink-2); font-size: 11px; line-height: 1.4; }

    /* ---------- 11. 空状态：准星 ---------- */
    [data-zc] .zc-empty { gap: var(--zc-sp-2); padding: var(--zc-sp-6) var(--zc-sp-4); }
    [data-zc] .zc-empty__art {
      position: relative;
      width: 56px; height: 56px;
      margin-bottom: 6px;
      border: 1px dashed var(--zc-rule);
      border-radius: 0;
      background:
        linear-gradient(to right, transparent calc(50% - 0.5px), var(--zc-hair) 50%, transparent calc(50% + 0.5px)),
        linear-gradient(to bottom, transparent calc(50% - 0.5px), var(--zc-hair) 50%, transparent calc(50% + 0.5px));
    }
    [data-zc] .zc-empty__art::before {
      content: "";
      position: absolute;
      inset: 18px;
      border: 1px solid color-mix(in srgb, var(--zc-teal) 50%, transparent);
    }
    [data-zc] .zc-empty__art::after {
      content: "";
      position: absolute;
      left: 50%; top: 50%;
      width: 3px; height: 3px;
      margin: -1.5px 0 0 -1.5px;
      background: var(--zc-teal);
    }
    [data-zc] .zc-empty__title { font-size: var(--zc-fs-md); font-weight: 650; }
    [data-zc] .zc-empty__desc { max-width: 44ch; line-height: 1.65; color: var(--zc-ink-2); }

    /* ---------- 12. 需求与 AC 区 ---------- */
    [data-zc] .zc-req { overflow: hidden; }
    [data-zc] .zc-req__head {
      display: flex; align-items: center; gap: var(--zc-sp-3);
      padding: 10px var(--zc-sp-4);
      background: var(--zc-card);
      border: 0;
      width: -webkit-fill-available;
      width: stretch;
      color: var(--zc-ink);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    [data-zc] .zc-req__head:hover { background: var(--zc-paper-2); }
    [data-zc] .zc-req__head:focus-visible { outline: 2px solid var(--zc-teal); outline-offset: -2px; }
    [data-zc] .zc-req__icon {
      display: grid; place-items: center;
      width: 24px; height: 24px;
      border: 1px solid color-mix(in srgb, var(--zc-teal) 55%, transparent);
      border-radius: 1px;
      background: transparent;
      color: var(--zc-teal);
      font-family: var(--zc-mono);
      font-size: 10px;
      letter-spacing: 0.04em;
    }
    [data-zc] .zc-req__title { font-size: var(--zc-fs-sm); font-weight: 650; }
    [data-zc] .zc-req__sub { color: var(--zc-ink-2); font-size: var(--zc-fs-xs); }
    [data-zc] .zc-req__caret { margin-left: auto; color: var(--zc-ink-2); font-family: var(--zc-mono); }
    [data-zc] .zc-req--open .zc-req__caret { transform: rotate(90deg); }
    [data-zc] .zc-req__body {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
      gap: var(--zc-sp-4);
      padding: var(--zc-sp-4);
      border-top: 1px solid var(--zc-hair);
      background: var(--zc-paper-2);
    }
    [data-zc] .zc-req__body > .zc-col { min-width: 0; }
    [data-zc] .zc-req__drop {
      display: flex; align-items: center; justify-content: center;
      padding: var(--zc-sp-4);
      border: 1px dashed var(--zc-rule);
      border-radius: 2px;
      background: transparent;
      color: var(--zc-ink-2);
      font-size: var(--zc-fs-xs);
      text-align: center;
    }
    [data-zc] .zc-req__textarea {
      min-height: 92px; resize: vertical;
      padding: var(--zc-sp-2) var(--zc-sp-3);
      font-family: var(--zc-mono);
      font-size: 11.5px;
      line-height: 1.7;
    }
    [data-zc] .zc-req__list {
      display: flex; flex-direction: column; gap: 0;
      max-height: 236px; overflow: auto;
      border: 1px solid var(--zc-hair);
      border-radius: 2px;
      background: var(--zc-card);
    }
    [data-zc] .zc-req__item {
      display: flex; align-items: flex-start; gap: var(--zc-sp-2);
      padding: 7px var(--zc-sp-3);
      border-bottom: 1px solid var(--zc-hair-2);
      font-size: var(--zc-fs-xs);
    }
    [data-zc] .zc-req__item:last-child { border-bottom: 0; }
    [data-zc] .zc-req__item:hover { background: var(--zc-paper-2); }
    [data-zc] .zc-req__id { flex: 0 0 auto; color: var(--zc-teal); font-family: var(--zc-mono); font-size: var(--zc-mono-sm); }
    [data-zc] .zc-req__text { min-width: 0; color: var(--zc-ink); line-height: 1.6; }
    [data-zc] .zc-req__badge {
      padding: 0 6px;
      border: 1px solid var(--zc-rule);
      border-radius: 1px;
      background: transparent;
      color: var(--zc-ink-2);
      font-family: var(--zc-mono);
      font-size: var(--zc-mono-sm);
      letter-spacing: 0.04em;
      line-height: 1.7;
    }

    /* ---------- 13. 工具栏 / 报告行 / 预览 ---------- */
    [data-zc] .zc-toolbar-filters {
      gap: var(--zc-sp-2);
      padding: 8px 0;
      border-top: 1px solid var(--zc-hair);
      border-bottom: 1px solid var(--zc-hair);
    }
    [data-zc] .zc-report-row {
      display: flex; align-items: center; gap: var(--zc-sp-3);
      padding: 9px 12px;
      border: 1px solid var(--zc-hair);
      border-radius: 2px;
      background: var(--zc-card);
      font-family: var(--zc-mono);
      font-size: 12px;
    }
    [data-zc] .zc-report-row:hover { background: var(--zc-paper-2); }
    [data-zc] .zc-report-preview,
    [data-zc] iframe { border-radius: 2px; }
    [data-zc] .zc-task-log {
      border: 1px solid var(--zc-log-rule);
      border-radius: 2px;
      font-family: var(--zc-mono);
      font-size: 11.5px;
    }

    /* ---------- 13.5 详情页签：做成“索引舌片”，不再是按钮组 ---------- */
    [data-zc] [role="tablist"] { gap: 2px; border-bottom: 1px solid var(--zc-hair); }
    [data-zc] [role="tablist"] .zc-btn {
      min-height: 30px;
      padding: 0 10px;
      border: 0;
      border-bottom: 2px solid transparent;
      border-radius: 0;
      background: transparent;
      color: var(--zc-ink-2);
      font-weight: 500;
    }
    [data-zc] [role="tablist"] .zc-btn:hover:not(:disabled) { background: var(--zc-paper-2); border-color: transparent; color: var(--zc-ink); }
    [data-zc] [role="tablist"] .zc-btn--primary {
      background: transparent;
      border-bottom-color: var(--zc-teal);
      color: var(--zc-ink);
      font-weight: 650;
    }
    [data-zc] .zc-report-row .zc-btn { font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; font-size: 12px; }

    /* ---------- 14. 窄屏 ---------- */
    @media (max-width: 899px) {
      [data-zc] .zc-workspace { padding: var(--zc-sp-3); }
      [data-zc] .zc-stepnav { padding: 0 var(--zc-sp-2); }
      [data-zc] .zc-stepnav__item { padding: 0 9px; }
      [data-zc] .zc-req__body { grid-template-columns: minmax(0, 1fr); }
      [data-zc] .zc-statstrip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      [data-zc] .zc-stat:nth-child(2n) { border-right: 0; }
    }

    /* ---------- 15. 深色：纸变墨，线变亮 ---------- */
    @media (prefers-color-scheme: dark) {
      [data-zc] .zc-workspace { background-image:
        repeating-linear-gradient(to bottom, transparent 0 31px, color-mix(in srgb, var(--zc-ink) 2%, transparent) 31px 32px),
        repeating-linear-gradient(to right, transparent 0 31px, color-mix(in srgb, var(--zc-ink) 2%, transparent) 31px 32px); }
      [data-zc] .zc-btn--primary { background: var(--zc-teal); border-color: var(--zc-teal); color: var(--zc-term-bg); }
      [data-zc] .zc-btn--primary:hover:not(:disabled) { background: color-mix(in srgb, var(--zc-teal) 85%, var(--zc-ink)); border-color: transparent; }
      [data-zc] .zc-chip--passed,
      [data-zc] .zc-chip--failed,
      [data-zc] .zc-chip--conditional { background: transparent; }
      [data-zc] .zc-table thead th { background: color-mix(in srgb, var(--zc-ink) 6%, var(--zc-card)); }
    }
    `;

    // ---- 05-workbench-styles.js ----
    // 05 · 工作站：把五个页面收进一个壳（模式轨 / 运行栏 / 证据区 / 状态条）。
    // 只引用 01 的令牌与 color-mix；新的“铬色”三枚在 01 里定义。
    var ZC_WORKBENCH_CSS = `
    [data-zc] {
      --zc-chrome-line: color-mix(in srgb, var(--zc-on-chrome) 12%, transparent);
      --zc-chrome-line-2: color-mix(in srgb, var(--zc-on-chrome) 7%, transparent);
      --zc-film-line: color-mix(in srgb, var(--zc-ink) 8%, transparent);
    }

    /* ---------- 1. 壳 ---------- */
    [data-zc] .zc-app.zc-wb {
      display: grid;
      grid-template-columns: 84px minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr) auto auto;
      grid-template-areas: "rail run" "rail body" "rail task" "rail status";
      height: -webkit-fill-available;
      height: stretch;
      min-height: 480px;
      background: var(--zc-paper);
    }
    [data-zc] .zc-wb-rail {
      grid-area: rail;
      display: flex; flex-direction: column; align-items: stretch;
      background: var(--zc-chrome);
      border-right: 1px solid var(--zc-chrome-line);
    }
    [data-zc] .zc-wb-rail__brand {
      height: 46px;
      display: grid; place-items: center;
      border-bottom: 1px solid var(--zc-chrome-line);
      color: var(--zc-on-chrome);
      font-family: var(--zc-mono); font-size: 11px; letter-spacing: .08em;
    }
    [data-zc] .zc-wb-rail__brand i { display: block; width: 9px; height: 9px; background: var(--zc-oxide); }
    [data-zc] .zc-wb-rail__nav { display: flex; flex-direction: column; padding-top: 6px; }
    [data-zc] .zc-wb-rail__item {
      position: relative;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
      height: 58px; align-self: stretch; margin: 2px 8px;
      border: 0; border-radius: 2px; background: transparent; cursor: pointer;
      color: color-mix(in srgb, var(--zc-on-chrome) 70%, transparent);
      font: inherit;
      transition: background 0.12s ease, color 0.12s ease;
    }
    [data-zc] .zc-wb-rail__item:hover { background: var(--zc-chrome-2); color: var(--zc-on-chrome); }
    [data-zc] .zc-wb-rail__label { font-size: 12.5px; font-weight: 500; letter-spacing: .04em; }
    [data-zc] .zc-wb-rail__mark { width: 5px; height: 5px; border-radius: 50%; background: color-mix(in srgb, var(--zc-on-chrome) 35%, transparent); }
    [data-zc] .zc-wb-rail__mark.done { background: var(--zc-pine); }
    [data-zc] .zc-wb-rail__mark.stale { background: var(--zc-amber); }
    /* 选中：反白成纸片，绝不靠一点点亮度差 */
    [data-zc] .zc-wb-rail__item.on {
      background: var(--zc-card); color: var(--zc-ink); font-weight: 650;
      box-shadow: 0 1px 2px color-mix(in srgb, var(--zc-ink) 10%, transparent), inset 0 0 0 1px var(--zc-rule);
    }
    [data-zc] .zc-wb-rail__item.on::before {
      content: ""; position: absolute; left: -8px; top: 12px; bottom: 12px; width: 3px; background: var(--zc-oxide);
    }
    [data-zc] .zc-wb-rail__item.on .zc-wb-rail__mark { background: var(--zc-oxide); }
    [data-zc] .zc-wb-rail__foot { margin-top: auto; padding-bottom: 8px; }

    /* ---------- 2. 运行栏 ---------- */
    [data-zc] .zc-wb-run {
      grid-area: run;
      display: flex; align-items: center; gap: var(--zc-sp-3);
      min-height: 46px; padding: 0 var(--zc-sp-4);
      background: var(--zc-card);
      border-bottom: 1px solid var(--zc-hair);
    }
    [data-zc] .zc-wb-run__proj {
      display: inline-flex; align-items: center; gap: 8px;
      border: 0; background: transparent; cursor: pointer; font: inherit;
      color: var(--zc-ink); font-size: 13px; font-weight: 650; letter-spacing: .01em;
      padding: 4px 6px; border-radius: 2px;
    }
    [data-zc] .zc-wb-run__proj:hover { background: var(--zc-paper-2); }
    [data-zc] .zc-wb-run__proj b { font-weight: 650; }
    [data-zc] .zc-wb-run__caret { color: var(--zc-ink-2); font-size: 10px; }
    [data-zc] .zc-wb-run__sep { width: 1px; height: 18px; background: var(--zc-hair); }
    [data-zc] .zc-wb-run__kick {
      font-family: var(--zc-mono); font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: var(--zc-ink-2);
    }
    [data-zc] .zc-wb-run__stats { display: flex; align-items: center; gap: 12px; margin-left: auto; }
    [data-zc] .zc-wb-run__stat { display: flex; align-items: baseline; gap: 4px; font-family: var(--zc-mono); font-size: 11px; color: var(--zc-ink-2); white-space: nowrap; }
    [data-zc] .zc-wb-run__stat b { font-size: 13px; font-weight: 600; color: var(--zc-ink); }
    [data-zc] .zc-wb-run__stat.ok b { color: var(--zc-pine); }
    [data-zc] .zc-wb-run__stat.bad b { color: var(--zc-brick); }
    [data-zc] .zc-wb-run__stat.warn b { color: var(--zc-amber); }
    [data-zc] .zc-wb-run__actions { display: flex; align-items: center; gap: 6px; }

    /* ---------- 3. 状态条 ---------- */
    [data-zc] .zc-wb-status {
      grid-area: status;
      display: flex; align-items: center; gap: 14px;
      min-height: 24px; padding: 0 var(--zc-sp-4);
      background: var(--zc-chrome);
      border-top: 1px solid var(--zc-chrome-line);
      color: color-mix(in srgb, var(--zc-on-chrome) 62%, transparent);
      font-family: var(--zc-mono); font-size: 10.5px; letter-spacing: .04em;
    }
    [data-zc] .zc-wb-status b { color: var(--zc-on-chrome); font-weight: 600; }
    [data-zc] .zc-wb-status .sp { margin-left: auto; }
    [data-zc] .zc-wb-status .dot { display: inline-block; width: 5px; height: 5px; margin-right: 5px; background: var(--zc-pine); vertical-align: 1px; }
    [data-zc] .zc-wb-status .dot.bad { background: var(--zc-brick); }
    [data-zc] .zc-wb-status .dot.mute { background: color-mix(in srgb, var(--zc-on-chrome) 40%, transparent); }
    [data-zc] .zc-app.zc-wb > .zc-taskbar { grid-area: task; border-top: 1px solid var(--zc-hair); }

    /* ---------- 4. 内容区 ---------- */
    [data-zc] .zc-wb-body {
      grid-area: body;
      display: flex; flex-direction: column; min-height: 0; min-width: 0;
      background: var(--zc-paper);
    }
    [data-zc] .zc-wb-body > .zc-workspace {
      flex: 1; min-height: 0; padding: var(--zc-sp-4);
      background-image: none;
    }
    [data-zc] .zc-wb-body .zc-workspace__head { align-items: center; padding-bottom: 10px; border-bottom: 1px solid var(--zc-hair); }
    [data-zc] .zc-wb-body .zc-workspace__title { font-size: 17px; }
    [data-zc] .zc-wb-body .zc-workspace__desc { margin-top: 2px; font-size: 12px; }
    [data-zc] .zc-wb-body .zc-card-section,
    [data-zc] .zc-wb-body .zc-table-wrap { border-radius: 2px; }
    [data-zc] .zc-wb-body .zc-design-split {
      grid-template-columns: 300px minmax(0, 1fr); gap: 0; flex: 1; min-height: 0;
      border: 1px solid var(--zc-hair); border-radius: 2px; background: var(--zc-card);
    }
    [data-zc] .zc-wb-body .zc-design-split > * { min-height: 0; overflow: auto; }
    [data-zc] .zc-wb-body .zc-design-split > * + * { border-left: 1px solid var(--zc-hair); }
    /* 需求区在工作台里也是一条“带”，不是一张圆角卡 */
    [data-zc] .zc-wb-body .zc-req {
      border: 0; border-radius: 0; background: transparent;
      border-bottom: 1px solid var(--zc-hair);
    }
    [data-zc] .zc-wb-body .zc-req__body { background: var(--zc-paper-2); }

    /* ---------- 5. 评审工作站 ---------- */
    [data-zc] .zc-rw {
      display: grid;
      grid-template-columns: 304px minmax(0, 1fr) 286px;
      min-height: 0; align-self: stretch;
      background: var(--zc-card);
    }
    [data-zc] .zc-rw__pane { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
    [data-zc] .zc-rw__pane + .zc-rw__pane { border-left: 1px solid var(--zc-hair); }
    [data-zc] .zc-rw__head {
      display: flex; align-items: center; gap: var(--zc-sp-2);
      min-height: 38px; padding: 0 var(--zc-sp-3);
      border-bottom: 1px solid var(--zc-hair);
      background: var(--zc-paper-2);
    }
    [data-zc] .zc-rw__title { font-size: 12px; font-weight: 650; letter-spacing: .02em; }
    [data-zc] .zc-rw__count { font-family: var(--zc-mono); font-size: 10.5px; color: var(--zc-ink-2); }
    [data-zc] .zc-rw__chips { display: flex; gap: 4px; padding: 6px var(--zc-sp-3); border-bottom: 1px solid var(--zc-hair); flex-wrap: wrap; }
    [data-zc] .zc-rw__chip {
      border: 1px solid var(--zc-rule); background: transparent; cursor: pointer;
      padding: 1px 7px; border-radius: 2px; font: inherit;
      font-family: var(--zc-mono); font-size: 10.5px; color: var(--zc-ink-2);
    }
    [data-zc] .zc-rw__chip.on { border-color: var(--zc-ink); color: var(--zc-ink); background: var(--zc-paper-2); }
    [data-zc] .zc-rw__list { flex: 1; overflow: auto; }
    [data-zc] .zc-rw__row {
      display: grid; grid-template-columns: 24px minmax(0, 1fr);
      gap: 6px; align-items: center;
      padding: 7px var(--zc-sp-3) 7px 8px;
      border-bottom: 1px solid var(--zc-film-line);
      border-left: 2px solid transparent;
    }
    [data-zc] .zc-rw__row.picked { background: color-mix(in srgb, var(--zc-oxide) 7%, var(--zc-card)); }
    [data-zc] .zc-rw__open {
      display: grid; grid-template-columns: 52px minmax(0, 1fr) 16px; gap: 8px; align-items: center;
      min-width: 0; padding: 0; border: 0; background: transparent;
      text-align: left; cursor: pointer; font: inherit; color: inherit;
    }
    [data-zc] .zc-rw__open:hover .ttl { color: var(--zc-teal); }
    [data-zc] .zc-rw__check {
      width: 17px; height: 17px; margin: 0 0 0 3px;
      accent-color: var(--zc-teal); cursor: pointer; flex: none;
    }
    [data-zc] .zc-rw__check:hover { outline: 2px solid color-mix(in srgb, var(--zc-teal) 35%, transparent); outline-offset: 2px; }
    [data-zc] .zc-rw__hint {
      padding: 5px var(--zc-sp-3);
      border-bottom: 1px solid var(--zc-hair);
      background: color-mix(in srgb, var(--zc-amber) 6%, var(--zc-card));
      color: var(--zc-ink-2); font-size: 11px;
    }
    [data-zc] .zc-rw__bulk {
      display: flex; align-items: center; gap: 4px; flex-wrap: nowrap;
      padding: 7px var(--zc-sp-3);
      border-bottom: 1px solid var(--zc-hair);
      background: color-mix(in srgb, var(--zc-oxide) 7%, var(--zc-card));
    }
    [data-zc] .zc-rw__bulk-n { margin-right: auto; font-family: var(--zc-mono); font-size: 11px; color: var(--zc-ink-2); white-space: nowrap; }
    [data-zc] .zc-rw__bulk .zc-btn { padding: 0 7px; min-height: 26px; font-size: 12px; }
    [data-zc] .zc-rw__row:hover { background: var(--zc-paper-2); }
    [data-zc] .zc-rw__row.on { background: var(--zc-paper-2); border-left-color: var(--zc-teal); }
    [data-zc] .zc-rw__row .id { font-family: var(--zc-mono); font-size: 10.5px; color: var(--zc-ink-2); }
    [data-zc] .zc-rw__row .ttl { font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--zc-ink); }
    [data-zc] .zc-rw__row .tape { grid-column: 2; display: flex; gap: 2px; margin-top: 3px; }
    [data-zc] .zc-rw__row .tape i { width: 3px; height: 6px; background: var(--zc-rule); }
    [data-zc] .zc-film__thumb img { display: block; width: -webkit-fill-available; width: stretch; height: 60px; object-fit: cover; }
    [data-zc] .zc-rw__row .tape i.ok { background: var(--zc-pine); }
    [data-zc] .zc-rw__row .tape i.relaxed { background: var(--zc-amber); }
    [data-zc] .zc-rw__row .tape i.failed { background: var(--zc-brick); }
    [data-zc] .zc-rw__mark { width: 8px; height: 8px; border: 1px solid var(--zc-rule); }
    [data-zc] .zc-rw__mark.ok { border-color: var(--zc-pine); background: var(--zc-pine); }
    [data-zc] .zc-rw__mark.failed { border-color: var(--zc-brick); background: var(--zc-brick); }
    [data-zc] .zc-rw__mark.conditional { border-color: var(--zc-amber); background: var(--zc-amber); }
    [data-zc] .zc-rw__mark.skipped { border-style: dashed; }

    [data-zc] .zc-rw__film { flex: 1; overflow: auto; padding: var(--zc-sp-3) var(--zc-sp-4) 28px; background: var(--zc-card); }
    [data-zc] .zc-rw__case-head { padding: 2px 0 10px; border-bottom: 1px solid var(--zc-hair); margin-bottom: 10px; }
    [data-zc] .zc-rw__case-head .k { font-family: var(--zc-mono); font-size: 10px; letter-spacing: .12em; color: var(--zc-ink-2); }
    [data-zc] .zc-rw__case-head h2 { margin: 4px 0 6px; font-size: 17px; font-weight: 650; letter-spacing: -0.01em; }
    [data-zc] .zc-rw__case-head .m { display: flex; gap: 12px; font-size: 11.5px; color: var(--zc-ink-2); }
    [data-zc] .zc-film { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    [data-zc] .zc-film__row {
      display: grid; grid-template-columns: 26px 132px minmax(0, 1fr) 74px;
      gap: 10px; align-items: center;
      padding: 6px; border: 1px solid var(--zc-film-line); border-radius: 2px; background: var(--zc-card);
    }
    [data-zc] .zc-film__row.failed { border-color: color-mix(in srgb, var(--zc-brick) 45%, transparent); background: color-mix(in srgb, var(--zc-brick) 4%, var(--zc-card)); }
    [data-zc] .zc-film__row.not_run { opacity: .6; }
    [data-zc] .zc-film__n { font-family: var(--zc-mono); font-size: 10.5px; color: var(--zc-ink-2); text-align: right; }
    [data-zc] .zc-film__thumb {
      height: 62px; border: 1px solid var(--zc-rule); border-radius: 1px;
      background:
        linear-gradient(180deg, color-mix(in srgb, var(--zc-ink) 4%, transparent), transparent 60%),
        repeating-linear-gradient(135deg, color-mix(in srgb, var(--zc-ink) 5%, transparent) 0 6px, transparent 6px 12px);
      display: grid; place-items: center;
      font-family: var(--zc-mono); font-size: 9px; color: var(--zc-ink-2); letter-spacing: .06em;
    }
    [data-zc] .zc-film__op { font-family: var(--zc-mono); font-size: 11.5px; color: var(--zc-ink); }
    [data-zc] .zc-film__op em { font-style: normal; color: var(--zc-teal); }
    [data-zc] .zc-film__lab { font-size: 12px; color: var(--zc-ink-2); margin-top: 2px; }
    [data-zc] .zc-film__err { margin-top: 4px; font-size: 11.5px; color: var(--zc-brick); }
    [data-zc] .zc-film__ms { text-align: right; font-family: var(--zc-mono); font-size: 10.5px; color: var(--zc-ink-2); }

    [data-zc] .zc-rw__side { background: var(--zc-card); }
    [data-zc] .zc-rw__verdict { padding: var(--zc-sp-3); border-bottom: 1px solid var(--zc-hair); }
    [data-zc] .zc-rw__verdict .v { font-size: 15px; font-weight: 650; }
    [data-zc] .zc-rw__verdict .v.failed { color: var(--zc-brick); }
    [data-zc] .zc-rw__verdict .v.passed { color: var(--zc-pine); }
    [data-zc] .zc-rw__verdict .v.conditional { color: var(--zc-amber); }
    [data-zc] .zc-rw__verdict .s { margin-top: 2px; font-size: 11px; color: var(--zc-ink-2); }
    [data-zc] .zc-rw__facts { display: grid; grid-template-columns: 58px minmax(0, 1fr); gap: 6px 10px; padding: var(--zc-sp-3); font-size: 11.5px; }
    [data-zc] .zc-rw__facts dt { color: var(--zc-ink-2); margin: 0; }
    [data-zc] .zc-rw__facts dd { margin: 0; color: var(--zc-ink); word-break: break-all; }
    [data-zc] .zc-rw__acts { margin-top: auto; padding: var(--zc-sp-3); display: grid; gap: 6px; border-top: 1px solid var(--zc-hair); }
    [data-zc] .zc-rw__empty { display: grid; place-items: center; align-self: stretch; min-height: 120px; color: var(--zc-ink-2); font-size: 12px; text-align: center; padding: var(--zc-sp-5); }


    /* ---------- 8. 项目切换浮层 / 运行编号 / 证据视频 ---------- */
    [data-zc] .zc-wb-run__projwrap { position: relative; }
    [data-zc] .zc-wb-run__proj {
      display: inline-flex; align-items: center; gap: 8px;
      min-height: 30px; padding: 3px 10px;
      border: 1px solid transparent; border-radius: 2px;
      background: transparent; cursor: pointer; font: inherit;
      color: var(--zc-ink); font-size: 13px; font-weight: 650; letter-spacing: .01em;
    }
    [data-zc] .zc-wb-run__proj:hover { background: var(--zc-paper-2); border-color: var(--zc-rule); }
    [data-zc] .zc-wb-run__proj[aria-expanded="true"] { background: var(--zc-paper-2); border-color: var(--zc-rule); }
    [data-zc] .zc-wb-run__caret { font-size: 9px; color: var(--zc-ink-2); }
    [data-zc] .zc-wb-run__menu {
      position: absolute; top: 38px; left: 0; z-index: 1200; width: 306px;
      padding: 4px; background: var(--zc-card);
      border: 1px solid var(--zc-rule); border-radius: 3px;
      box-shadow: 0 14px 30px -20px color-mix(in srgb, var(--zc-ink) 55%, transparent);
      max-height: 340px; overflow: auto;
    }
    [data-zc] .zc-wb-run__mi {
      display: flex; flex-direction: column; gap: 2px; width: -webkit-fill-available; width: stretch;
      padding: 7px 9px; border: 0; border-radius: 2px; background: transparent;
      text-align: left; cursor: pointer; font: inherit;
    }
    [data-zc] .zc-wb-run__mi:hover { background: var(--zc-paper-2); }
    [data-zc] .zc-wb-run__mi.on { background: color-mix(in srgb, var(--zc-teal) 8%, var(--zc-card)); }
    [data-zc] .zc-wb-run__mi .n { font-size: 12.5px; color: var(--zc-ink); }
    [data-zc] .zc-wb-run__mi .m { font-family: var(--zc-mono); font-size: 10.5px; color: var(--zc-ink-2); }
    [data-zc] .zc-wb-run__msep { height: 1px; margin: 4px 6px; background: var(--zc-hair); }
    [data-zc] .zc-wb-run__run { display: inline-flex; align-items: baseline; gap: 6px; font-family: var(--zc-mono); font-size: 11px; color: var(--zc-ink-2); }
    [data-zc] .zc-wb-run__run b { color: var(--zc-ink); font-weight: 500; }
    [data-zc] .zc-rw__media { padding: 10px 12px; border-top: 1px solid var(--zc-hair); }
    [data-zc] .zc-rw__media-h { font-size: 11.5px; font-weight: 650; margin-bottom: 6px; }
    [data-zc] .zc-rw__video { display: block; width: -webkit-fill-available; width: stretch; max-height: 140px; background: var(--zc-term-bg); border: 1px solid var(--zc-rule); border-radius: 2px; }
    [data-zc] .zc-rw__media-empty { padding: 10px; border: 1px dashed var(--zc-rule); border-radius: 2px; color: var(--zc-ink-2); font-size: 11.5px; text-align: center; }
    [data-zc] .zc-vid { position: relative; display: flex; flex-direction: column; gap: 6px; }
    [data-zc] .zc-vid__badge { position: absolute; top: 6px; right: 6px; padding: 1px 6px; font-family: var(--zc-mono); font-size: 10.5px; line-height: 1.6; color: var(--zc-card); background: color-mix(in srgb, var(--zc-ink) 72%, transparent); border-radius: 2px; pointer-events: none; }
    [data-zc] .zc-vid__el { display: block; width: -webkit-fill-available; width: stretch; max-height: 140px; background: var(--zc-log-bg); border: 1px solid var(--zc-rule); border-radius: 2px; }
    [data-zc] .zc-vid--tall .zc-vid__el { max-height: 320px; }
    [data-zc] .zc-vid__bar { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-family: var(--zc-mono); font-size: 11px; color: var(--zc-ink-2); }
    [data-zc] .zc-vid__dl { color: var(--zc-teal); text-decoration: none; border-bottom: 1px solid currentColor; white-space: nowrap; }

    /* ---------- 6. 窄屏 ---------- */
    @media (max-width: 1240px) {
      /* 窄一点就收缩统计，优先保住“结论栏” */
      [data-zc] .zc-wb-run__stat:nth-child(2), [data-zc] .zc-wb-run__stat:nth-child(4) { display: none; }
      [data-zc] .zc-rw { grid-template-columns: 264px minmax(0, 1fr) 244px; }
    }
    @media (max-width: 1080px) {
      [data-zc] .zc-rw { grid-template-columns: 232px minmax(0, 1fr) 220px; }
      [data-zc] .zc-wb-run__stat:nth-child(5) { display: none; }
      /* 证据行：窄屏去掉缩略图，文字占满，避免一字一行 */
      [data-zc] .zc-film__row { grid-template-columns: 22px minmax(0, 1fr) 48px; }
      [data-zc] .zc-film__thumb { display: none; }
      [data-zc] .zc-wb-run__actions { flex: 0 0 auto; }
      [data-zc] .zc-wb-run__actions .zc-btn { white-space: nowrap; }
    }
    @media (max-width: 899px) {
      [data-zc] .zc-app.zc-wb { grid-template-columns: minmax(0, 1fr); grid-template-areas: "run" "body" "task" "status"; }
      [data-zc] .zc-wb-rail { display: none; }
      [data-zc] .zc-rw { grid-template-columns: minmax(0, 1fr); }
      [data-zc] .zc-rw__pane.list { display: none; }
    }

    /* ---------- 7. 深色 ---------- */
    @media (prefers-color-scheme: dark) {
      [data-zc] .zc-wb-run { background: var(--zc-card); }
      [data-zc] .zc-film__row { background: color-mix(in srgb, var(--zc-ink) 3%, var(--zc-card)); }
      [data-zc] .zc-film__thumb { background-color: color-mix(in srgb, var(--zc-ink) 5%, transparent); }
    }
    `;

    // ---- 06-config-layout-styles.js ----
    // 06 · 配置页：把原来四张通栏大卡改成两栏紧凑布局。
    // 左栏放“要填的”（基本信息、测试账号），右栏放“要看/要核对的”（源码、连接结果），
    // 高级选项仍横跨两栏收在底部。只覆盖 .zc-config-layout 内的元素，不碰其它页面。
    var ZC_CONFIG_LAYOUT_CSS = `
    [data-zc] .zc-stack.zc-config-layout {
      display: grid;
      grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.92fr);
      grid-auto-rows: min-content;
      gap: var(--zc-sp-3) var(--zc-sp-4);
      align-items: start;
    }
    /* 顶部错误提示与高级选项横跨两栏 */
    [data-zc] .zc-config-layout > .zc-notice,
    [data-zc] .zc-config-layout > .zc-details { grid-column: 1 / -1; }

    /* ---- 卡片：收紧留白，标题做成工作台式抬头（等宽小字 + 左侧色条） ---- */
    [data-zc] .zc-config-layout .zc-card-section {
      min-width: 0;
      padding: 12px 16px 14px;
      gap: var(--zc-sp-2);
    }
    [data-zc] .zc-config-layout .zc-card-section__title {
      display: flex;
      align-items: center;
      gap: var(--zc-sp-2);
      margin: 0 0 2px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--zc-hair);
      color: var(--zc-ink-2);
      font-family: var(--zc-mono);
      font-size: var(--zc-mono-sm);
      font-weight: 600;
      letter-spacing: var(--zc-track);
      text-transform: uppercase;
    }
    [data-zc] .zc-config-layout .zc-card-section__title::before {
      content: '';
      flex: none;
      width: 3px;
      height: 11px;
      background: var(--zc-teal);
    }
    [data-zc] .zc-config-layout .zc-col { gap: var(--zc-sp-2); }

    /* ---- 字段：标签小一号，输入框不要拉满整行 ---- */
    [data-zc] .zc-config-layout .zc-field { gap: 5px; min-width: 0; }
    [data-zc] .zc-config-layout .zc-field__label-text {
      color: var(--zc-ink-2);
      font-size: 11px;
      letter-spacing: 0.04em;
    }
    [data-zc] .zc-config-layout .zc-field__hint { margin: 0; font-size: 11px; line-height: 1.5; }
    [data-zc] .zc-config-layout .zc-input { max-width: 520px; }
    [data-zc] .zc-config-layout .zc-grid-2 { gap: var(--zc-sp-2) var(--zc-sp-3); }
    /* 双列里的地址/账号本来就很长，占满各自一列，别在卡片右侧留一条空边 */
    [data-zc] .zc-config-layout .zc-grid-2 .zc-input { max-width: none; }
    [data-zc] .zc-config-layout .zc-inline-input-row .zc-input { max-width: none; }

    /* ---- 源码目录：等宽可选中，长路径内部滚动而不是把两栏撑开 ---- */
    [data-zc] .zc-config-layout .zc-readonly-box {
      padding: 7px 10px;
      max-height: 84px;
      overflow: auto;
      background: var(--zc-paper-2);
      border-color: var(--zc-hair);
      color: var(--zc-ink);
      font-size: 12px;
      line-height: 1.5;
    }

    /* ---- 连接检查：三行结果排成两列小表，失败原因单独一行 ---- */
    [data-zc] .zc-config-layout .zc-row[data-zc-id="cfg.connection.row"] {
      display: grid;
      grid-template-columns: 40px minmax(0, 1fr);
      gap: 2px var(--zc-sp-2);
      align-items: baseline;
      padding: 6px 0;
      border-bottom: 1px dashed var(--zc-hair);
    }
    [data-zc] .zc-config-layout .zc-row[data-zc-id="cfg.connection.row"]:last-child { border-bottom: 0; }
    [data-zc] .zc-config-layout .zc-row[data-zc-id="cfg.connection.row"] > .zc-field__label-text {
      color: var(--zc-ink-2);
      font-size: 11px;
    }
    [data-zc] .zc-config-layout .zc-row[data-zc-id="cfg.connection.row"] > .zc-field__error {
      grid-column: 2;
      font-size: 11px;
      line-height: 1.5;
    }

    /* ---- 高级选项：收起时是一条细抬头，展开后仍在两栏之下 ---- */
    [data-zc] .zc-config-layout .zc-details { padding: 10px 16px 12px; }
    [data-zc] .zc-config-layout .zc-details__summary {
      color: var(--zc-ink-2);
      font-family: var(--zc-mono);
      font-size: var(--zc-mono-sm);
      letter-spacing: var(--zc-track);
      text-transform: uppercase;
    }

    /* ---- 窄屏回落单列，避免两栏各剩一半宽度 ---- */
    @media (max-width: 1080px) {
      [data-zc] .zc-stack.zc-config-layout { grid-template-columns: minmax(0, 1fr); }
      [data-zc] .zc-config-layout .zc-input { max-width: none; }
    }
    `;

    // ---- 10-ui-basic.js ----
    // 基础控件：按钮、字段、输入、下拉、复选框与开关。
    // 全部用 h(...) 创建；禁用时用 title 说明原因；键盘行为尽量交给原生控件。
    function disabledTitle(disabled, disabledReason) {
      if (!disabled) return undefined;
      return disabledReason || "当前不可用。";
    }

    /** 普通按钮：Enter / Space 由原生 button 触发。 */
    function Button(props) {
      const {
        variant = "default",
        disabled = false,
        disabledReason = "",
        onClick,
        children,
        zcId,
        ariaLabel,
        ariaExpanded,
        ariaHaspopup,
        title,
        type = "button",
        className = "",
      } = props || {};
      const classes = ["zc-btn", `zc-btn--${variant}`];
      if (className) classes.push(className);
      return h(
        "button",
        {
          type,
          className: classes.join(" "),
          disabled: Boolean(disabled),
          title: disabled ? disabledTitle(disabled, disabledReason) : title,
          "aria-label": ariaLabel || undefined,
          "aria-expanded": ariaExpanded === undefined ? undefined : Boolean(ariaExpanded),
          "aria-haspopup": ariaHaspopup,
          "data-zc-id": zcId,
          onClick: disabled ? undefined : onClick,
        },
        children,
      );
    }

    /** 图标按钮：aria-label 必填，供读屏与自动化定位使用。 */
    function IconButton(props) {
      const {
        ariaLabel,
        ariaExpanded,
        ariaHaspopup,
        title,
        disabled = false,
        disabledReason = "",
        onClick,
        children,
        zcId,
        variant = "text",
      } = props || {};
      if (!ariaLabel && !title) {
        // 图标按钮没有文字，缺 aria-label 时读屏读不出用途；开发期直接告警（R3 不静默）。
        console.warn("[zhice] IconButton 缺少 aria-label，读屏无法读出按钮用途。", zcId || "");
      }
      return h(
        Button,
        {
          variant,
          className: "zc-icon-btn",
          ariaLabel: ariaLabel || title || "按钮",
          ariaExpanded,
          ariaHaspopup,
          title,
          disabled,
          disabledReason,
          onClick,
          zcId,
        },
        children,
      );
    }

    /** 字段序号：给没有显式 id 的输入控件生成稳定 id，配合 label 的 htmlFor。 */
    var zcFieldSeq = 0;

    function fieldControlId(htmlFor, idRef) {
      if (htmlFor) return htmlFor;
      if (!idRef.current) {
        zcFieldSeq += 1;
        idRef.current = `zc-field-${zcFieldSeq}`;
      }
      return idRef.current;
    }

    /** 字段容器：标签、必填标记、错误或提示；label 与输入控件通过 id / htmlFor 关联。 */
    function Field(props) {
      const {
        label,
        error,
        hint,
        required = false,
        children,
        zcId,
        htmlFor,
        className = "",
      } = props || {};
      const idRef = useRef("");
      const controlId = label ? fieldControlId(htmlFor, idRef) : "";
      const ownsId = Boolean(controlId) && isValidElement(children)
        && (children.type === TextInput || children.type === Select
          || children.type === Checkbox || children.type === Switch)
        && !(children.props && children.props.id);
      const content = ownsId ? cloneElement(children, { id: controlId }) : children;
      const labelProps = { className: "zc-field__label" };
      if (controlId && (ownsId || htmlFor)) labelProps.htmlFor = controlId;
      const classes = ["zc-field"];
      if (className) classes.push(className);
      const control = label
        ? h(
          "label",
          labelProps,
          h(
            "span",
            { className: "zc-field__label-text" },
            label,
            required ? h("span", { className: "zc-field__required", "aria-hidden": "true" }, " *") : null,
          ),
          content,
        )
        : content;
      return h(
        "div",
        { className: classes.join(" "), "data-zc-id": zcId },
        control,
        error
          ? h("p", { className: "zc-field__error", role: "alert" }, String(error))
          : hint
            ? h("p", { className: "zc-field__hint" }, String(hint))
            : null,
      );
    }

    /** 单行文本输入（受控）。 */
    function TextInput(props) {
      const {
        value,
        onChange,
        placeholder,
        disabled = false,
        disabledReason = "",
        zcId,
        type = "text",
        name,
        id,
        autoFocus = false,
        readOnly = false,
        required = false,
        maxLength,
        inputMode,
        onKeyDown,
        onBlur,
        ariaLabel,
        title,
      } = props || {};
      return h("input", {
        className: "zc-input",
        type,
        name,
        id,
        value: value === undefined || value === null ? "" : value,
        placeholder,
        disabled: Boolean(disabled),
        readOnly: Boolean(readOnly),
        required: Boolean(required),
        maxLength,
        inputMode,
        autoFocus,
        title: disabled ? disabledTitle(disabled, disabledReason) : title,
        "aria-label": ariaLabel || undefined,
        "data-zc-id": zcId,
        onChange: disabled ? undefined : onChange,
        onKeyDown,
        onBlur,
      });
    }

    /** 下拉选择（受控），options 支持字符串或 { value, label, disabled }。 */
    function Select(props) {
      const {
        options = [],
        value,
        onChange,
        disabled = false,
        disabledReason = "",
        zcId,
        placeholder,
        name,
        id,
        ariaLabel,
      } = props || {};
      const items = options.map(option => (typeof option === "string" ? { value: option, label: option } : option));
      return h(
        "select",
        {
          className: "zc-select",
          value: value === undefined || value === null ? "" : value,
          disabled: Boolean(disabled),
          title: disabledTitle(disabled, disabledReason),
          "aria-label": ariaLabel || undefined,
          "data-zc-id": zcId,
          name,
          id,
          onChange: disabled ? undefined : onChange,
        },
        placeholder ? h("option", { value: "" }, placeholder) : null,
        items.map((option, index) => h(
          "option",
          {
            key: `${option.value}-${index}`,
            value: option.value,
            disabled: Boolean(option.disabled),
          },
          option.label === undefined ? String(option.value) : option.label,
        )),
      );
    }

    /** 复选框（受控），选中状态通过 event.target.checked 交给调用方。 */
    function Checkbox(props) {
      const {
        checked = false,
        onChange,
        disabled = false,
        disabledReason = "",
        children,
        zcId,
        id,
        ariaLabel,
        title,
      } = props || {};
      return h(
        "label",
        {
          className: "zc-check",
          title: disabled ? disabledTitle(disabled, disabledReason) : title,
        },
        h("input", {
          type: "checkbox",
          className: "zc-check__input",
          id,
          checked: Boolean(checked),
          disabled: Boolean(disabled),
          "aria-label": ariaLabel || undefined,
          "data-zc-id": zcId,
          onChange: disabled ? undefined : onChange,
        }),
        children === undefined || children === null
          ? null
          : h("span", { className: "zc-check__label" }, children),
      );
    }

    /** 开关（受控）：原生 button 保证 Space / Enter 都能切换。 */
    function Switch(props) {
      const {
        checked = false,
        onChange,
        disabled = false,
        disabledReason = "",
        children,
        label,
        zcId,
        id,
        ariaLabel,
      } = props || {};
      const text = children === undefined || children === null ? label : children;
      const toggle = () => {
        if (disabled) return;
        if (typeof onChange === "function") onChange(!checked);
      };
      return h(
        "button",
        {
          type: "button",
          role: "switch",
          className: "zc-switch",
          id,
          "aria-checked": Boolean(checked),
          "aria-label": ariaLabel || (typeof text === "string" ? text : undefined),
          disabled: Boolean(disabled),
          title: disabledTitle(disabled, disabledReason),
          "data-zc-id": zcId,
          onClick: toggle,
        },
        h(
          "span",
          { className: "zc-switch__track", "aria-hidden": "true" },
          h("span", { className: "zc-switch__thumb" }),
        ),
        text ? h("span", { className: "zc-switch__label" }, text) : null,
      );
    }

    // ---- 11-ui-status.js ----
    // 状态展示：芯片、阶段徽章、进度、空状态、错误框、提示条与 Toast。
    // 状态一律同时显示中文文字，不只靠颜色区分。
    var zcToastItems = [];
    var zcToastListeners = [];
    var zcToastSeq = 0;
    var zcToastTimers = {};

    function notifyToasts() {
      const snapshot = zcToastItems.slice();
      for (let index = 0; index < zcToastListeners.length; index += 1) {
        zcToastListeners[index](snapshot);
      }
    }

    function dismissToast(id) {
      const timer = zcToastTimers[id];
      if (timer) {
        clearTimeout(timer);
        delete zcToastTimers[id];
      }
      const next = zcToastItems.filter(item => item.id !== id);
      if (next.length === zcToastItems.length) return;
      zcToastItems = next;
      notifyToasts();
    }

    /** 文件级 Toast 入口：T27/T28 在 action 成功或失败后直接调用。 */
    function showToast(message, options = {}) {
      const text = typeof message === "string" ? message : apiErrorMessage(message);
      const tone = ["info", "ok", "warn", "err"].indexOf(options.tone) >= 0 ? options.tone : "info";
      const requested = Number(options.timeoutMs);
      const timeoutMs = Number.isFinite(requested) && requested > 0
        ? Math.min(Math.max(requested, 3000), 5000)
        : 4000;
      zcToastSeq += 1;
      const item = { id: `zc-toast-${zcToastSeq}`, message: text, tone };
      zcToastItems = zcToastItems.concat(item);
      zcToastTimers[item.id] = setTimeout(() => dismissToast(item.id), timeoutMs);
      notifyToasts();
      return item.id;
    }

    function StatusChip(props) {
      const { status, zcId, title } = props || {};
      const key = Object.prototype.hasOwnProperty.call(STATUS_LABELS, status) ? status : "not_run";
      return h(
        "span",
        {
          className: `zc-chip zc-chip--${key}`,
          title: title || STATUS_LABELS[key],
          "aria-label": `状态：${STATUS_LABELS[key]}`,
          "data-zc-id": zcId,
        },
        key === "running" ? h("span", { className: "zc-chip__dot", "aria-hidden": "true" }) : null,
        h("span", { className: "zc-chip__text" }, STATUS_LABELS[key]),
      );
    }

    function StageBadge(props) {
      const { status, zcId, title } = props || {};
      const key = Object.prototype.hasOwnProperty.call(STAGE_LABELS, status) ? status : "todo";
      return h(
        "span",
        {
          className: `zc-stage zc-stage--${key}`,
          title: title || STAGE_LABELS[key],
          "aria-label": `阶段：${STAGE_LABELS[key]}`,
          "data-zc-id": zcId,
        },
        STAGE_LABELS[key],
      );
    }

    function ProgressBar(props) {
      const { done = 0, total = 0, label, zcId } = props || {};
      const doneNumber = Number(done);
      const totalNumber = Number(total);
      const safeTotal = Number.isFinite(totalNumber) && totalNumber > 0 ? totalNumber : 0;
      const safeDone = Number.isFinite(doneNumber) && doneNumber > 0
        ? Math.min(doneNumber, safeTotal || doneNumber)
        : 0;
      const percent = safeTotal > 0 ? Math.min(100, Math.round((safeDone / safeTotal) * 100)) : 0;
      const showHead = Boolean(label) || safeTotal > 0;
      return h(
        "div",
        { className: "zc-progress", "data-zc-id": zcId },
        showHead
          ? h(
            "div",
            { className: "zc-progress__head" },
            h("span", { className: "zc-progress__label" }, label || "进度"),
            h(
              "span",
              { className: "zc-progress__count" },
              `${formatNumber(safeDone)} / ${formatNumber(safeTotal)}`,
            ),
          )
          : null,
        h(
          "div",
          {
            className: "zc-progress__track",
            role: "progressbar",
            "aria-valuemin": 0,
            "aria-valuemax": safeTotal || 100,
            "aria-valuenow": safeDone,
            "aria-valuetext": `${safeDone} / ${safeTotal}`,
          },
          h("div", { className: "zc-progress__bar", style: { width: `${percent}%` } }),
        ),
      );
    }

    function Empty(props) {
      const { title = "暂无数据", description, action, zcId, art = true } = props || {};
      return h(
        "div",
        { className: "zc-empty", role: "status", "data-zc-id": zcId },
        art ? h("div", { className: "zc-empty__art", "aria-hidden": "true" }) : null,
        h("div", { className: "zc-empty__title" }, title),
        description ? h("p", { className: "zc-empty__desc" }, description) : null,
        action ? h("div", { className: "zc-empty__action" }, action) : null,
      );
    }

    function ErrorBox(props) {
      const { error, onRetry, zcId, retryText = "重试" } = props || {};
      return h(
        "div",
        { className: "zc-errorbox", role: "alert", "data-zc-id": zcId },
        h("div", { className: "zc-errorbox__title" }, "操作没有成功"),
        h("p", { className: "zc-errorbox__message" }, apiErrorMessage(error)),
        typeof onRetry === "function"
          ? h(
            "div",
            { className: "zc-row" },
            h(
              Button,
              {
                variant: "default",
                onClick: onRetry,
                zcId: zcId ? `${zcId}.retry` : "error.retry",
              },
              retryText,
            ),
          )
          : null,
      );
    }

    function Notice(props) {
      const { tone = "info", title, children, action, zcId } = props || {};
      const safeTone = ["info", "ok", "warn", "err"].indexOf(tone) >= 0 ? tone : "info";
      return h(
        "div",
        {
          className: `zc-notice zc-notice--${safeTone}`,
          role: safeTone === "err" ? "alert" : "status",
          "data-zc-id": zcId,
        },
        h(
          "div",
          { className: "zc-notice__content" },
          title ? h("div", { className: "zc-notice__title" }, title) : null,
          children ? h("div", { className: "zc-notice__body" }, children) : null,
        ),
        action ? h("div", { className: "zc-notice__action" }, action) : null,
      );
    }

    function ToastViewport() {
      const [items, setItems] = useState(zcToastItems);
      useEffect(() => {
        const listener = next => setItems(next);
        zcToastListeners.push(listener);
        setItems(zcToastItems.slice());
        return () => {
          zcToastListeners = zcToastListeners.filter(item => item !== listener);
        };
      }, []);
      if (items.length === 0) return null;
      return h(
        "div",
        { className: "zc-toast-viewport" },
        items.map(item => h(
          "div",
          {
            key: item.id,
            className: `zc-toast zc-toast--${item.tone}`,
            role: "status",
          },
          h("span", { className: "zc-toast__text" }, item.message),
          h(
            Button,
            {
              variant: "text",
              zcId: `toast.close.${item.id}`,
              ariaLabel: "关闭提示",
              onClick: () => dismissToast(item.id),
            },
            "关闭",
          ),
        )),
      );
    }

    // ---- 12-ui-overlay.js ----
    // 弹层组件：对话框、确认框、抽屉与菜单。
    // 焦点规则：打开时移入，Tab 在弹层内循环，Esc 关闭，关闭后回到打开前的元素。
    var ZC_FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), '
      + 'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    function zcFocusable(panel) {
      if (!panel || typeof panel.querySelectorAll !== "function") return [];
      return Array.prototype.slice.call(panel.querySelectorAll(ZC_FOCUSABLE))
        .filter(element => !element.hasAttribute("hidden") && element.getAttribute("aria-hidden") !== "true");
    }

    function zcFocusElement(element) {
      if (!element || typeof element.focus !== "function") return;
      try {
        element.focus({ preventScroll: true });
      } catch (error) {
        element.focus();
      }
    }

    /**
     * 弹层焦点管理：
     * 记录打开前的焦点；打开后聚焦第一个可聚焦元素；Tab / Shift+Tab 循环；
     * Esc 调用 onClose；关闭时把焦点还给原来的元素。
     */
    function useOverlayFocus(open, panelRef, onClose) {
      const previousRef = useRef(null);
      const onCloseRef = useRef(onClose);
      onCloseRef.current = onClose;

      useEffect(() => {
        if (!open || typeof document === "undefined") return undefined;
        previousRef.current = document.activeElement;
        const panel = panelRef.current;
        const timer = setTimeout(() => {
          const items = zcFocusable(panel);
          zcFocusElement(items.length > 0 ? items[0] : panel);
        }, 0);

        const onKeyDown = event => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (typeof onCloseRef.current === "function") onCloseRef.current();
            return;
          }
          if (event.key !== "Tab") return;
          const items = zcFocusable(panel);
          if (items.length === 0) {
            event.preventDefault();
            zcFocusElement(panel);
            return;
          }
          const first = items[0];
          const last = items[items.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            zcFocusElement(last);
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            zcFocusElement(first);
          } else if (!panel || !panel.contains(document.activeElement)) {
            event.preventDefault();
            zcFocusElement(first);
          }
        };

        document.addEventListener("keydown", onKeyDown, true);
        return () => {
          clearTimeout(timer);
          document.removeEventListener("keydown", onKeyDown, true);
          const previous = previousRef.current;
          if (previous && previous.isConnected !== false) zcFocusElement(previous);
          previousRef.current = null;
        };
      }, [open, panelRef]);
    }

    var zcDialogSeq = 0;

    function Dialog(props) {
      const {
        open = false,
        title,
        onClose,
        children,
        footer,
        width,
        closeOnBackdrop = true,
        zcId,
        className = "",
        placement = "dialog",
      } = props || {};
      const panelRef = useRef(null);
      const [titleId] = useState(() => {
        zcDialogSeq += 1;
        return `zc-dialog-title-${zcDialogSeq}`;
      });
      useOverlayFocus(open, panelRef, onClose);
      if (!open) return null;

      const widthValue = width === undefined || width === null || width === ""
        ? undefined
        : (typeof width === "number" ? `${width}px` : String(width));
      const classes = ["zc-overlay__panel", "zc-dialog"];
      if (placement === "drawer") classes.push("zc-drawer");
      if (className) classes.push(className);

      return h(
        "div",
        {
          className: "zc-overlay",
          onMouseDown: event => {
            if (!closeOnBackdrop) return;
            if (event.target !== event.currentTarget) return;
            if (typeof onClose === "function") onClose();
          },
        },
        h(
          "div",
          {
            ref: panelRef,
            className: classes.join(" "),
            style: widthValue ? { width: widthValue } : undefined,
            role: "dialog",
            "aria-modal": "true",
            "aria-labelledby": titleId,
            tabIndex: -1,
            "data-zc-id": zcId,
          },
          h(
            "div",
            { className: "zc-dialog__head" },
            h("h2", { className: "zc-dialog__title", id: titleId }, title || "对话框"),
            h(
              IconButton,
              {
                ariaLabel: "关闭对话框",
                zcId: zcId ? `${zcId}.close` : "dialog.close",
                onClick: onClose,
              },
              "×",
            ),
          ),
          h("div", { className: "zc-dialog__body" }, children),
          footer ? h("div", { className: "zc-dialog__foot" }, footer) : null,
        ),
      );
    }

    function ConfirmDialog(props) {
      const {
        open = false,
        title = "请确认",
        description,
        children,
        confirmText = "确认",
        cancelText = "取消",
        onConfirm,
        onCancel,
        danger = false,
        busy = false,
        zcId,
      } = props || {};
      const close = () => {
        if (busy) return;
        if (typeof onCancel === "function") onCancel();
      };
      const confirm = () => {
        if (busy) return;
        if (typeof onConfirm === "function") onConfirm();
      };
      const footer = h(
        Fragment,
        null,
        h(
          Button,
          {
            zcId: zcId ? `${zcId}.cancel` : "confirm.cancel",
            onClick: close,
            disabled: busy,
            disabledReason: "正在处理，请稍候。",
          },
          cancelText,
        ),
        h(
          Button,
          {
            zcId: zcId ? `${zcId}.confirm` : "confirm.ok",
            variant: danger ? "danger" : "primary",
            onClick: confirm,
            disabled: busy,
            disabledReason: "正在处理，请稍候。",
          },
          confirmText,
        ),
      );
      return h(
        Dialog,
        { open, title, onClose: close, footer, zcId, width: 480 },
        description ? h("p", { className: "zc-muted" }, description) : null,
        children,
      );
    }

    /** 抽屉复用 Dialog 的焦点与 Esc 逻辑，只改变面板位置和宽度。 */
    function Drawer(props) {
      const {
        open = false,
        title,
        onClose,
        children,
        width = 420,
        footer,
        zcId,
        closeOnBackdrop = true,
      } = props || {};
      return h(Dialog, {
        open,
        title,
        onClose,
        children,
        footer,
        width,
        zcId,
        placement: "drawer",
        closeOnBackdrop,
      });
    }

    function Menu(props) {
      const { open = false, items = [], onClose, zcId, label = "操作菜单", style } = props || {};
      const panelRef = useRef(null);
      const itemRefs = useRef([]);
      const itemsRef = useRef(items);
      const activeRef = useRef(-1);
      const onCloseRef = useRef(onClose);
      itemsRef.current = items;
      onCloseRef.current = onClose;
      const [activeIndex, setActiveIndex] = useState(-1);

      useEffect(() => {
        if (!open || typeof document === "undefined") return undefined;
        const previous = document.activeElement;
        const firstIndex = (itemsRef.current || []).findIndex(item => !item.disabled);
        activeRef.current = firstIndex;
        setActiveIndex(firstIndex);
        const timer = setTimeout(() => {
          const target = itemRefs.current[firstIndex] || panelRef.current;
          zcFocusElement(target);
        }, 0);

        const move = step => {
          const list = itemsRef.current || [];
          if (list.length === 0) return;
          let next = activeRef.current;
          for (let count = 0; count < list.length; count += 1) {
            next = (next + step + list.length) % list.length;
            if (!list[next].disabled) break;
          }
          activeRef.current = next;
          setActiveIndex(next);
          zcFocusElement(itemRefs.current[next]);
        };

        const onKeyDown = event => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (typeof onCloseRef.current === "function") onCloseRef.current();
            return;
          }
          if (event.key === "ArrowDown") {
            event.preventDefault();
            move(1);
            return;
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            move(-1);
            return;
          }
          if (event.key === "Enter" || event.key === " ") {
            const item = (itemsRef.current || [])[activeRef.current];
            if (!item || item.disabled) return;
            event.preventDefault();
            if (typeof item.onSelect === "function") item.onSelect(item);
            if (typeof onCloseRef.current === "function") onCloseRef.current();
          }
        };

        const onDocumentMouseDown = event => {
          if (panelRef.current && !panelRef.current.contains(event.target)) {
            if (typeof onCloseRef.current === "function") onCloseRef.current();
          }
        };

        document.addEventListener("keydown", onKeyDown, true);
        document.addEventListener("mousedown", onDocumentMouseDown, true);
        return () => {
          clearTimeout(timer);
          document.removeEventListener("keydown", onKeyDown, true);
          document.removeEventListener("mousedown", onDocumentMouseDown, true);
          if (previous && previous.isConnected !== false) zcFocusElement(previous);
        };
      }, [open]);

      if (!open) return null;
      return h(
        "div",
        {
          ref: panelRef,
          className: "zc-menu",
          role: "menu",
          "aria-label": label,
          "data-zc-id": zcId,
          style,
          tabIndex: -1,
        },
        items.map((item, index) => h(
          "button",
          {
            key: item.id === undefined ? `menu-item-${index}` : String(item.id),
            ref: element => {
              itemRefs.current[index] = element;
            },
            type: "button",
            role: "menuitem",
            tabIndex: -1,
            className: `zc-menu__item${index === activeIndex ? " zc-is-active" : ""}`
              + `${item.danger ? " zc-menu__item--danger" : ""}`,
            disabled: Boolean(item.disabled),
            title: item.disabled ? (item.disabledReason || "当前不可用。") : item.title,
            "data-zc-id": item.zcId || (zcId ? `${zcId}.item.${index}` : `menu.item.${index}`),
            onClick: () => {
              if (item.disabled) return;
              if (typeof item.onSelect === "function") item.onSelect(item);
              if (typeof onClose === "function") onClose();
            },
          },
          item.label,
        )),
      );
    }

    // ---- 13-ui-table.js ----
    // 数据表格：排序、勾选、空状态、加载骨架与键盘可达的行点击。
    function zcRowIdOf(rowKey, row, index) {
      if (typeof rowKey === "function") {
        const value = rowKey(row, index);
        return value === undefined || value === null || value === "" ? `row-${index}` : String(value);
      }
      if (typeof rowKey === "string" && row && row[rowKey] !== undefined && row[rowKey] !== null) {
        return String(row[rowKey]);
      }
      return `row-${index}`;
    }

    function zcCellValue(column, row, index) {
      if (typeof column.render === "function") return column.render(row, index);
      if (typeof column.key === "string" && row && Object.prototype.hasOwnProperty.call(row, column.key)) {
        return row[column.key];
      }
      return "";
    }

    function DataTable(props) {
      const {
        columns = [],
        rows = [],
        rowKey = "id",
        selectable = false,
        selectedIds = [],
        onSelectChange,
        onRowClick,
        empty,
        loading = false,
        loadingRows = 5,
        sortKey,
        sortDirection = "asc",
        onSortChange,
        zcId = "table",
        className = "",
      } = props || {};

      const selectedSet = useMemo(() => {
        let source = [];
        if (Array.isArray(selectedIds)) source = selectedIds;
        else if (selectedIds && typeof selectedIds[Symbol.iterator] === "function") source = Array.from(selectedIds);
        return new Set(source.map(String));
      }, [selectedIds]);

      const allIds = rows.map((row, index) => zcRowIdOf(rowKey, row, index));
      const someSelected = allIds.some(id => selectedSet.has(id));
      const allSelected = allIds.length > 0 && allIds.every(id => selectedSet.has(id));
      const columnCount = columns.length + (selectable ? 1 : 0);

      const emitSelection = nextSet => {
        if (typeof onSelectChange !== "function") return;
        onSelectChange(allIds.filter(id => nextSet.has(id)));
      };

      const toggleAll = () => {
        const next = new Set(selectedSet);
        if (allSelected) allIds.forEach(id => next.delete(id));
        else allIds.forEach(id => next.add(id));
        emitSelection(next);
      };

      const toggleRow = id => {
        const next = new Set(selectedSet);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        emitSelection(next);
      };

      const handleSort = column => {
        if (!column.sortable || typeof onSortChange !== "function") return;
        const key = column.sortKey || column.key;
        const nextDirection = sortKey === key && sortDirection === "asc" ? "desc" : "asc";
        onSortChange(key, nextDirection);
      };

      const headCells = [];
      if (selectable) {
        headCells.push(h(
          "th",
          {
            key: "select",
            scope: "col",
            className: "zc-table__cell zc-table__cell--check",
          },
          h("input", {
            type: "checkbox",
            checked: allSelected,
            ref: element => {
              if (element) element.indeterminate = !allSelected && someSelected;
            },
            "aria-label": "全选当前列表",
            "data-zc-id": `${zcId}.selectAll`,
            onChange: toggleAll,
          }),
        ));
      }
      columns.forEach((column, index) => {
        const key = column.key === undefined ? `column-${index}` : column.key;
        const sorted = sortKey !== undefined && sortKey === (column.sortKey || column.key);
        const ariaSort = sorted
          ? (sortDirection === "desc" ? "descending" : "ascending")
          : "none";
        const headerContent = column.sortable
          ? h(
            "button",
            {
              type: "button",
              className: "zc-table__sort",
              "data-zc-id": `${zcId}.sort.${key}`,
              onClick: () => handleSort(column),
              title: `按${typeof column.title === "string" ? column.title : key}排序`,
            },
            column.title === undefined ? key : column.title,
            h(
              "span",
              { className: "zc-table__sort-mark", "aria-hidden": "true" },
              sorted ? (sortDirection === "desc" ? "降序" : "升序") : "",
            ),
          )
          : (column.title === undefined ? key : column.title);
        headCells.push(h(
          "th",
          {
            key,
            scope: "col",
            "aria-sort": column.sortable ? ariaSort : undefined,
            className: column.align === "right"
              ? "zc-table__cell zc-table__cell--num"
              : "zc-table__cell",
          },
          headerContent,
        ));
      });

      const renderCell = (column, row, index) => {
        const cellClass = ["zc-table__cell"];
        if (column.align === "right") cellClass.push("zc-table__cell--num");
        if (column.className) cellClass.push(column.className);
        return h(
          "td",
          { key: column.key === undefined ? `cell-${index}` : column.key, className: cellClass.join(" ") },
          zcCellValue(column, row, index),
        );
      };

      let bodyRows;
      if (loading) {
        const count = Math.max(1, Number(loadingRows) || 5);
        const statusRow = h(
          "tr",
          { key: "loading-status" },
          h("td", {
            colSpan: Math.max(1, columnCount), role: "status",
            className: "zc-table__empty-cell zc-muted",
          }, "正在载入列表…"),
        );
        bodyRows = [statusRow].concat(Array.from({ length: count }).map((unused, rowIndex) => h(
          "tr",
          { key: `skeleton-${rowIndex}`, className: "zc-table__skeleton-row" },
          selectable
            ? h("td", { className: "zc-table__cell zc-table__cell--check" }, h("span", { className: "zc-skeleton zc-skeleton--check" }))
            : null,
          columns.map((column, columnIndex) => h(
            "td",
            { key: column.key === undefined ? `skeleton-cell-${columnIndex}` : column.key, className: "zc-table__cell" },
            h("span", { className: "zc-skeleton" }),
          )),
        )));
      } else if (rows.length === 0) {
        bodyRows = h(
          "tr",
          null,
          h(
            "td",
            { colSpan: Math.max(1, columnCount), role: "status", className: "zc-table__empty-cell" },
            empty || h(Empty, { art: false, title: "暂无数据", description: "满足条件的数据会显示在这里。" }),
          ),
        );
      } else {
        bodyRows = rows.map((row, index) => {
          const id = zcRowIdOf(rowKey, row, index);
          const selected = selectedSet.has(id);
          const clickable = typeof onRowClick === "function";
          const rowClasses = ["zc-table__row"];
          if (selected) rowClasses.push("zc-is-selected");
          if (clickable) rowClasses.push("zc-is-clickable");
          return h(
            "tr",
            {
              key: id,
              className: rowClasses.join(" "),
              tabIndex: clickable ? 0 : undefined,
              "aria-selected": selectable ? selected : undefined,
              "data-zc-id": `${zcId}.row.${id}`,
              onClick: clickable ? () => onRowClick(row, index) : undefined,
              onKeyDown: clickable
                ? event => {
                  if (event.key === "Enter" && event.target === event.currentTarget) {
                    event.preventDefault();
                    onRowClick(row, index);
                  }
                }
                : undefined,
            },
            selectable
              ? h(
                "td",
                {
                  className: "zc-table__cell zc-table__cell--check",
                  onClick: event => event.stopPropagation(),
                },
                h("input", {
                  type: "checkbox",
                  checked: selected,
                  "aria-label": `选择第 ${index + 1} 行`,
                  "data-zc-id": `${zcId}.select.${id}`,
                  onChange: () => toggleRow(id),
                  onClick: event => event.stopPropagation(),
                }),
              )
              : null,
            columns.map((column, columnIndex) => renderCell(column, row, columnIndex)),
          );
        });
      }

      const classes = ["zc-table-wrap"];
      if (className) classes.push(className);
      return h(
        "div",
        { className: classes.join(" "), "data-zc-id": zcId },
        h(
          "table",
          {
            className: "zc-table",
            "aria-label": "数据列表",
            "aria-busy": loading ? "true" : undefined,
          },
          h(
            "colgroup",
            null,
            selectable ? h("col", { key: "select", style: { width: "44px" } }) : null,
            columns.map((column, index) => h("col", {
              key: column.key === undefined ? `col-${index}` : column.key,
              style: column.width === undefined
                ? undefined
                : { width: typeof column.width === "number" ? `${column.width}px` : column.width },
            })),
          ),
          h("thead", null, h("tr", null, headCells)),
          h("tbody", null, bodyRows),
        ),
      );
    }

    // ---- 14-insight.js ----
    // 14 · 只读洞察组件：统计卡、登录态徽章、用例依据、跳过原因。
    // 全部为纯展示，不发起请求、不改动数据；后端字段缺失时给出“未知 / 未标注”，绝不猜。
    function insightTextOf(value) { return typeof value === "string" ? value : ""; }

    /** 统计卡：大号数字 + 小标签 + 一句说明；tone 只决定左侧色条。 */
    function StatCard(props) {
      const { label, value, detail, tone = "", zcId } = props || {};
      const cls = ["zc-stat"];
      if (tone) cls.push("zc-stat--" + tone);
      return h("div", { className: cls.join(" "), "data-zc-id": zcId },
        h("div", { className: "zc-stat__k" }, label),
        h("div", { className: "zc-stat__v" }, value),
        detail ? h("div", { className: "zc-stat__d" }, detail) : null);
    }

    function StatStrip(props) {
      const { items, zcId } = props || {};
      const list = Array.isArray(items) ? items.filter(Boolean) : [];
      if (list.length === 0) return null;
      return h("div", { className: "zc-statstrip", "data-zc-id": zcId },
        list.map(item => h(StatCard, { key: item.key, ...item })));
    }

    /** 评审汇总 → 统计卡。跳过项附带拆分说明，避免“63 条跳过”无法解释。 */
    function reviewStatItems(summary, run, zcIdPrefix) {
      if (!summary) return [];
      const prefix = zcIdPrefix || "stats";
      const skip = skipReasonSummary(run);
      const skipDetail = skip.total > 0
        ? `未选中 ${formatNumber(skip.unselected)} · 无步骤 ${formatNumber(skip.noSteps)} · 已排除 ${formatNumber(skip.excluded)} · 未细分 ${formatNumber(skip.legacy + skip.unknown)}`
        : "没有跳过的用例";
      return [
        { key: "passed", label: "通过", value: formatNumber(summary.passed), tone: "ok", zcId: prefix + ".passed" },
        { key: "conditional", label: "有条件通过", value: formatNumber(summary.conditional), tone: "warn", zcId: prefix + ".conditional" },
        { key: "failed", label: "失败", value: formatNumber(summary.failed), tone: "err", zcId: prefix + ".failed" },
        { key: "notRun", label: "未执行", value: formatNumber(summary.not_run), tone: "", detail: "结果不能作为依据", zcId: prefix + ".notRun" },
        { key: "skipped", label: "跳过", value: formatNumber(summary.skipped), tone: "", detail: skipDetail, zcId: prefix + ".skipped" },
        {
          key: "rate", label: "通过率", tone: "accent", zcId: prefix + ".rate",
          value: typeof formatPassRate === "function" ? formatPassRate(summary.passRate) : "—",
          detail: `${formatNumber(summary.passed)}/${formatNumber(summary.executed)} 已执行`,
        },
      ];
    }

    /**
     * 本次登录状态：优先读 run.auth，其次 run.login；都没有就返回 unknown。
     * 后端 run.json 目前没有该字段，所以这里是消费位——缺字段时界面显示“未知”，不报错。
     */
    function authStateOf(run) {
      if (!run || typeof run !== "object") {
        return { key: "unknown", label: "未知", detail: "本次没有运行记录，无法判断登录状态。" };
      }
      const raw = run.auth && typeof run.auth === "object" ? run.auth : (run.login && typeof run.login === "object" ? run.login : null);
      if (!raw) {
        return { key: "unknown", label: "未知", detail: "运行记录里还没有登录状态字段（等后端补充 run.auth 后自动显示）。" };
      }
      const state = insightTextOf(raw.state).toLowerCase();
      const ok = raw.ok === true || state === "ok" || state === "success";
      const failed = raw.ok === false || state === "failed" || state === "error";
      const unused = raw.used === false || state === "unused" || state === "skipped";
      const path = insightTextOf(raw.path) || insightTextOf(raw.loginPath);
      const tail = path ? `登录地址 ${path}` : "";
      if (ok) return { key: "ok", label: "已登录", detail: tail || "本次会话已建立登录态。" };
      if (failed) return { key: "fail", label: "失败", detail: insightTextOf(raw.detail) || tail || "执行器没有记录失败原因。" };
      if (unused) return { key: "mute", label: "未使用", detail: tail || "本次运行没有用到登录会话。" };
      return { key: "unknown", label: "未知", detail: insightTextOf(raw.detail) || "字段存在但取值无法识别。" };
    }

    function AuthBadge(props) {
      const { run, zcId } = props || {};
      const state = authStateOf(run);
      const hintKey = { ok: "ok", fail: "err" }[state.key] || "mute";
      return h("span", {
        className: "zc-authslot",
        "data-zc-id": zcId || "review.auth",
        title: state.detail,
      },
      h("span", { className: "zc-mark zc-mark--" + hintKey }, "登录态 · ", state.label));
    }

    /** 用例依据：ac / dom / heuristic / none；字段缺失一律 none，不假装合规。 */
    function basisOf(caseItem) {
      const raw = insightTextOf(caseItem && caseItem.basis).toLowerCase();
      const acId = insightTextOf(caseItem && caseItem.sourceAc);
      if (raw === "ac" || acId) return { key: "ac", label: acId ? acId : "AC 依据", title: "预期来自验收标准（AC）" };
      if (raw === "dom" || raw === "scan") return { key: "dom", label: "页面扫描", title: "预期来自页面元素，不是需求文档" };
      if (raw === "heuristic" || raw === "manual") return { key: "heuristic", label: "人工/经验", title: "人工补充或经验推断" };
      return { key: "none", label: "未标注", title: "用例没有记录依据（后端还未写入 basis 字段）" };
    }

    function BasisBadge(props) {
      const { caseItem, zcId, withSource } = props || {};
      const basis = basisOf(caseItem && caseItem.caseItem ? caseItem.caseItem : caseItem);
      const item = caseItem && caseItem.caseItem ? caseItem.caseItem : caseItem;
      const acId = insightTextOf(item && item.sourceAc);
      return h("span", { className: "zc-mark zc-mark--" + basis.key, title: basis.title, "data-zc-id": zcId || "case.basis" },
        basis.label,
        withSource && basis.key === "ac" && acId ? h("span", { className: "zc-mark__hint" }, "· 已引用") : null);
    }

    /**
     * 证据带：把这条用例每一步的真实结果压成一列竖条（通过/放宽/失败/未执行）。
     * 这是本界面唯一的数据可视化，信息来自 run.json 的 steps，不是装饰。
     */
    function StepStrip(props) {
      const { result, zcId, limit = 16 } = props || {};
      const steps = result && Array.isArray(result.steps) ? result.steps : [];
      if (steps.length === 0) return h("span", { className: "zc-muted" }, "—");
      const shown = steps.slice(0, limit);
      const title = steps.map((step, index) => {
        const status = insightTextOf(step && step.status) || "not_run";
        return (index + 1) + ". " + (insightTextOf(step && step.label) || insightTextOf(step && step.op) || "—") + " · " + status;
      }).join("\n");
      return h("span", { className: "zc-strip", title, "data-zc-id": zcId || "review.steps.strip" },
        shown.map((step, index) => h("i", {
          key: "bar-" + index,
          className: "zc-strip__bar zc-strip__bar--" + (insightTextOf(step && step.status) || "not_run"),
        })),
        steps.length > shown.length ? h("span", { className: "zc-strip__more" }, "+" + (steps.length - shown.length)) : null);
    }

    /**
     * 任务失败原因：优先 error，其次最后一行日志。
     * 有些失败（例如模型不可用）只写 logTail、error 为空，界面不能因此静默。
     */
    function taskFailureReason(task) {
      if (!task || typeof task !== "object") return "";
      const status = insightTextOf(task.status);
      if (status !== "partial" && status !== "failed" && status !== "cancelled" && status !== "interrupted") return "";
      const err = task.error;
      if (typeof err === "string" && err.trim()) return err.trim();
      if (err && typeof err === "object") {
        const message = insightTextOf(err.message) || insightTextOf(err.hint);
        if (message.trim()) return message.trim();
      }
      const tail = Array.isArray(task.logTail) ? task.logTail : [];
      for (let index = tail.length - 1; index >= 0; index -= 1) {
        const line = insightTextOf(tail[index]).replace(/^\[\d{2}:\d{2}:\d{2}\]\s*/, "").trim();
        if (line) return line;
      }
      return "任务没有返回失败原因，请看任务日志。";
    }

    /** 用例级元信息行：登录态 + 依据 + 依据缺失提示，供详情抽屉与用例编辑器复用。 */
    function CaseMetaRow(props) {
      const { run, caseItem, zcId } = props || {};
      const basis = basisOf(caseItem);
      return h("div", { className: "zc-row zc-casemeta", "data-zc-id": zcId || "case.meta" },
        h(AuthBadge, { run, zcId: "case.meta.auth" }),
        h(BasisBadge, { caseItem }),
        basis.key === "none"
          ? h("span", { className: "zc-muted", style: { fontSize: "var(--zc-fs-xs)" } }, "依据字段未写入，不做推断")
          : null);
    }

    /**
     * 跳过原因三板：未选中本次运行 / 无有效步骤 / 用例已排除。
     * 后端目前把三者都写成“未纳入评审”，这里按 reason 文本分类；
     * 分不开的标“原因未记录”，宁可显示未知，也不编造。
     */
    function skipReasonOf(result) {
      if (!result || insightTextOf(result.status) !== "skipped") return null;
      const reason = insightTextOf(result.reason);
      if (/未选中|未选择|本次运行|not.?selected/i.test(reason)) return { key: "unselected", label: "未选中本次运行" };
      if (/步骤|step/i.test(reason)) return { key: "noSteps", label: "无有效步骤" };
      if (/排除|excluded|不参与/i.test(reason)) return { key: "excluded", label: "用例已排除" };
      // 后端旧版本统一写“未纳入评审”，分不出是没选中还是没步骤；如实标成未细分，不替它猜。
      if (/未纳入评审/.test(reason)) return { key: "legacy", label: "未细分（旧文案）", raw: reason };
      return { key: "unknown", label: "原因未记录", raw: reason };
    }

    function skipReasonSummary(run) {
      const results = run && run.results && typeof run.results === "object" ? run.results : {};
      const summary = { total: 0, unselected: 0, noSteps: 0, excluded: 0, legacy: 0, unknown: 0 };
      Object.keys(results).forEach(id => {
        const info = skipReasonOf(results[id]);
        if (!info) return;
        summary.total += 1;
        summary[info.key] += 1;
      });
      return summary;
    }

    function SkipReasonMark(props) {
      const { result, zcId } = props || {};
      const info = skipReasonOf(result);
      if (!info) return null;
      const tone = info.key === "unknown" || info.key === "legacy" ? "none" : "mute";
      return h("span", {
        className: "zc-mark zc-mark--" + tone, title: info.raw || info.label, "data-zc-id": zcId || "review.skipReason",
      }, info.label);
    }

    // ---- 15-video.js ----
    // 录屏播放器：Playwright 录出的 webm 没有 Duration 元素，
    // 浏览器只显示 0:00，进度条也拖不动。读完元数据后先 seek 到文件靠后的位置，
    // 让浏览器把真实时长算出来，再把播放头放回开头；算不出来就如实说明，不编时长。
    /** 播放器角标：把总长直接标在画面上，避免只看到原生控件的 0:00。 */
    function videoClock(seconds) {
      const total = Math.max(0, Math.round(Number(seconds) || 0));
      const minutes = Math.floor(total / 60);
      const rest = total % 60;
      return minutes + ":" + (rest < 10 ? "0" + rest : String(rest));
    }

    function EvidenceVideo(props) {
      const { src, zcId, downloadName, className } = props || {};
      const ref = useRef(null);
      const [seconds, setSeconds] = useState(null);
      const [failed, setFailed] = useState(false);
      useEffect(() => {
        const el = ref.current;
        if (!el || !src) return undefined;
        let stopped = false;
        const accept = total => {
          if (stopped) return false;
          if (!Number.isFinite(total) || total <= 0) return false;
          setSeconds(total);
          return true;
        };
        const onDuration = () => {
          if (!accept(el.duration)) return;
          el.removeEventListener("durationchange", onDuration);
          try { el.currentTime = 0; } catch (error) { setFailed(true); }
        };
        const start = () => {
          if (stopped) return;
          if (accept(el.duration)) return;
          el.addEventListener("durationchange", onDuration);
          try { el.currentTime = 1e7; } catch (error) { setFailed(true); }
        };
        const onFail = () => { if (!stopped) setFailed(true); };
        if (el.readyState >= 1) start();
        else el.addEventListener("loadedmetadata", start, { once: true });
        el.addEventListener("error", onFail);
        return () => {
          stopped = true;
          el.removeEventListener("loadedmetadata", start);
          el.removeEventListener("durationchange", onDuration);
          el.removeEventListener("error", onFail);
        };
      }, [src]);
      // 尺寸同时写在元素上：即使外部样式没跟上，视频也不会撑破结论栏。
      const tall = typeof className === "string" && className.indexOf("zc-vid--tall") >= 0;
      const boxStyle = { position: "relative", display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 };
      const videoStyle = {
        display: "block", width: "-webkit-fill-available", maxHeight: tall ? "320px" : "140px",
        objectFit: "contain", background: "var(--zc-log-bg)", border: "1px solid var(--zc-rule)", borderRadius: "2px",
      };
      const length = seconds !== null
        ? "录屏 · " + formatDuration(seconds * 1000)
        : (failed ? "录屏 · 浏览器读不出时长，可下载后观看" : "录屏 · 正在读取时长");
      return h("div", { className: "zc-vid" + (className ? " " + className : ""), style: boxStyle, "data-zc-id": zcId || "evidence.video" },
        h("video", {
          ref, className: "zc-vid__el", controls: true, preload: "metadata", src, style: videoStyle,
          onError: () => setFailed(true),
        }),
        seconds !== null ? h("span", { className: "zc-vid__badge", "aria-hidden": "true" }, videoClock(seconds)) : null,
        h("div", { className: "zc-vid__bar" },
          h("span", { className: "zc-vid__len" }, length),
          h("a", { className: "zc-vid__dl", href: src, download: downloadName || "evidence.webm" }, "下载录屏")));
    }

    // ---- 20-shell.js ----
    // T27 外壳：顶栏、项目列表、步骤导航、内容区、欢迎页与对话框挂载。
    // 源文件共享同一 factory 作用域，不写 import/export。
    // STEP_PAGES / STEP_ACTIONS 由 T28 的页面文件写入，用 var 保证提升。
    var STEP_PAGES = {};
    var STEP_ACTIONS = {};

    function stepPageOf(stepKey) {
      return typeof STEP_PAGES[stepKey] === "function" ? STEP_PAGES[stepKey] : null;
    }
    // 接口测试是旁路：排在主流程之后，并常驻“可选”标记，避免被当成必经步骤。
    const STEPS = [{ key: "config", label: "配置" }, { key: "design", label: "用例" },
      { key: "review", label: "评审" }, { key: "report", label: "报告" },
      { key: "apitest", label: "接口", optional: true }];
    const STEP_DESCRIPTIONS = Object.freeze({
      config: "填写被测系统的信息，保存后可以测试连接。", design: "扫描页面、生成并定稿测试用例。",
      apitest: "扫描后端接口并发送请求验证。", review: "在真实浏览器里执行用例并录制证据。",
      report: "汇总评审结果，生成可下载的报告。",
    });
    const UNLOCK_TARGET = Object.freeze({ design: "config", apitest: "config", review: "design", report: "review" });
    const LAST_PROJECT_KEY = "zc.lastProjectId";
    const LAST_STEP_KEY = "zc.lastStep";

    function stepOf(key) { return STEPS.find(step => step.key === key) || null; }

    function stepLabelOf(key) { const step = stepOf(key); return step ? step.label : key; }

    /** 浏览器本地记录：读写都包 try/catch，失败只告警，不影响主流程。 */
    function readLocalStorage(key) {
      try {
        if (typeof window === "undefined" || !window.localStorage) return "";
        const value = window.localStorage.getItem(key);
        return typeof value === "string" ? value : "";
      } catch (error) {
        console.warn("[zhice] 读取浏览器本地记录失败：", error);
        return "";
      }
    }

    function writeLocalStorage(key, value) {
      try {
        if (typeof window === "undefined" || !window.localStorage) return;
        window.localStorage.setItem(key, String(value));
      } catch (error) {
        console.warn("[zhice] 写入浏览器本地记录失败：", error);
      }
    }

    function readStoredStep() {
      const value = readLocalStorage(LAST_STEP_KEY);
      return stepOf(value) ? value : "config";
    }
    /** 阶段状态既支持 project.get 的对象结构，也支持列表摘要的字符串结构。 */
    function stageStatusOf(project, key) {
      const stage = project && project.stages ? project.stages[key] : null;
      if (typeof stage === "string" && STAGE_LABELS[stage]) return stage;
      if (stage && typeof stage.status === "string" && STAGE_LABELS[stage.status]) return stage.status;
      return "todo";
    }
    /** 项目列表里的"当前最需要关注的阶段"：需更新 → 进行中 → 待开始。 */

    function stageSummaryText(project) {
      let text = "全部完成";
      let found = false;
      // 可选步骤不参与“当前最需要关注”的判断，否则项目列表会长期显示“接口 待开始”。
      const steps = STEPS.filter(step => !step.optional);
      for (const target of ["stale", "in_progress", "todo"]) {
        for (const step of steps) {
          if (stageStatusOf(project, step.key) !== target) continue;
          text = `${step.label} ${STAGE_LABELS[target]}`;
          found = true;
          break;
        }
        if (found) break;
      }
      if (!found && steps.every(step => stageStatusOf(project, step.key) === "locked")) text = "配置 待开始";
      const rateSource = (project && project.lastReport) || (project && project.lastReview);
      if (rateSource) text = `${text} · 通过率 ${formatPassRate(rateSource.passRate)}`;
      return text;
    }

    function hasRunningTask(projectId, tasks) {
      return (tasks || []).some(task => task && task.projectId === projectId
        && (task.status === "queued" || task.status === "running"));
    }

    function runningTaskIdOf(projectId, tasks) {
      const task = (tasks || []).find(item => item && item.projectId === projectId
        && (item.status === "queued" || item.status === "running"));
      return task ? task.id : "";
    }
    function summaryStagesOf(project) { const stages = {}; for (const step of STEPS) stages[step.key] = stageStatusOf(project, step.key); return stages; }

    function useMediaQuery(query) {
      const [matches, setMatches] = useState(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
        return window.matchMedia(query).matches;
      });
      useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
        const media = window.matchMedia(query);
        const onChange = event => setMatches(event.matches);
        setMatches(media.matches);
        if (typeof media.addEventListener === "function") media.addEventListener("change", onChange);
        else if (typeof media.addListener === "function") media.addListener(onChange);
        return () => {
          if (typeof media.removeEventListener === "function") media.removeEventListener("change", onChange);
          else if (typeof media.removeListener === "function") media.removeListener(onChange);
        };
      }, [query]);
      return matches;
    }
    function TopBar(props) {
      const { project, runtime, onOpenSettings, onSelectProject, onNewProject, projects, narrow, updateInfo, onOpenUpdate } = props || {};
      const [menuOpen, setMenuOpen] = useState(false);
      const known = runtime !== null && runtime !== undefined;
      const ready = known && runtime.ready === true;
      const runtimeText = !known ? "运行环境：检查中" : (ready ? "运行环境：可用" : "运行环境：未安装");
      return h("header", { className: "zc-topbar" },
        h("div", { className: "zc-topbar__brand" },
          h("span", { className: "zc-topbar__title" }, "智测工坊")),
        narrow ? h("div", { className: "zc-topbar__project-wrap" },
          h(Button, {
            variant: "text", zcId: "top.projectMenu", title: "切换项目", ariaExpanded: menuOpen, ariaHaspopup: "menu",
            onClick: () => setMenuOpen(value => !value),
          }, project ? `${project.name || "未命名项目"} ▾` : "选择项目 ▾"),
          h(NarrowProjectMenu, {
            open: menuOpen, projects: projects || [], currentId: project ? project.id : "",
            onSelect: id => { setMenuOpen(false); onSelectProject(id); },
            onNew: () => { setMenuOpen(false); onNewProject(); },
            onClose: () => setMenuOpen(false),
          })) : null,
        h("div", { className: "zc-spacer" }),
        h(Button, {
          variant: updateInfo && updateInfo.hasUpdate ? "primary" : "default",
          zcId: "top.update",
          title: updateInfo && updateInfo.hasUpdate ? `发现新版本 ${updateInfo.remoteShort || ""}` : "检查插件更新",
          onClick: onOpenUpdate,
        }, updateInfo && updateInfo.hasUpdate ? `发现新版 ${updateInfo.remoteShort || ""}` : "检查更新"),
        h(Button, {
          variant: "default", className: known && !ready ? "zc-runtime--warn" : "", zcId: "top.runtime",
          title: known && !ready ? "点击打开设置里的运行环境页" : undefined,
          onClick: () => onOpenSettings("runtime"),
        }, runtimeText),
        h(Button, { variant: "default", zcId: "top.settings", onClick: () => onOpenSettings("models") }, "设置"));
    }

    function NarrowProjectMenu(props) {
      const { open, projects, currentId, onSelect, onNew, onClose } = props || {};
      if (!open) return null;
      const items = (projects || []).map(project => ({
        id: project.id,
        label: project.id === currentId ? `${project.name || "未命名项目"}（当前）` : (project.name || "未命名项目"),
        zcId: `nav.project.${project.id}`,
        onSelect: () => onSelect(project.id),
      }));
      items.push({ id: "new", label: "新建项目", zcId: "nav.newProject", onSelect: onNew });
      return h("div", { className: "zc-project-popover" },
        h(Menu, { open: true, items, onClose, zcId: "nav.projectMenu", label: "项目列表" }));
    }

    function ProjectList(props) {
      const { projects, currentId, tasks, onSelect, onNew, onDelete, onRename, narrow } = props || {};
      const [menuFor, setMenuFor] = useState("");
      const list = projects || [];
      return h("aside", { className: `zc-sidebar${narrow ? " zc-sidebar--narrow" : ""}`, "aria-label": "项目列表" },
        h("div", { className: "zc-sidebar__head" },
          h("h2", { className: "zc-sidebar__title" }, "项目"),
          h(Button, { variant: "primary", zcId: "nav.newProject", onClick: onNew }, "新建项目")),
        list.length === 0
          ? h(Empty, { title: "还没有项目", description: "新建项目后，这里会列出全部项目。" })
          : h("ul", { className: "zc-project-list" }, list.map(project => {
            const active = project.id === currentId;
            const busy = hasRunningTask(project.id, tasks);
            return h("li", { key: project.id, className: `zc-project-item${active ? " zc-project-item--active" : ""}` },
              h("div", { className: "zc-project-item__row" },
                h("button", {
                  type: "button", className: "zc-project-item__main", "data-zc-id": "nav.project",
                  "aria-current": active ? "true" : undefined, title: project.name || "未命名项目",
                  onClick: () => onSelect(project.id),
                },
                h("span", { className: "zc-project-item__name zc-truncate" }, project.name || "未命名项目"),
                h("span", { className: "zc-project-item__meta zc-truncate" }, stageSummaryText(project))),
                h(IconButton, {
                  ariaLabel: "项目菜单", title: "项目菜单", zcId: `nav.projectMenu.${project.id}`, ariaExpanded: menuFor === project.id, ariaHaspopup: "menu",
                  onClick: () => setMenuFor(value => (value === project.id ? "" : project.id)),
                }, "⋯")),
              menuFor === project.id ? h(Menu, {
                open: true, zcId: "nav.projectMenu", label: "项目操作", onClose: () => setMenuFor(""),
                items: [
                  { id: "rename", label: "重命名…", zcId: "nav.projectMenu.rename",
                    onSelect: () => { setMenuFor(""); onRename(project); } },
                  { id: "delete", label: "删除项目…", zcId: "nav.projectMenu.delete", danger: true,
                    disabled: busy, disabledReason: "项目还有运行中的任务，等任务结束或先停止任务。",
                    title: busy ? "项目还有运行中的任务" : undefined,
                    onSelect: () => { setMenuFor(""); onDelete(project); } },
                ],
              }) : null);
          })));
    }
    function StepNav(props) {
      const { project, currentStep, onSelect } = props || {};
      return h("nav", { className: "zc-stepnav", "aria-label": "步骤导航" },
        STEPS.map((step, index) => {
          const status = project ? stageStatusOf(project, step.key) : "todo";
          const active = step.key === currentStep;
          const mod = status === "done" ? " zc-stepnav__item--done" : (status === "locked" ? " zc-stepnav__item--locked" : "");
          const opt = step.optional ? " zc-stepnav__item--optional" : "";
          return h("button", {
            key: step.key, type: "button",
            className: `zc-stepnav__item${active ? " zc-stepnav__item--active" : ""}${mod}${opt}`,
            "data-zc-id": `nav.step.${step.key}`, "aria-current": active ? "step" : undefined,
            onClick: () => onSelect(step.key),
          },
          h("span", { className: "zc-stepnav__num", "aria-hidden": "true" }, status === "done" ? "✓" : String(index + 1)),
          h("span", { className: "zc-stepnav__name" }, step.label),
          step.optional ? h("span", { className: "zc-stepnav__optional zc-muted" }, "可选") : null,
          h(StageBadge, { status }));
        }));
    }

    function stageNotice(step, status, onNavigateStep, designStatus) {
      const targetKey = status === "locked" ? (UNLOCK_TARGET[step.key] || "config") : (step.key === "review" && designStatus !== "done" ? "design" : "");
      const targetLabel = targetKey ? stepLabelOf(targetKey) : "";
      const title = `「${step.label}」${STAGE_LABELS[status]}`;
      let body = status === "locked" ? `先完成「${targetLabel}」，这一步才能继续。`
        : (step.key === "review" ? (designStatus !== "done" ? "用例有改动尚未定稿，请先去「用例」确认定稿。" : "用例或配置已更新，当前评审结果基于旧版，请重新生成步骤或点右上角「开始评审」。")
          : (step.key === "report" ? "评审有新运行记录，当前报告不是最新，请点右上角「生成报告…」更新。" : "上游数据有改动，建议重新扫描或运行当前步骤。"));
      if (step.key === "apitest" && status === "locked") body = "配置里填写后端地址后才能做接口测试；接口测试是可选步骤，也可以直接去评审。";
      const actionText = status === "locked" ? `去完成${targetLabel}` : (targetLabel ? `去更新${targetLabel}` : "");
      return h(Notice, {
        tone: "warn", title, zcId: `workspace.notice.${step.key}`,
        action: actionText ? h(Button, { variant: "default", zcId: `workspace.notice.${step.key}.go`, onClick: () => onNavigateStep(targetKey) }, actionText) : null,
      }, body);
    }

    function Workspace(props) {
      const { project, step, refreshToken, onNavigateStep, onOpenSettings, onRefreshProject, openTask, ctx } = props || {};
      const [localRefresh, setLocalRefresh] = useState(0);
      const status = project ? stageStatusOf(project, step.key) : "todo";
      const Page = stepPageOf(step.key);
      const Actions = typeof STEP_ACTIONS[step.key] === "function" ? STEP_ACTIONS[step.key] : null;
      const showNotice = Boolean(project) && ((status === "locked" && step.key !== "apitest") || status === "stale");
      return h("section", { className: "zc-workspace", "aria-label": step.label },
        step.key !== "design" ? h("div", { className: "zc-workspace__head" },
          h("div", { className: "zc-workspace__heading" },
            h("h1", { className: "zc-workspace__title" }, step.label),
            h("p", { className: "zc-workspace__desc zc-muted" }, STEP_DESCRIPTIONS[step.key] || "")),
          h("div", { className: "zc-workspace__actions" },
            Actions ? h(Actions, { project, step, openTask, onNavigateStep, onOpenSettings }) : null)) : null,
        showNotice ? stageNotice(step, status, onNavigateStep, project ? stageStatusOf(project, "design") : "todo") : null,
        h("div", { className: "zc-workspace__body" },
          Page ? h(Page, {
            project, refreshToken: refreshToken + localRefresh, openTask, onNavigateStep, onOpenSettings,
            onComplete: () => { setLocalRefresh(v => v + 1); if (typeof onRefreshProject === "function") onRefreshProject(); }, ctx,
          }) : h(Empty, { title: "这个页面正在改版", description: "后续任务会接入该步骤的界面。" })));
    }

    function WelcomePage(props) {
      const { onNew, onCheckRuntime } = props || {};
      return h("div", { className: "zc-welcome" },
        h("h1", { className: "zc-welcome__title" }, "开始第一个测试项目"),
        h("p", { className: "zc-welcome__desc" },
          "选择被测系统的源码目录，填写访问地址，就可以开始扫描页面和生成用例。"),
        h("div", { className: "zc-welcome__actions" },
          h(Button, { variant: "primary", zcId: "nav.newProject", onClick: onNew }, "新建项目")),
        h(Button, { variant: "text", zcId: "welcome.runtime", onClick: onCheckRuntime }, "先检查运行环境"));
    }

    function RenameProjectDialog(props) {
      const { open, project, onClose, onSaved } = props || {};
      const [name, setName] = useState(project && project.name ? project.name : "");
      const [error, setError] = useState("");
      const [busy, setBusy] = useState(false);
      useEffect(() => { setName(project && project.name ? project.name : ""); setError(""); }, [open, project && project.id]);
      const save = async () => {
        const trimmed = name.trim();
        if (!trimmed) { setError("项目名称不能为空。"); return; }
        setBusy(true); setError("");
        let updated = null;
        try { updated = await api("project.update", { projectId: project.id, patch: { name: trimmed } }); }
        catch (requestError) { setError(apiErrorMessage(requestError)); }
        finally { setBusy(false); }
        if (updated && typeof onSaved === "function") await onSaved(updated);
      };
      const footer = h(Fragment, null,
        h(Button, { onClick: onClose, disabled: busy, disabledReason: "正在保存。" }, "取消"),
        h(Button, { variant: "primary", zcId: "project.rename.save", onClick: save, disabled: busy || !name.trim(), disabledReason: "请填写项目名称。" }, busy ? "保存中…" : "保存"));
      return h(Dialog, { open: Boolean(open), title: "重命名项目", onClose, width: 420, footer, zcId: "project.rename" },
        h(Field, { label: "项目名称", error, required: true },
          h(TextInput, { value: name, maxLength: 40, autoFocus: true, zcId: "project.rename.name", ariaLabel: "项目名称", onChange: event => setName(event.target.value) })));
    }

    function App(props) {
      const { ctx } = props || {};
      const [boot, setBoot] = useState({ loading: true, error: null, settings: null, projects: [], runtime: null, tasks: [], legacy: null });
      const [currentProjectId, setCurrentProjectId] = useState("");
      const [project, setProject] = useState(null);
      const [currentStep, setCurrentStep] = useState(readStoredStep);
      const [activeTaskId, setActiveTaskId] = useState("");
      const [dialog, setDialog] = useState(null);
      const [refreshToken, setRefreshToken] = useState(0);
      const [deleteBusy, setDeleteBusy] = useState(false);
      const [updateInfo, setUpdateInfo] = useState(null);
      const checkUpdate = useCallback(() => {
        api("plugin.checkUpdate", {}).then(info => { if (mountedRef.current && info) setUpdateInfo(info); }).catch(err => console.warn("[zhice] 检查更新失败：", err));
      }, []);
      const narrow = useMediaQuery("(max-width: 899px)");
      const mountedRef = useRef(true);
      const loadProject = useCallback(async projectId => {
        if (!projectId) { setProject(null); return null; }
        try {
          const data = await api("project.get", { projectId });
          if (!mountedRef.current) return null;
          setProject(data);
          setBoot(previous => ({ ...previous, projects: previous.projects.map(item => (item.id === data.id ? { ...item, stages: summaryStagesOf(data) } : item)) }));
          return data;
        } catch (error) {
          if (!mountedRef.current) return null;
          setProject(null);
          showToast(`项目数据读取失败：${apiErrorMessage(error)}`, { tone: "err" });
          return null;
        }
      }, []);
      const loadBootstrap = useCallback(async options => {
        const showLoading = !options || options.showLoading !== false;
        if (showLoading) setBoot(previous => ({ ...previous, loading: true, error: null }));
        try {
          const data = await api("app.bootstrap");
          if (!mountedRef.current) return;
          const settings = data.settings && typeof data.settings === "object" ? data.settings : {};
          const projects = Array.isArray(data.projects) ? data.projects : [];
          const tasks = Array.isArray(data.tasks) ? data.tasks : [];
          setBoot({ loading: false, error: null, settings, projects, runtime: data.runtime || null, tasks, legacy: data.legacy && typeof data.legacy === "object" ? data.legacy : null });
          const stored = readLocalStorage(LAST_PROJECT_KEY);
          const settingsId = settings.ui && typeof settings.ui.lastProjectId === "string" ? settings.ui.lastProjectId : "";
          const exists = id => projects.some(item => item.id === id);
          let nextId = "";
          if (stored && exists(stored)) nextId = stored;
          else if (settingsId && exists(settingsId)) nextId = settingsId;
          else if (projects.length > 0) nextId = projects[0].id;
          setCurrentProjectId(nextId);
          setCurrentStep(readStoredStep());
          setActiveTaskId(nextId ? runningTaskIdOf(nextId, tasks) : "");
          if (nextId) { writeLocalStorage(LAST_PROJECT_KEY, nextId); await loadProject(nextId); }
          else setProject(null);
        } catch (error) {
          if (!mountedRef.current) return;
          if (showLoading) setBoot(previous => ({ ...previous, loading: false, error }));
          else showToast(apiErrorMessage(error), { tone: "err" });
        }
      }, [loadProject]);
      useEffect(() => {
        mountedRef.current = true;
        loadBootstrap();
        checkUpdate();
        return () => { mountedRef.current = false; };
      }, [loadBootstrap, checkUpdate]);
      const selectProject = useCallback(async projectId => {
        if (!projectId) return;
        setCurrentProjectId(projectId);
        setActiveTaskId(runningTaskIdOf(projectId, boot.tasks));
        writeLocalStorage(LAST_PROJECT_KEY, projectId);
        await loadProject(projectId);
      }, [boot.tasks, loadProject]);
      const selectStep = useCallback(stepKey => {
        if (!stepOf(stepKey)) return;
        setCurrentStep(stepKey);
        writeLocalStorage(LAST_STEP_KEY, stepKey);
        checkUpdate();
      }, [checkUpdate]);
      const openTask = useCallback(taskId => { if (taskId) setActiveTaskId(String(taskId)); }, []);
      const refreshTasks = useCallback(async () => {
        try {
          const tasks = await api("task.list");
          if (mountedRef.current) setBoot(previous => ({ ...previous, tasks: Array.isArray(tasks) ? tasks : [] }));
        } catch (error) {
          if (mountedRef.current) showToast(apiErrorMessage(error), { tone: "err" });
        }
      }, []);
      const onTaskSettled = useCallback(() => {
        setRefreshToken(value => value + 1);
        refreshTasks();
        if (currentProjectId) loadProject(currentProjectId);
      }, [currentProjectId, loadProject, refreshTasks]);
      const openSettings = useCallback(tab => setDialog({ type: "settings", payload: { tab: tab || "models" } }), []);
      const closeDialog = useCallback(() => setDialog(null), []);
      const openNewProject = useCallback(() => setDialog({ type: "newProject", payload: {} }), []);
      const requestRename = useCallback(target => setDialog({ type: "renameProject", payload: { project: target } }), []);
      const requestDelete = useCallback(async target => {
        try {
          const preview = await api("project.deletePreview", { projectId: target.id });
          setDialog({ type: "deleteProject", payload: { ...preview, projectId: target.id } });
        } catch (error) {
          showToast(apiErrorMessage(error), { tone: "err" });
        }
      }, []);
      const handleCreated = useCallback(async created => {
        setDialog(null);
        const id = typeof created === "string" ? created : (created && created.id ? created.id : "");
        await loadBootstrap({ showLoading: false });
        if (!id) return;
        setCurrentProjectId(id);
        setCurrentStep("design");
        writeLocalStorage(LAST_PROJECT_KEY, id);
        writeLocalStorage(LAST_STEP_KEY, "design");
        setActiveTaskId("");
        await loadProject(id);
      }, [loadBootstrap, loadProject]);
      const handleRenamed = useCallback(async () => {
        setDialog(null);
        await loadBootstrap({ showLoading: false });
        showToast("已保存", { tone: "ok" });
      }, [loadBootstrap]);
      const handleDeleted = useCallback(async projectId => {
        setDialog(null);
        if (projectId === currentProjectId) {
          setProject(null); setCurrentProjectId(""); setActiveTaskId("");
          writeLocalStorage(LAST_PROJECT_KEY, "");
        }
        await loadBootstrap({ showLoading: false });
        showToast("已删除项目", { tone: "ok" });
      }, [currentProjectId, loadBootstrap]);
      const confirmDelete = useCallback(async () => {
        if (!dialog || dialog.type !== "deleteProject") return;
        setDeleteBusy(true);
        try {
          await api("project.delete", {
            projectId: dialog.payload.projectId, confirmToken: dialog.payload.confirmToken,
          });
          await handleDeleted(dialog.payload.projectId);
        } catch (error) {
          showToast(apiErrorMessage(error), { tone: "err" });
        } finally {
          if (mountedRef.current) setDeleteBusy(false);
        }
      }, [dialog, handleDeleted]);
      const handleTaskDismiss = useCallback(() => setActiveTaskId(""), []);
      let dialogView = null;
      const closeSettings = useCallback(() => { setDialog(null); loadBootstrap({ showLoading: false }); }, [loadBootstrap]);
      if (dialog && dialog.type === "settings") {
        dialogView = typeof SettingsDialog === "function"
          ? h(SettingsDialog, { open: true, ctx, tab: dialog.payload.tab, initialTab: dialog.payload.tab, onClose: closeSettings })
          : h(Dialog, { open: true, title: "设置", onClose: closeSettings, width: 520, footer: h(Button, { onClick: closeSettings }, "关闭") },
            h(Notice, { tone: "info", title: "设置页面正在改版" }, "后续任务会接入设置页。现在可以先在项目配置里填写需要的信息。"));
      } else if (dialog && dialog.type === "newProject") {
        dialogView = typeof NewProjectDialog === "function"
          ? h(NewProjectDialog, { open: true, ctx, onClose: closeDialog, onCreated: handleCreated })
          : h(Dialog, { open: true, title: "新建项目", onClose: closeDialog, width: 520, footer: h(Button, { onClick: closeDialog }, "关闭") },
            h(Notice, { tone: "warn", title: "暂时不可用" }, "新建项目表单正在改版，后续任务会接入。"));
      } else if (dialog && dialog.type === "deleteProject") {
        const payload = dialog.payload;
        const counts = payload.counts || {};
        dialogView = typeof DeleteProjectDialog === "function"
          ? h(DeleteProjectDialog, { open: true, preview: payload, onClose: closeDialog, onDeleted: () => handleDeleted(payload.projectId) })
          : h(ConfirmDialog, {
            open: true, title: "删除项目", danger: true, confirmText: "删除", busy: deleteBusy,
            onCancel: closeDialog, onConfirm: confirmDelete,
            description: `将删除项目「${payload.name || "未命名项目"}」的全部数据：用例 ${formatNumber(counts.cases)} 条、`
              + `评审记录 ${formatNumber(counts.reviewRuns)} 次、报告 ${formatNumber(counts.reports)} 份、截图和录屏共 `
              + `${formatBytes(payload.sizeBytes)}。源码目录不会被删除。此操作不能撤销。`,
          });
      } else if (dialog && dialog.type === "renameProject") {
        dialogView = h(RenameProjectDialog, { open: true, project: dialog.payload.project, onClose: closeDialog, onSaved: handleRenamed });
      } else if (dialog && dialog.type === "pluginUpdate") {
        dialogView = typeof PluginUpdateDialog === "function"
          ? h(PluginUpdateDialog, { open: true, info: updateInfo, onClose: closeDialog, onUpdated: next => setUpdateInfo(next) })
          : null;
      }
      if (boot.loading) {
        return h("div", { className: "zc-app zc-app--single" }, h("main", { className: "zc-main zc-main--center" }, h(Empty, { title: "正在载入智测工坊", description: "正在读取项目和运行环境状态。" })), h(ToastViewport));
      }
      if (boot.error) {
        return h("div", { className: "zc-app zc-app--single" }, h("main", { className: "zc-main zc-main--center" }, h(ErrorBox, { error: boot.error, onRetry: () => loadBootstrap() })), h(ToastViewport));
      }
      const topbar = h(TopBar, { project, runtime: boot.runtime, projects: boot.projects, narrow, updateInfo, onOpenUpdate: () => setDialog({ type: "pluginUpdate", payload: {} }), onSelectProject: selectProject, onNewProject: openNewProject, onOpenSettings: openSettings });
      const taskbar = activeTaskId ? h(TaskBarHost, { ctx, activeTaskId, onTaskSettled, onDismiss: handleTaskDismiss }) : null;
      const appCls = "zc-app";
      if (boot.projects.length === 0) {
        return h("div", { className: `${appCls} zc-app--single` }, topbar, h(LegacyBanner, { legacy: boot.legacy, onImported: () => loadBootstrap({ showLoading: false }), onDismiss: () => loadBootstrap({ showLoading: false }) }),
          h("main", { className: "zc-main" }, h(WelcomePage, { onNew: openNewProject, onCheckRuntime: () => openSettings("runtime") })), dialogView, h(ToastViewport));
      }
      const step = stepOf(currentStep) || STEPS[0];
      // 工作站外壳：左侧模式轨 + 顶部运行栏 + 内容区 + 底部状态条。
      // 窄屏保留 StepNav 作为模式切换（模式轨隐藏），项目列表收进运行栏。
      return h("div", { className: `${appCls} zc-wb` },
        h(AppRail, { project, currentStep: step.key, onSelect: selectStep, onOpenSettings: openSettings }),
        h(RunBar, {
          project, projects: boot.projects, runtime: boot.runtime, updateInfo,
          onNavigateStep: selectStep, onNewProject: openNewProject, onOpenUpdate: () => setDialog({ type: "pluginUpdate", payload: {} }),
          onSelectProject: id => { if (id === "__new__") openNewProject(); else selectProject(id); },
        }),
        h("div", { className: "zc-wb-body" },
          h(LegacyBanner, { legacy: boot.legacy, onImported: () => loadBootstrap({ showLoading: false }), onDismiss: () => loadBootstrap({ showLoading: false }) }),
          narrow ? h(StepNav, { project, currentStep: step.key, onSelect: selectStep }) : null,
          h(Workspace, { project, step, refreshToken, onNavigateStep: selectStep, onOpenSettings: openSettings, onRefreshProject: onTaskSettled, openTask, ctx })),
        taskbar,
        h(WorkbenchStatusBar, { project, step, runtime: boot.runtime }),
        dialogView, h(ToastViewport));
    }

    // ---- 21-taskbar.js ----
    // T27 任务栏：当前任务进度、日志弹窗与任务结束后的结果摘要。
    // 轮询统一由 useTask 负责（8.4.9 节）：没有活动任务时这里不发任何请求。

    function taskResultText(task) {
      if (!task) return "";
      const done = task.progress ? task.progress.done : 0;
      switch (task.status) {
        case "succeeded":
          return "已完成";
        case "partial":
          return "部分完成";
        case "failed":
          return `失败：${task.error && task.error.message ? task.error.message : "未知原因"}`;
        case "cancelled":
          return `已停止，已完成的 ${formatNumber(done)} 条结果已保留。`;
        case "interrupted":
          return "服务重启导致中断";
        default:
          return "";
      }
    }

    function TaskBar(props) {
      const { task, stopping, onOpenLog, onStop, onDismiss } = props || {};
      const dismissRef = useRef(onDismiss);
      dismissRef.current = onDismiss;
      const terminal = Boolean(task) && isTaskTerminal(task.status);
      const taskId = task ? task.id : "";
      const [nowMs, setNowMs] = useState(() => Date.now());
      useEffect(() => {
        if (!task || terminal) return undefined;
        setNowMs(Date.now());
        const id = setInterval(() => setNowMs(Date.now()), 1000);
        return () => clearInterval(id);
      }, [task, terminal]);
      useEffect(() => {
        if (!terminal) return undefined;
        const timer = setTimeout(() => {
          if (typeof dismissRef.current === "function") dismissRef.current();
        }, 8000);
        return () => clearTimeout(timer);
      }, [terminal, taskId]);

      if (!task) return null;
      const progress = task.progress || {};
      const startedMs = Date.parse(task.startedAt || task.createdAt || "");
      const elapsedSec = !terminal && Number.isFinite(startedMs) ? Math.max(0, Math.floor((nowMs - startedMs) / 1000)) : 0;
      const pct = progress.total > 0 ? Math.min(100, Math.round((Number(progress.done || 0) / Number(progress.total)) * 100)) : 0;
      const latestLog = Array.isArray(task.logTail) && task.logTail.length > 0 ? task.logTail[task.logTail.length - 1] : "";
      const summary = terminal ? taskResultText(task) : "";
      return h(
        "footer",
        {
          className: `zc-taskbar${terminal ? "" : " zc-taskbar--active"}`,
          role: "status",
          "aria-live": "polite",
          "data-zc-id": "task.bar",
        },
        h(
          "div",
          { className: "zc-taskbar__main" },
          h(
            "div",
            { className: "zc-taskbar__row" },
            !terminal ? h("span", { className: "zc-taskbar__pulse", "aria-hidden": "true" }) : null,
            h("span", { className: "zc-taskbar__label zc-truncate" }, task.label || "后台任务"),
            h("span", { className: "zc-taskbar__status" }, STEP_LABELS[task.status] || task.status),
            progress.total > 0
              ? h(
                "span",
                { className: "zc-taskbar__count" },
                `${formatNumber(progress.done)} / ${formatNumber(progress.total)}（${pct}%）`,
              )
              : null,
            !terminal ? h("span", { className: "zc-taskbar__count" }, `已用 ${formatNumber(elapsedSec)} 秒`) : null,
            progress.current && !terminal
              ? h("span", { className: "zc-taskbar__current zc-truncate" }, progress.current)
              : null,
          ),
          terminal
            ? h("div", { className: "zc-taskbar__summary", "data-zc-id": "task.summary" }, summary)
            : h(Fragment, null,
              h(ProgressBar, { done: progress.done, total: progress.total, label: "进度" }),
              latestLog ? h("div", { className: "zc-taskbar__current zc-truncate", title: latestLog }, latestLog) : null),
        ),
        h(
          "div",
          { className: "zc-taskbar__actions" },
          h(Button, { zcId: "task.log", onClick: onOpenLog }, terminal ? "查看日志" : "展开详情"),
          terminal
            ? h(Button, { zcId: "task.dismiss", onClick: onDismiss }, "关闭")
            : h(
              Button,
              {
                variant: "danger",
                zcId: "task.stop",
                onClick: onStop,
                disabled: Boolean(stopping),
                disabledReason: "正在请求停止任务。",
              },
              stopping ? "停止中…" : "停止",
            ),
        ),
      );
    }

    function TaskLogDialog(props) {
      const { open, task, taskId, stopping, onStop, onClose } = props || {};
      const [lines, setLines] = useState([]);
      const [error, setError] = useState(null);
      const [nowMs, setNowMs] = useState(() => Date.now());
      const terminal = Boolean(task) && isTaskTerminal(task.status);
      useEffect(() => {
        if (!open || !taskId) { setLines([]); setError(null); return undefined; }
        let cancelled = false;
        const load = async () => {
          try {
            const current = await api("task.get", { taskId });
            if (cancelled) return;
            setLines(Array.isArray(current.logTail) ? current.logTail : []);
            setError(null);
          } catch (requestError) { if (!cancelled) setError(requestError); }
        };
        load();
        const timer = setInterval(load, 1000);
        const clock = setInterval(() => setNowMs(Date.now()), 1000);
        return () => { cancelled = true; clearInterval(timer); clearInterval(clock); };
      }, [open, taskId]);
      const progress = (task && task.progress) || {};
      const startedMs = task ? Date.parse(task.startedAt || task.createdAt || "") : NaN;
      const elapsedSec = !terminal && Number.isFinite(startedMs) ? Math.max(0, Math.floor((nowMs - startedMs) / 1000)) : 0;
      const pct = progress.total > 0 ? Math.min(100, Math.round((Number(progress.done || 0) / Number(progress.total)) * 100)) : 0;
      const footer = h(Fragment, null,
        h(Button, { zcId: "task.dialog.minimize", onClick: onClose }, terminal ? "关闭" : "收起"),
        !terminal && onStop ? h(Button, { variant: "danger", zcId: "task.dialog.stop", disabled: Boolean(stopping), disabledReason: "正在请求停止。", onClick: onStop }, stopping ? "停止中…" : "停止任务") : null);
      return h(
        Dialog,
        { open: Boolean(open), title: (task && task.label) || "任务执行详情", onClose, width: 820, footer, zcId: "task.log.dialog" },
        error ? h(ErrorBox, { error }) : null,
        h("div", { className: "zc-task-split" },
          h("div", { className: "zc-task-split__left" },
            h("div", { className: "zc-row" },
              !terminal ? h("span", { className: "zc-taskbar__pulse", "aria-hidden": "true" }) : null,
              h("strong", null, STEP_LABELS[(task && task.status)] || (task && task.status) || "运行中")),
            h(ProgressBar, { done: progress.done || 0, total: progress.total || 0, label: `进度（${pct}%）` }),
            !terminal ? h("p", { className: "zc-muted" }, `已用时间：${formatNumber(elapsedSec)} 秒`) : h("p", null, taskResultText(task)),
            progress.current ? h("p", { className: "zc-muted" }, `当前：${progress.current}`) : null),
          h("div", { className: "zc-task-split__right" },
            h("div", { className: "zc-task-log zc-mono zc-scroll", "aria-live": "polite" },
              lines.length > 0
                ? lines.map((line, index) => h("div", { key: `${index}-${line.slice(0, 24)}`, className: "zc-task-log__line" }, line))
                : h("p", { className: "zc-muted" }, "暂无日志。")))));
    }

    function TaskBarHost(props) {
      const { activeTaskId, onTaskSettled, onDismiss } = props || {};
      const [logOpen, setLogOpen] = useState(false);
      const [stopping, setStopping] = useState(false);
      const settledRef = useRef("");
      const { task, error, refresh } = useTask(activeTaskId, {
        onUpdate: current => {
          if (!current || !isTaskTerminal(current.status)) return;
          if (settledRef.current === current.id) return;
          settledRef.current = current.id;
          if (typeof onTaskSettled === "function") onTaskSettled(current);
        },
      });

      useEffect(() => {
        if (!activeTaskId) {
          settledRef.current = "";
          setLogOpen(false);
          setStopping(false);
        } else {
          setLogOpen(true);
        }
      }, [activeTaskId]);

      useEffect(() => {
        if (error) showToast(error, { tone: "err" });
      }, [error]);

      const stop = useCallback(async () => {
        if (!task) return;
        setStopping(true);
        try {
          await api("task.cancel", { taskId: task.id });
          await refresh();
        } catch (requestError) {
          showToast(apiErrorMessage(requestError), { tone: "err" });
        } finally {
          setStopping(false);
        }
      }, [task, refresh]);

      const dismiss = useCallback(() => {
        setLogOpen(false);
        if (typeof onDismiss === "function") onDismiss();
      }, [onDismiss]);

      if (!task) return null;
      return h(
        Fragment,
        null,
        h(TaskBar, {
          task,
          stopping,
          onOpenLog: () => setLogOpen(true),
          onStop: stop,
          onDismiss: dismiss,
        }),
        h(TaskLogDialog, {
          open: logOpen, task, taskId: task.id, stopping, onStop: stop, onClose: () => setLogOpen(false),
        }),
      );
    }

    // ---- 22-workbench-chrome.js ----
    // 22 · 工作站外壳：模式轨 / 运行栏 / 状态条 + 运行快照（供各页发布）。
    // 全部中文；项目切换用自定义面板，不用原生下拉。
    var zcRunSnap = { runId: "", executed: 0, total: 0, passed: 0, failed: 0, conditional: 0, skipped: 0, passRate: null, auth: null, at: "" };
    var zcRunSnapListeners = [];

    function publishRunSnap(patch) {
      zcRunSnap = { ...zcRunSnap, ...patch };
      zcRunSnapListeners.slice().forEach(listener => listener(zcRunSnap));
    }

    function useRunSnap() {
      const [snap, setSnap] = useState(zcRunSnap);
      useEffect(() => {
        zcRunSnapListeners.push(setSnap);
        setSnap(zcRunSnap);
        return () => { zcRunSnapListeners = zcRunSnapListeners.filter(item => item !== setSnap); };
      }, []);
      return snap;
    }

    /** 左侧模式轨：只有中文标签 + 一个状态点；选中反白成纸片。 */
    function AppRail(props) {
      const { project, currentStep, onSelect, onOpenSettings } = props || {};
      return h("aside", { className: "zc-wb-rail", "aria-label": "工作模式" },
        h("div", { className: "zc-wb-rail__brand", title: "智测工坊" }, h("i", { "aria-hidden": "true" })),
        h("nav", { className: "zc-wb-rail__nav" }, STEPS.map(step => {
          const status = project ? stageStatusOf(project, step.key) : "todo";
          const cls = ["zc-wb-rail__item"];
          if (step.key === currentStep) cls.push("on");
          const markCls = ["zc-wb-rail__mark"];
          if (status === "done") markCls.push("done");
          if (status === "stale") markCls.push("stale");
          return h("button", {
            key: step.key, type: "button", className: cls.join(" "),
            "data-zc-id": "nav.step." + step.key,
            "aria-current": step.key === currentStep ? "page" : undefined,
            title: step.label + " · " + (STAGE_LABELS[status] || status),
            onClick: () => onSelect(step.key),
          },
          h("span", { className: "zc-wb-rail__label" }, step.label),
          h("span", { className: markCls.join(" "), "aria-hidden": "true" }));
        })),
        h("div", { className: "zc-wb-rail__foot" },
          h("button", {
            type: "button", className: "zc-wb-rail__item", "data-zc-id": "top.settings",
            title: "设置", onClick: () => { if (typeof onOpenSettings === "function") onOpenSettings("models"); },
          },
          h("span", { className: "zc-wb-rail__label" }, "设置"))));
    }

    /** 项目切换：按钮 + 浮层，点击空白处关闭。 */
    function ProjectSwitcher(props) {
      const { project, projects, onSelectProject, onNewProject } = props || {};
      const [open, setOpen] = useState(false);
      useEffect(() => {
        if (!open) return undefined;
        const close = () => setOpen(false);
        document.addEventListener("click", close);
        return () => document.removeEventListener("click", close);
      }, [open]);
      return h("div", { className: "zc-wb-run__projwrap" },
        h("button", {
          type: "button", className: "zc-wb-run__proj", "data-zc-id": "top.projectMenu",
          "aria-haspopup": "menu", "aria-expanded": open ? "true" : "false",
          onClick: event => { event.stopPropagation(); setOpen(value => !value); },
        },
        h("span", null, project ? (project.name || "未命名项目") : "选择项目"),
        h("span", { className: "zc-wb-run__caret", "aria-hidden": "true" }, open ? "▲" : "▼")),
        open
          ? h("div", { className: "zc-wb-run__menu", role: "menu" },
            (projects || []).map(item => h("button", {
              key: item.id, type: "button", role: "menuitem",
              className: "zc-wb-run__mi" + (project && item.id === project.id ? " on" : ""),
              "data-zc-id": "nav.project." + item.id,
              onClick: event => { event.stopPropagation(); setOpen(false); onSelectProject(item.id); },
            },
            h("span", { className: "n" }, item.name || "未命名项目"),
            h("span", { className: "m" }, stageSummaryText(item)))),
            h("div", { className: "zc-wb-run__msep" }),
            h("button", {
              type: "button", role: "menuitem", className: "zc-wb-run__mi", "data-zc-id": "nav.newProject",
              onClick: event => { event.stopPropagation(); setOpen(false); onNewProject(); },
            }, h("span", { className: "n" }, "＋ 新建项目")))
          : null);
    }

    /** 出题模式开关：源码出题 / PRD 出题，两套用例互不覆盖。 */
    function BasisSwitch(props) {
      const { project } = props || {};
      const [mode, setMode] = useState(null);
      const projectId = project && project.id ? project.id : "";
      useEffect(() => {
        let alive = true;
        if (!projectId || typeof api !== "function") return () => { alive = false; };
        api("basis.get", { projectId }).then(data => {
          if (alive) setMode(data && data.mode === "prd" ? "prd" : "code");
        }).catch(error => { console.warn("[zhice] 读取出题模式失败：", error); });
        return () => { alive = false; };
      }, [projectId]);
      const toggle = () => {
        if (!projectId || typeof api !== "function") return;
        const next = mode === "prd" ? "code" : "prd";
        api("basis.set", { projectId, mode: next }).then(() => { window.location.reload(); })
          .catch(error => { console.warn("[zhice] 切换出题模式失败：", error); });
      };
      const label = mode === null ? "模式…" : (mode === "prd" ? "PRD 出题" : "源码出题");
      return h(Button, { zcId: "top.basis", onClick: toggle, title: "切换出题模式：两套用例分开存，互不覆盖" }, label);
    }

    function RunBar(props) {
      const { project, projects, runtime, updateInfo, onSelectProject, onNewProject, onOpenUpdate } = props || {};
      const snap = useRunSnap();
      const ready = runtime && runtime.ready === true;
      const rate = snap.passRate === null || snap.passRate === undefined ? null : snap.passRate;
      return h("header", { className: "zc-wb-run" },
        h(ProjectSwitcher, { project, projects, onSelectProject, onNewProject }),
        h("span", { className: "zc-wb-run__sep" }),
        h("span", { className: "zc-wb-run__run" },
          h("span", { className: "zc-wb-run__kick" }, "运行"),
          h("b", null, snap.runId ? snap.runId.replace(/^r_/, "").replace(/_/g, " ") : "尚未运行")),
        snap.total === 0
          ? h("div", { className: "zc-wb-run__stats" }, h("span", { className: "zc-wb-run__stat" }, "先定稿用例，再开始评审"))
          : h("div", { className: "zc-wb-run__stats" },
            h("span", { className: "zc-wb-run__stat ok" }, "通过 ", h("b", null, formatNumber(snap.passed))),
            h("span", { className: "zc-wb-run__stat warn" }, "有条件 ", h("b", null, formatNumber(snap.conditional))),
            h("span", { className: "zc-wb-run__stat bad" }, "失败 ", h("b", null, formatNumber(snap.failed))),
            h("span", { className: "zc-wb-run__stat" }, "跳过 ", h("b", null, formatNumber(snap.skipped))),
            h("span", { className: "zc-wb-run__stat" }, "已执行 ", h("b", null, formatNumber(snap.executed) + " / " + formatNumber(snap.total))),
            h("span", { className: "zc-wb-run__stat " + (rate !== null && rate < 0.8 ? "bad" : "ok") },
              "通过率 ", h("b", null, typeof formatPassRate === "function" ? formatPassRate(rate) : "—"))),
        h("div", { className: "zc-wb-run__actions" },
          h(BasisSwitch, { project }),
          h(Button, {
            zcId: "top.update", onClick: onOpenUpdate, title: "检查插件更新",
            className: updateInfo && updateInfo.hasUpdate ? "zc-btn--primary" : "",
          }, updateInfo && updateInfo.hasUpdate ? "有新版本 " + (updateInfo.remoteShort || "") : "检查更新"),
          h(Button, { zcId: "top.runtime", className: ready ? "" : "zc-runtime--warn" }, ready ? "环境就绪" : "环境未就绪")));
    }

    function WorkbenchStatusBar(props) {
      const { project, step, runtime } = props || {};
      const snap = useRunSnap();
      const auth = snap.auth;
      const authLabel = auth && auth.ok === true ? "已登录" : (auth && auth.ok === false ? "登录失败" : "登录状态未知");
      const authTone = auth && auth.ok === true ? "" : (auth && auth.ok === false ? "bad" : "mute");
      return h("footer", { className: "zc-wb-status", "data-zc-id": "workbench.status" },
        h("span", null, step ? step.label : "—"),
        h("span", null, project ? h("b", null, project.name || project.id) : "未选择项目"),
        h("span", null, "已执行 ", h("b", null, formatNumber(snap.executed) + " / " + formatNumber(snap.total))),
        h("span", { className: "sp" }),
        h("span", null, h("i", { className: "dot " + authTone }), authLabel),
        h("span", null, h("i", { className: "dot " + (runtime && runtime.ready === true ? "" : "bad") }),
          runtime && runtime.ready === true ? "运行环境就绪" : "运行环境未就绪"),
        h("span", null, "工作站"));
    }

    // ---- 29-requirements.js ----
    // 29 · 需求与验收标准（AC）区：挂在「用例」页顶部，可折叠，不是第 6 个步骤。
    // 后端尚未提供 requirements.* action，因此这里只做「浏览器本地草稿」：
    //   1) 不伪造 AC，不把本地解析结果说成模型切分；
    //   2) 字段与后续接口契约对齐，接口接入后只需替换 submit 分支；
    //   3) 读不到 / 写不进 localStorage 时降级为本次会话内存，并在界面说明。
    // 预留契约（未实现）：requirements.get {projectId} → {sourceName, sourceText, acs[], confirmed, confirmedAt}
    //                   requirements.save {projectId, sourceName, sourceText, acs[]}
    //                   requirements.confirm {projectId, acIds[]}
    var REQUIREMENTS_ACTIONS = { get: null, save: null, confirm: null };
    var ZC_REQ_STORAGE_PREFIX = "zc.requirements.";
    var ZC_REQ_MAX_ACS = 200;
    var ZC_REQ_MAX_TEXT = 200000;

    function reqStorageKey(projectId) { return ZC_REQ_STORAGE_PREFIX + String(projectId || "local"); }

    function reqEmptyDraft() {
      return { sourceName: "", sourceText: "", acs: [], checked: {}, confirmed: false, confirmedAt: "" };
    }

    function reqReadDraft(projectId) {
      const key = reqStorageKey(projectId);
      try {
        if (typeof window === "undefined" || !window.localStorage) return reqEmptyDraft();
        const raw = window.localStorage.getItem(key);
        if (!raw) return reqEmptyDraft();
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return reqEmptyDraft();
        return {
          sourceName: insightTextOf(parsed.sourceName),
          sourceText: insightTextOf(parsed.sourceText).slice(0, ZC_REQ_MAX_TEXT),
          acs: Array.isArray(parsed.acs) ? parsed.acs.filter(item => item && insightTextOf(item.text)) : [],
          checked: parsed.checked && typeof parsed.checked === "object" ? parsed.checked : {},
          confirmed: parsed.confirmed === true,
          confirmedAt: insightTextOf(parsed.confirmedAt),
        };
      } catch (error) {
        console.warn("[zhice] 读取需求草稿失败，本次按空草稿处理：", error);
        return reqEmptyDraft();
      }
    }

    function reqWriteDraft(projectId, draft) {
      try {
        if (typeof window === "undefined" || !window.localStorage) return false;
        window.localStorage.setItem(reqStorageKey(projectId), JSON.stringify({
          sourceName: draft.sourceName, sourceText: draft.sourceText.slice(0, ZC_REQ_MAX_TEXT),
          acs: draft.acs, checked: draft.checked, confirmed: draft.confirmed, confirmedAt: draft.confirmedAt,
        }));
        return true;
      } catch (error) {
        console.warn("[zhice] 保存需求草稿失败（可能是浏览器存储已满）：", error);
        return false;
      }
    }

    /**
     * 本地切分：只按行/空行与列表符号做结构切分，不改写文字。
     * 这样界面可以诚实地说“本地切分”，而不是冒充模型理解。
     */
    function reqSplitAcs(text) {
      // 不能用 insightTextOf：它会压平换行，导致多段需求只切出一条。
      const source = String(text == null ? "" : text).replace(/\r\n?/g, "\n");
      if (!source.trim()) return [];
      const lines = source.split("\n");
      const bullet = /^\s*(?:[-*•]|\d{1,3}[.)、]|AC[-\s]?\d{1,3}[:：.]?)\s*(.+)$/i;
      const picked = [];
      let inFence = false;
      lines.forEach(line => {
        const trimmed = line.trim();
        if (trimmed.startsWith("```")) { inFence = !inFence; return; }
        if (inFence || !trimmed) return;
        if (/^#{1,6}\s/.test(trimmed)) return;
        const match = bullet.exec(trimmed);
        if (match && match[1]) { picked.push(match[1].trim()); return; }
        if (/^(需求|验收|AC|Given|When|Then)/i.test(trimmed)) picked.push(trimmed);
      });
      let items = picked;
      if (items.length === 0) {
        items = source.split(/\n\s*\n/).map(part => part.replace(/\s+/g, " ").trim())
          .filter(part => part.length >= 6 && !/^#{1,6}\s/.test(part));
      }
      return items.slice(0, ZC_REQ_MAX_ACS).map((text, index) => ({
        id: "AC-" + String(index + 1).padStart(2, "0"),
        text: text.length > 500 ? text.slice(0, 500) + "…" : text,
      }));
    }

    /** 把 requirements.importDoc 的草稿映射成面板草稿：勾选按服务端结果保留，确认状态一律重置。 */
    function reqDraftFromDoc(data, fileName) {
      const acs = Array.isArray(data && data.acs) ? data.acs.filter(item => item && insightTextOf(item.text)) : [];
      const checked = {};
      acs.forEach(item => { checked[item.id] = item.checked !== false; });
      return {
        sourceName: insightTextOf(data && data.sourceName) || fileName || "",
        sourceText: insightTextOf(data && data.sourceText).slice(0, ZC_REQ_MAX_TEXT),
        acs, checked, confirmed: false, confirmedAt: "",
      };
    }

    /** 覆盖率：比例 + 未覆盖 AC 清单；AC 文字从面板草稿里取，取不到就说取不到，不编。 */
    function reqCoverageView(coverage, acs) {
      const total = Number(coverage && coverage.total) || 0;
      const covered = Number(coverage && coverage.covered) || 0;
      const rate = coverage && typeof coverage.rate === "number" ? coverage.rate : 0;
      const uncovered = coverage && Array.isArray(coverage.uncovered) ? coverage.uncovered : [];
      const byId = new Map((Array.isArray(acs) ? acs : []).map(item => [item.id, item.text]));
      if (total === 0) return h("p", { className: "zc-field__hint" }, "勾选的验收标准为 0 条，覆盖率暂时无法计算。");
      return h(Fragment, null,
        h("p", { "data-zc-id": "design.coverage.rate" },
          "覆盖 " + formatNumber(Math.round(rate * 100)) + "%：" + formatNumber(covered) + " / " + formatNumber(total) + " 条勾选的 AC 有用例引用"),
        uncovered.length === 0
          ? h("p", { className: "zc-field__hint" }, "勾选的 AC 都有用例覆盖。")
          : h(Fragment, null,
            h("p", { className: "zc-field__hint" }, "还没覆盖 " + formatNumber(uncovered.length) + " 条，补用例时先看这些："),
            h("ul", { className: "zc-col", "data-zc-id": "design.coverage.uncovered" },
              uncovered.slice(0, 8).map(id => h("li", { key: id }, id + " " + (byId.get(id) || "（当前草稿里没有这条 AC 的文字）")))),
            uncovered.length > 8 ? h("p", { className: "zc-muted" }, "还有 " + formatNumber(uncovered.length - 8) + " 条没有列出。") : null),
        coverage && Array.isArray(coverage.casesWithoutAc) && coverage.casesWithoutAc.length > 0
          ? h("p", { className: "zc-field__hint" }, "另有 " + formatNumber(coverage.casesWithoutAc.length) + " 条用例没有挂任何 AC。")
          : null);
    }

    function RequirementsPanel(props) {
      const { project } = props || {};
      const projectId = project && project.id ? project.id : "";
      const [open, setOpen] = useState(false);
      const [draft, setDraft] = useState(() => reqReadDraft(projectId));
      const [pasted, setPasted] = useState("");
      const [notice, setNotice] = useState("");
      const [importing, setImporting] = useState(false);
      const [coverage, setCoverage] = useState(null);
      const [coverageError, setCoverageError] = useState(null);
      const [coverageTick, setCoverageTick] = useState(0);
      const fileRef = useRef(null);

      useEffect(() => {
        let alive = true;
        setDraft(reqReadDraft(projectId));
        setPasted("");
        setNotice("");
        if (!projectId || typeof api !== "function") return () => { alive = false; };
        // 项目里已经存过就覆盖本地草稿；读不到就继续用本地，界面不报错。
        api("requirements.get", { projectId }).then(data => {
          if (!alive || !data || !Array.isArray(data.acs) || data.acs.length === 0) return;
          const checked = {};
          data.acs.forEach(item => { checked[item.id] = item.checked !== false; });
          setDraft({ sourceName: data.sourceName || "", sourceText: data.sourceText || "", acs: data.acs, checked, confirmed: false, confirmedAt: "" });
        }).catch(error => { console.warn("[zhice] 读取项目需求失败，改用本地草稿：", error); });
        return () => { alive = false; };
      }, [projectId]);

      // 覆盖率单独取，失败不影响需求编辑；只读接口，改动后按需刷新。
      useEffect(() => {
        let alive = true;
        if (!projectId || typeof api !== "function") { setCoverage(null); setCoverageError(null); return () => { alive = false; }; }
        api("design.coverage", { projectId })
          .then(data => { if (alive) { setCoverage(data || null); setCoverageError(null); } })
          .catch(error => { if (alive) { setCoverage(null); setCoverageError(error); } });
        return () => { alive = false; };
      }, [projectId, coverageTick]);

      const acs = Array.isArray(draft.acs) ? draft.acs : [];
      const checkedCount = acs.filter(item => draft.checked[item.id] === true).length;
      const confirmed = draft.confirmed === true && checkedCount > 0;
      // 写项目优先、本地兜底：远端失败也保住本机草稿，不丢用户输入。
      const pushRemote = next => {
        if (!projectId || typeof api !== "function") return;
        const list = (Array.isArray(next.acs) ? next.acs : []).map(item => ({ id: item.id, text: item.text, checked: next.checked[item.id] === true }));
        api("requirements.save", { projectId, sourceName: next.sourceName, sourceText: next.sourceText, acs: list })
          .catch(error => {
            console.warn("[zhice] 写入项目需求失败，已保留本地草稿：", error);
            setNotice("已存在本机，但写入项目失败；换设备或换浏览器看不到这份需求。");
          });
      };
      const commit = next => {
        setDraft(next);
        const saved = reqWriteDraft(projectId, next);
        if (!saved) setNotice("浏览器本地存储不可用，本次改动只在当前页面有效。");
        pushRemote(next);
        setCoverageTick(value => value + 1);
        return saved;
      };
      const applyText = (text, sourceName) => {
        const trimmed = String(text == null ? "" : text).replace(/\r\n?/g, "\n").trim();
        if (!trimmed) { setNotice("先把需求内容粘贴或导入，再点解析。"); return; }
        const list = reqSplitAcs(trimmed);
        if (list.length === 0) { setNotice("没有识别到可切分的条目，检查是否每行一条，或用空行分段。"); return; }
        const checked = {};
        list.forEach(item => { checked[item.id] = true; });
        setNotice("已本地切分为 " + formatNumber(list.length) + " 条，未调用模型，请逐条核对。");
        commit({ ...draft, sourceName: sourceName || draft.sourceName, sourceText: trimmed.slice(0, ZC_REQ_MAX_TEXT), acs: list, checked, confirmed: false, confirmedAt: "" });
      };
      const applyImported = (data, fileName) => {
        const next = reqDraftFromDoc(data, fileName);
        if (next.acs.length === 0) {
          setNotice("文档读到了正文，但没有识别出验收标准；可以把关键条目粘贴到下面再解析。");
          return;
        }
        const saved = commit(next);
        setNotice("已从 " + fileName + " 解析出 " + formatNumber(next.acs.length) + " 条草稿" + (saved ? "" : "（只存在本机）") + "，请逐条核对。");
      };
      const onPickFile = event => {
        const file = event && event.target && event.target.files ? event.target.files[0] : null;
        if (event.target) event.target.value = "";
        if (!file) return;
        if (!projectId || typeof api !== "function") { setNotice("没有打开项目时只能粘贴正文；文件导入需要连到项目。"); return; }
        const reader = new FileReader();
        reader.onerror = () => setNotice("文件读取失败，可以改用粘贴。");
        // docx 是二进制，只能交给服务端解包；md/txt 也走同一入口，解析规则保持一致。
        reader.onload = () => {
          const raw = String(reader.result || "");
          const comma = raw.indexOf(",");
          const contentBase64 = comma >= 0 ? raw.slice(comma + 1) : "";
          if (!contentBase64) { setNotice("文件内容是空的，可以改用粘贴。"); return; }
          setImporting(true);
          api("requirements.importDoc", { projectId, fileName: file.name, contentBase64 })
            .then(data => applyImported(data, file.name))
            .catch(error => setNotice(apiErrorMessage(error) || "文档解析失败，可以改用粘贴正文。"))
            .finally(() => setImporting(false));
        };
        reader.readAsDataURL(file);
      };
      const toggle = id => commit({ ...draft, checked: { ...draft.checked, [id]: !(draft.checked[id] === true) }, confirmed: false, confirmedAt: "" });
      const toggleAll = next => {
        const checked = {};
        acs.forEach(item => { checked[item.id] = next; });
        commit({ ...draft, checked, confirmed: false, confirmedAt: "" });
      };
      const confirm = () => {
        if (checkedCount === 0) { setNotice("至少要勾选 1 条 AC 才能确认。"); return; }
        const at = new Date().toISOString();
        commit({ ...draft, confirmed: true, confirmedAt: at });
        setNotice("已确认 " + formatNumber(checkedCount) + " 条 AC，生成用例时会作为出题依据。");
      };
      const clear = () => {
        commit(reqEmptyDraft());
        setPasted("");
        setNotice("已清空本地草稿。");
      };

      const summary = acs.length === 0
        ? "还没有导入需求；用例预期将缺少依据"
        : (confirmed
          ? "已确认 " + formatNumber(checkedCount) + " / " + formatNumber(acs.length) + " 条 AC"
          : "已切分 " + formatNumber(acs.length) + " 条，待勾选确认");
      const badge = draft.confirmed && checkedCount > 0 ? "已确认（本地）" : (acs.length > 0 ? "未确认" : "空");

      return h("section", { className: "zc-req" + (open ? " zc-req--open" : ""), "data-zc-id": "design.requirements" },
        h("button", {
          type: "button", className: "zc-req__head", "data-zc-id": "design.requirements.toggle",
          "aria-expanded": open ? "true" : "false", onClick: () => setOpen(value => !value),
        },
        h("span", { className: "zc-req__icon", "aria-hidden": "true" }, "AC"),
        h("span", { className: "zc-col", style: { gap: 0 } },
          h("span", { className: "zc-req__title" }, "需求与验收标准"),
          h("span", { className: "zc-req__sub" }, summary)),
        h("span", { className: "zc-spacer" }),
        h("span", { className: "zc-req__badge" }, badge),
        h("span", { className: "zc-req__badge" }, projectId ? "项目存储" : "本地草稿"),
        h("span", { className: "zc-req__caret", "aria-hidden": "true" }, "›")),
        open
          ? h("div", { className: "zc-req__body" },
            h("div", { className: "zc-col", "data-zc-id": "design.requirements.source" },
              h("p", { className: "zc-field__hint" }, "导入 PRD / 用户故事（.docx、.md、.txt），或直接粘贴验收标准。docx 与文件导入在服务端解析成草稿，粘贴的正文仍在本机按行切分；都不调用模型。"),
              h("div", { className: "zc-row" },
                h(Button, {
                  zcId: "design.requirements.upload", disabled: importing, disabledReason: "正在解析文件，请稍候。",
                  onClick: () => { if (fileRef.current) fileRef.current.click(); },
                }, importing ? "解析中…" : "选择文件…"),
                h("input", {
                  type: "file", accept: ".docx,.md,.markdown,.txt,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document", ref: fileRef,
                  style: { display: "none" }, onChange: onPickFile, "data-zc-id": "design.requirements.file",
                }),
                draft.sourceName ? h("span", { className: "zc-muted zc-truncate" }, draft.sourceName) : null,
                h("span", { className: "zc-spacer" }),
                h(Button, { variant: "text", zcId: "design.requirements.clear", onClick: clear }, "清空")),
              h("textarea", {
                className: "zc-input zc-req__textarea", value: pasted, "data-zc-id": "design.requirements.paste",
                placeholder: "例：\n- AC-1 使用有效邮箱与密码可登录，登录后进入账户页\n- AC-2 登录失败时提示错误并停留在登录页",
                "aria-label": "粘贴验收标准",
                onChange: event => setPasted(event.target.value),
              }),
              h("div", { className: "zc-row" },
                h(Button, {
                  variant: "primary", zcId: "design.requirements.parse",
                  disabled: !pasted.trim(), disabledReason: "先粘贴需求内容。",
                  onClick: () => applyText(pasted, draft.sourceName),
                }, "解析为 AC 清单"),
                h("span", { className: "zc-muted", style: { fontSize: "var(--zc-fs-xs)" } },
                  "切分规则：列表项 / AC 开头 / 空行分段")),
              notice ? h("p", { className: "zc-field__hint", "data-zc-id": "design.requirements.notice" }, notice) : null),
            h("div", { className: "zc-col", "data-zc-id": "design.requirements.acs" },
              h("div", { className: "zc-row" },
                h("span", { className: "zc-section-head__title" }, "AC 清单"),
                h("span", { className: "zc-muted", style: { fontSize: "var(--zc-fs-xs)" } },
                  formatNumber(checkedCount) + " / " + formatNumber(acs.length)),
                h("span", { className: "zc-spacer" }),
                h(Button, { variant: "text", zcId: "design.requirements.all", onClick: () => toggleAll(true), disabled: acs.length === 0, disabledReason: "还没有 AC。" }, "全选"),
                h(Button, { variant: "text", zcId: "design.requirements.none", onClick: () => toggleAll(false), disabled: acs.length === 0, disabledReason: "还没有 AC。" }, "全不选")),
              acs.length === 0
                ? h("div", { className: "zc-req__drop" }, "导入或粘贴后会在这里列出 AC，每条都可单独勾选")
                : h("div", { className: "zc-req__list", role: "group", "aria-label": "AC 清单" },
                  acs.map(item => h("label", { key: item.id, className: "zc-req__item", "data-zc-id": "design.requirements.ac" },
                    h("input", {
                      type: "checkbox", className: "zc-check__input", checked: draft.checked[item.id] === true,
                      onChange: () => toggle(item.id), "aria-label": "确认 " + item.id,
                    }),
                    h("span", { className: "zc-req__id" }, item.id),
                    h("span", { className: "zc-req__text" }, item.text)))),
              h("div", { className: "zc-row" },
                h(Button, {
                  variant: "primary", zcId: "design.requirements.confirm", onClick: confirm,
                  disabled: checkedCount === 0, disabledReason: "至少勾选 1 条 AC。",
                }, confirmed ? "重新确认" : "确认所选 AC"),
                h(Button, {
                  zcId: "design.requirements.copy", disabled: acs.length === 0, disabledReason: "还没有 AC。",
                  onClick: () => {
                    const text = acs.filter(item => draft.checked[item.id] === true).map(item => item.id + " " + item.text).join("\n");
                    if (typeof navigator !== "undefined" && navigator.clipboard) {
                      navigator.clipboard.writeText(text).then(() => setNotice("已复制到剪贴板。"))
                        .catch(error => { console.warn("[zhice] 复制失败：", error); setNotice("复制失败，可以手动选中复制。"); });
                    } else setNotice("当前环境不支持剪贴板，可以手动选中复制。");
                  },
                }, "复制已选")),
              confirmed
                ? h("p", { className: "zc-field__hint" }, "确认时间 " + formatTime(draft.confirmedAt) + "；该确认只存在本机浏览器，不会写入项目数据。")
                : null),
            h("div", { className: "zc-col", "data-zc-id": "design.coverage" },
              h("div", { className: "zc-row" },
                h("span", { className: "zc-section-head__title" }, "需求覆盖"),
                h("span", { className: "zc-spacer" }),
                h(Button, {
                  variant: "text", zcId: "design.coverage.refresh",
                  onClick: () => setCoverageTick(value => value + 1),
                }, "刷新")),
              coverageError
                ? h("p", { className: "zc-field__hint" }, "覆盖率读取失败：" + (apiErrorMessage(coverageError) || "稍后重试。"))
                : (coverage ? reqCoverageView(coverage, acs) : h("p", { className: "zc-muted" }, "正在计算覆盖率…"))))
          : null);
    }

    // ---- 30a-config-setup.js ----
    // 开场动作编辑：一行一条，登录之后、生成步骤与执行用例之前先执行。
    // 支持 goto / click / fill / select / press；不认识的行会被忽略并在下方提示数量。
    const SETUP_LINE_OPS = ["goto", "click", "fill", "select", "press"];

    /** 动作数组 → 文本（用于回显已有配置）。 */
    function setupTextOf(actions) {
      const list = Array.isArray(actions) ? actions : [];
      return list.map(action => {
        const op = String(action.op || "");
        if (op === "goto") return "goto " + String(action.path || "");
        const base = op + " " + String(action.selector || "");
        return action.value ? base + " = " + String(action.value) : base;
      }).join("\n");
    }

    /** 文本 → 动作数组；最多 12 条，与服务端上限一致。 */
    function setupActionsOfText(text) {
      const out = [];
      for (const raw of String(text || "").split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith("#")) continue;
        const space = line.indexOf(" ");
        const op = (space < 0 ? line : line.slice(0, space)).toLowerCase();
        if (!SETUP_LINE_OPS.includes(op)) continue;
        const rest = space < 0 ? "" : line.slice(space + 1).trim();
        if (op === "goto") {
          if (rest) out.push({ op, path: rest });
          continue;
        }
        const eq = rest.indexOf("=");
        const selector = (eq < 0 ? rest : rest.slice(0, eq)).trim();
        if (!selector) continue;
        const action = { op, selector };
        if (eq >= 0) action.value = rest.slice(eq + 1).trim();
        out.push(action);
      }
      return out.slice(0, 12);
    }

    function SetupEditor(props) {
      const { value, onChange } = props || {};
      const parsed = setupActionsOfText(value);
      const written = String(value || "").split(/\r?\n/).filter(line => line.trim()).length;
      return h("div", { className: "zc-stack", "data-zc-id": "cfg.setup" },
        h("p", { className: "zc-muted" }, "一行一条：登录之后、每条用例执行前先跑这几步，把页面带到目标状态（例如先把商品加入购物车）。"),
        h("textarea", {
          className: "zc-input", rows: 4, value: value || "", "data-zc-id": "cfg.setupText",
          "aria-label": "开场动作",
          placeholder: "goto /checkout\nclick [data-test=add-to-cart]\nfill #email = customer@example.com",
          onChange: event => { if (typeof onChange === "function") onChange(event.target.value); },
        }),
        h("div", { className: "zc-row" },
          h("span", { className: "zc-muted" },
            `已识别 ${formatNumber(parsed.length)} 条 / 写了 ${formatNumber(written)} 行；支持 goto、click、fill、select、press，写法如 fill #email = 值`),
          h("span", { className: "zc-spacer" }),
          written > 0
            ? h(Button, { variant: "text", zcId: "cfg.setupClear", onClick: () => { if (typeof onChange === "function") onChange(""); } }, "清空")
            : null),
        written > 0 && parsed.length < written
          ? h("p", { className: "zc-field__hint", "data-zc-id": "cfg.setupIgnored" },
            `有 ${formatNumber(written - parsed.length)} 行没被识别，会被忽略：只认上面那 5 种开头。`)
          : null);
    }

    // ---- 30b-config-advanced.js ----
    // 30b · 配置页的两块折叠区：「接口登录（可选）」与「高级选项（门禁与超时策略）」。
    // 从 30-config.js 拆出来（那边正好 500 行上限，R7）；仍共享同一个 factory 作用域。

    /** 当前登录方式的一句话结论：没填接口地址就按页面登录，不猜。 */
    function loginModeSummaryOf(loginPath, loginMode) {
      const path = String(loginPath || "").trim();
      if (!path) return "当前：页面登录（执行器会打开登录页填账号密码）；填了下面的接口地址就改为接口登录。";
      return "当前：接口登录（POST " + path + "，" + (loginMode === "form" ? "form-urlencoded 表单" : "JSON body") + "）。";
    }

    /** 接口登录：只有「没有前端登录页、只能调接口拿凭据」的系统才需要填。 */
    function ConfigLoginSection(props) {
      const { values, update } = props || {};
      return h("details", { className: "zc-details", "data-zc-id": "cfg.loginSection" },
        h("summary", { className: "zc-details__summary" }, "接口登录（可选：被测系统没有登录页时才需要）"),
        h("div", { className: "zc-col" },
          h("p", { className: "zc-muted" }, "留空就是页面登录：执行器自己打开登录页、填下面的账号密码。只有被测系统没有登录页、只能调接口换 token 时，才填这里的地址与请求体格式。"),
          h("p", { className: "zc-field__hint", "data-zc-id": "cfg.loginSummary" }, loginModeSummaryOf(values.loginPath, values.loginMode)),
          h("div", { className: "zc-grid-2" },
            h(Field, { label: "接口登录地址", hint: `相对前端地址，例如 /api/auth/login；来源：${LOGIN_SOURCE_LABELS[values.loginSource] || LOGIN_SOURCE_LABELS.manual}` },
              h(TextInput, {
                value: values.loginPath, zcId: "cfg.loginPath", ariaLabel: "接口登录地址", placeholder: "/api/auth/login",
                onChange: event => update({ loginPath: event.target.value }),
              })),
            h(Field, { label: "请求体格式", hint: "按接口要求选；它只决定请求怎么编码，不是“要不要登录”。" },
              h(Select, {
                value: values.loginMode, zcId: "cfg.loginMode", ariaLabel: "请求体格式",
                options: [{ value: "json", label: "JSON body" }, { value: "form", label: "表单（form-urlencoded）" }],
                onChange: event => update({ loginMode: event.target.value }),
              }))),
          String(values.loginPath || "").trim()
            ? h(Button, { variant: "text", zcId: "cfg.loginClear", onClick: () => update({ loginPath: "" }) }, "改回页面登录")
            : null));
    }

    /** 高级选项：门禁、用例模式、超时与自动登录；开场动作收在最后，默认折叠。 */
    function ConfigAdvancedSection(props) {
      // numberField / radioGroup 是 ConfigPage 里的局部渲染函数（依赖 errors 与 update），必须由调用方传进来。
      const { values, update, numberField, radioGroup } = props || {};
      return h("details", { className: "zc-details", "data-zc-id": "cfg.advancedSection" },
        h("summary", { className: "zc-details__summary" }, "高级选项（门禁、用例模式与超时策略）"),
        h("div", { className: "zc-stack" },
          radioGroup("门禁", "cfg.gate", "zc-gate", "gate", GATE_OPTIONS),
          radioGroup("用例模式", "cfg.caseMode", "zc-case-mode", "caseMode", CASE_MODE_OPTIONS),
          h("div", { className: "zc-row" },
            numberField("单条用例超时（秒）", "reviewTimeoutSec", "cfg.reviewTimeout"),
            numberField("失败重试（次）", "retries", "cfg.retries"),
            h(Field, { label: "自动登录" },
              h(Switch, {
                checked: values.autoLogin, zcId: "cfg.autoLogin", ariaLabel: "自动登录",
                onChange: next => update({ autoLogin: next }),
              }, values.autoLogin ? "开" : "关"))),
          h("details", { className: "zc-details", "data-zc-id": "cfg.setupSection" },
            h("summary", { className: "zc-details__summary" }, "开场动作（只有需要前置状态时才写）"),
            h("div", { className: "zc-stack" },
              h(SetupEditor, { value: values.setupText, onChange: next => update({ setupText: next }) }),
              h("p", { className: "zc-field__hint" },
                "它是执行器用的前置脚本，给会写选择器的人：不清楚就留空，留空表示不执行任何开场动作；写错的选择器只会让日志提示“开场动作失败”，不会改变用例结论。")))));
    }

    // ---- 30-config.js ----
    // T28 配置页（S1）：项目表单、源码选择、连接检查、策略设置与保存入口。
    // 源文件由构建脚本拼进同一个 factory 作用域，不写 import/export。
    /** S1 标题行的「保存」按钮通过这个文件级引用提交表单，20-shell 不参与。 */
    var CONFIG_FORM_REF = { submit: null };
    /** 表单状态：标题行的「保存」按钮据此显示未保存提示与可用条件。 */
    var zcConfigState = { ready: false, dirty: false, valid: false, saving: false };
    var zcConfigListeners = [];
    function publishConfigState(patch) {
      zcConfigState = { ...zcConfigState, ...patch };
      zcConfigListeners.slice().forEach(listener => listener(zcConfigState));
    }
    function useConfigState() {
      const [state, setState] = useState(zcConfigState);
      useEffect(() => {
        zcConfigListeners.push(setState); setState(zcConfigState);
        return () => { zcConfigListeners = zcConfigListeners.filter(listener => listener !== setState); };
      }, []);
      return state;
    }
    var LOGIN_SOURCE_LABELS = Object.freeze({ manual: "手动填写", probe: "探测得到", scan: "接口扫描识别" });
    var GATE_OPTIONS = Object.freeze([
      { value: "warn", label: "仅提示", hint: "接口测试有失败时，评审照常进行，报告中标注风险。" },
      { value: "strict", label: "严格", hint: "接口测试有失败时，必须填写放行理由才能评审。" },
      { value: "off", label: "关闭", hint: "不看接口测试结果。" },
    ]);
    var CASE_MODE_OPTIONS = Object.freeze([
      { value: "fast", label: "快速", hint: "每个页面调用一次模型，速度快、花费少。" },
      { value: "deep", label: "深度", hint: "模型会自己读取源码文件再写用例，更贴近真实逻辑，耗时和花费是快速模式的 3～5 倍。" },
    ]);
    /** 把 project.get 的返回摊平成表单值；数字字段用字符串保存，方便编辑。 */
    function configValuesFrom(initial) {
      const project = initial && typeof initial === "object" ? initial : {};
      const target = project.target || {}; const login = target.login || {};
      const policy = project.policy || {}; const source = project.source || {};
      return {
        name: project.name || "", sourceKind: source.kind === "zip" ? "zip" : "dir",
        sourcePath: source.path || "", uploadId: "", uploadName: "", uploadSize: 0,
        uploadPercent: 0, uploadBusy: false, uploadError: "",
        frontendUrl: target.frontendUrl || "", backendUrl: target.backendUrl || "",
        username: login.username || "", password: "",
        setupText: setupTextOf(target.setup), loginPath: login.path || "", loginMode: login.mode === "form" ? "form" : "json",
        loginSource: login.source || "manual", gate: policy.gate || "warn",
        caseMode: policy.caseMode === "deep" ? "deep" : "fast",
        reviewTimeoutSec: String(typeof policy.reviewTimeoutSec === "number" ? policy.reviewTimeoutSec : 60),
        retries: String(typeof policy.retries === "number" ? policy.retries : 1),
        autoLogin: policy.autoLogin !== false,
      };
    }
    function isHttpUrlText(value) {
      try {
        const url = new URL(String(value).trim());
        return url.protocol === "http:" || url.protocol === "https:";
      } catch (error) {
        // 解析失败就是地址不合法，由调用方转成字段错误。
        return false;
      }
    }
    /** 与后端一致：Windows 盘符、UNC 路径或 POSIX 绝对路径。 */
    function isAbsoluteDirPath(value) {
      const text = String(value).trim(); if (!text) return false;
      if (/^[a-zA-Z]:[\\/]/.test(text) || text.startsWith("\\\\")) return true;
      return text.startsWith("/");
    }
    function validateConfigValues(values, mode) {
      const errors = {};
      const name = values.name.trim();
      if (!name) errors.name = "请填写项目名称。";
      else if ([...name].length > 40) errors.name = "项目名称最多 40 个字符。";
      if (!isHttpUrlText(values.frontendUrl)) errors.frontendUrl = "前端地址必须以 http:// 或 https:// 开头。";
      if (values.backendUrl.trim() && !isHttpUrlText(values.backendUrl)) {
        errors.backendUrl = "后端地址必须以 http:// 或 https:// 开头，或留空。";
      }
      if (mode === "create") {
        if (values.sourceKind === "zip" && !values.uploadId) errors.sourcePath = "请先上传源码 ZIP 文件。";
        else if (values.sourceKind !== "zip" && !values.sourcePath.trim()) errors.sourcePath = "请选择源码目录。";
        else if (values.sourceKind !== "zip" && !isAbsoluteDirPath(values.sourcePath)) {
          errors.sourcePath = "源码目录必须是绝对路径。";
        }
      }
      const timeout = Number(values.reviewTimeoutSec);
      if (!Number.isInteger(timeout) || timeout < 5 || timeout > 600) {
        errors.reviewTimeoutSec = "单条用例超时必须是 5～600 之间的整数。";
      }
      const retries = Number(values.retries);
      if (!Number.isInteger(retries) || retries < 0 || retries > 3) {
        errors.retries = "失败重试次数必须是 0～3 之间的整数。";
      }
      return { errors, valid: Object.keys(errors).length === 0 };
    }
    /** 创建与更新使用不同的参数结构（见 6.4 节）。 */
    function configPayload(values, mode) {
      const frontendUrl = values.frontendUrl.trim();
      const backendUrl = values.backendUrl.trim();
      if (mode === "create") {
        const payload = {
          name: values.name.trim(),
          source: values.sourceKind === "zip"
            ? { kind: "zip", uploadId: values.uploadId }
            : { kind: "dir", path: values.sourcePath.trim() },
          frontendUrl, backendUrl, username: values.username.trim(),
        };
        if (values.password) payload.password = values.password;
        return payload;
      }
      const patch = {
        name: values.name.trim(),
        target: {
          frontendUrl, backendUrl,
          login: { username: values.username.trim(), path: values.loginPath.trim(), mode: values.loginMode }, setup: setupActionsOfText(values.setupText),
        },
        policy: {
          gate: values.gate, caseMode: values.caseMode,
          reviewTimeoutSec: Number(values.reviewTimeoutSec), retries: Number(values.retries),
          autoLogin: Boolean(values.autoLogin),
        },
      };
      if (values.password) patch.password = values.password;
      return patch;
    }
    /** 解析上传路由的 { ok, data } / { ok, error } 响应。 */
    function parseUploadResponse(request) {
      let body = null;
      try {
        body = JSON.parse(request.responseText || "{}");
      } catch (error) {
        return { ok: false, message: "上传失败：服务器返回的内容无法解析，请重试。" };
      }
      if (body && body.ok === true && body.data && body.data.uploadId) return { ok: true, data: body.data };
      const detail = body && body.error ? body.error : {};
      return { ok: false, message: apiErrorMessage(new ZcApiError(
        detail.code || "INTERNAL", detail.message || "上传没有成功，请重试。", detail.hint || "", request.status,
      )) };
    }
    /** 单选按钮：复用 zc-check 样式，原生 input 保证键盘可用。 */
    function RadioOption({ name, value, checked, onChange, disabled, zcId, children }) {
      return h("label", { className: "zc-check" },
        h("input", {
          type: "radio", className: "zc-check__input", name, value, checked: Boolean(checked),
          disabled: Boolean(disabled), "data-zc-id": zcId, onChange: disabled ? undefined : onChange,
        }),
        h("span", { className: "zc-check__label" }, children));
    }
    function ConfigSection({ title, hint, children }) {
      return h("section", { className: "zc-card-section" },
        h("h3", { className: "zc-card-section__title" }, title),
        hint ? h("p", { className: "zc-field__hint" }, hint) : null,
        h("div", { className: "zc-col" }, children));
    }
    function ConnectionRow(props) {
      const { label, text, detail, bad } = props || {};
      return h("div", { className: "zc-row", "data-zc-id": "cfg.connection.row" },
        h("span", { className: "zc-field__label-text" }, label),
        h("span", { className: bad ? "zc-field__error" : "zc-muted" }, text),
        detail ? h("span", { className: "zc-field__error" }, detail) : null);
    }

    /** 连接检查的三行结果；只有失败行用错误色，并把建议一起显示。 */
    function connectionRows(result, initial) {
      if (!result) {
        const last = initial && initial.target && initial.target.login ? initial.target.login.lastCheck : null;
        const text = last
          ? `上次检查：${formatTime(last.at)} · ${last.ok ? "登录成功" : "登录失败"}${last.detail ? ` · ${last.detail}` : ""}`
          : "还没检查过连接。建议先测试连接，确认地址与账号有效。";
        return [h("p", { key: last ? "last" : "none", className: "zc-muted" }, text)];
      }
      const frontend = result.frontend || {};
      const backend = result.backend;
      const login = result.login;
      const rows = [h(ConnectionRow, {
        key: "frontend", label: "前端", bad: frontend.ok !== true,
        text: frontend.ok === true ? `可访问 · HTTP ${frontend.status || "—"} · ${frontend.ms || 0} ms` : "无法访问",
        detail: frontend.ok === true ? "" : (frontend.detail || "请确认前端地址正确、服务已启动。"),
      })];
      rows.push(backend
        ? h(ConnectionRow, {
          key: "backend", label: "后端", bad: backend.ok !== true,
          text: backend.ok === true ? `可访问 · HTTP ${backend.status || "—"} · ${backend.ms || 0} ms` : `无法访问（HTTP ${backend.status || "—"}）`,
          detail: backend.ok === true ? "" : "请确认后端服务已启动、地址正确。",
        })
        : h(ConnectionRow, { key: "backend", label: "后端", text: "未填写后端地址（接口测试需要）" }));
      rows.push(login
        ? h(ConnectionRow, {
          key: "login", label: "登录", bad: login.ok !== true,
          text: login.ok === true ? `成功 · POST ${login.path || "/"}` : "登录失败",
          detail: login.ok === true ? "" : (login.detail || "请核对用户名密码，或手动填写登录接口。"),
        })
        : h(ConnectionRow, { key: "login", label: "登录", text: "没有填写用户名或没有保存密码，跳过登录检查。" }));
      return rows;
    }
    function ProjectForm({ initial, mode, onSubmit, onCancel, formRef, ctx, onTestConnection }) {
      const isCreate = mode === "create";
      const [values, setValues] = useState(() => configValuesFrom(initial));
      const [errors, setErrors] = useState({}); const [topError, setTopError] = useState(null);
      const [saving, setSaving] = useState(false); const [dirty, setDirty] = useState(false);
      const [pickerOpen, setPickerOpen] = useState(false); const [checking, setChecking] = useState(false);
      const [checkResult, setCheckResult] = useState(null); const [checkError, setCheckError] = useState(null);
      const fileRef = useRef(null);
      const baselineRef = useRef(JSON.stringify(configValuesFrom(initial)));
      const projectId = initial && initial.id ? initial.id : "";
      const update = changes => setValues(previous => ({ ...previous, ...changes }));
      const validation = validateConfigValues(values, mode);

      useEffect(() => {
        const next = configValuesFrom(initial);
        setValues(next);
        baselineRef.current = JSON.stringify(next);
        setDirty(false); setErrors({}); setTopError(null); setCheckResult(null); setCheckError(null);
      }, [initial && initial.id, initial && initial.updatedAt, mode]);
      useEffect(() => { setDirty(JSON.stringify(values) !== baselineRef.current); }, [values]);
      useEffect(() => {
        if (formRef !== CONFIG_FORM_REF) return undefined;
        publishConfigState({ ready: true, dirty, valid: validation.valid, saving });
        return undefined;
      }, [formRef, dirty, validation.valid, saving]);
      useEffect(() => {
        if (formRef !== CONFIG_FORM_REF) return undefined;
        return () => { publishConfigState({ ready: false, dirty: false, valid: false, saving: false }); };
      }, [formRef]);
      const showFieldError = field => {
        const report = validateConfigValues(values, mode);
        setErrors(previous => ({ ...previous, [field]: report.errors[field] || "" }));
      };
      const submit = async () => {
        const report = validateConfigValues(values, mode);
        setErrors(report.errors);
        setTopError(null);
        if (!report.valid) return;
        setSaving(true);
        try {
          const result = await onSubmit(configPayload(values, mode));
          if (result && result.ok) {
            baselineRef.current = JSON.stringify(values);
            setDirty(false);
          } else if (result) {
            setTopError(result.error || "保存没有成功，请重试。");
            if (result.field) setErrors(previous => ({ ...previous, [result.field]: result.error }));
          }
        } catch (error) {
          setTopError(error);
        } finally {
          setSaving(false);
        }
      };
      if (formRef) formRef.submit = submit;
      useEffect(() => () => { if (formRef) formRef.submit = null; }, [formRef]);

      const runCheck = async () => {
        if (typeof onTestConnection !== "function") return;
        setChecking(true); setCheckError(null);
        try {
          const result = await onTestConnection();
          setCheckResult(result || null);
          if (result && result.login && result.login.ok) {
            update({
              loginPath: result.login.path || values.loginPath,
              loginMode: result.login.mode === "form" ? "form" : "json",
              loginSource: "probe",
            });
          }
        } catch (error) {
          setCheckError(error);
        } finally {
          setChecking(false);
        }
      };

      const uploadZip = file => {
        const updateUpload = patch => setValues(previous => ({ ...previous, ...patch }));
        updateUpload({
          uploadBusy: true, uploadPercent: 0, uploadError: "", uploadId: "",
          uploadName: file.name, uploadSize: file.size,
        });
        const request = new XMLHttpRequest();
        request.open("POST", "/api/dumate-case-upload", true);
        request.setRequestHeader("X-Zhice-Upload-Name", encodeURIComponent(file.name));
        request.upload.onprogress = event => {
          if (!event.lengthComputable) return;
          updateUpload({ uploadPercent: Math.min(99, Math.round((event.loaded / event.total) * 100)) });
        };
        request.onload = () => {
          const parsed = parseUploadResponse(request);
          if (!parsed.ok) { updateUpload({ uploadBusy: false, uploadPercent: 0, uploadError: parsed.message }); return; }
          updateUpload({
            uploadBusy: false, uploadPercent: 100, uploadError: "", uploadId: parsed.data.uploadId,
            uploadName: parsed.data.fileName || file.name, uploadSize: parsed.data.sizeBytes || file.size,
          });
        };
        request.onerror = () => updateUpload({
          uploadBusy: false, uploadPercent: 0,
          uploadError: "上传失败：连接不到智测工坊后端，请确认插件已启用后重试。",
        });
        request.send(file);
      };

      const onFileChange = event => {
        const file = event && event.target && event.target.files ? event.target.files[0] : null;
        if (file) uploadZip(file);
        if (event && event.target) event.target.value = "";
      };

      const hasPassword = Boolean(initial && initial.target && initial.target.login && initial.target.login.hasPassword);
      const passwordHint = isCreate
        ? "可以留空。"
        : (hasPassword ? "已保存密码；不修改就留空。" : "还没有保存密码，可留空。");
      const passwordPlaceholder = isCreate || !hasPassword ? "填写密码（可选）" : "已保存，留空不变";
      const textField = (label, field, zcId, placeholder, extra = {}) => h(Field, {
        label, error: errors[field], required: extra.required === true, hint: extra.hint,
      }, h(TextInput, {
        value: values[field], zcId, placeholder, maxLength: extra.maxLength, ariaLabel: label,
        onChange: event => update({ [field]: event.target.value }), onBlur: () => showFieldError(field),
      }));
      const numberField = (label, field, zcId) => h(Field, { label, error: errors[field] },
        h(TextInput, {
          type: "number", inputMode: "numeric", value: values[field], zcId, ariaLabel: label,
          onChange: event => update({ [field]: event.target.value }),
        }));
      const radioGroup = (title, id, name, field, options) => h("div", { className: "zc-field" },
        h("span", { className: "zc-field__label-text" }, title),
        h("div", { className: "zc-row", "data-zc-id": id }, options.map(option => h(RadioOption, {
          key: option.value, name, value: option.value, zcId: `cfg.${field}.${option.value}`,
          checked: values[field] === option.value, onChange: () => update({ [field]: option.value }),
        }, option.label))),
        h("p", { className: "zc-field__hint" },
          (options.find(item => item.value === values[field]) || options[0]).hint));

      const sourceSection = h(ConfigSection, { title: "源码" }, isCreate ? [
        h("div", { className: "zc-row", key: "kind" },
          h(RadioOption, { name: "zc-source-kind", value: "dir", zcId: "cfg.sourceKind.dir",
            checked: values.sourceKind === "dir", onChange: () => update({ sourceKind: "dir" }) }, "本机目录"),
          h(RadioOption, { name: "zc-source-kind", value: "zip", zcId: "cfg.sourceKind.zip",
            checked: values.sourceKind === "zip", onChange: () => update({ sourceKind: "zip" }) }, "上传 ZIP")),
        values.sourceKind === "dir"
          ? h("div", { className: "zc-field", key: "dir" },
            h("span", { className: "zc-field__label-text" }, "目录路径"),
            h("div", { className: "zc-inline-input-row" },
              h(TextInput, { value: values.sourcePath, zcId: "cfg.sourcePath", ariaLabel: "源码目录", placeholder: "例如 D:\\code\\shop-admin",
                onChange: event => update({ sourcePath: event.target.value }), onBlur: () => showFieldError("sourcePath") }),
              h(Button, { zcId: "cfg.pickDir", onClick: () => setPickerOpen(true) }, "选择…")),
            errors.sourcePath ? h("p", { className: "zc-field__error" }, errors.sourcePath) : null)
          : h("div", { className: "zc-field", key: "zip" },
            h("span", { className: "zc-field__label-text" }, "源码 ZIP"),
            h("div", { className: "zc-row" },
              h(Button, { zcId: "cfg.uploadZip", disabled: values.uploadBusy, disabledReason: "正在上传，请稍候。",
                onClick: () => { if (fileRef.current) fileRef.current.click(); } },
              values.uploadBusy ? "上传中…" : "选择文件…"),
              h("input", { ref: fileRef, type: "file", accept: ".zip,application/zip", style: { display: "none" },
                "data-zc-id": "cfg.uploadFile", onChange: onFileChange })),
            values.uploadBusy ? h(ProgressBar, { done: values.uploadPercent, total: 100, label: `上传进度 ${values.uploadPercent}%` }) : null,
            values.uploadId ? h("p", { className: "zc-muted" }, `已上传：${values.uploadName} ${formatBytes(values.uploadSize)}`) : null,
            values.uploadError ? h("p", { className: "zc-field__error" }, values.uploadError) : null,
            errors.sourcePath ? h("p", { className: "zc-field__error" }, errors.sourcePath) : null,
            h("p", { className: "zc-field__hint" }, "上传后会自动解压，单个 ZIP 不超过 1 GiB。")),
      ] : [
        h("div", { className: "zc-field", key: "path" },
          h("span", { className: "zc-field__label-text" }, "源码目录（不可修改）"),
          h("div", { className: "zc-readonly-box", "data-zc-id": "cfg.sourcePath" }, values.sourcePath || "—")),
      ]);

      const accountFields = h("div", { className: "zc-grid-2" },
        h(Field, { label: "用户名", hint: "可选，用于需要登录的系统。" },
          h(TextInput, { value: values.username, zcId: "cfg.username", ariaLabel: "用户名", placeholder: "输入测试账号",
            onChange: event => update({ username: event.target.value }) })),
        h(Field, { label: "密码", hint: passwordHint },
          h(TextInput, { type: "password", value: values.password, zcId: "cfg.password", ariaLabel: "密码",
            placeholder: passwordPlaceholder, onChange: event => update({ password: event.target.value }) })));

      return h("div", { className: "zc-stack zc-config-layout" },
        topError ? h(Notice, { tone: "err", title: "保存没有成功" }, apiErrorMessage(topError)) : null,
        h(ConfigSection, { title: "基本信息" },
          textField("项目名称", "name", "cfg.name", "输入项目名称", { required: true, maxLength: 40 }),
          isCreate
            ? textField("前端地址", "frontendUrl", "cfg.frontendUrl", "http://127.0.0.1:5173", { required: true })
            : h("div", { className: "zc-grid-2" },
              textField("前端地址", "frontendUrl", "cfg.frontendUrl", "http://127.0.0.1:5173", { required: true }),
              textField("后端地址", "backendUrl", "cfg.backendUrl", "http://127.0.0.1:8080",
                { hint: "可选，填了才启用接口扫描。" }))),
        sourceSection,
        isCreate
          ? h("details", { className: "zc-details" },
            h("summary", { className: "zc-details__summary" }, "选填：后端地址与测试账号"),
            h("div", { className: "zc-col" },
              textField("后端地址", "backendUrl", "cfg.backendUrl", "http://127.0.0.1:8080",
                { hint: "可选。填写后接口测试才能扫描并发送请求。" }),
              accountFields))
          : h(Fragment, null,
            h(ConfigSection, { title: "测试账号" }, accountFields),
            h(ConfigSection, { title: "连接状态" },
              h("div", { className: "zc-row" },
                h(Button, { zcId: "cfg.testConnection", onClick: runCheck, disabled: checking,
                  disabledReason: "正在检查，请稍候。" }, checking ? "检查中…" : "测试连接")),
              ...connectionRows(checkResult, initial),
              checkError ? h(ErrorBox, { key: "check-error", error: checkError }) : null),
            h(ConfigLoginSection, { values, update }),
            h(ConfigAdvancedSection, { values, update, numberField, radioGroup })),
        pickerOpen ? h(DirectoryPickerDialog, {
          open: true, initialPath: values.sourcePath, onClose: () => setPickerOpen(false),
          onPick: path => { setPickerOpen(false); update({ sourcePath: path, sourceKind: "dir" }); },
        }) : null);
    }
    function configSaveError(error) {
      const text = apiErrorMessage(error);
      if (error && error.code === "BAD_INPUT") {
        if (text.includes("项目名称")) return { ok: false, error: text, field: "name" };
        if (text.includes("前端地址")) return { ok: false, error: text, field: "frontendUrl" };
        if (text.includes("后端地址")) return { ok: false, error: text, field: "backendUrl" };
        if (text.includes("密码")) return { ok: false, error: text, field: "password" };
        if (text.includes("登录")) return { ok: false, error: text, field: "loginPath" };
      }
      return { ok: false, error: text };
    }
    function ConfigPage({ project, refreshToken, openTask, onNavigateStep, onOpenSettings, onComplete, ctx }) {
      const projectId = project && project.id ? project.id : "";
      const [data, setData] = useState(project || null);
      const [error, setError] = useState(null);
      const [loading, setLoading] = useState(true); const [reloadToken, setReloadToken] = useState(0);
      useEffect(() => {
        if (!projectId) { setData(null); setLoading(false); return undefined; }
        let cancelled = false;
        setLoading(true);
        api("project.get", { projectId }).then(result => {
          if (cancelled) return;
          setData(result); setError(null); setLoading(false);
        }).catch(requestError => {
          if (cancelled) return;
          setError(requestError); setLoading(false);
        });
        return () => { cancelled = true; };
      }, [projectId, refreshToken, reloadToken]);
      const save = useCallback(async payload => {
        if (!projectId) return { ok: false, error: "缺少项目信息，请刷新页面后重试。" };
        try {
          const updated = await api("project.update", { projectId, patch: payload });
          setData(updated); setError(null);
          showToast("已保存", { tone: "ok" });
          if (typeof onComplete === "function") onComplete();
          return { ok: true };
        } catch (requestError) {
          return configSaveError(requestError);
        }
      }, [projectId, onComplete]);
      const testConnection = useCallback(async () => {
        if (!projectId) throw new ZcApiError("BAD_INPUT", "缺少项目信息。", "请刷新页面后重试。");
        return await api("project.testConnection", { projectId });
      }, [projectId]);
      const configState = useConfigState();
      useEffect(() => {
        if (!configState.dirty || typeof window === "undefined") return undefined;
        const onBeforeUnload = event => {
          event.preventDefault(); event.returnValue = "有未保存的修改"; return event.returnValue;
        };
        window.addEventListener("beforeunload", onBeforeUnload);
        return () => window.removeEventListener("beforeunload", onBeforeUnload);
      }, [configState.dirty]);
      if (!projectId) return h(Empty, { title: "没有可配置的项目", description: "请先在左侧新建或选择一个项目。" });
      if ((loading && !data) || (data && data.id !== projectId)) {
        return h(Empty, { title: "正在读取项目配置", description: "正在读取这个项目的设置和最近一次连接检查结果。" });
      }
      if (error && !data) return h(ErrorBox, { error, onRetry: () => setReloadToken(value => value + 1) });
      if (!data) return h(Empty, { title: "没有可配置的项目", description: "请先在左侧新建或选择一个项目。" });
      return h("div", { className: "zc-stack" },
        error ? h(ErrorBox, { error, onRetry: () => setReloadToken(value => value + 1) }) : null,
        h(ProjectForm, {
          key: `${data.id}:${data.updatedAt}`, initial: data, mode: "edit", onSubmit: save,
          onCancel: null, formRef: CONFIG_FORM_REF, ctx, onTestConnection: testConnection,
        }));
    }
    STEP_PAGES.config = ConfigPage;
    STEP_ACTIONS.config = function ConfigActions({ project, onComplete }) {
      const state = useConfigState();
      const save = () => { if (typeof CONFIG_FORM_REF.submit === "function") CONFIG_FORM_REF.submit(); };
      const disabledReason = !state.ready
        ? "配置还在载入。"
        : (state.saving ? "正在保存，请稍候。" : "请先填写必填项：项目名称、前端地址、源码。");
      return h(Fragment, null,
        state.dirty
          ? h("span", { className: "zc-muted", "data-zc-id": "cfg.dirty", style: { color: "var(--zc-warn)" } }, "有未保存的修改")
          : null,
        h(Button, {
          variant: "primary", zcId: "cfg.save", onClick: save,
          disabled: !state.ready || state.saving || !state.valid, disabledReason,
        }, state.saving ? "保存中…" : "保存"));
    };

    // ---- 31-design-pages.js ----
    // T28 第二步：S2 用例页（整页状态编排 + 左栏页面清单）。
    // 页面与用例的读取说明：后端没有单独的「读取」action，但 design.updatePages /
    // design.updateCases 在 ops 为空数组时是明确支持的空操作（page-scan.mjs 的 applyOps
    // 不会改动列表，cases.mjs 直接返回当前 { version, cases } 且不加版本），
    // 因此这里用空 ops 读取当前页面与用例，不伪造任何数据。
    var DESIGN_ACTIONS = { generate: null, confirm: null, state: null };
    var zcDesignState = { version: 0, confirmedVersion: 0, caseCount: 0, includedCount: 0, pageCount: 0, selectedCount: 0, busy: false };
    var zcDesignStateListeners = [];
    var EMPTY_DESIGN_CASES = { version: 0, confirmedVersion: 0, cases: [] };
    var EMPTY_DESIGN_FILTERS = { query: "", pageId: "", priority: "", origin: "" };
    var PAGE_SOURCE_LABELS = Object.freeze({ router: "路由配置", controller: "后端控制器", guess: "推测路由，请核对", manual: "手动" });
    // 工作台里两栏是“窗格”，不是卡片：不要边框、圆角与底色，由外壳给分隔线。
    var DESIGN_PANEL_STYLE = Object.freeze({ display: "flex", flexDirection: "column", gap: "var(--zc-sp-2)", minWidth: 0, padding: "var(--zc-sp-3)", border: "0", borderRadius: "0", background: "transparent", overflow: "auto" });
    var DESIGN_ROW_STYLE = Object.freeze({ display: "flex", flexDirection: "column", gap: "var(--zc-sp-1)", padding: "var(--zc-sp-2) 0", borderBottom: "1px solid var(--zc-border)" });

    function publishDesignState(patch) {
      zcDesignState = { ...zcDesignState, ...patch };
      DESIGN_ACTIONS.state = zcDesignState;
      zcDesignStateListeners.slice().forEach(listener => listener(zcDesignState));
    }

    function useDesignState() {
      const [state, setState] = useState(zcDesignState);
      useEffect(() => {
        zcDesignStateListeners.push(setState);
        setState(zcDesignState);
        return () => { zcDesignStateListeners = zcDesignStateListeners.filter(listener => listener !== setState); };
      }, []);
      return state;
    }

    /** 任务错误对象转成 ZcApiError，交给 ErrorBox 显示原因与下一步。 */
    function taskErrorOf(task, fallbackMessage) {
      if (!task || !task.error) return null;
      const detail = task.error;
      return new ZcApiError(detail.code || "INTERNAL", detail.message || fallbackMessage, detail.hint || "", 0);
    }

    function validatePageInput(name, route) {
      const errors = {};
      const nameText = String(name === undefined || name === null ? "" : name).trim();
      const routeText = String(route === undefined || route === null ? "" : route).trim();
      if (!nameText) errors.name = "请填写页面名称。";
      else if ([...nameText].length > 200) errors.name = "页面名称最多 200 个字符。";
      if (!routeText) errors.route = "请填写页面路由。";
      else if (!routeText.startsWith("/")) errors.route = "路由必须以 / 开头，例如 /orders。";
      else if (/\s/.test(routeText)) errors.route = "路由不能包含空格。";
      return { errors, valid: Object.keys(errors).length === 0 };
    }

    function PageForm(props) {
      const { name, route, errors, nameId, routeId, saveId, cancelId, saveText = "保存", saving, onName, onRoute, onSave, onCancel } = props || {};
      return h("div", { className: "zc-col" },
        h(Field, { label: "页面名称", error: errors.name, required: true },
          h(TextInput, { value: name, maxLength: 200, zcId: nameId, ariaLabel: "页面名称", onChange: event => onName(event.target.value) })),
        h(Field, { label: "页面路由", error: errors.route, required: true },
          h(TextInput, { value: route, maxLength: 300, placeholder: "/orders", zcId: routeId, ariaLabel: "页面路由", onChange: event => onRoute(event.target.value) })),
        h("div", { className: "zc-row" },
          h(Button, { zcId: saveId, variant: "primary", disabled: saving, disabledReason: "正在保存页面。", onClick: onSave }, saveText),
          h(Button, { zcId: cancelId, onClick: onCancel }, "取消")));
    }

    function PageList(props) {
      const {
        pages, selectedCount, scanning, hasScanned, busy, existingPageIds, mode,
        onScan, onAdd, onToggle, onBatchSelect, onEdit, onDelete,
      } = props || {};
      const [query, setQuery] = useState("");
      const [addOpen, setAddOpen] = useState(false);
      const [addName, setAddName] = useState("");
      const [addRoute, setAddRoute] = useState("");
      const [addError, setAddError] = useState({});
      const [editId, setEditId] = useState("");
      const [editName, setEditName] = useState("");
      const [editRoute, setEditRoute] = useState("");
      const [editError, setEditError] = useState({});
      const [saving, setSaving] = useState(false);

      const list = Array.isArray(pages) ? pages : [];
      const visible = useMemo(() => {
        const keyword = query.trim().toLowerCase();
        if (!keyword) return list;
        return list.filter(page => `${page.name || ""} ${page.route || ""}`.toLowerCase().includes(keyword));
      }, [list, query]);

      const scanText = designScanTextOf(mode, hasScanned || list.length > 0);
      const scanButton = h(Button, {
        zcId: "design.scan",
        variant: list.length === 0 && !scanning ? "primary" : "default",
        disabled: Boolean(scanning) || Boolean(busy),
        disabledReason: scanning ? "正在扫描页面，请稍候。" : "正在处理其它操作，请稍候。",
        onClick: onScan,
      }, scanning ? scanText.runningLabel : scanText.label);

      const resetAdd = () => { setAddOpen(false); setAddName(""); setAddRoute(""); setAddError({}); };
      const submitAdd = async () => {
        const checked = validatePageInput(addName, addRoute);
        setAddError(checked.errors);
        if (!checked.valid) return;
        setSaving(true);
        let ok = false;
        try { ok = await onAdd({ name: addName.trim(), route: addRoute.trim() }); }
        finally { setSaving(false); }
        if (ok) resetAdd();
      };
      const startEdit = page => {
        setAddOpen(false);
        setEditId(page.id); setEditName(page.name || ""); setEditRoute(page.route || ""); setEditError({});
      };
      const submitEdit = async pageId => {
        const checked = validatePageInput(editName, editRoute);
        setEditError(checked.errors);
        if (!checked.valid) return;
        setSaving(true);
        let ok = false;
        try { ok = await onEdit(pageId, { name: editName.trim(), route: editRoute.trim() }); }
        finally { setSaving(false); }
        if (ok) setEditId("");
      };

      let body;
      if (scanning) {
        body = h("div", { className: "zc-col", "aria-label": "正在扫描页面" },
          [0, 1, 2].map(index => h("div", { key: `page-skeleton-${index}`, className: "zc-row" },
            h("span", { className: "zc-skeleton zc-skeleton--check" }),
            h("span", { className: "zc-skeleton", style: { flex: "1 1 auto" } }))));
      } else if (list.length === 0) {
        body = h(Empty, hasScanned
          ? { title: scanText.notFoundTitle, description: scanText.notFoundHint, action: scanButton }
          : { title: scanText.emptyTitle, description: scanText.emptyHint, action: scanButton });
      } else if (visible.length === 0) {
        body = h(Empty, { title: "没有匹配的页面", description: "换一个关键词再试。" });
      } else {
        body = h(Fragment, null,
          h("div", { className: "zc-row", style: { gap: "var(--zc-sp-1)" } },
            h(Button, { zcId: "design.pages.all", disabled: Boolean(busy), disabledReason: "正在处理其它操作，请稍候。", onClick: () => onBatchSelect(visible, "all") }, "全选"),
            h(Button, { zcId: "design.pages.invert", disabled: Boolean(busy), disabledReason: "正在处理其它操作，请稍候。", onClick: () => onBatchSelect(visible, "invert") }, "反选"),
            h(Button, { zcId: "design.pages.missing", disabled: Boolean(busy), disabledReason: "正在处理其它操作，请稍候。", onClick: () => onBatchSelect(visible, "missing") }, "未生成"),
            h(Button, { zcId: "design.pages.none", disabled: Boolean(busy), disabledReason: "正在处理其它操作，请稍候。", onClick: () => onBatchSelect(visible, "none") }, "清空")),
          h("div", { className: "zc-col zc-design-pages-scroll", style: { gap: 0 } },
            visible.map(page => {
              const editing = editId === page.id;
              const sourceLabel = PAGE_SOURCE_LABELS[page.routeSource] || page.routeSource || "";
              return h("div", { key: page.id, style: DESIGN_ROW_STYLE },
                h("div", { className: "zc-row" },
                  h(Checkbox, {
                    checked: page.selected !== false, zcId: `design.pageSelect.${page.id}`,
                    ariaLabel: `选择页面 ${page.name || page.id}`, disabled: Boolean(busy),
                    disabledReason: "正在处理其它操作，请稍候。", onChange: () => onToggle(page),
                  }),
                  h("button", {
                    type: "button", className: "zc-btn zc-btn--text",
                    "data-zc-id": `design.pageItem.${page.id}`, title: "编辑页面名称和路由",
                    onClick: () => startEdit(page),
                  }, page.name || page.id),
                  h("span", { className: "zc-spacer" }),
                  h(IconButton, {
                    ariaLabel: `删除页面 ${page.name || page.id}`, zcId: `design.pageDelete.${page.id}`,
                    disabled: Boolean(busy), disabledReason: "正在处理其它操作，请稍候。",
                    onClick: () => onDelete(page),
                  }, "×")),
                h("div", { className: "zc-row" },
                  h("span", { className: "zc-muted zc-mono" }, page.route || "—"),
                  h("span", { className: "zc-muted zc-truncate", title: sourceLabel }, sourceLabel)),
                editing
                  ? h(PageForm, {
                    name: editName, route: editRoute, errors: editError, saving,
                    nameId: "design.pageEdit.name", routeId: "design.pageEdit.route",
                    saveId: "design.pageEdit.save", cancelId: "design.pageEdit.cancel",
                    onName: setEditName, onRoute: setEditRoute,
                    onSave: () => submitEdit(page.id), onCancel: () => setEditId(""),
                  })
                  : null);
            })),
          h("p", { className: "zc-muted" }, `已选 ${formatNumber(selectedCount)} 个页面`));
      }

      return h("section", { className: "zc-col", style: DESIGN_PANEL_STYLE, "aria-label": "页面列表" },
        h("div", { className: "zc-row" },
          h("strong", null, `页面（${formatNumber(list.length)}）`),
          h("span", { className: "zc-spacer" }),
          list.length > 0 || scanning ? scanButton : null,
          h(Button, {
            zcId: "design.addPage", disabled: Boolean(busy),
            disabledReason: "正在处理其它操作，请稍候。",
            onClick: () => setAddOpen(value => !value),
          }, "+ 手动添加")),
        addOpen
          ? h(PageForm, {
            name: addName, route: addRoute, errors: addError, saving, saveText: "添加",
            nameId: "design.addPage.name", routeId: "design.addPage.route",
            saveId: "design.addPage.save", cancelId: "design.addPage.cancel",
            onName: setAddName, onRoute: setAddRoute, onSave: submitAdd, onCancel: resetAdd,
          })
          : null,
        h(TextInput, {
          value: query, zcId: "design.searchPages", placeholder: "搜索页面…",
          ariaLabel: "搜索页面", onChange: event => setQuery(event.target.value),
        }),
        body);
    }

    function DesignPage(props) {
      const { project, refreshToken, openTask, onNavigateStep, onComplete, ctx } = props || {};
      const projectId = project && project.id ? project.id : "";
      const designMode = useDesignMode(projectId);
      const [pages, setPages] = useState([]);
      const [casesFile, setCasesFile] = useState(EMPTY_DESIGN_CASES);
      const [caseSelection, setCaseSelection] = useState(() => new Set());
      const [filters, setFilters] = useState(EMPTY_DESIGN_FILTERS);
      const [hasScan, setHasScan] = useState(false);
      const [scanTaskId, setScanTaskId] = useState("");
      const [generateTaskId, setGenerateTaskId] = useState("");
      const [generateOpen, setGenerateOpen] = useState(false);
      const [editor, setEditor] = useState(null);
      const [pendingDeletePage, setPendingDeletePage] = useState(null);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState(null);
      const scanDoneRef = useRef("");
      const generateDoneRef = useRef("");
      const generateBaseRef = useRef(0);

      const load = useCallback(async () => {
        if (!projectId) return null;
        try {
          const [pageData, casesData, projectData] = await Promise.all([
            api("design.updatePages", { projectId, ops: [] }),
            api("design.updateCases", { projectId, ops: [] }),
            // cases.json 的读回只有 version/cases，定稿版本在 project.stages.design 里，需要一起取。
            api("project.get", { projectId }),
          ]);
          const nextPages = pageData && Array.isArray(pageData.pages) ? pageData.pages : [];
          const stageDesign = projectData && projectData.stages ? projectData.stages.design : null;
          const stageConfirmed = stageDesign && Number(stageDesign.confirmedVersion) ? Number(stageDesign.confirmedVersion) : 0;
          const casesConfirmed = casesData && Number(casesData.confirmedVersion) ? Number(casesData.confirmedVersion) : 0;
          const stageRev = stageDesign && Number(stageDesign.confirmedRevision) ? Number(stageDesign.confirmedRevision) : 0;
          const casesRev = casesData && Number(casesData.confirmedRevision) ? Number(casesData.confirmedRevision) : 0;
          const nextCases = casesData && Array.isArray(casesData.cases)
            ? { version: Number(casesData.version) || 0, confirmedVersion: Math.max(stageConfirmed, casesConfirmed), confirmedRevision: Math.max(stageRev, casesRev), cases: casesData.cases }
            : EMPTY_DESIGN_CASES;
          setPages(nextPages);
          setCasesFile(nextCases);
          setError(null);
          return { pages: nextPages, casesFile: nextCases };
        } catch (requestError) {
          setError(requestError);
          return null;
        }
      }, [projectId]);

      useEffect(() => {
        setPages([]); setCasesFile(EMPTY_DESIGN_CASES); setCaseSelection(new Set());
        setFilters(EMPTY_DESIGN_FILTERS); setHasScan(false); setScanTaskId(""); setGenerateTaskId("");
        setGenerateOpen(false); setEditor(null); setPendingDeletePage(null); setBusy(false); setError(null);
      }, [projectId]);

      useEffect(() => { load(); }, [load, refreshToken]);

      useEffect(() => {
        let cancelled = false;
        if (!projectId) return () => { cancelled = true; };
        api("task.list", { projectId }).then(list => {
          if (cancelled) return;
          setHasScan((Array.isArray(list) ? list : []).some(item => item && item.kind === "design.scan"));
        }).catch(requestError => {
          console.warn("[zhice] 读取任务列表失败：", requestError);
        });
        return () => { cancelled = true; };
      }, [projectId, refreshToken]);

      const scanHook = useTask(scanTaskId, {
        onUpdate: current => {
          if (!current || !isTaskTerminal(current.status)) return;
          if (scanDoneRef.current === current.id) return;
          scanDoneRef.current = current.id;
          load().then(data => {
            if (!data) return;
            if (current.error) setError(taskErrorOf(current, "页面扫描失败。"));
            else showToast(`识别到 ${formatNumber(data.pages.length)} 个页面`, { tone: "ok" });
          });
        },
      });
      const scanTask = scanHook.task;
      const scanning = Boolean(scanTaskId) && (!scanTask || !isTaskTerminal(scanTask.status)) && !scanHook.error;

      const generateHook = useTask(generateTaskId, {
        onUpdate: current => {
          if (!current) return;
          if (!isTaskTerminal(current.status)) { load(); return; }
          if (generateDoneRef.current === current.id) return;
          generateDoneRef.current = current.id;
          load().then(data => {
            if (!data || current.error) return;
            if (current.status !== "succeeded" && current.status !== "partial") return;
            const added = Math.max(0, data.casesFile.cases.length - generateBaseRef.current);
            showToast(`新增 ${formatNumber(added)} 条用例`, { tone: added > 0 ? "ok" : "info" });
          });
        },
      });
      const generateTask = generateHook.task;
      const generating = Boolean(generateTaskId) && (!generateTask || !isTaskTerminal(generateTask.status)) && !generateHook.error;

      const version = casesFile.version || 0;
      const confirmedVersion = casesFile.confirmedVersion || 0;
      const cases = Array.isArray(casesFile.cases) ? casesFile.cases : [];
      const includedCount = cases.filter(item => item && item.included === true).length;
      const confirmed = confirmedVersion > 0 && version === confirmedVersion;
      const selectedPageIds = useMemo(() => pages.filter(page => page.selected !== false).map(page => page.id), [pages]);
      const hasScanned = hasScan || pages.length > 0 || version > 0;

      const applyPageOps = useCallback(async (ops, successText) => {
        setBusy(true);
        try {
          const data = await api("design.updatePages", { projectId, ops });
          if (data && Array.isArray(data.pages)) setPages(data.pages);
          setError(null);
          if (successText) showToast(successText, { tone: "ok" });
          return data || null;
        } catch (requestError) {
          setError(requestError);
          showToast(apiErrorMessage(requestError), { tone: "err" });
          return null;
        } finally {
          setBusy(false);
        }
      }, [projectId]);

      const scan = useCallback(async () => {
        if (!projectId) return;
        setBusy(true);
        try {
          const result = await api("design.scanPages", { projectId });
          if (!result || !result.taskId) {
            setError(new ZcApiError("INTERNAL", "页面扫描没有返回任务编号。", "请重试；如果反复出现，请查看插件日志。"));
            return;
          }
          setScanTaskId(String(result.taskId));
          if (typeof openTask === "function") openTask(result.taskId);
        } catch (requestError) {
          setError(requestError);
        } finally {
          setBusy(false);
        }
      }, [projectId, openTask]);

      const addPage = useCallback(async input => Boolean(await applyPageOps([{ type: "add", page: input }], "已添加页面")), [applyPageOps]);
      const editPage = useCallback(async (pageId, patch) => Boolean(await applyPageOps([{ type: "edit", pageId, page: patch }], "已保存页面")), [applyPageOps]);
      const existingPageIds = useMemo(() => new Set(cases.map(item => item && item.pageId).filter(Boolean)), [cases]);
      const togglePage = useCallback(page => {
        if (page) applyPageOps([{ type: page.selected !== false ? "unselect" : "select", pageId: page.id }]);
      }, [applyPageOps]);
      const batchSelectPages = useCallback(async (targetPages, kind) => {
        const ops = [];
        for (const page of (targetPages || [])) {
          const was = page.selected !== false;
          const next = kind === "all" ? true : (kind === "none" ? false : (kind === "invert" ? !was : !existingPageIds.has(page.id)));
          if (next !== was) ops.push({ type: next ? "select" : "unselect", pageId: page.id });
        }
        if (ops.length > 0) await applyPageOps(ops);
      }, [applyPageOps, existingPageIds]);

      const deletePendingPageNow = useCallback(async () => {
        if (!pendingDeletePage) return;
        const pageId = pendingDeletePage.id;
        setPendingDeletePage(null);
        await applyPageOps([{ type: "delete", pageId }], "已删除页面");
      }, [pendingDeletePage, applyPageOps]);

      const confirmDesign = useCallback(async () => {
        if (!projectId) return;
        setBusy(true);
        try {
          const result = await api("design.confirm", { projectId });
          const rev = (result && Number(result.confirmedRevision)) || ((casesFile && Number(casesFile.confirmedRevision)) || 0) + 1;
          await load();
          if (typeof onComplete === "function") onComplete();
          showToast(`已定稿第 ${formatNumber(rev)} 版`, { tone: "ok" });
        } catch (requestError) {
          setError(requestError);
          showToast(apiErrorMessage(requestError), { tone: "err" });
        } finally {
          setBusy(false);
        }
      }, [projectId, load, onComplete, version]);

      const openGenerate = useCallback(() => {
        if (!pages.length) { showToast("请先扫描页面，或手动添加页面。", { tone: "warn" }); return; }
        if (selectedPageIds.length === 0) { showToast("请先在左侧勾选至少 1 个页面。", { tone: "warn" }); return; }
        setGenerateOpen(true);
      }, [pages.length, selectedPageIds.length]);

      const startGenerate = useCallback(taskId => {
        if (!taskId) return;
        generateBaseRef.current = cases.length;
        generateDoneRef.current = "";
        setGenerateOpen(false);
        setGenerateTaskId(String(taskId));
        if (typeof openTask === "function") openTask(taskId);
      }, [cases.length, openTask]);

      const openEditor = useCallback(caseItem => setEditor({ caseItem: caseItem || null }), []);
      const closeEditor = useCallback(() => setEditor(null), []);
      const handleCaseSaved = useCallback(async () => { setEditor(null); await load(); showToast("已保存用例", { tone: "ok" }); }, [load]);
      const handleCaseDeleted = useCallback(async () => {
        setEditor(null); setCaseSelection(new Set()); await load(); showToast("已删除用例", { tone: "ok" });
      }, [load]);

      useEffect(() => {
        DESIGN_ACTIONS.generate = openGenerate;
        DESIGN_ACTIONS.confirm = confirmDesign;
        return () => { DESIGN_ACTIONS.generate = null; DESIGN_ACTIONS.confirm = null; };
      }, [openGenerate, confirmDesign]);

      useEffect(() => {
        publishDesignState({
          version, confirmedVersion, caseCount: cases.length, includedCount,
          pageCount: pages.length, selectedCount: selectedPageIds.length,
          busy: busy || scanning || generating,
        });
      }, [version, confirmedVersion, cases.length, includedCount, pages.length, selectedPageIds.length, busy, scanning, generating]);

      useEffect(() => () => {
        // 卸载时直接清空文件级状态，不再通知监听者，避免给正在卸载的按钮设状态。
        zcDesignState = { version: 0, confirmedVersion: 0, caseCount: 0, includedCount: 0, pageCount: 0, selectedCount: 0, busy: false };
        DESIGN_ACTIONS.state = zcDesignState;
      }, []);

      const panelError = error || scanHook.error || generateHook.error;
      const pageListProps = {
        pages, selectedCount: selectedPageIds.length, scanning, hasScanned, existingPageIds, mode: designMode,
        busy: busy || scanning || generating,
        onScan: scan, onAdd: addPage, onToggle: togglePage, onBatchSelect: batchSelectPages, onEdit: editPage,
        onDelete: page => setPendingDeletePage(page),
      };
      const casesPanelProps = {
        project, pages, casesFile, selectedPageIds, caseSelection, setCaseSelection, filters, setFilters,
        onReload: load, onOpenEditor: openEditor, openTask, ctx, error: error || generateHook.error,
        generateOpen, onOpenGenerate: openGenerate, onCloseGenerate: () => setGenerateOpen(false),
        onGenerateStarted: startGenerate, generateTask, generateError: taskErrorOf(generateTask, "") || taskFailureReason(generateTask),
        scanning, pageCount: pages.length, onConfirmDesign: confirmDesign, onNavigateStep,
      };

      return h(Fragment, null,
        panelError ? h(ErrorBox, { error: panelError, onRetry: () => load(), zcId: "design.error" }) : null,
        h("div", { className: "zc-design-split" },
          h(PageList, pageListProps),
          typeof CasesPanel === "function"
            ? h(CasesPanel, casesPanelProps)
            : h(Empty, { title: "用例面板正在载入", description: "稍后会自动显示用例列表。" })),
        h(CaseEditorDrawer, {
          open: Boolean(editor), project, caseItem: editor ? editor.caseItem : null, pages,
          onClose: closeEditor, onSaved: handleCaseSaved, onDeleted: handleCaseDeleted,
        }),
        h(ConfirmDialog, {
          open: Boolean(pendingDeletePage), title: "删除页面", danger: true, confirmText: "删除",
          zcId: "design.pageDelete.confirm",
          description: pendingDeletePage
            ? `将删除页面「${pendingDeletePage.name || pendingDeletePage.id}」。这个页面的用例不会自动删除，需要的话请到右侧用例表里逐条删除。`
            : "",
          onCancel: () => setPendingDeletePage(null), onConfirm: deletePendingPageNow,
        }));
    }

    /** 标题行的主按钮逻辑：生成用例 / 确认定稿 / 去评审。 */
    function designMainAction(state, onNavigateStep) {
      if (!state.pageCount) {
        return { zcId: "design.generate", label: "生成用例…", disabled: true, disabledReason: "先扫描页面，或手动添加页面后，再生成用例。" };
      }
      if (!state.caseCount) {
        return {
          zcId: "design.generate", label: "生成用例…",
          disabled: Boolean(state.busy) || state.selectedCount === 0,
          disabledReason: state.selectedCount === 0 ? "请先在左侧勾选至少 1 个页面。" : "正在处理其它操作，请稍候。",
          onClick: () => { if (typeof DESIGN_ACTIONS.generate === "function") DESIGN_ACTIONS.generate(); },
        };
      }
      if (state.confirmed) {
        return {
          zcId: "design.goReview", label: "去评审",
          onClick: () => { if (typeof onNavigateStep === "function") onNavigateStep("review"); },
        };
      }
      return {
        zcId: "design.confirm", label: "确认定稿",
        disabled: Boolean(state.busy) || state.includedCount === 0,
        disabledReason: state.includedCount === 0 ? "至少保留 1 条纳入评审的用例后才能定稿。" : "正在处理其它操作，请稍候。",
        onClick: () => { if (typeof DESIGN_ACTIONS.confirm === "function") DESIGN_ACTIONS.confirm(); },
      };
    }

    STEP_PAGES.design = DesignPage;
    STEP_ACTIONS.design = function DesignActions({ project, onOpenGenerate, onNavigateStep }) {
      const state = useDesignState();
      const main = designMainAction(state, onNavigateStep);
      return h(Button, {
        variant: "primary", zcId: main.zcId, disabled: Boolean(main.disabled),
        disabledReason: main.disabledReason, onClick: main.disabled ? undefined : main.onClick,
      }, main.label);
    };

    // ---- 31a-design-req.js ----
    // 31a · 把「需求与验收标准」区挂到「用例」页顶部：只包一层，不改 31 本体。
    // 需求不是第 6 个步骤，也不做模式开关——它在用例页内，随项目切换自动重置。
    var zcDesignPageBase = typeof STEP_PAGES.design === "function" ? STEP_PAGES.design : null;

    STEP_PAGES.design = function DesignPageWithRequirements(props) {
      const project = props && props.project ? props.project : null;
      return h(Fragment, null,
        h(RequirementsPanel, { project }),
        zcDesignPageBase ? h(zcDesignPageBase, props) : null);
    };

    // ---- 31b-design-mode.js ----
    // 31b · 出题模式对页面页签的影响：PRD 模式没有源码，页面靠走查（打开站点顺着链接点）建立。
    // 模式存在 basis.json，按项目读取；读不到时按源码模式显示，不猜。
    function useDesignMode(projectId) {
      const [mode, setMode] = useState(null);
      useEffect(() => {
        let alive = true;
        setMode(null);
        if (!projectId || typeof api !== "function") return () => { alive = false; };
        api("basis.get", { projectId })
          .then(data => { if (alive) setMode(data && data.mode === "prd" ? "prd" : "code"); })
          .catch(error => { console.warn("[zhice] 读取出题模式失败，按源码模式显示：", error); });
        return () => { alive = false; };
      }, [projectId]);
      return mode;
    }

    /**
     * 页面扫描按钮与空态文案。
     * 源码模式说实话是扫源码；PRD 模式没有源码，走查线上页面，按钮就叫“走查建页”。
     */
    function designScanTextOf(mode, hasScanned) {
      if (mode === "prd") {
        return {
          label: hasScanned ? "重新走查" : "走查建页",
          runningLabel: "走查中…",
          notFoundTitle: "没有走查到页面",
          notFoundHint: "前端地址能打开但没找到可走的页面；可以点「+ 手动添加」填写页面名称和路由。",
          emptyTitle: "还没有走查页面",
          emptyHint: "走查会打开项目配置里的前端地址，顺着链接和菜单收集页面；也可以点「+ 手动添加」。",
        };
      }
      return {
        label: hasScanned ? "重新扫描" : "扫描源码中的页面",
        runningLabel: "扫描中…",
        notFoundTitle: "没有识别到页面",
        notFoundHint: "可能是项目结构不常见，可以点「+ 手动添加」填写页面名称和路由。",
        emptyTitle: "还没有扫描页面",
        emptyHint: "扫描源码里的页面，或者点「+ 手动添加」填写页面名称和路由。",
      };
    }

    // ---- 32-design-cases.js ----
    // T28 第二步：S2 右栏用例表、筛选、批量操作与「生成用例」对话框。
    var ORIGIN_LABELS = Object.freeze({ model: "模型", rule: "规则模板", manual: "手动", import: "导入" });
    var PRIORITY_LABELS = Object.freeze({ P0: "P0", P1: "P1", P2: "P2" });
    var DESIGN_MODE_OPTIONS = Object.freeze([
      { value: "fast", label: "快速", hint: "每个页面调用一次模型，速度快、花费少。" },
      { value: "deep", label: "深度", hint: "模型会自己读取源码再写用例，更贴近真实逻辑，耗时和花费更高。" },
      { value: "rule", label: "规则模板（不用模型）", hint: "不调用模型，按固定规则生成，默认不纳入评审。" },
    ]);
    var DESIGN_GENERATE_MIN = 0;
    var DESIGN_GENERATE_MAX = 20;
    var DESIGN_GENERATE_DEFAULT = 0;
    var DESIGN_BAR_STYLE = Object.freeze({
      display: "flex", alignItems: "center", gap: "var(--zc-sp-2)", flexWrap: "wrap",
      padding: "var(--zc-sp-2)", border: "1px solid var(--zc-border)",
      borderRadius: "var(--zc-radius)", background: "var(--zc-surface-2)",
    });

    function pageNameOf(pages, pageId) {
      const page = (pages || []).find(item => item && item.id === pageId);
      if (!page) return pageId ? "未知页面" : "未关联页面";
      return page.name || page.route || page.id;
    }

    function filterCases(cases, filters) {
      const query = String(filters.query || "").trim().toLowerCase();
      return (cases || []).filter(item => {
        if (!item) return false;
        if (filters.pageId && item.pageId !== filters.pageId) return false;
        if (filters.priority && item.priority !== filters.priority) return false;
        if (filters.origin && item.origin !== filters.origin) return false;
        if (!query) return true;
        return `${item.id || ""} ${item.title || ""}`.toLowerCase().includes(query);
      });
    }

    function casesEmptyState(pageCount, caseCount) {
      if (pageCount === 0) {
        return h(Empty, {
          title: "先扫描页面，再为页面生成用例",
          description: "在左侧扫描或手动添加页面，勾选页面后就可以生成用例。",
        });
      }
      if (caseCount === 0) {
        return h(Empty, {
          title: "还没有用例",
          description: "勾选左侧页面后，点「生成用例」。",
        });
      }
      return h(Empty, { title: "没有符合筛选条件的用例", description: "调整搜索或筛选条件后再看。" });
    }

    function GenerateDialog(props) {
      const { open, onClose, projectId, selectedPages, existingPageIds, onStarted } = props || {};
      const [mode, setMode] = useState("fast");
      const [count, setCount] = useState(String(DESIGN_GENERATE_DEFAULT));
      const [focus, setFocus] = useState("");
      const [overwrite, setOverwrite] = useState(true);
      const [modelText, setModelText] = useState("宿主模型");
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState("");

      useEffect(() => {
        if (!open) return undefined;
        setMode("fast");
        setCount(String(DESIGN_GENERATE_DEFAULT));
        setFocus("");
        setOverwrite(true);
        setError("");
        let cancelled = false;
        api("models.list").then(data => {
          if (cancelled) return;
          const host = data && data.host ? data.host : null;
          const used = host && host.usage ? Number(host.usage.today) : NaN;
          const name = host && host.name ? host.name : "宿主模型";
          setModelText(Number.isFinite(used)
            ? `${name}（今日已用 ${formatNumber(used)} tokens）`
            : name);
        }).catch(requestError => {
          if (cancelled) return;
          // 模型信息只用于展示，取不到时退回「宿主模型」，但错误仍要记录（R3）。
          console.warn("[zhice] 读取模型信息失败：", requestError);
          setModelText("宿主模型");
        });
        return () => { cancelled = true; };
      }, [open]);

      const pageNames = (selectedPages || []).map(page => page.name || page.route || page.id);
      const existingSelectedCount = (selectedPages || []).filter(page => existingPageIds && existingPageIds.has(page.id)).length;
      const submit = async () => {
        const number = Number(count);
        const focusText = focus.trim();
        if ((selectedPages || []).length === 0) {
          setError("请先在左侧勾选至少 1 个页面。");
          return;
        }
        if (!Number.isInteger(number) || (number !== 0 && (number < 1 || number > DESIGN_GENERATE_MAX))) {
          setError(`条数需为 0（自适应，有多少测多少）或 1～${DESIGN_GENERATE_MAX} 的整数。`);
          return;
        }
        if ([...focusText].length > 200) {
          setError("关注点最多 200 个字符。");
          return;
        }
        setBusy(true);
        setError("");
        try {
          const result = await api("design.generate", {
            projectId, pageIds: (selectedPages || []).map(page => page.id),
            mode, countPerPage: number, focus: focusText, overwrite: existingSelectedCount > 0 && overwrite,
          });
          if (!result || !result.taskId) {
            setError("生成任务没有返回任务编号，请重试。");
            return;
          }
          if (typeof onStarted === "function") onStarted(result.taskId);
        } catch (requestError) {
          setError(apiErrorMessage(requestError));
        } finally {
          setBusy(false);
        }
      };

      const footer = h(Fragment, null,
        h(Button, {
          zcId: "design.generate.cancel",
          onClick: onClose,
          disabled: busy,
          disabledReason: "正在提交生成任务。",
        }, "取消"),
        h(Button, {
          zcId: "design.generate.start",
          variant: "primary",
          onClick: submit,
          disabled: busy || (selectedPages || []).length === 0,
          disabledReason: busy ? "正在提交生成任务。" : "请先在左侧勾选至少 1 个页面。",
        }, busy ? "正在提交…" : "开始生成"));

      return h(Dialog, {
        open: Boolean(open),
        title: "生成用例",
        onClose: busy ? undefined : onClose,
        width: 560,
        footer,
        zcId: "design.generate.dialog",
      },
      h("p", null, `为 ${formatNumber(pageNames.length)} 个页面生成用例：${pageNames.join("、") || "还没有勾选页面"}`),
      h("div", { className: "zc-field" },
        h("span", { className: "zc-field__label-text" }, "方式"),
        h("div", { className: "zc-row", "data-zc-id": "design.generate.mode" },
          DESIGN_MODE_OPTIONS.map(option => h(RadioOption, {
            key: option.value,
            name: "design-generate-mode",
            value: option.value,
            checked: mode === option.value,
            onChange: () => setMode(option.value),
            zcId: `design.generate.mode.${option.value}`,
          }, option.label))),
        h("p", { className: "zc-field__hint" },
          (DESIGN_MODE_OPTIONS.find(item => item.value === mode) || DESIGN_MODE_OPTIONS[0]).hint)),
      h(Field, { label: "每个页面条数", hint: "填 0 表示自适应（按页面复杂度有多少测多少，推荐）；也可填 1～20。" },
        h(TextInput, {
          ariaLabel: "每个页面条数",
          value: count,
          type: "number",
          inputMode: "numeric",
          zcId: "design.generate.count",
          onChange: event => setCount(event.target.value),
        })),
      h(Field, { label: "关注点（可选）", hint: "最多 200 个字符，例如：重点覆盖权限和异常输入。" },
        h(TextInput, {
          ariaLabel: "关注点",
          value: focus,
          maxLength: 200,
          zcId: "design.generate.focus",
          onChange: event => setFocus(event.target.value),
        })),
      h("p", { className: "zc-muted" }, `使用模型：${modelText}`),
      existingSelectedCount > 0
        ? h(Checkbox, {
          checked: overwrite, zcId: "design.generate.overwrite",
          onChange: event => setOverwrite(Boolean(event.target.checked)),
        }, `覆盖所选页面的旧用例（其中 ${formatNumber(existingSelectedCount)} 个页面已有用例）`)
        : null,
      h(Notice, { tone: "info", zcId: "design.generate.notice" },
        existingSelectedCount > 0 && overwrite
          ? "将替换所选已有页面的旧用例，未选中的页面不受影响。"
          : "已有用例会保留，新用例追加在后面。"),
      error ? h("p", { className: "zc-field__error", role: "alert" }, error) : null);
    }

    function CasesPanel(props) {
      const {
        project, pages, casesFile, selectedPageIds, caseSelection, setCaseSelection,
        filters, setFilters, onReload, onOpenEditor, generateOpen, onOpenGenerate,
        onCloseGenerate, onGenerateStarted, generateTask, generateError, scanning, pageCount, onConfirmDesign, onNavigateStep,
      } = props || {};
      const projectId = project && project.id ? project.id : "";
      const [busy, setBusy] = useState(false);
      const [actionError, setActionError] = useState(null);
      const [confirmDelete, setConfirmDelete] = useState(false);
      const tplFileRef = useRef(null);

      const uploadTemplate = async file => {
        if (!file || !projectId) return;
        setBusy(true); setActionError(null);
        try {
          const resp = await fetch("/api/dumate-case-template", {
            method: "POST",
            headers: { "X-Zhice-Template-Name": encodeURIComponent(file.name) },
            body: file,
          });
          const json = await resp.json().catch(parseErr => {
            console.warn("[zhice] 模板响应解析失败：", parseErr);
            return null;
          });
          if (!resp.ok || !json || json.ok !== true) {
            throw new Error((json && json.error && json.error.message) || `模板解析失败（HTTP ${resp.status}）`);
          }
          const data = json.data || {};
          const headers = Array.isArray(data.headers) ? data.headers : [];
          const columns = Array.isArray(data.columns) ? data.columns : [];
          const unmapped = Array.isArray(data.unmapped) ? data.unmapped : [];
          await api("design.updateTemplate", {
            projectId,
            template: { headers, columns, unmapped, fileName: data.fileName || file.name },
          });
          const unmappedTip = unmapped.length > 0 ? `（${unmapped.length} 列未映射将留空）` : "";
          showToast(`已导入模板「${file.name}」（${headers.length} 列）${unmappedTip}`, { tone: "ok" });
          if (typeof onReload === "function") await onReload();
        } catch (err) {
          setActionError(err);
          showToast(apiErrorMessage(err), { tone: "err" });
        } finally {
          setBusy(false);
        }
      };

      const cases = casesFile && Array.isArray(casesFile.cases) ? casesFile.cases : [];
      const version = (casesFile && Number(casesFile.version)) || 0;
      const confirmedVersion = (casesFile && Number(casesFile.confirmedVersion)) || 0;
      const confirmedRevision = (casesFile && Number(casesFile.confirmedRevision)) || (confirmedVersion > 0 ? 1 : 0);
      const includedCount = cases.filter(item => item && item.included === true).length;
      const confirmed = confirmedVersion > 0 && version === confirmedVersion;
      const selectedCount = caseSelection instanceof Set
        ? caseSelection.size
        : (caseSelection && typeof caseSelection.size === "number" ? caseSelection.size : 0);
      const filtered = useMemo(() => filterCases(cases, filters || {}), [cases, filters]);
      const casePageOptions = useMemo(() => {
        const usedIds = new Set(cases.map(item => item && item.pageId).filter(Boolean));
        const activeId = (filters && filters.pageId) || "";
        return [{ value: "", label: "页面：全部" }].concat(
          (pages || [])
            .filter(page => page && (usedIds.has(page.id) || page.id === activeId))
            .map(page => ({ value: page.id, label: page.name || page.route || page.id })),
        );
      }, [cases, pages, filters]);
      const selectedPages = useMemo(
        () => (pages || []).filter(page => (selectedPageIds || []).indexOf(page.id) >= 0),
        [pages, selectedPageIds],
      );
      const generating = Boolean(generateTask) && !isTaskTerminal(generateTask.status);
      const progress = generateTask && generateTask.progress ? generateTask.progress : {};
      const progressTotal = Number(progress.total) || selectedPages.length;
      const progressDone = Number(progress.done) || 0;

      const applyCaseOps = useCallback(async (ops, successText) => {
        if (!projectId) return false;
        setBusy(true);
        setActionError(null);
        try {
          await api("design.updateCases", { projectId, ops });
          if (typeof onReload === "function") await onReload();
          showToast(successText, { tone: "ok" });
          return true;
        } catch (requestError) {
          setActionError(requestError);
          showToast(apiErrorMessage(requestError), { tone: "err" });
          return false;
        } finally {
          setBusy(false);
        }
      }, [projectId, onReload]);

      const changeIncluded = async included => {
        const ids = Array.from(caseSelection || []);
        if (ids.length === 0) return;
        const ops = ids.map(caseId => (included
          ? { type: "include", caseId }
          : { type: "exclude", caseId }));
        const ok = await applyCaseOps(
          ops,
          included ? "已纳入评审" : "已排除评审",
        );
        if (ok) setCaseSelection(new Set());
      };

      const removeSelected = async () => {
        const ids = Array.from(caseSelection || []);
        setConfirmDelete(false);
        if (ids.length === 0) return;
        const ok = await applyCaseOps(
          ids.map(caseId => ({ type: "delete", caseId })),
          `已删除 ${formatNumber(ids.length)} 条用例`,
        );
        if (ok) setCaseSelection(new Set());
      };

      const visibleIds = filtered.map(item => item.id);
      const existingPageIds = useMemo(() => new Set(cases.map(item => item && item.pageId).filter(Boolean)), [cases]);
      const invertVisibleSelection = () => {
        const selectedSet = caseSelection instanceof Set ? caseSelection : new Set();
        selectRows(visibleIds.filter(id => !selectedSet.has(id)));
      };
      const selectRows = ids => {
        const chosen = new Set(ids);
        setCaseSelection(previous => {
          const next = new Set(previous || []);
          visibleIds.forEach(id => {
            if (chosen.has(id)) next.add(id);
            else next.delete(id);
          });
          return next;
        });
      };

      const columns = [
        { key: "id", title: "编号", width: 76 },
        { key: "title", title: "标题", render: item => h("span", { title: item.title }, item.title || "—") },
        { key: "page", title: "页面", width: 96, render: item => pageNameOf(pages, item.pageId) },
        { key: "priority", title: "优先级", width: 68 },
        { key: "origin", title: "来源", width: 132, render: item => caseOriginCell(item) },
        {
          key: "included",
          title: "纳入",
          width: 68,
          render: item => (item.included === true ? "纳入" : "已排除"),
        },
      ];

      const filterRow = h("div", { className: "zc-toolbar-filters" },
        h(TextInput, {
          ariaLabel: "搜索用例",
          value: (filters && filters.query) || "",
          zcId: "design.searchCases",
          placeholder: "搜索标题或编号…",
          onChange: event => setFilters({ ...(filters || {}), query: event.target.value }),
        }),
        h(Select, {
          ariaLabel: "按页面筛选",
          value: (filters && filters.pageId) || "",
          zcId: "design.filterPage",
          options: casePageOptions,
          onChange: event => setFilters({ ...(filters || {}), pageId: event.target.value }),
        }),
        h(Select, {
          ariaLabel: "按优先级筛选",
          value: (filters && filters.priority) || "",
          zcId: "design.filterPriority",
          options: [{ value: "", label: "优先级：全部" }].concat(
            Object.keys(PRIORITY_LABELS).map(key => ({ value: key, label: PRIORITY_LABELS[key] })),
          ),
          onChange: event => setFilters({ ...(filters || {}), priority: event.target.value }),
        }),
        h(Select, {
          ariaLabel: "按来源筛选",
          value: (filters && filters.origin) || "",
          zcId: "design.filterOrigin",
          options: [{ value: "", label: "来源：全部" }].concat(
            Object.keys(ORIGIN_LABELS).map(key => ({ value: key, label: ORIGIN_LABELS[key] })),
          ),
          onChange: event => setFilters({ ...(filters || {}), origin: event.target.value }),
        }),
        filtered.length > 0 ? h(Button, { zcId: "design.cases.all", onClick: () => selectRows(visibleIds) }, "全选当前") : null,
        filtered.length > 0 ? h(Button, { zcId: "design.cases.invert", onClick: invertVisibleSelection }, "反选") : null);

      const versionText = version === 0
        ? "还没有用例"
        : (confirmed
          ? `已定稿第 ${formatNumber(confirmedRevision || 1)} 版`
          : (confirmedRevision > 0 ? `第 ${formatNumber(confirmedRevision)} 版有改动，待重新定稿` : "尚未定稿"));
      const generateDisabled = scanning || generating || selectedPages.length === 0;
      const generateReason = scanning ? "正在扫描页面，请稍候。" : (generating ? "正在生成用例，请稍候。" : "请先在左侧勾选至少 1 个页面。");

      return h("section", { className: "zc-col", style: DESIGN_PANEL_STYLE, "aria-label": "用例列表" },
        h("div", { className: "zc-row" },
          h("strong", null, `用例（${formatNumber(cases.length)} 条，已纳入 ${formatNumber(includedCount)}）`),
          h("span", { className: "zc-muted" }, versionText),
          h("span", { className: "zc-spacer" }),
          h(Button, {
            variant: cases.length === 0 ? "primary" : "default",
            zcId: "design.generate", disabled: generateDisabled, disabledReason: generateReason, onClick: onOpenGenerate,
          }, generating ? "生成中…" : "生成用例…"),
          cases.length > 0 ? (confirmed
            ? h(Button, { variant: "primary", zcId: "design.goReview", onClick: () => onNavigateStep && onNavigateStep("review") }, "去评审")
            : h(Button, {
              variant: "primary", zcId: "design.confirm", disabled: busy || includedCount === 0,
              disabledReason: includedCount === 0 ? "至少保留 1 条纳入评审的用例后才能定稿。" : "正在处理其它操作，请稍候。",
              onClick: onConfirmDesign,
            }, "确认定稿")) : null,
          h(Button, { zcId: "design.addCase", onClick: () => onOpenEditor(null) }, "+ 新增"),
          h(Button, {
            zcId: "design.importTemplate",
            disabled: busy,
            disabledReason: "正在处理其它操作，请稍候。",
            onClick: () => { if (tplFileRef.current) tplFileRef.current.click(); },
          }, "导入模板…"),
          h("input", {
            ref: tplFileRef, type: "file", accept: ".csv,.xlsx,.xls", style: { display: "none" },
            "data-zc-id": "design.templateFile",
            onChange: e => { const f = e.target.files && e.target.files[0]; if (f) uploadTemplate(f); e.target.value = ""; },
          }),
          h(Button, {
            zcId: "design.exportCsv",
            disabled: cases.length === 0 || busy,
            disabledReason: cases.length === 0 ? "还没有用例可以导出。" : "正在处理其它操作，请稍候。",
            onClick: () => {
              triggerDownload({ download: "cases", projectId, format: "csv" });
              showToast("已开始下载用例 CSV", { tone: "ok" });
            },
          }, "导出 CSV")),
        filterRow,
        generateError ? h(Notice, { tone: "err", title: "这次生成没有完成", zcId: "design.generate.error" }, generateError) : null,
        actionError ? h(ErrorBox, { error: actionError, zcId: "design.cases.error" }) : null,
        generating
          ? h(Notice, { tone: "info", title: "正在生成用例", zcId: "design.generating" },
            `正在为 ${formatNumber(progressTotal)} 个页面生成用例（${formatNumber(progressDone)}/${formatNumber(progressTotal)}）。每完成一个页面，列表会自动刷新。`)
          : null,
        !generating && cases.length > 0 && !confirmed
          ? h(Notice, { tone: "warn", zcId: "design.unconfirmed" },
            confirmedVersion > 0
              ? "用例有改动，确认定稿后才能进入评审。"
              : "用例还没有定稿，确认定稿后才能进入评审。")
          : null,
        !generating && confirmed
          ? h(Notice, { tone: "ok", zcId: "design.confirmed" },
            `已定稿第 ${formatNumber(confirmedRevision || 1)} 版，可以进入评审；定稿后再改用例需要重新定稿。`)
          : null,
        h("div", { className: "zc-cases-table-wrap" },
          h(DataTable, {
            columns,
            rows: filtered,
            rowKey: "id",
            selectable: true,
            selectedIds: Array.from(caseSelection || []),
            onSelectChange: selectRows,
            onRowClick: item => onOpenEditor(item),
            empty: casesEmptyState(pageCount || 0, cases.length),
            zcId: "design.caseRow",
          })),
        selectedCount > 0
          ? h("div", { className: "zc-row", style: DESIGN_BAR_STYLE, "data-zc-id": "design.bulk" },
            confirmDelete
              ? h(Fragment, null,
                h("span", null, `确定删除 ${formatNumber(selectedCount)} 条？`),
                h(Button, {
                  zcId: "design.bulk.delete.confirm",
                  variant: "danger",
                  disabled: busy,
                  disabledReason: "正在处理其它操作，请稍候。",
                  onClick: removeSelected,
                }, "确定删除"),
                h(Button, {
                  zcId: "design.bulk.delete.cancel",
                  onClick: () => setConfirmDelete(false),
                }, "取消"))
              : h(Fragment, null,
                h("span", null, `选中 ${formatNumber(selectedCount)} 条：`),
                h(Button, {
                  zcId: "design.bulk.include",
                  disabled: busy,
                  disabledReason: "正在处理其它操作，请稍候。",
                  onClick: () => changeIncluded(true),
                }, "纳入"),
                h(Button, {
                  zcId: "design.bulk.exclude",
                  disabled: busy,
                  disabledReason: "正在处理其它操作，请稍候。",
                  onClick: () => changeIncluded(false),
                }, "排除"),
                h(Button, {
                  zcId: "design.bulk.delete",
                  variant: "danger",
                  disabled: busy,
                  disabledReason: "正在处理其它操作，请稍候。",
                  onClick: () => setConfirmDelete(true),
                }, "删除")))
          : null,
        h(GenerateDialog, {
          open: Boolean(generateOpen), onClose: onCloseGenerate, projectId, selectedPages, existingPageIds, onStarted: onGenerateStarted,
        }));
    }

    // ---- 32a-case-origin.js ----
    // 32a · 用例「来源」列的展示：来源类别 + 生成它的具体模型（originDetail 里记录的）。
    // 从 32-design-cases.js 搬出来（那边贴着 500 行上限，R7）；仍共享同一个 factory 作用域。
    function caseOriginLabelOf(item) {
      return ORIGIN_LABELS[item && item.origin] || (item && item.origin) || "—";
    }

    /** originDetail.model：只有真的记录了才显示，界面不编模型名。 */
    function caseOriginModelOf(item) {
      const detail = item && item.originDetail;
      return detail && typeof detail.model === "string" ? detail.model.trim() : "";
    }

    /** 悬浮说明：模型、生成模式、生成时间，有什么写什么。 */
    function caseOriginTitleOf(item) {
      const detail = item && item.originDetail ? item.originDetail : {};
      const parts = [];
      if (caseOriginModelOf(item)) parts.push("模型：" + caseOriginModelOf(item));
      if (detail.mode) parts.push("模式：" + detail.mode);
      if (detail.at) parts.push("生成于：" + formatTime(detail.at));
      return parts.length > 0 ? parts.join(" · ") : "来源：" + caseOriginLabelOf(item);
    }

    /** 来源列：规则模板保留原说明；模型生成的补上具体模型名。 */
    function caseOriginCell(item) {
      const label = caseOriginLabelOf(item);
      if (item && item.origin === "rule") {
        return h("span", { title: "规则模板，未经模型分析" },
          label,
          h("span", { className: "zc-muted" }, "，未经模型分析"));
      }
      const model = caseOriginModelOf(item);
      if (!model) return label;
      return h("span", { title: caseOriginTitleOf(item) },
        label,
        h("span", { className: "zc-muted" }, " · " + model));
    }

    // ---- 33-case-editor.js ----
    // T28 第二步：S2 用例编辑抽屉（字段、步骤与预期结果列表、保存 / 删除）。
    var CASE_PRIORITIES = Object.freeze(["P0", "P1", "P2"]);
    var CASE_CATEGORIES = Object.freeze(["功能", "校验", "边界", "权限", "异常"]);
    var CASE_EDITOR_MAX_LINES = 50;
    var CASE_EDITOR_TITLE_MIN = 4;
    var CASE_EDITOR_TITLE_MAX = 60;

    function blankCaseForm(pages) {
      return {
        title: "",
        pageId: pages && pages.length > 0 ? pages[0].id : "",
        priority: "P1",
        category: "功能",
        precondition: "",
        steps: [""],
        expected: [""],
        negative: false,
        included: true,
      };
    }

    function caseFormOf(caseItem, pages) {
      if (!caseItem) return blankCaseForm(pages);
      const fallbackPage = pages && pages.length > 0 ? pages[0].id : "";
      const steps = Array.isArray(caseItem.steps) && caseItem.steps.length > 0
        ? caseItem.steps.slice()
        : [""];
      const expected = Array.isArray(caseItem.expected) && caseItem.expected.length > 0
        ? caseItem.expected.slice()
        : [""];
      return {
        title: caseItem.title || "",
        pageId: caseItem.pageId || fallbackPage,
        priority: CASE_PRIORITIES.indexOf(caseItem.priority) >= 0 ? caseItem.priority : "P1",
        category: CASE_CATEGORIES.indexOf(caseItem.category) >= 0 ? caseItem.category : "功能",
        precondition: caseItem.precondition || "",
        steps,
        expected,
        negative: caseItem.negative === true,
        included: caseItem.included !== false,
      };
    }

    function cleanCaseLines(lines) {
      return (Array.isArray(lines) ? lines : [])
        .map(line => String(line === undefined || line === null ? "" : line).trim())
        .filter(line => line.length > 0);
    }

    function validateCaseForm(form) {
      const errors = {};
      const title = String(form.title || "").trim();
      const titleSize = [...title].length;
      if (titleSize < CASE_EDITOR_TITLE_MIN || titleSize > CASE_EDITOR_TITLE_MAX) {
        errors.title = `标题需要 ${CASE_EDITOR_TITLE_MIN}～${CASE_EDITOR_TITLE_MAX} 个字符。`;
      }
      if (!form.pageId) errors.pageId = "请选择页面。";
      if (cleanCaseLines(form.steps).length === 0) errors.steps = "至少填写 1 条步骤。";
      if (cleanCaseLines(form.expected).length === 0) errors.expected = "至少填写 1 条预期结果。";
      return errors;
    }

    function CaseLineEditor(props) {
      const { label, kind, lines, error, onLine, onAdd, onRemove, onMove, zcPrefix } = props || {};
      const list = Array.isArray(lines) ? lines : [];
      return h(Field, { label, required: true, error },
        h("div", { className: "zc-col" },
          list.map((line, index) => h("div", { key: `${kind}-${index}`, className: "zc-row" },
            h(TextInput, {
              ariaLabel: `${label}第 ${index + 1} 条`,
              value: line,
              zcId: `${zcPrefix}.${index}`,
              placeholder: `第 ${index + 1} 条`,
              onChange: event => onLine(index, event.target.value),
            }),
            h(IconButton, {
              ariaLabel: `上移${label}第 ${index + 1} 条`,
              title: "上移",
              zcId: `${zcPrefix}Up.${index}`,
              disabled: index === 0,
              disabledReason: "已经在第一条。",
              onClick: () => onMove(index, -1),
            }, "↑"),
            h(IconButton, {
              ariaLabel: `下移${label}第 ${index + 1} 条`,
              title: "下移",
              zcId: `${zcPrefix}Down.${index}`,
              disabled: index === list.length - 1,
              disabledReason: "已经在最后一条。",
              onClick: () => onMove(index, 1),
            }, "↓"),
            h(IconButton, {
              ariaLabel: `删除${label}第 ${index + 1} 条`,
              title: "删除这一条",
              zcId: `${zcPrefix}Remove.${index}`,
              disabled: list.length <= 1,
              disabledReason: "至少要保留 1 条。",
              onClick: () => onRemove(index),
            }, "×"))),
          h(Button, {
            zcId: `${zcPrefix}Add`,
            disabled: list.length >= CASE_EDITOR_MAX_LINES,
            disabledReason: `最多 ${CASE_EDITOR_MAX_LINES} 条。`,
            onClick: onAdd,
          }, "+ 添加一条")));
    }

    function CaseEditorDrawer(props) {
      const { open, project, caseItem, pages, onClose, onSaved, onDeleted } = props || {};
      const projectId = project && project.id ? project.id : "";
      const [form, setForm] = useState(() => blankCaseForm(pages));
      const [errors, setErrors] = useState({});
      const [dirty, setDirty] = useState(false);
      const [saving, setSaving] = useState(false);
      const [requestError, setRequestError] = useState(null);
      const [closeConfirm, setCloseConfirm] = useState(false);
      const [deleteConfirm, setDeleteConfirm] = useState(false);

      useEffect(() => {
        if (!open) return;
        setForm(caseFormOf(caseItem, pages));
        setErrors({});
        setDirty(false);
        setRequestError(null);
        setCloseConfirm(false);
        setDeleteConfirm(false);
      }, [open, caseItem]);

      const patchForm = values => {
        setForm(previous => ({ ...previous, ...values }));
        setDirty(true);
      };

      const setLine = (kind, index, value) => {
        patchForm({ [kind]: form[kind].map((line, current) => (current === index ? value : line)) });
      };

      const addLine = kind => {
        if (form[kind].length >= CASE_EDITOR_MAX_LINES) return;
        patchForm({ [kind]: form[kind].concat("") });
      };

      const removeLine = (kind, index) => {
        if (form[kind].length <= 1) return;
        patchForm({ [kind]: form[kind].filter((line, current) => current !== index) });
      };

      const moveLine = (kind, index, step) => {
        const list = form[kind].slice();
        const target = index + step;
        if (target < 0 || target >= list.length) return;
        const row = list.splice(index, 1)[0];
        list.splice(target, 0, row);
        patchForm({ [kind]: list });
      };

      const requestClose = () => {
        if (saving) return;
        if (dirty) {
          setCloseConfirm(true);
          return;
        }
        if (typeof onClose === "function") onClose();
      };

      const save = async () => {
        const nextErrors = validateCaseForm(form);
        setErrors(nextErrors);
        if (Object.keys(nextErrors).length > 0) return;
        setSaving(true);
        setRequestError(null);
        try {
          const payload = {
            title: form.title.trim(),
            pageId: form.pageId,
            priority: form.priority,
            category: form.category,
            precondition: form.precondition.trim(),
            steps: cleanCaseLines(form.steps),
            expected: cleanCaseLines(form.expected),
            negative: Boolean(form.negative),
            included: Boolean(form.included),
          };
          const ops = caseItem
            ? [{ type: "edit", caseId: caseItem.id, case: payload }]
            : [{ type: "add", case: { ...payload, origin: "manual" } }];
          await api("design.updateCases", { projectId, ops });
          setDirty(false);
          if (typeof onSaved === "function") await onSaved();
        } catch (requestErrorValue) {
          setRequestError(requestErrorValue);
          showToast(apiErrorMessage(requestErrorValue), { tone: "err" });
        } finally {
          setSaving(false);
        }
      };

      const remove = async () => {
        if (!caseItem || !projectId) return;
        setDeleteConfirm(false);
        setSaving(true);
        setRequestError(null);
        try {
          await api("design.updateCases", {
            projectId,
            ops: [{ type: "delete", caseId: caseItem.id }],
          });
          setDirty(false);
          if (typeof onDeleted === "function") await onDeleted();
        } catch (requestErrorValue) {
          setRequestError(requestErrorValue);
          showToast(apiErrorMessage(requestErrorValue), { tone: "err" });
        } finally {
          setSaving(false);
        }
      };

      const originLabel = caseItem
        ? (ORIGIN_LABELS[caseItem.origin] || caseItem.origin || "未知")
        : "手动";
      const generatedAt = caseItem && caseItem.originDetail ? caseItem.originDetail.at : "";
      // 模型生成的用例补上具体模型名；没记录就不写，不猜。
      const originModel = caseItem ? caseOriginModelOf(caseItem) : "";
      const originText = caseItem
        ? `来源：${originLabel}${originModel ? `（${originModel}）` : ""}${generatedAt ? ` · 生成于 ${formatTime(generatedAt)}` : ""}${caseItem.edited ? " · 已编辑" : ""}`
        : "来源：手动新增，保存后记为手动";

      const footer = h(Fragment, null,
        caseItem
          ? h(Button, {
            zcId: "design.caseDelete",
            variant: "danger",
            disabled: saving,
            disabledReason: "正在保存。",
            onClick: () => setDeleteConfirm(true),
          }, "删除")
          : null,
        h("span", { className: "zc-spacer" }),
        h(Button, {
          zcId: "design.caseCancel",
          disabled: saving,
          disabledReason: "正在保存。",
          onClick: requestClose,
        }, "取消"),
        h(Button, {
          zcId: "design.caseSave",
          variant: "primary",
          disabled: saving,
          disabledReason: "正在保存。",
          onClick: save,
        }, saving ? "保存中…" : "保存"));

      return h(Fragment, null,
        h(Drawer, {
          open: Boolean(open),
          title: caseItem ? "编辑用例" : "新增用例",
          width: 420,
          onClose: requestClose,
          footer,
          zcId: "design.caseEditor",
        },
        requestError ? h(ErrorBox, { error: requestError, zcId: "design.caseEditor.error" }) : null,
        h(Field, { label: "标题", required: true, error: errors.title },
          h(TextInput, {
            ariaLabel: "标题",
            value: form.title,
            maxLength: CASE_EDITOR_TITLE_MAX,
            zcId: "design.caseEditor.title",
            onChange: event => patchForm({ title: event.target.value }),
          })),
        h(Field, { label: "页面", required: true, error: errors.pageId },
          h(Select, {
            ariaLabel: "页面",
            value: form.pageId,
            zcId: "design.caseEditor.page",
            options: (pages || []).map(page => ({
              value: page.id,
              label: page.name || page.route || page.id,
            })),
            onChange: event => patchForm({ pageId: event.target.value }),
          })),
        h("div", { className: "zc-row" },
          h(Field, { label: "优先级", required: true },
            h(Select, {
              ariaLabel: "优先级",
              value: form.priority,
              zcId: "design.caseEditor.priority",
              options: CASE_PRIORITIES.map(value => ({ value, label: value })),
              onChange: event => patchForm({ priority: event.target.value }),
            })),
          h(Field, { label: "类别", required: true },
            h(Select, {
              ariaLabel: "类别",
              value: form.category,
              zcId: "design.caseEditor.category",
              options: CASE_CATEGORIES.map(value => ({ value, label: value })),
              onChange: event => patchForm({ category: event.target.value }),
            }))),
        h(Field, { label: "前置条件", hint: "最多 500 个字符。" },
          h(TextInput, {
            ariaLabel: "前置条件",
            value: form.precondition,
            maxLength: 500,
            zcId: "design.caseEditor.precondition",
            onChange: event => patchForm({ precondition: event.target.value }),
          })),
        h(CaseLineEditor, {
          label: "步骤",
          kind: "steps",
          lines: form.steps,
          error: errors.steps,
          zcPrefix: "design.caseEditor.step",
          onLine: (index, value) => setLine("steps", index, value),
          onAdd: () => addLine("steps"),
          onRemove: index => removeLine("steps", index),
          onMove: (index, step) => moveLine("steps", index, step),
        }),
        h(CaseLineEditor, {
          label: "预期结果",
          kind: "expected",
          lines: form.expected,
          error: errors.expected,
          zcPrefix: "design.caseEditor.expected",
          onLine: (index, value) => setLine("expected", index, value),
          onAdd: () => addLine("expected"),
          onRemove: index => removeLine("expected", index),
          onMove: (index, step) => moveLine("expected", index, step),
        }),
        h("div", { className: "zc-row" },
          h(Switch, {
            ariaLabel: "负向用例",
            checked: Boolean(form.negative),
            zcId: "design.caseEditor.negative",
            onChange: checked => patchForm({ negative: checked }),
          }, "负向用例"),
          h(Switch, {
            ariaLabel: "纳入评审",
            checked: Boolean(form.included),
            zcId: "design.caseEditor.included",
            onChange: checked => patchForm({ included: checked }),
          }, "纳入评审")),
        h(CaseMetaRow, { caseItem, zcId: "design.caseEditor.basis" }),
        h("p", { className: "zc-muted", "data-zc-id": "design.caseEditor.origin" }, originText),
        h(ConfirmDialog, {
          open: closeConfirm,
          title: "关闭用例编辑",
          confirmText: "关闭",
          zcId: "design.caseEditor.closeConfirm",
          description: "有未保存的修改，确定关闭？",
          onCancel: () => setCloseConfirm(false),
          onConfirm: () => {
            setCloseConfirm(false);
            setDirty(false);
            if (typeof onClose === "function") onClose();
          },
        }),
        h(ConfirmDialog, {
          open: deleteConfirm,
          title: "删除用例",
          danger: true,
          confirmText: "删除",
          zcId: "design.caseEditor.deleteConfirm",
          description: caseItem ? `确定删除用例 ${caseItem.id}？删除后编号不会回收，且不能撤销。` : "",
          onCancel: () => setDeleteConfirm(false),
          onConfirm: remove,
        })));
    }

    // ---- 34-apitest.js ----
    // T28 第三步：S3 接口页。
    // 接口清单来自本步补齐的只读 action apitest.getCatalog；只读 / 写入 / 已拦截数量来自只读的
    // apitest.runPreview（空 endpointIds 在后端表示全部，不会执行任何请求）。取不到就显示空状态，
    // 不伪造接口或结果（R2）。源文件共享同一 factory 作用域，不写 import/export。

    var API_METHOD_OPTIONS = Object.freeze([
      { value: "", label: "全部方法" }, { value: "GET", label: "GET" }, { value: "POST", label: "POST" },
      { value: "PUT", label: "PUT" }, { value: "PATCH", label: "PATCH" }, { value: "DELETE", label: "DELETE" },
      { value: "HEAD", label: "HEAD" }, { value: "OPTIONS", label: "OPTIONS" },
    ]);
    var API_RESULT_OPTIONS = Object.freeze([
      { value: "", label: "全部结果" }, { value: "passed", label: "通过" }, { value: "failed", label: "失败" },
      { value: "not_run", label: "未执行" }, { value: "blocked", label: "已拦截" },
    ]);
    // 方法标签只用设计令牌，不写字面颜色（R9）。
    var API_METHOD_TONES = Object.freeze({
      GET: { color: "var(--zc-accent)", background: "var(--zc-accent-soft)" },
      HEAD: { color: "var(--zc-accent)", background: "var(--zc-accent-soft)" },
      OPTIONS: { color: "var(--zc-text-2)", background: "var(--zc-surface-2)" },
      POST: { color: "var(--zc-warn)", background: "var(--zc-warn-soft)" },
      PUT: { color: "var(--zc-warn)", background: "var(--zc-warn-soft)" },
      PATCH: { color: "var(--zc-warn)", background: "var(--zc-warn-soft)" },
      DELETE: { color: "var(--zc-err)", background: "var(--zc-err-soft)" },
    });
    // 页面把主按钮需要的数据发布给 STEP_ACTIONS.apitest；两处渲染共享同一份状态。
    var API_ACTIONS = { run: null, state: null };
    var zcApiState = { endpointCount: 0, hasRun: false, scanning: false, running: false, busy: false };
    var zcApiStateListeners = [];

    function publishApiState(patch) {
      zcApiState = { ...zcApiState, ...patch };
      API_ACTIONS.state = zcApiState;
      zcApiStateListeners.slice().forEach(listener => listener(zcApiState));
    }

    function useApiState() {
      const [state, setState] = useState(zcApiState);
      useEffect(() => {
        zcApiStateListeners.push(setState);
        setState(zcApiState);
        return () => { zcApiStateListeners = zcApiStateListeners.filter(listener => listener !== setState); };
      }, []);
      return state;
    }

    function apiTextOf(value) { return typeof value === "string" ? value : ""; }

    function apiBaseUrlOf(project) {
      return project && project.target ? apiTextOf(project.target.backendUrl).trim() : "";
    }
    function apiSourceRefOf(endpoint) {
      const file = apiTextOf(endpoint && endpoint.file).trim();
      const line = Number(endpoint && endpoint.line) > 0 ? Number(endpoint.line) : 0;
      if (!file) return "—";
      return line > 0 ? `${file}:${line}` : file;
    }

    function apiBlockedMapOf(preview) {
      const map = new Map();
      const list = preview && Array.isArray(preview.blocked) ? preview.blocked : [];
      for (const item of list) {
        if (item) map.set(`${apiTextOf(item.method)} ${apiTextOf(item.path)}`, apiTextOf(item.reason));
      }
      return map;
    }

    /** 一条接口的展示结论：通过 / 失败 / 未执行 / 已拦截。 */
    function apiBucketOf(endpoint, result, blockedMap) {
      const key = `${apiTextOf(endpoint.method)} ${apiTextOf(endpoint.path)}`;
      if (blockedMap.has(key)) return { key: "blocked", reason: blockedMap.get(key) };
      if (!result) return { key: "not_run", reason: "" };
      const status = apiTextOf(result.status);
      const reason = apiTextOf(result.reason);
      if (status === "passed") return { key: "passed", reason: "" };
      if (status === "failed") return { key: "failed", reason };
      if (/拦截|安全规则|禁止/.test(reason)) return { key: "blocked", reason };
      if (reason.includes("写入") || reason.includes("确认")) return { key: "not_run", reason: "写入，需确认" };
      return { key: "not_run", reason };
    }

    function apiResultCell(bucket, result) {
      if (bucket.key === "blocked") {
        return h("span", { className: "zc-chip zc-chip--skipped", title: bucket.reason || "已拦截" }, "已拦截");
      }
      const status = result && apiTextOf(result.status) ? apiTextOf(result.status) : "not_run";
      const suffix = bucket.reason ? `（${bucket.reason}）` : "";
      return h("div", { className: "zc-row" },
        h(StatusChip, { status }),
        suffix ? h("span", { className: "zc-muted zc-truncate", title: bucket.reason, style: { maxWidth: "150px" } }, suffix) : null);
    }

    function apiDurationOf(result) {
      if (!result || apiTextOf(result.status) === "running") return "—";
      const ms = Number(result.durationMs);
      return Number.isFinite(ms) && ms > 0 ? formatDuration(ms) : "—";
    }

    function apiCountsOf(preview, latestRun) {
      if (preview) {
        return {
          read: Number(preview.read) || 0,
          write: Array.isArray(preview.write) ? preview.write.length : 0,
          blocked: Array.isArray(preview.blocked) ? preview.blocked.length : 0,
        };
      }
      const summary = latestRun && latestRun.summary ? latestRun.summary : {};
      return { read: Number(summary.read) || 0, write: Number(summary.write) || 0, blocked: Number(summary.blocked) || 0 };
    }


    function apiFilterEndpoints(endpoints, filters, resultById, blockedMap) {
      const keyword = String(filters.query || "").trim().toLowerCase();
      return (endpoints || []).filter(endpoint => {
        if (!endpoint) return false;
        if (filters.method && apiTextOf(endpoint.method) !== filters.method) return false;
        if (keyword && !apiTextOf(endpoint.path).toLowerCase().includes(keyword)) return false;
        if (!filters.result) return true;
        return apiBucketOf(endpoint, resultById.get(endpoint.id), blockedMap).key === filters.result;
      });
    }

    function ApiMethodTag(props) {
      const method = apiTextOf(props && props.method).toUpperCase() || "GET";
      return h("span", {
        className: "zc-chip zc-mono",
        style: API_METHOD_TONES[method] || API_METHOD_TONES.OPTIONS,
        title: method,
      }, method);
    }

    /** 门禁提示条：blocked 给放行入口，warn 说明风险，overridden 显示理由。 */
    function apiGateNotice(gate, onOverride) {
      if (!gate) return null;
      const state = apiTextOf(gate.state);
      const failed = gate.apitestSummary ? Number(gate.apitestSummary.failed) || 0 : 0;
      if (state === "blocked") {
        return h(Notice, {
          tone: "err", zcId: "api.gate.blocked",
          title: `接口测试有 ${formatNumber(failed)} 个失败，评审已锁定`,
          action: h(Button, { zcId: "gate.override", onClick: onOverride }, "填写放行理由"),
        }, "可以修复后重跑接口测试，或填写放行理由继续评审。");
      }
      if (state === "warn") return h(Notice, { tone: "warn", zcId: "api.gate.warn" },
        `接口测试有 ${formatNumber(failed)} 个失败，评审可以继续，报告中会标注风险。`);
      if (state === "overridden") return h(Notice, { tone: "ok", zcId: "api.gate.overridden" }, apiTextOf(gate.reason) || "已放行。");
      if (state === "pending") return h(Notice, { tone: "info", zcId: "api.gate.pending" }, apiTextOf(gate.reason) || "还没有可用的接口测试结果。");
      return null;
    }

    /** 填写放行理由：5～200 字，成功后把最新门禁状态交给调用方。S4 复用本组件。 */
    function GateOverrideDialog(props) {
      const { open, projectId, onClose, onSaved } = props || {};
      const [reason, setReason] = useState("");
      const [error, setError] = useState(null);
      const [busy, setBusy] = useState(false);
      useEffect(() => { if (open) { setReason(""); setError(null); setBusy(false); } }, [open]);
      const save = async () => {
        const text = reason.trim();
        const length = [...text].length;
        if (length < 5 || length > 200) {
          setError(new ZcApiError("BAD_INPUT", "请填写 5～200 字的放行理由。", "放行理由会保存在项目配置里，并显示在评审门禁状态中。"));
          return;
        }
        setBusy(true); setError(null);
        try {
          const data = await api("gate.override", { projectId, reason: text });
          if (typeof onSaved === "function") onSaved(data && data.gate ? data.gate : data);
          if (typeof onClose === "function") onClose();
        } catch (requestError) { setError(requestError); } finally { setBusy(false); }
      };
      const footer = h(Fragment, null,
        h(Button, { zcId: "gate.override.cancel", onClick: onClose, disabled: busy, disabledReason: "正在保存。" }, "取消"),
        h(Button, {
          zcId: "gate.override.save", variant: "primary", onClick: save,
          disabled: busy || !reason.trim(), disabledReason: busy ? "正在保存。" : "请填写放行理由。",
        }, busy ? "保存中…" : "保存"));
      return h(Dialog, { open: Boolean(open), title: "填写放行理由", onClose, width: 520, zcId: "gate.override.dialog", footer },
        h("p", { className: "zc-muted" }, "放行理由会保存在项目配置里，并显示在评审门禁状态中；下一次接口测试运行后自动失效。"),
        h(Field, { label: "放行理由", required: true, hint: "5～200 字。" },
          h(TextInput, { value: reason, maxLength: 200, zcId: "gate.override.reason", ariaLabel: "放行理由", onChange: event => setReason(event.target.value) })),
        error ? h(ErrorBox, { error }) : null);
    }

    /** 接口详情抽屉：请求与响应摘要、断言结果、AI 诊断入口。 */
    function ApiEndpointDrawer(props) {
      const { open, project, endpoint, result, bucket, latestRun, onClose, openTask, onRefresh } = props || {};
      const [diagnoseTaskId, setDiagnoseTaskId] = useState("");
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState(null);
      const doneRef = useRef("");
      useEffect(() => { if (!open) { setDiagnoseTaskId(""); setBusy(false); setError(null); doneRef.current = ""; } }, [open]);
      const diagnoseHook = useTask(diagnoseTaskId, {
        onUpdate: current => {
          if (!current || !isTaskTerminal(current.status) || doneRef.current === current.id) return;
          doneRef.current = current.id;
          if (current.error) setError(taskErrorOf(current, "接口诊断失败。"));
          if (typeof onRefresh === "function") onRefresh();
        },
      });
      if (!open || !endpoint) return null;

      const projectId = project && project.id ? project.id : "";
      const runId = latestRun && latestRun.id ? latestRun.id : "";
      const base = apiBaseUrlOf(project);
      const fallbackUrl = base ? `${base.replace(/\/$/, "")}${endpoint.path}` : apiTextOf(endpoint.path);
      const requestUrl = result && apiTextOf(result.url) ? result.url : fallbackUrl;
      const diagnosis = latestRun && latestRun.diagnosis ? latestRun.diagnosis[endpoint.id] : null;
      const diagnosing = Boolean(diagnoseTaskId) && !diagnoseHook.error
        && (!diagnoseHook.task || !isTaskTerminal(diagnoseHook.task.status));
      const canDiagnose = Boolean(runId) && Boolean(result) && apiTextOf(result.status) === "failed";
      const startDiagnose = async () => {
        setBusy(true); setError(null);
        try {
          const task = await api("apitest.diagnose", { projectId, runId, endpointId: endpoint.id });
          if (!task || !task.taskId) throw new ZcApiError("INTERNAL", "接口诊断没有返回任务编号。", "请重试；如果反复出现，请查看插件日志。");
          setDiagnoseTaskId(String(task.taskId));
          if (typeof openTask === "function") openTask(task.taskId);
        } catch (requestError) { setError(requestError); } finally { setBusy(false); }
      };
      const reason = !runId
        ? "先运行一次接口测试，才能诊断失败的接口。"
        : (!result || apiTextOf(result.status) !== "failed" ? "只有最近一次结果为失败的接口才能诊断。" : "正在查找原因，请稍候。");
      return h(Drawer, { open, title: `${apiTextOf(endpoint.method)} ${apiTextOf(endpoint.path)}`, onClose, width: 640, zcId: "api.detail" },
        h("div", { className: "zc-col", "data-zc-id": "api.detail.body" },
          h("div", { className: "zc-row" }, h(ApiMethodTag, { method: endpoint.method }), h("span", { className: "zc-mono" }, requestUrl)),
          h("p", { className: "zc-muted" }, `来源文件：${apiSourceRefOf(endpoint)}`),
          h("h3", null, "最近一次请求"),
          result
            ? h("pre", { className: "zc-task-log" }, `${apiTextOf(result.method)} ${apiTextOf(result.url) || requestUrl}`)
            : h("p", { className: "zc-muted" }, "还没有执行记录。"),
          h("h3", null, "响应摘要（已脱敏）"),
          result && result.response
            ? h("pre", { className: "zc-task-log" }, `HTTP ${formatNumber(result.response.status)}\n${apiTextOf(result.response.bodyPreview) || "（没有响应内容）"}`)
            : h("p", { className: "zc-muted" }, "还没有响应内容。"),
          h("h3", null, "断言结果"),
          apiResultCell(bucket || { key: "not_run", reason: "" }, result),
          h("h3", null, "原因分析"),
          diagnosis && apiTextOf(diagnosis.text)
            ? h(Fragment, null,
              h("p", { className: "zc-muted" }, "以下内容由模型生成，仅供参考"),
              h("pre", { className: "zc-task-log" }, apiTextOf(diagnosis.text)))
            : h("p", { className: "zc-muted" }, diagnosing ? "正在查找原因，完成后会自动刷新。" : "诊断完成后刷新查看。"),
          error ? h(ErrorBox, { error, zcId: "api.diagnose.error" }) : null,
          h("div", { className: "zc-row" },
            h(Button, {
              zcId: "api.diagnose", onClick: startDiagnose, disabled: busy || diagnosing || !canDiagnose, disabledReason: reason,
            }, diagnosing ? "正在查找原因…" : "让 AI 查找原因"))));
    }

    function ApiTestPage(props) {
      const { project, refreshToken, openTask, onNavigateStep, onOpenSettings, onComplete, ctx } = props || {};
      const projectId = project && project.id ? project.id : "";
      const [projectInfo, setProjectInfo] = useState(project || null);
      const [gate, setGate] = useState(null);
      const [catalog, setCatalog] = useState(null);
      const [latestRun, setLatestRun] = useState(null);
      const [preview, setPreview] = useState(null);
      const [loading, setLoading] = useState(false);
      const [error, setError] = useState(null);
      const [filters, setFilters] = useState({ query: "", method: "", result: "" });
      const [selectedIds, setSelectedIds] = useState([]);
      const [drawerId, setDrawerId] = useState("");
      const [writePreview, setWritePreview] = useState(null);
      const [overrideOpen, setOverrideOpen] = useState(false);
      const [reportOpen, setReportOpen] = useState(false);
      const [busy, setBusy] = useState(false);
      const [scanTaskId, setScanTaskId] = useState("");
      const [runTaskId, setRunTaskId] = useState("");
      const scanDoneRef = useRef("");
      const runDoneRef = useRef("");

      const load = useCallback(async () => {
        if (!projectId) return null;
        setLoading(true);
        try {
          const [projectData, gateData, catalogData, tasks] = await Promise.all([
            api("project.get", { projectId }),
            api("gate.get", { projectId }),
            api("apitest.getCatalog", { projectId }),
            api("task.list", { projectId }).catch(requestError => {
              // 任务列表只用来恢复“扫描中 / 运行中”的显示，取不到不影响接口清单。
              console.warn("[zhice] 读取任务列表失败：", requestError);
              return [];
            }),
          ]);
          const endpoints = catalogData && catalogData.catalog && Array.isArray(catalogData.catalog.endpoints)
            ? catalogData.catalog.endpoints : [];
          let nextPreview = null;
          if (endpoints.length > 0) {
            try {
              nextPreview = await api("apitest.runPreview", { projectId });
            } catch (previewError) {
              // 分类数量只用于头部展示；取不到时退回最近一次运行的统计，不阻断清单。
              console.warn("[zhice] 读取接口分类数量失败：", previewError);
            }
          }
          const active = (Array.isArray(tasks) ? tasks : []).find(task => task
            && (task.status === "running" || task.status === "queued"));
          if (active && active.kind === "apitest.scan") setScanTaskId(current => current || String(active.id));
          if (active && active.kind === "apitest.run") setRunTaskId(current => current || String(active.id));
          setProjectInfo(projectData || project || null);
          setGate(gateData || null); setCatalog(catalogData ? catalogData.catalog : null);
          setLatestRun(catalogData ? catalogData.latestRun : null); setPreview(nextPreview);
          setError(null);
          return { endpointCount: endpoints.length };
        } catch (requestError) {
          setError(requestError); return null;
        } finally { setLoading(false); }
      }, [projectId, project]);

      useEffect(() => {
        setProjectInfo(project || null); setGate(null); setCatalog(null); setLatestRun(null); setPreview(null);
        setFilters({ query: "", method: "", result: "" }); setSelectedIds([]); setDrawerId("");
        setWritePreview(null); setOverrideOpen(false); setBusy(false); setError(null); setScanTaskId(""); setRunTaskId("");
      }, [projectId]);
      useEffect(() => { load(); }, [load, refreshToken]);

      const scanHook = useTask(scanTaskId, {
        onUpdate: current => {
          if (!current || !isTaskTerminal(current.status) || scanDoneRef.current === current.id) return;
          scanDoneRef.current = current.id;
          load().then(data => {
            if (current.error) setError(taskErrorOf(current, "接口扫描失败。"));
            else if (data && current.status === "succeeded") showToast(`识别到 ${formatNumber(data.endpointCount)} 个接口`, { tone: "ok" });
          });
        },
      });
      const scanTask = scanHook.task;
      const scanning = Boolean(scanTaskId) && !scanHook.error && (!scanTask || !isTaskTerminal(scanTask.status));

      const runHook = useTask(runTaskId, {
        onUpdate: current => {
          if (!current || !isTaskTerminal(current.status) || runDoneRef.current === current.id) return;
          runDoneRef.current = current.id;
          load();
          if (current.error) setError(taskErrorOf(current, "接口测试失败。"));
          else if (current.status === "succeeded" || current.status === "partial") showToast("接口测试已完成", { tone: "ok" });
        },
      });
      const runTask = runHook.task;
      const running = Boolean(runTaskId) && !runHook.error && (!runTask || !isTaskTerminal(runTask.status));

      const endpoints = useMemo(() => {
        const list = catalog && Array.isArray(catalog.endpoints) ? catalog.endpoints : [];
        return list.filter(item => item && apiTextOf(item.method) && apiTextOf(item.path));
      }, [catalog]);
      const resultById = useMemo(() => {
        const map = new Map();
        const results = latestRun && Array.isArray(latestRun.results) ? latestRun.results : [];
        results.forEach(item => { if (item && item.endpointId) map.set(item.endpointId, item); });
        return map;
      }, [latestRun]);
      const blockedMap = useMemo(() => apiBlockedMapOf(preview), [preview]);
      const visible = useMemo(() => apiFilterEndpoints(endpoints, filters, resultById, blockedMap),
        [endpoints, filters, resultById, blockedMap]);
      const counts = apiCountsOf(preview, latestRun);
      const backendUrl = apiBaseUrlOf(projectInfo || project);
      const countsText = `已识别 ${formatNumber(endpoints.length)} 个接口（只读 ${formatNumber(counts.read)} · 写入 ${formatNumber(counts.write)} · 已拦截 ${formatNumber(counts.blocked)}）`;

      const scan = useCallback(async () => {
        setBusy(true); setError(null);
        try {
          const result = await api("apitest.scan", { projectId });
          if (!result || !result.taskId) {
            throw new ZcApiError("INTERNAL", "接口扫描没有返回任务编号。", "请重试；如果反复出现，请查看插件日志。");
          }
          setScanTaskId(String(result.taskId));
          if (typeof openTask === "function") openTask(result.taskId);
        } catch (requestError) { setError(requestError); } finally { setBusy(false); }
      }, [projectId, openTask]);

      const startRun = useCallback(async (includeWrite, confirmToken, endpointIds) => {
        setBusy(true); setError(null); setWritePreview(null);
        try {
          const params = { projectId, includeWrite };
          if (Array.isArray(endpointIds) && endpointIds.length > 0) params.endpointIds = endpointIds;
          if (confirmToken) params.confirmToken = confirmToken;
          const result = await api("apitest.run", params);
          if (!result || !result.taskId) {
            throw new ZcApiError("INTERNAL", "接口测试没有返回任务编号。", "请重试；如果反复出现，请查看插件日志。");
          }
          setRunTaskId(String(result.taskId));
          if (typeof openTask === "function") openTask(result.taskId);
        } catch (requestError) { setError(requestError); } finally { setBusy(false); }
      }, [projectId, openTask]);

      const requestRun = useCallback(async () => {
        const ids = selectedIds.slice();
        setBusy(true); setError(null);
        try {
          const previewData = await api("apitest.runPreview", { projectId, endpointIds: ids });
          const writes = previewData && Array.isArray(previewData.write) ? previewData.write : [];
          if (writes.length > 0 && previewData.confirmToken) { setWritePreview(previewData); return; }
          await startRun(false, "", ids);
        } catch (requestError) { setError(requestError); } finally { setBusy(false); }
      }, [projectId, selectedIds, startRun]);

      useEffect(() => {
        API_ACTIONS.run = requestRun;
        return () => { API_ACTIONS.run = null; };
      }, [requestRun]);
      useEffect(() => {
        publishApiState({ endpointCount: endpoints.length, hasRun: Boolean(latestRun), scanning, running, busy: busy || scanning || running, selectedCount: selectedIds.length });
      }, [endpoints.length, latestRun, scanning, running, busy, selectedIds.length]);
      useEffect(() => () => {
        zcApiState = { endpointCount: 0, hasRun: false, scanning: false, running: false, busy: false };
        API_ACTIONS.state = zcApiState;
      }, []);

      if (!backendUrl) {
        return h(Empty, {
          zcId: "api.noBackend", title: "这个项目没有填写后端地址", description: "接口测试是可选步骤，可以直接去评审。",
          action: h("div", { className: "zc-row" },
            h(Button, { variant: "primary", zcId: "api.goConfig", onClick: () => onNavigateStep("config") }, "去填写后端地址"),
            h(Button, { zcId: "api.skipReview", onClick: () => onNavigateStep("review") }, "跳过，去评审")),
        });
      }

      const columns = [
        { key: "method", title: "方法", width: 84, render: item => h(ApiMethodTag, { method: item.method }) },
        { key: "path", title: "路径", render: item => h("span", { className: "zc-mono", title: item.path }, item.path) },
        { key: "source", title: "来源", width: 190, render: item => { const full = apiSourceRefOf(item); const short = full.split(/[\\/]/).pop() || full; return h("span", { className: "zc-mono zc-truncate", title: full }, short); } },
        { key: "result", title: "最近结果", width: 200, render: item => apiResultCell(apiBucketOf(item, resultById.get(item.id) || null, blockedMap), resultById.get(item.id) || null) },
        { key: "duration", title: "耗时", width: 78, align: "right", render: item => apiDurationOf(resultById.get(item.id) || null) },
      ];  const drawerEndpoint = endpoints.find(item => item.id === drawerId) || null;
      const drawerResult = drawerEndpoint ? resultById.get(drawerEndpoint.id) || null : null;
      const tableLoading = (loading && endpoints.length === 0) || (scanning && endpoints.length === 0);

      return h(Fragment, null,
        h("section", { className: "zc-col", "aria-label": "接口测试", "data-zc-id": "api.page" },
          h("div", { className: "zc-row" },
            h("span", null, "后端 ", h("span", { className: "zc-mono" }, backendUrl)),
            h("span", { className: "zc-muted" }, countsText),
            h("span", { className: "zc-spacer" }),
            h(Button, { zcId: "api.reportPreview", disabled: !latestRun, disabledReason: "先运行一次接口测试才能预览报告。", onClick: () => setReportOpen(true) }, "报告预览…"),
            h(Button, { zcId: "api.scan", disabled: scanning || busy || running, disabledReason: scanning ? "正在扫描接口，请稍候。" : (running ? "正在运行接口测试，请稍候。" : "正在处理其它操作，请稍候。"), onClick: scan }, scanning ? "扫描中…" : "重新扫描")),
          apiGateNotice(gate, () => setOverrideOpen(true)),
          error ? h(ErrorBox, { error, onRetry: () => load(), zcId: "api.error" }) : null,
          scanning ? h(Notice, { tone: "info", zcId: "api.scanning" }, "正在扫描源码里的接口，完成后列表会自动刷新。") : null,
          !scanning && !loading && endpoints.length > 0 && !latestRun
            ? h(Notice, { tone: "info", zcId: "api.noRun" }, "运行接口测试后在这里查看结果。")
            : null,
          h("div", { className: "zc-toolbar-filters" },
            h(TextInput, {
              value: filters.query, zcId: "api.search", placeholder: "搜索接口路径…", ariaLabel: "搜索接口路径",
              onChange: event => setFilters(previous => ({ ...previous, query: event.target.value })),
            }),
            h(Select, {
              value: filters.method, zcId: "api.filterMethod", ariaLabel: "按方法筛选", options: API_METHOD_OPTIONS,
              onChange: event => setFilters(previous => ({ ...previous, method: event.target.value })),
            }),
            h(Select, {
              value: filters.result, zcId: "api.filterResult", ariaLabel: "按结果筛选", options: API_RESULT_OPTIONS,
              onChange: event => setFilters(previous => ({ ...previous, result: event.target.value })),
            }),
            visible.length > 0 ? h(Button, { zcId: "api.selectAll", onClick: () => setSelectedIds(visible.map(item => item.id)) }, "全选当前") : null,
            visible.length > 0 ? h(Button, { zcId: "api.selectInvert", onClick: () => setSelectedIds(prev => { const s = new Set(prev); return visible.map(i => i.id).filter(id => !s.has(id)); }) }, "反选") : null,
            visible.length > 0 ? h(Button, { zcId: "api.selectPending", onClick: () => setSelectedIds(visible.filter(i => { const k = apiBucketOf(i, resultById.get(i.id), blockedMap).key; return k === "failed" || k === "not_run"; }).map(i => i.id)) }, "失败/未跑") : null),
          h("div", { className: "zc-cases-table-wrap" }, h(DataTable, {
            columns, rows: visible, rowKey: "id", selectable: true, selectedIds,
            onSelectChange: setSelectedIds, onRowClick: item => setDrawerId(item.id), loading: tableLoading,
            empty: endpoints.length === 0
              ? h(Empty, { title: "这次扫描没有识别到接口", description: "常见原因：源码目录里没有服务端路由文件，或后端不是 Spring、Express/Koa、Flask/FastAPI、Django、Gin（例如 Laravel、Rails、.NET 目前识别不了）。这类项目可以直接跳过接口步骤。" })
              : h(Empty, { title: "没有匹配的接口", description: "调整搜索或筛选条件后再看。" }),
            zcId: "api.table",
          }))),
        h(ApiEndpointDrawer, {
          open: Boolean(drawerEndpoint), project: projectInfo || project, endpoint: drawerEndpoint,
          result: drawerResult, bucket: drawerEndpoint ? apiBucketOf(drawerEndpoint, drawerResult, blockedMap) : { key: "not_run", reason: "" },
          latestRun, onClose: () => setDrawerId(""), openTask, onRefresh: load,
        }),
        h(WriteConfirmDialog, {
          open: Boolean(writePreview), preview: writePreview, onClose: () => setWritePreview(null),
          onConfirm: includeWrite => startRun(includeWrite, writePreview ? apiTextOf(writePreview.confirmToken) : "", selectedIds),
        }),
        h(GateOverrideDialog, {
          open: overrideOpen, projectId, onClose: () => setOverrideOpen(false),
          onSaved: nextGate => { setGate(nextGate || null); showToast("已填写放行理由", { tone: "ok" }); },
        }),
        typeof ApiReportDialog === "function" ? h(ApiReportDialog, {
          open: reportOpen, onClose: () => setReportOpen(false), project: projectInfo || project,
          latestRun, endpoints, blockedMap, resultById,
        }) : null);
    }

    STEP_PAGES.apitest = ApiTestPage;

    STEP_ACTIONS.apitest = function ApiTestActions() {
      const state = useApiState();
      const reason = state.scanning
        ? "正在扫描接口，请稍候。"
        : (state.running
          ? "正在运行接口测试，请稍候。"
          : (state.endpointCount === 0 ? "还没有识别到接口，先点「重新扫描」。" : (state.busy ? "正在处理其它操作，请稍候。" : "")));
      const disabled = Boolean(reason);
      const label = state.running ? "运行中…" : (state.selectedCount > 0 ? `运行接口 (${formatNumber(state.selectedCount)})…` : "运行接口测试…");
      return h(Button, { variant: "primary", zcId: "api.run", disabled, disabledReason: reason, onClick: disabled ? undefined : () => { if (typeof API_ACTIONS.run === "function") API_ACTIONS.run(); } }, label);
    };

    // ---- 34b-apitest-report.js ----
    // 接口测试报告预览与 HTML/JSON 导出弹窗。
    function escapeHtmlText(text) {
      return String(text == null ? "" : text)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    function buildApiReportHtml(project, latestRun, rows) {
      const name = escapeHtmlText((project && project.name) || "未命名项目");
      const backendUrl = escapeHtmlText(apiBaseUrlOf(project));
      const summary = (latestRun && latestRun.summary) || {};
      const tdStyle = "border:1px solid lightgray;padding:8px 10px;text-align:left;vertical-align:top";
      const thStyle = `${tdStyle};background:whitesmoke`;
      const trs = rows.map(row => `<tr>
        <td style="${tdStyle}">${escapeHtmlText(row.method)}</td>
        <td style="${tdStyle}"><code>${escapeHtmlText(row.path)}</code></td>
        <td style="${tdStyle}">${escapeHtmlText(row.statusLabel)}</td>
        <td style="${tdStyle}">${escapeHtmlText(row.httpStatus)}</td>
        <td style="${tdStyle}">${escapeHtmlText(row.duration)}</td>
        <td style="${tdStyle}">${escapeHtmlText(row.reason || "—")}</td>
      </tr>`).join("");
      return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${name} - 接口测试报告</title></head>
    <body style="font-family:system-ui,-apple-system,sans-serif;margin:24px;line-height:1.5"><h1>${name} · 接口测试报告</h1>
    <p>后端地址：<code>${backendUrl || "—"}</code> · 运行时间：${escapeHtmlText(formatTime(latestRun && latestRun.startedAt))}</p>
    <p>统计：通过 ${formatNumber(summary.passed || 0)} · 失败 ${formatNumber(summary.failed || 0)} · 跳过 ${formatNumber(summary.skipped || 0)} · 未执行 ${formatNumber(summary.not_run || 0)}</p>
    <table style="border-collapse:collapse;width:96%;margin-top:16px;font-size:13px"><thead><tr><th style="${thStyle}">方法</th><th style="${thStyle}">路径</th><th style="${thStyle}">结论</th><th style="${thStyle}">状态码</th><th style="${thStyle}">耗时</th><th style="${thStyle}">说明 / 错误原因</th></tr></thead><tbody>${trs}</tbody></table>
    </body></html>`;
    }

    function downloadBlobText(fileName, content, mimeType) {
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function ApiReportDialog(props) {
      const { open, onClose, project, latestRun, endpoints, blockedMap, resultById } = props || {};
      const rows = useMemo(() => (endpoints || []).map(ep => {
        const res = resultById && resultById.get(ep.id);
        const bucket = apiBucketOf(ep, res || null, blockedMap);
        const httpStatus = res && res.response && res.response.status ? `HTTP ${res.response.status}` : "—";
        const diag = latestRun && latestRun.diagnosis && latestRun.diagnosis[ep.id] ? latestRun.diagnosis[ep.id].text : "";
        return {
          id: ep.id,
          method: apiTextOf(ep.method),
          path: apiTextOf(ep.path),
          statusLabel: bucket.label || bucket.key,
          httpStatus,
          duration: apiDurationOf(res || null),
          reason: bucket.reason || (res && res.error) || diag || "",
        };
      }), [endpoints, resultById, blockedMap, latestRun]);
      const summary = (latestRun && latestRun.summary) || {};
      const html = useMemo(() => (open && latestRun ? buildApiReportHtml(project, latestRun, rows) : ""), [open, project, latestRun, rows]);
      const footer = h(Fragment, null,
        h(Button, { onClick: onClose }, "关闭"),
        h(Button, {
          zcId: "api.report.downloadJson",
          onClick: () => downloadBlobText(`apitest-${(project && project.id) || "report"}.json`, JSON.stringify({ summary, results: rows }, null, 2), "application/json;charset=utf-8"),
        }, "下载 JSON"),
        h(Button, {
          variant: "primary", zcId: "api.report.downloadHtml",
          onClick: () => downloadBlobText(`apitest-${(project && project.id) || "report"}.html`, html, "text/html;charset=utf-8"),
        }, "下载 HTML 报告"));

      return h(Dialog, { open: Boolean(open && latestRun), title: "接口测试报告预览", onClose, width: 920, footer, zcId: "api.report.dialog" },
        h("div", { className: "zc-row" },
          h("span", null, `通过 ${formatNumber(summary.passed || 0)}`),
          h("span", null, `失败 ${formatNumber(summary.failed || 0)}`),
          h("span", null, `跳过 ${formatNumber(summary.skipped || 0)}`),
          h("span", { className: "zc-muted" }, `运行时间 ${formatTime(latestRun && latestRun.startedAt)}`)),
        h("iframe", {
          sandbox: "", srcDoc: html, title: "接口测试报告预览",
          style: { width: "-webkit-fill-available", height: "64vh", border: "1px solid var(--zc-border-2)", background: "var(--zc-surface)" },
        }));
    }

    // ---- 35-review.js ----
    // T28 第三步：S4 评审页（列表 / 统计 / 操作）。
    // 数据全部来自后端：project.get（定稿版本）、design.updateCases 与 design.updatePages 的空 ops 读取、
    // review.getSteps、review.getRun（没有记录按空状态处理）、gate.get、app.bootstrap（运行环境状态）。
    // 详情抽屉由下一步的 36-review-detail.js 定义；本文件按 typeof 兜底，函数声明提升后自动接入。
    // 源文件共享同一 factory 作用域，不写 import/export。

    var REVIEW_RESULT_OPTIONS = Object.freeze([
      { value: "", label: "全部结果" }, { value: "running", label: "执行中" }, { value: "passed", label: "通过" },
      { value: "conditional", label: "有条件通过" }, { value: "failed", label: "失败" }, { value: "not_run", label: "未执行" },
      { value: "skipped", label: "跳过" }, { value: "blocked", label: "阻塞" },
    ]);
    // 详情抽屉的控件 id 通过参数交给 36-review-detail.js，下一步实现时不必回改本文件。
    var REVIEW_DETAIL_ZC_IDS = Object.freeze({
      verdict: "review.detail.verdict", defect: "review.detail.defect",
      rerun: "review.detail.rerun", aiFix: "review.detail.aiFix",
    });
    var REVIEW_ACTIONS = { run: null, genSteps: null, rerunFailed: null, state: null };
    var zcReviewState = {
      version: 0, confirmedVersion: 0, stepValid: 0, stepTotal: 0, confirmed: false,
      noIncluded: false, noSteps: false, gateBlocked: false, gateReason: "", runtimeReady: true,
      running: false, busy: false, hasRun: false,
    };
    var zcReviewStateListeners = [];

    function publishReviewState(patch) {
      zcReviewState = { ...zcReviewState, ...patch };
      REVIEW_ACTIONS.state = zcReviewState;
      zcReviewStateListeners.slice().forEach(listener => listener(zcReviewState));
    }

    function useReviewState() {
      const [state, setState] = useState(zcReviewState);
      useEffect(() => {
        zcReviewStateListeners.push(setState);
        setState(zcReviewState);
        return () => { zcReviewStateListeners = zcReviewStateListeners.filter(listener => listener !== setState); };
      }, []);
      return state;
    }

    function reviewTextOf(value) { return typeof value === "string" ? value : ""; }

    function reviewStepsOf(stepsMap, caseId) {
      const entry = stepsMap && stepsMap[caseId] ? stepsMap[caseId] : null;
      return entry && Array.isArray(entry.steps) ? entry.steps : [];
    }

    function reviewHasValidSteps(stepsMap, caseId) {
      const entry = stepsMap && stepsMap[caseId] ? stepsMap[caseId] : null;
      return Boolean(entry) && entry.validation && entry.validation.ok === true
        && reviewStepsOf(stepsMap, caseId).length > 0;
    }

    function reviewResultOf(run, caseId) {
      return run && run.results && run.results[caseId] ? run.results[caseId] : null;
    }

    function reviewStatusOf(result) {
      if (!result) return "not_run";
      const manual = result.manualVerdict && result.manualVerdict.status ? reviewTextOf(result.manualVerdict.status) : "";
      return manual || reviewTextOf(result.status) || "not_run";
    }

    function reviewResultCell(result) {
      const status = result && reviewTextOf(result.status) ? reviewTextOf(result.status) : "not_run";
      if (status === "running") return h(StatusChip, { status: "running" });
      // 跳过要能区分“未选中本次运行 / 无有效步骤 / 用例已排除”，只显示“跳过”等于没解释。
      if (status === "skipped") {
        return h("div", { className: "zc-col", style: { gap: 2 } },
          h(StatusChip, { status: "skipped" }),
          h(SkipReasonMark, { result }));
      }
      const manual = result && result.manualVerdict ? reviewTextOf(result.manualVerdict.status) : "";
      if (manual) {
        return h("div", { className: "zc-col", style: { gap: 0 } },
          h(StatusChip, { status: manual }),
          h("span", { className: "zc-muted" }, `人工改判：${STATUS_LABELS[manual] || manual}（原：${STATUS_LABELS[status] || status}）`));
      }
      return h(StatusChip, { status });
    }

    function reviewDurationOf(result) {
      if (!result) return "—";
      if (reviewTextOf(result.status) === "running") return "执行中";
      const ms = Number(result.durationMs);
      return Number.isFinite(ms) && ms > 0 ? formatDuration(ms) : "—";
    }

    function reviewEvidenceOf(result) {
      if (!result) return h("span", { className: "zc-muted" }, "—");
      const steps = Array.isArray(result.steps) ? result.steps : [];
      const shots = steps.filter(step => step && step.screenshot).length;
      const hasVideo = Boolean(reviewTextOf(result.video));
      if (shots === 0 && !hasVideo) return h("span", { className: "zc-muted" }, "无截图");
      const parts = [];
      if (shots > 0) parts.push(`截图 ${formatNumber(shots)}`);
      if (hasVideo) parts.push("录屏");
      return h("span", null, parts.join(" · "));
    }

    /** 提交失败时按错误码给出可执行的下一步；文案由页面渲染成「去处理」按钮。 */
    function reviewErrorFix(error, handlers) {
      const code = isZcApiError(error) ? error.code : "";
      if (code === "STAGE_LOCKED") return { hint: "去「用例」步骤确认定稿", onClick: () => handlers.navigate("design") };
      if (code === "GATE_BLOCKED") return { hint: "填写放行理由后再试", onClick: handlers.override };
      if (code === "RUNTIME_MISSING") return { hint: "打开设置里的运行环境页一键安装", onClick: () => handlers.settings("runtime") };
      if (code === "TARGET_UNREACHABLE") return { hint: "去「配置」步骤检查被测系统地址", onClick: () => handlers.navigate("config") };
      if (code === "BAD_INPUT") return { hint: "先补齐缺失的执行步骤", onClick: handlers.genSteps };
      return null;
    }

    function ReviewPage(props) {
      const { project, refreshToken, openTask, onNavigateStep, onOpenSettings, onComplete, ctx } = props || {};
      const projectId = project && project.id ? project.id : "";
      const [casesFile, setCasesFile] = useState({ version: 0, confirmedVersion: 0, cases: [] });
      const [pages, setPages] = useState([]);
      const [stepsFile, setStepsFile] = useState({ items: {} });
      const [gate, setGate] = useState(null);
      const [run, setRun] = useState(null);
      const [runtimeReady, setRuntimeReady] = useState(true);
      const [loading, setLoading] = useState(false);
      const [error, setError] = useState(null);
      const [actionError, setActionError] = useState(null);
      const [filters, setFilters] = useState({ result: "", pageId: "" });
      const [selectedIds, setSelectedIds] = useState([]);
      const [overrideOpen, setOverrideOpen] = useState(false);
      const [detailCaseId, setDetailCaseId] = useState("");
      const [runTaskId, setRunTaskId] = useState("");
      const [genTaskId, setGenTaskId] = useState("");
      const [busy, setBusy] = useState(false);
      const runDoneRef = useRef("");
      const genDoneRef = useRef("");

      const loadRun = useCallback(async () => {
        if (!projectId) return null;
        try {
          const data = await api("review.getRun", { projectId });
          setRun(data && data.id ? data : null);
          return data;
        } catch (requestError) {
          // 没有运行记录是正常状态，按空列表处理；其他错误照常显示（R3）。
          if (isZcApiError(requestError) && requestError.code === "NOT_FOUND") { setRun(null); return null; }
          setError(requestError);
          return null;
        }
      }, [projectId]);

      const load = useCallback(async () => {
        if (!projectId) return null;
        setLoading(true);
        try {
          const [projectData, casesData, pagesData, stepsData, gateData, bootData] = await Promise.all([
            api("project.get", { projectId }),
            api("design.updateCases", { projectId, ops: [] }),
            api("design.updatePages", { projectId, ops: [] }),
            api("review.getSteps", { projectId }),
            api("gate.get", { projectId }),
            api("app.bootstrap").catch(requestError => {
              // 运行环境状态只用于提示条；取不到时按“可用”处理，不阻断评审页。
              console.warn("[zhice] 读取运行环境状态失败：", requestError);
              return null;
            }),
          ]);
          const stageDesign = projectData && projectData.stages ? projectData.stages.design : null;
          const stageConfirmed = stageDesign && Number(stageDesign.confirmedVersion) ? Number(stageDesign.confirmedVersion) : 0;
          const casesConfirmed = casesData && Number(casesData.confirmedVersion) ? Number(casesData.confirmedVersion) : 0;
          const stageRev = stageDesign && Number(stageDesign.confirmedRevision) ? Number(stageDesign.confirmedRevision) : 0;
          const casesRev = casesData && Number(casesData.confirmedRevision) ? Number(casesData.confirmedRevision) : 0;
          setCasesFile({
            version: Number(casesData && casesData.version) || 0,
            confirmedVersion: Math.max(stageConfirmed, casesConfirmed),
            confirmedRevision: Math.max(stageRev, casesRev),
            cases: casesData && Array.isArray(casesData.cases) ? casesData.cases : [],
          });
          setPages(pagesData && Array.isArray(pagesData.pages) ? pagesData.pages : []);
          setStepsFile(stepsData && stepsData.items ? stepsData : { items: {} });
          setGate(gateData || null);
          setRuntimeReady(!(bootData && bootData.runtime && bootData.runtime.ready === false));
          let runData = null;
          // 没有运行记录是正常状态（NOT_FOUND），按空状态处理；其他错误继续抛出。
          try { runData = await api("review.getRun", { projectId }); }
          catch (runError) { if (!(isZcApiError(runError) && runError.code === "NOT_FOUND")) throw runError; }
          setRun(runData && runData.id ? runData : null);
          setError(null);
          return runData;
        } catch (requestError) {
          setError(requestError); return null;
        } finally { setLoading(false); }
      }, [projectId]);

      useEffect(() => {
        setCasesFile({ version: 0, confirmedVersion: 0, cases: [] }); setPages([]); setStepsFile({ items: {} });
        setGate(null); setRun(null); setRuntimeReady(true); setFilters({ result: "", pageId: "" }); setSelectedIds([]);
        setOverrideOpen(false); setDetailCaseId(""); setRunTaskId(""); setGenTaskId("");
        setBusy(false); setError(null); setActionError(null);
      }, [projectId]);
      useEffect(() => { load(); }, [load, refreshToken]);

      const runStatus = run && run.status ? run.status : "";
      useEffect(() => {
        if (runStatus !== "running") return undefined;
        const timer = setTimeout(() => { loadRun(); }, 2000);
        return () => clearTimeout(timer);
      }, [runStatus, run, loadRun]);

      const runHook = useTask(runTaskId, {
        onUpdate: current => {
          if (!current) return;
          loadRun();
          if (!isTaskTerminal(current.status) || runDoneRef.current === current.id) return;
          runDoneRef.current = current.id;
          if (current.error) setActionError(taskErrorOf(current, "评审执行失败。"));
          else if (current.status === "succeeded" || current.status === "partial") showToast("评审已完成，统计已更新。", { tone: "ok" });
        },
      });
      const genHook = useTask(genTaskId, {
        onUpdate: current => {
          if (!current || !isTaskTerminal(current.status) || genDoneRef.current === current.id) return;
          genDoneRef.current = current.id;
          load();
          if (current.error) setActionError(taskErrorOf(current, "生成执行步骤失败。"));
          else if (current.status === "succeeded" || current.status === "partial") showToast("执行步骤已更新", { tone: "ok" });
        },
      });
      const runningTask = runHook.task;
      const running = Boolean(runTaskId) && !runHook.error && (!runningTask || !isTaskTerminal(runningTask.status));
      const genTask = genHook.task;
      const generating = Boolean(genTaskId) && !genHook.error && (!genTask || !isTaskTerminal(genTask.status));
      const executing = running || runStatus === "running";

      const cases = Array.isArray(casesFile.cases) ? casesFile.cases : [];
      const included = useMemo(() => cases.filter(item => item && item.included === true), [cases]);
      const stepsMap = stepsFile && stepsFile.items ? stepsFile.items : {};
      const missing = useMemo(() => included.filter(item => !reviewHasValidSteps(stepsMap, item.id)), [included, stepsMap]);
      const readyCaseIds = useMemo(
        () => included.filter(item => reviewHasValidSteps(stepsMap, item.id)).map(item => item.id),
        [included, stepsMap],
      );
      const validSteps = readyCaseIds.length;
      const version = Number(casesFile.version) || 0;
      const confirmedVersion = Number(casesFile.confirmedVersion) || 0;
      const confirmedRevision = Number(casesFile.confirmedRevision) || (confirmedVersion > 0 ? 1 : 0);
      const confirmed = confirmedVersion > 0 && version === confirmedVersion;
      const gateBlocked = Boolean(gate) && reviewTextOf(gate.state) === "blocked";
      const gateFailed = gate && gate.apitestSummary ? Number(gate.apitestSummary.failed) || 0 : 0;
      const runSummary = run && run.summary ? run.summary : null;
      const skipInfo = skipReasonSummary(run);
      const failedIds = useMemo(() => {
        const results = run && run.results ? run.results : {};
        return Object.keys(results).filter(id => results[id] && results[id].status === "failed");
      }, [run]);
      const visible = useMemo(() => included.filter(item => {
        if (filters.pageId && item.pageId !== filters.pageId) return false;
        if (!filters.result) return true;
        return reviewStatusOf(reviewResultOf(run, item.id)) === filters.result;
      }), [included, filters, run]);

      const startReview = useCallback(async caseIds => {
        setBusy(true); setActionError(null);
        try {
          const params = { projectId };
          if (Array.isArray(caseIds) && caseIds.length > 0) params.caseIds = caseIds;
          else if (selectedIds.length > 0) {
            const ready = selectedIds.filter(id => reviewHasValidSteps(stepsMap, id));
            if (ready.length === 0) { showToast("所选用例都没有执行步骤，请先生成执行步骤。", { tone: "warn" }); return; }
            if (ready.length < selectedIds.length) showToast(`已跳过 ${selectedIds.length - ready.length} 条无步骤用例`, { tone: "info" });
            params.caseIds = ready;
          } else if (missing.length > 0 && readyCaseIds.length > 0) params.caseIds = readyCaseIds;
          const result = await api("review.run", params);
          if (!result || !result.taskId) {
            throw new ZcApiError("INTERNAL", "评审没有返回任务编号。", "请重试；如果反复出现，请查看插件日志。");
          }
          setRunTaskId(String(result.taskId));
          if (typeof openTask === "function") openTask(result.taskId);
          await loadRun();
        } catch (requestError) { setActionError(requestError); } finally { setBusy(false); }
      }, [projectId, openTask, loadRun, missing.length, readyCaseIds, selectedIds, stepsMap]);

      const generateSteps = useCallback(async () => {
        setBusy(true); setActionError(null);
        try {
          const params = { projectId };
          if (selectedIds.length > 0) params.caseIds = selectedIds;
          else if (missing.length > 0) params.caseIds = missing.map(item => item.id);
          const result = await api("review.generateSteps", params);
          if (!result || !result.taskId) {
            throw new ZcApiError("INTERNAL", "生成执行步骤没有返回任务编号。", "请重试；如果反复出现，请查看插件日志。");
          }
          setGenTaskId(String(result.taskId));
          if (typeof openTask === "function") openTask(result.taskId);
        } catch (requestError) { setActionError(requestError); } finally { setBusy(false); }
      }, [projectId, openTask, selectedIds, missing]);

      const rerunFailed = useCallback(async () => {
        if (failedIds.length === 0) return;
        await startReview(failedIds);
      }, [failedIds, startReview]);

      useEffect(() => {
        REVIEW_ACTIONS.run = () => startReview();
        REVIEW_ACTIONS.genSteps = generateSteps;
        REVIEW_ACTIONS.rerunFailed = rerunFailed;
        return () => { REVIEW_ACTIONS.run = null; REVIEW_ACTIONS.genSteps = null; REVIEW_ACTIONS.rerunFailed = null; };
      }, [startReview, generateSteps, rerunFailed]);

      useEffect(() => {
        publishReviewState({
          version, confirmedVersion, stepValid: validSteps, stepTotal: included.length, confirmed,
          noIncluded: included.length === 0, noSteps: included.length > 0 && validSteps === 0,
          gateBlocked, gateReason: gate ? reviewTextOf(gate.reason) : "", runtimeReady,
          running: executing || generating, busy, hasRun: Boolean(run), selectedCount: selectedIds.length,
        });
      }, [version, confirmedVersion, validSteps, included.length, confirmed, gateBlocked, gate, runtimeReady, executing, generating, busy, run, selectedIds.length]);
      useEffect(() => () => {
        zcReviewState = { ...zcReviewState, running: false, busy: false };
        REVIEW_ACTIONS.state = zcReviewState;
      }, []);

      const fix = reviewErrorFix(actionError, {
        navigate: onNavigateStep,
        settings: onOpenSettings,
        override: () => setOverrideOpen(true),
        genSteps: generateSteps,
      });
      const columns = [
        { key: "id", title: "编号", width: 78 },
        { key: "title", title: "标题", width: 246, render: item => h("span", { title: item.title }, item.title || "—") },
        { key: "page", title: "页面", width: 96, render: item => pageNameOf(pages, item.pageId) },
        { key: "steps", title: "步骤", width: 132, render: item => h("span", { className: "zc-row", style: { gap: 6, flexWrap: "nowrap" } },
          h(StepStrip, { result: reviewResultOf(run, item.id) }),
          h("span", { className: "zc-muted" }, `${formatNumber(reviewStepsOf(stepsMap, item.id).length)} 步`)) },
        { key: "result", title: "结果", width: 168, render: item => reviewResultCell(reviewResultOf(run, item.id)) },
        { key: "duration", title: "耗时", width: 78, align: "right", render: item => reviewDurationOf(reviewResultOf(run, item.id)) },
        { key: "evidence", title: "证据", width: 122, render: item => reviewEvidenceOf(reviewResultOf(run, item.id)) },
      ];
      const detailProps = {
        open: Boolean(detailCaseId), projectId, runId: run && run.id ? run.id : "", caseId: detailCaseId,
        cases, stepsMap, onClose: () => setDetailCaseId(""), onSaved: () => { setDetailCaseId(""); load(); },
        openTask, ctx, zcIds: REVIEW_DETAIL_ZC_IDS,
      };

      return h(Fragment, null,
        h("section", { className: "zc-col", "aria-label": "评审", "data-zc-id": "review.page" },
          h("div", { className: "zc-row", "data-zc-id": "review.header" },
            h("span", null, confirmedRevision > 0 ? `用例已定稿第 ${formatNumber(confirmedRevision)} 版` : "用例尚未定稿"),
            h(AuthBadge, { run, zcId: "review.auth" }),
            h("span", { className: "zc-muted" }, `步骤已生成 ${formatNumber(validSteps)}/${formatNumber(included.length)}`),
            run
              ? h("span", { className: "zc-muted" }, `最近一次 ${formatTime(run.startedAt)}`)
              : h("span", { className: "zc-muted" }, "还没有评审运行")),
          !confirmed && cases.length > 0
            ? h(Notice, {
              tone: "warn", zcId: "review.unconfirmed", title: "用例还没有定稿",
              action: h(Button, { zcId: "review.goDesign", onClick: () => onNavigateStep("design") }, "去定稿"),
            }, confirmedVersion > 0 ? "用例在定稿后有改动，重新定稿后才能开始评审。" : "用例还没有定稿。去\"用例\"步骤确认定稿后，就可以开始评审。")
            : null,
          gateBlocked
            ? h(Notice, {
              tone: "err", zcId: "review.gate", title: `接口测试有 ${formatNumber(gateFailed)} 个失败，门禁为严格模式，评审已锁定`,
              action: h(Button, { zcId: "gate.override", onClick: () => setOverrideOpen(true) }, "填写放行理由"),
            }, "可以修复后重跑接口测试，或填写放行理由继续评审。")
            : null,
          !runtimeReady
            ? h(Notice, {
              tone: "warn", zcId: "review.runtime", title: "没有找到可用的浏览器运行环境",
              action: h(Button, { zcId: "review.installRuntime", onClick: () => onOpenSettings("runtime") }, "一键安装运行环境"),
            }, "还没有安装浏览器运行环境（Python、Playwright、Chromium）。点\"一键安装\"，大约需要 3～10 分钟。")
            : null,
          missing.length > 0
            ? h(Notice, { tone: "warn", zcId: "review.missingSteps" },
              `${formatNumber(missing.length)} 条用例还没有执行步骤，开始评审时会跳过它们：${missing.map(item => item.id).join("、")}。点「生成执行步骤」补齐后再开始评审。`)
            : null,
          run && Number(run.casesVersion) > 0 && Number(run.casesVersion) !== version
            ? h(Notice, { tone: "warn", zcId: "review.versionChanged" },
              `用例已改到第 ${formatNumber(version)} 版，上次评审用的是第 ${formatNumber(run.casesVersion)} 版。`)
            : null,
          executing
            ? h(Notice, { tone: "info", zcId: "review.executing" }, "评审正在执行，完成一条刷新一条。")
            : null,
          error ? h(ErrorBox, { error, onRetry: () => load(), zcId: "review.error" }) : null,
          actionError
            ? h("div", { className: "zc-col", "data-zc-id": "review.actionError" },
              h(ErrorBox, { error: actionError }),
              fix ? h("div", { className: "zc-row" }, h(Button, { zcId: "review.fix", onClick: fix.onClick }, "去处理"),
                h("span", { className: "zc-muted" }, fix.hint)) : null)
            : null,
          runSummary
            ? h(StatStrip, { items: reviewStatItems(runSummary, run, "review.stats"), zcId: "review.stats" })
            : h("p", { className: "zc-muted" }, "还没有评审运行记录。"),
          runSummary && skipInfo.total > 0
            ? h(Notice, {
              tone: "info", zcId: "review.skipTriage",
              title: `跳过 ${formatNumber(skipInfo.total)} 条，原因已拆分`,
            }, h(Fragment, null,
              `未选中本次运行 ${formatNumber(skipInfo.unselected)} · 无有效步骤 ${formatNumber(skipInfo.noSteps)}`
              + ` · 用例已排除 ${formatNumber(skipInfo.excluded)} · 未细分 ${formatNumber(skipInfo.legacy + skipInfo.unknown)}`,
              skipInfo.legacy > 0
                ? h("p", { className: "zc-muted" }, "这批运行记录把原因统一写成「未纳入评审」，分不出是没选中还是没步骤；等后端补上细分原因后这里会自动拆开。")
                : null))
            : null,
          run && runSummary && run.finishedAt && !executing
            ? h("p", { className: "zc-muted", "data-zc-id": "review.doneSummary" },
              `评审完成：通过 ${formatNumber(runSummary.passed)}，有条件通过 ${formatNumber(runSummary.conditional)}，`
              + `失败 ${formatNumber(runSummary.failed)}，未执行 ${formatNumber(runSummary.not_run)}。`)
            : null,
          h("div", { className: "zc-toolbar-filters" },
            h(Button, {
              zcId: "review.genSteps", onClick: generateSteps,
              disabled: included.length === 0 || busy || generating || !confirmed,
              disabledReason: included.length === 0
                ? "没有纳入评审的用例，先到「用例」步骤纳入用例。"
                : (!confirmed ? "用例还没有定稿，先到「用例」步骤确认定稿。" : "正在处理其它操作，请稍候。"),
            }, generating ? "生成中…" : (selectedIds.length > 0 ? `生成步骤 (${formatNumber(selectedIds.length)})` : "生成执行步骤")),
            h(Button, {
              zcId: "review.rerunFailed", onClick: rerunFailed,
              disabled: failedIds.length === 0 || busy || executing,
              disabledReason: failedIds.length === 0 ? "最近一次运行没有失败的用例。" : "正在处理其它操作，请稍候。",
            }, "只重跑失败的"),
            visible.length > 0 ? h(Button, { zcId: "review.selectAll", onClick: () => setSelectedIds(visible.map(i => i.id)) }, "全选当前") : null,
            visible.length > 0 ? h(Button, { zcId: "review.selectInvert", onClick: () => setSelectedIds(prev => { const s = new Set(prev); return visible.map(i => i.id).filter(id => !s.has(id)); }) }, "反选") : null,
            visible.length > 0 ? h(Button, { zcId: "review.selectIssue", onClick: () => setSelectedIds(visible.filter(i => !reviewHasValidSteps(stepsMap, i.id) || reviewStatusOf(reviewResultOf(run, i.id)) === "failed").map(i => i.id)) }, "缺步骤/失败") : null,
            h("span", { className: "zc-spacer" }),
            h(Select, {
              value: filters.result, zcId: "review.filterResult", ariaLabel: "按结果筛选", options: REVIEW_RESULT_OPTIONS,
              onChange: event => setFilters(previous => ({ ...previous, result: event.target.value })),
            }),
            h(Select, {
              value: filters.pageId, zcId: "review.filterPage", ariaLabel: "按页面筛选",
              options: [{ value: "", label: "全部页面" }].concat(
                pages
                  .filter(page => page && (included.some(item => item.pageId === page.id) || page.id === filters.pageId))
                  .map(page => ({ value: page.id, label: page.name || page.route || page.id })),
              ),
              onChange: event => setFilters(previous => ({ ...previous, pageId: event.target.value })),
            })),
          h(DataTable, {
            columns, rows: visible, rowKey: "id", selectable: true, selectedIds, onSelectChange: setSelectedIds,
            onRowClick: item => setDetailCaseId(item.id), loading: loading && cases.length === 0,
            empty: included.length === 0
              ? h(Empty, { title: "还没有纳入评审的用例", description: "先到「用例」步骤纳入用例并确认定稿。" })
              : h(Empty, { title: "没有符合条件的用例", description: "调整结果或页面筛选后再看。" }),
            zcId: "review.caseRow",
          })),
        typeof ReviewDetailDrawer === "function"
          ? h(ReviewDetailDrawer, detailProps)
          : h(Drawer, { open: Boolean(detailCaseId), title: "用例结果详情", onClose: () => setDetailCaseId("") },
            h(Empty, { title: "详情组件将在后续接入" })),
        h(GateOverrideDialog, {
          open: overrideOpen, projectId, onClose: () => setOverrideOpen(false),
          onSaved: nextGate => { setGate(nextGate || null); setActionError(null); showToast("已填写放行理由", { tone: "ok" }); },
        }));
    }

    STEP_PAGES.review = ReviewPage;

    /** 标题行主按钮：没有步骤时变成「生成执行步骤」，未定稿或门禁阻塞时禁用并说明原因。 */
    function reviewMainAction(state) {
      if (state.noIncluded) {
        return { zcId: "review.run", label: "② 开始评审", disabled: true, disabledReason: "没有纳入评审的用例。请先在「用例」步骤纳入用例并确认定稿。" };
      }
      if (!state.confirmed) {
        return { zcId: "review.run", label: "② 开始评审", disabled: true, disabledReason: "用例还没有定稿。去\"用例\"步骤确认定稿后，就可以开始评审。" };
      }
      if (state.noSteps) {
        return {
          zcId: "review.genSteps", label: "① 生成执行步骤", disabled: Boolean(state.busy),
          disabledReason: "正在处理其它操作，请稍候。",
          onClick: () => { if (typeof REVIEW_ACTIONS.genSteps === "function") REVIEW_ACTIONS.genSteps(); },
        };
      }
      if (state.gateBlocked) {
        return { zcId: "review.run", label: "② 开始评审", disabled: true, disabledReason: "接口测试有失败，门禁为严格模式。先填写放行理由，或修复后重跑接口测试。" };
      }
      const disabled = Boolean(state.busy) || Boolean(state.running);
      const label = state.selectedCount > 0 ? `开始评审 (${formatNumber(state.selectedCount)})` : "开始评审";
      return {
        zcId: "review.run", label, disabled,
        disabledReason: state.running ? "评审正在执行，请稍候。" : "正在处理其它操作，请稍候。",
        onClick: disabled ? undefined : () => { if (typeof REVIEW_ACTIONS.run === "function") REVIEW_ACTIONS.run(); },
      };
    }

    STEP_ACTIONS.review = function ReviewActions() {
      const state = useReviewState();
      const main = reviewMainAction(state);
      return h(Button, {
        variant: "primary", zcId: main.zcId, disabled: Boolean(main.disabled),
        disabledReason: main.disabledReason, onClick: main.disabled ? undefined : main.onClick,
      }, main.label);
    };

    // ---- 35b-review-workbench.js ----
    // 35b · 评审工作站：列表 / 证据胶片 / 上下文 三栏，取代“表格 + 抽屉”。
    // 数据仍走 review.getRun / review.getSteps / design.updateCases / gate.get；
    // 结论只来自 run.results，缺字段一律显示未知，不做推断。
    var RW_FILTERS = Object.freeze([
      { key: "", label: "全部" },
      { key: "failed", label: "失败" },
      { key: "conditional", label: "有条件" },
      { key: "skipped", label: "跳过" },
      { key: "passed", label: "通过" },
    ]);

    function rwStatusOf(result) { return result ? reviewStatusOf(result) : "not_run"; }

    function ReviewWorkbench(props) {
      const { project, refreshToken, openTask, onNavigateStep, onOpenSettings } = props || {};
      const projectId = project && project.id ? project.id : "";
      const [casesFile, setCasesFile] = useState({ cases: [], version: 0, confirmedVersion: 0 });
      const [pages, setPages] = useState([]);
      const [stepsFile, setStepsFile] = useState({ items: {} });
      const [gate, setGate] = useState(null);
      const [run, setRun] = useState(null);
      const [loading, setLoading] = useState(false);
      const [error, setError] = useState(null);
      const [filter, setFilter] = useState("");
      const [selectedId, setSelectedId] = useState("");
      const [picked, setPicked] = useState([]);
      const [busy, setBusy] = useState(false);
      const [runTaskId, setRunTaskId] = useState("");
      const [genTaskId, setGenTaskId] = useState("");
      const [verdictOpen, setVerdictOpen] = useState(false);
      const [defectOpen, setDefectOpen] = useState(false);
      const runDoneRef = useRef("");
      const genDoneRef = useRef("");

      const load = useCallback(async () => {
        if (!projectId) return;
        setLoading(true);
        try {
          const [casesData, pagesData, stepsData, gateData, bootData] = await Promise.all([
            api("design.updateCases", { projectId, ops: [] }),
            api("design.updatePages", { projectId, ops: [] }),
            api("review.getSteps", { projectId }),
            api("gate.get", { projectId }).catch(gateError => { console.warn("[zhice] 读取门禁失败，按未启用处理：", gateError); return null; }),
            api("project.get", { projectId }).catch(projectError => { console.warn("[zhice] 读取项目详情失败，按空处理：", projectError); return null; }),
          ]);
          let runData = null;
          try { runData = await api("review.getRun", { projectId }); }
          catch (runError) { if (!(isZcApiError(runError) && runError.code === "NOT_FOUND")) throw runError; }
          setCasesFile(casesData || { cases: [] });
          setPages(pagesData && Array.isArray(pagesData.pages) ? pagesData.pages : []);
          setStepsFile(stepsData && stepsData.items ? stepsData : { items: {} });
          setGate(gateData || null);
          setRun(runData && runData.id ? runData : null);
          const summary = runData && runData.summary ? runData.summary : null;
          // 旧运行用的是旧版用例时，统计不能套到当前用例上，否则会显示 47/110 这种假数字。
          const sameVersion = String(runData && runData.casesVersion || "") === String(casesData && casesData.version || "");
          const freshSummary = summary && sameVersion ? summary : null;
          publishRunSnap({
            runId: runData ? runData.id : "",
            executed: freshSummary ? Number(freshSummary.executed) || 0 : 0,
            total: Array.isArray(casesData && casesData.cases) ? casesData.cases.filter(c => c && c.included === true).length : 0,
            passed: freshSummary ? Number(freshSummary.passed) || 0 : 0,
            failed: freshSummary ? Number(freshSummary.failed) || 0 : 0,
            conditional: freshSummary ? Number(freshSummary.conditional) || 0 : 0,
            skipped: freshSummary ? Number(freshSummary.skipped) || 0 : 0,
            passRate: freshSummary && Number.isFinite(freshSummary.passRate) ? freshSummary.passRate : null,
            auth: runData && runData.auth ? runData.auth : null,
          });
          setError(null);
        } catch (requestError) {
          setError(requestError);
        } finally {
          setLoading(false);
        }
      }, [projectId]);

      useEffect(() => { setSelectedId(""); setFilter(""); setPicked([]); }, [projectId]);
      useEffect(() => { load(); }, [load, refreshToken]);
      useEffect(() => {
        if (!run || run.status !== "running") return undefined;
        const timer = setTimeout(() => { load(); }, 2500);
        return () => clearTimeout(timer);
      }, [run, load]);

      // 任务结束就自己刷新：新运行编号、统计、证据都要立刻反映到界面
      useTask(runTaskId, {
        onUpdate: current => {
          if (!current) return;
          if (!isTaskTerminal(current.status)) { load(); return; }
          if (runDoneRef.current === current.id) return;
          runDoneRef.current = current.id;
          if (current.error || current.status !== "succeeded") showToast(taskErrorOf(current, "") || taskFailureReason(current) || "评审执行失败。", { tone: "err" });
          else showToast("评审已完成，统计已更新。", { tone: "ok" });
          load();
        },
      });
      useTask(genTaskId, {
        onUpdate: current => {
          if (!current || !isTaskTerminal(current.status) || genDoneRef.current === current.id) return;
          genDoneRef.current = current.id;
          if (current.error || current.status !== "succeeded") showToast(taskErrorOf(current, "") || taskFailureReason(current) || "生成执行步骤失败。", { tone: "err" });
          else showToast("执行步骤已更新。", { tone: "ok" });
          load();
        },
      });

      const cases = Array.isArray(casesFile.cases) ? casesFile.cases.filter(item => item && item.included === true) : [];
      const stepsMap = stepsFile && stepsFile.items ? stepsFile.items : {};
      const runId = run && run.id ? run.id : "";
      const rows = cases.filter(item => (filter ? rwStatusOf(reviewResultOf(run, item.id)) === filter : true));
      const allPicked = rows.length > 0 && rows.every(item => picked.indexOf(item.id) >= 0);
      const selected = rows.find(item => item.id === selectedId) || rows[0] || null;
      const selectedResult = selected ? reviewResultOf(run, selected.id) : null;
      const selectedSteps = selected ? reviewStepsOf(stepsMap, selected.id) : [];
      const resultSteps = selectedResult && Array.isArray(selectedResult.steps) ? selectedResult.steps : [];
      const executedIds = cases.filter(item => reviewHasValidSteps(stepsMap, item.id)).map(item => item.id);
      const gateBlocked = Boolean(gate) && gate.state === "blocked";

      useEffect(() => {
        REVIEW_ACTIONS.run = async () => {
          if (executedIds.length === 0) { showToast("没有可执行的用例：先生成执行步骤。", { tone: "warn" }); return; }
          setBusy(true);
          try {
            const task = await api("review.run", { projectId, caseIds: executedIds });
            if (task && task.taskId) { setRunTaskId(String(task.taskId)); if (typeof openTask === "function") openTask(task.taskId); }
          } catch (requestError) { showToast(apiErrorMessage(requestError), { tone: "err" }); }
          finally { setBusy(false); }
        };
        REVIEW_ACTIONS.genSteps = async () => {
          setBusy(true);
          try {
            const missing = cases.filter(item => !reviewHasValidSteps(stepsMap, item.id)).map(item => item.id);
            const task = await api("review.generateSteps", missing.length > 0 ? { projectId, caseIds: missing } : { projectId });
            if (task && task.taskId) { setGenTaskId(String(task.taskId)); if (typeof openTask === "function") openTask(task.taskId); }
          } catch (requestError) { showToast(apiErrorMessage(requestError), { tone: "err" }); }
          finally { setBusy(false); }
        };
        return () => { REVIEW_ACTIONS.run = null; REVIEW_ACTIONS.genSteps = null; };
      }, [projectId, cases, stepsMap, executedIds, openTask]);

      useEffect(() => {
        publishReviewState({
          version: Number(casesFile.version) || 0,
          confirmedVersion: Number(casesFile.confirmedVersion) || 0,
          stepValid: executedIds.length, stepTotal: cases.length,
          confirmed: Number(casesFile.confirmedVersion) > 0 && Number(casesFile.confirmedVersion) === Number(casesFile.version),
          noIncluded: cases.length === 0, noSteps: cases.length > 0 && executedIds.length === 0,
          gateBlocked, gateReason: gate ? String(gate.reason || "") : "",
          runtimeReady: true, running: busy, busy, hasRun: Boolean(run), selectedCount: 0,
        });
      }, [casesFile, cases.length, executedIds.length, gateBlocked, gate, busy, run]);

      const togglePick = (id, extend) => setPicked(previous => {
        if (!extend || previous.length === 0) {
          return previous.indexOf(id) >= 0 ? previous.filter(item => item !== id) : previous.concat(id);
        }
        // Shift 连选：从最后一次勾选到当前行整段选中
        const ids = rows.map(item => item.id);
        const from = ids.indexOf(previous[previous.length - 1]);
        const to = ids.indexOf(id);
        if (from < 0 || to < 0) return previous.concat(id);
        const [start, end] = from <= to ? [from, to] : [to, from];
        const range = ids.slice(start, end + 1);
        const next = previous.slice();
        range.forEach(item => { if (next.indexOf(item) < 0) next.push(item); });
        return next;
      });
      const togglePickAll = () => setPicked(allPicked ? [] : rows.map(item => item.id));

      const generatePicked = async () => {
        if (picked.length === 0) return;
        setBusy(true);
        try {
          const task = await api("review.generateSteps", { projectId, caseIds: picked });
          if (task && task.taskId) {
            setGenTaskId(String(task.taskId));
            if (typeof openTask === "function") openTask(task.taskId);
            showToast("已开始为 " + formatNumber(picked.length) + " 条用例重新生成步骤", { tone: "ok" });
          }
        } catch (requestError) { showToast(apiErrorMessage(requestError), { tone: "err" }); }
        finally { setBusy(false); }
      };
      const rerunPicked = async () => {
        if (picked.length === 0) return;
        setBusy(true);
        try {
          const task = await api("review.run", { projectId, caseIds: picked });
          if (task && task.taskId && typeof openTask === "function") openTask(task.taskId);
        } catch (requestError) { showToast(apiErrorMessage(requestError), { tone: "err" }); }
        finally { setBusy(false); }
      };

      const rerun = async () => {
        if (!selected) return;
        setBusy(true);
        try {
          const task = await api("review.run", { projectId, caseIds: [selected.id] });
          if (task && task.taskId && typeof openTask === "function") openTask(task.taskId);
        } catch (requestError) { showToast(apiErrorMessage(requestError), { tone: "err" }); }
        finally { setBusy(false); }
      };

      if (!projectId) return h(Empty, { title: "还没有选择项目", description: "从左上角选择或新建一个项目。" });
      if (error) return h(ErrorBox, { error, onRetry: () => load(), zcId: "review.error" });

      const filmRows = resultSteps.length > 0
        ? resultSteps
        : selectedSteps.map((step, index) => ({ index: index + 1, op: step.op, label: step.label, status: "not_run", ms: 0 }));

      return h("section", { className: "zc-rw", "data-zc-id": "review.page", "aria-label": "评审工作站" },
        h("div", { className: "zc-rw__pane list" },
          h("div", { className: "zc-rw__head" },
            h("input", {
              type: "checkbox", className: "zc-rw__check", "data-zc-id": "review.pickAll",
              checked: allPicked ? true : false, ref: element => { if (element) element.indeterminate = picked.length > 0 && !allPicked; },
              "aria-label": "全选当前列表", onChange: togglePickAll,
            }),
            h("span", { className: "zc-rw__title" }, "用例"),
            h("span", { className: "zc-rw__count" }, formatNumber(rows.length) + " / " + formatNumber(cases.length)),
            h("span", { className: "zc-spacer" }),
            h("span", { className: "zc-rw__count" }, picked.length > 0 ? "已选 " + formatNumber(picked.length) : (loading ? "载入中…" : (run ? "已跑 " + formatNumber(Number(run.summary && run.summary.executed) || 0) : "未运行")))),
          picked.length === 0
            ? h("div", { className: "zc-rw__hint", "data-zc-id": "review.pickHint" }, "勾选每行最左边的方框，可批量「重新生成步骤」或「重跑」；点标题只是查看。")
            : null,
          picked.length > 0
            ? h("div", { className: "zc-rw__bulk", "data-zc-id": "review.bulk" },
              h("span", { className: "zc-rw__bulk-n" }, "已选 " + formatNumber(picked.length) + " 条"),
              h(Button, { zcId: "review.genPicked", onClick: generatePicked, disabled: busy, disabledReason: "正在处理其它操作。", title: "为所选用例重新生成执行步骤" }, "重新生成步骤"),
              h(Button, { zcId: "review.runPicked", onClick: rerunPicked, disabled: busy, disabledReason: "正在处理其它操作。", title: "用已生成的步骤重新执行所选用例" }, "重新执行"),
              h(Button, { variant: "text", zcId: "review.clearPicked", onClick: () => setPicked([]), title: "清空勾选" }, "清空"))
            : null,
          h("div", { className: "zc-rw__chips" }, RW_FILTERS.map(item => h("button", {
            key: item.key, type: "button", className: "zc-rw__chip" + (filter === item.key ? " on" : ""),
            "data-zc-id": "review.filter." + (item.key || "all"), onClick: () => setFilter(item.key),
          }, item.label))),
          h("div", { className: "zc-rw__list" }, rows.length === 0
            ? h("div", { className: "zc-rw__empty" }, "没有符合条件的用例")
            : rows.map(item => {
              const result = reviewResultOf(run, item.id);
              const status = rwStatusOf(result);
              const checked = picked.indexOf(item.id) >= 0;
              return h("div", {
                key: item.id, className: "zc-rw__row" + (selected && selected.id === item.id ? " on" : "")
                  + (checked ? " picked" : ""),
                "data-zc-id": "review.caseRow.row." + item.id,
              },
              h("input", {
                type: "checkbox", className: "zc-rw__check", checked,
                "aria-label": "选择用例 " + item.id,
                "data-zc-id": "review.pick." + item.id,
                onClick: event => event.stopPropagation(),
                onChange: event => togglePick(item.id, event.nativeEvent ? event.nativeEvent.shiftKey : false),
              }),
              h("button", {
                type: "button", className: "zc-rw__open",
                onClick: () => setSelectedId(item.id),
                onKeyDown: event => { if (event.key === "Enter") setSelectedId(item.id); },
              },
              h("span", { className: "id" }, item.id),
              h("span", { className: "ttl", title: item.title }, item.title || "—"),
              h("span", { className: "zc-rw__mark " + status, title: STATUS_LABELS[status] || status })),
              h(StepStrip, { result }));
            }))),

        h("div", { className: "zc-rw__pane film" },
          selected
            ? h(Fragment, null,
              h("div", { className: "zc-rw__head" },
                h("span", { className: "zc-rw__title" }, "证据"),
                h("span", { className: "zc-rw__count" }, formatNumber(filmRows.length) + " 步"),
                h("span", { className: "zc-spacer" }),
                h(AuthBadge, { run, zcId: "review.auth" })),
              h("div", { className: "zc-rw__film" },
                h("div", { className: "zc-rw__case-head", "data-zc-id": "review.caseHead" },
                  h("div", { className: "k" }, "用例 " + selected.id + " · " + (STATUS_LABELS[rwStatusOf(selectedResult)] || "未执行")),
                  h("h2", null, selected.title || "未命名用例"),
                  h("div", { className: "m" },
                    h("span", null, pageNameOf(pages, selected.pageId)),
                    h("span", null, "定稿 v" + formatNumber(Number(casesFile.confirmedVersion) || 0)),
                    h("span", null, selectedResult ? formatTime(run && run.startedAt) : "还没有执行结果"))),
                h("ol", { className: "zc-film" }, filmRows.map((step, index) => {
                  const status = step.status || "not_run";
                  const shot = step.screenshot || "";
                  return h("li", { key: "film-" + index, className: "zc-film__row " + status, "data-zc-id": "review.film.step" },
                    h("span", { className: "zc-film__n" }, String(index + 1).padStart(2, "0")),
                    h("span", { className: "zc-film__thumb" }, shot
                      ? h("img", {
                        src: downloadUrl({ download: "evidence", projectId, runId, path: shot }),
                        alt: "第 " + (index + 1) + " 步截图", loading: "lazy",
                        onError: event => { event.currentTarget.style.visibility = "hidden"; },
                      })
                      : "无截图"),
                    h("span", null,
                      h("div", { className: "zc-film__op" }, h("em", null, step.op || "—"),
                        step.path ? " " + step.path : "", step.selector ? " " + step.selector : "", step.text ? " " + step.text : "", step.url ? " " + step.url : ""),
                      h("div", { className: "zc-film__lab" }, step.label || "—"),
                      step.error ? h("div", { className: "zc-film__err" }, step.error) : null),
                    h("span", { className: "zc-film__ms" }, Number(step.ms) > 0 ? formatDuration(step.ms) : "—"));
                }))))
            : h("div", { className: "zc-rw__empty" }, "左侧选一条用例，这里显示每一步的截图与判定")),

        h("div", { className: "zc-rw__pane side" },
          h("div", { className: "zc-rw__head" }, h("span", { className: "zc-rw__title" }, "结论")),
          selected
            ? h(Fragment, null,
              h("div", { className: "zc-rw__verdict" },
                h("div", { className: "v " + rwStatusOf(selectedResult) }, STATUS_LABELS[rwStatusOf(selectedResult)] || "未执行"),
                h("div", { className: "s" }, selectedResult && selectedResult.error ? selectedResult.error : "结论来自本次运行记录，不推断。")),
              h("dl", { className: "zc-rw__facts" },
                h("dt", null, "用例"), h("dd", null, selected.id),
                h("dt", null, "页面"), h("dd", null, pageNameOf(pages, selected.pageId)),
                h("dt", null, "依据"), h("dd", null, h(BasisBadge, { caseItem: selected, zcId: "review.basis" })),
                h("dt", null, "证据"), h("dd", null, selectedResult ? (resultSteps.length + " 图" + (selectedResult.video ? " · 录屏" : "")) : "—"),
                h("dt", null, "耗时"), h("dd", null, selectedResult ? formatDuration(selectedResult.durationMs) : "—"),
                h("dt", null, "运行"), h("dd", null, runId || "—")),
              h("div", { className: "zc-rw__media" },
                h("div", { className: "zc-rw__media-h" }, "录屏"),
                selectedResult && selectedResult.video
                  ? h(EvidenceVideo, {
                    zcId: "review.video",
                    src: downloadUrl({ download: "evidence", projectId, runId, path: selectedResult.video }),
                    downloadName: (selected.id || "case") + "-" + runId + ".webm",
                  })
                  : h("div", { className: "zc-rw__media-empty" }, selectedResult ? "这条没有录屏" : "选中用例后显示录屏")),
              h("div", { className: "zc-rw__acts" },
                h(Button, { zcId: "review.detail.rerun", onClick: rerun, disabled: busy, disabledReason: "正在处理其它操作。" }, "重跑这一条"),
                h(Button, { zcId: "review.detail.verdict", onClick: () => setVerdictOpen(true), disabled: !selectedResult, disabledReason: "这一条还没有执行结果。" }, "改判…"),
                h(Button, { zcId: "review.detail.defect", onClick: () => setDefectOpen(true), disabled: !selectedResult || rwStatusOf(selectedResult) !== "failed", disabledReason: "只有失败的用例可以推送缺陷。" }, "推送缺陷…")))
            : h("div", { className: "zc-rw__empty" }, "未选择用例")),

        h(ManualVerdictDialog, {
          open: verdictOpen, projectId, runId, caseId: selected ? selected.id : "",
          onClose: () => setVerdictOpen(false),
          onSaved: () => { setVerdictOpen(false); load(); showToast("已改判", { tone: "ok" }); },
        }),
        h(DefectDialog, {
          open: defectOpen, projectId, runId, caseId: selected ? selected.id : "",
          onClose: () => setDefectOpen(false), onPushed: () => { setDefectOpen(false); showToast("已推送缺陷", { tone: "ok" }); },
        }));
    }

    STEP_PAGES.review = ReviewWorkbench;

    // ---- 36-review-detail.js ----
    // T28 第四步：S4 评审详情抽屉（结果 / 执行步骤 / 日志）。
    // 运行结果来自 review.getRun，步骤定义来自 review.getSteps；截图、录像、日志走 GET download=evidence。
    // 任何操作失败都留在抽屉内显示，不伪造结果、不复制截图（R2、R3）。
    // 源文件共享同一 factory 作用域，不写 import/export。
    var REVIEW_DETAIL_DEFAULT_ZC_IDS = Object.freeze({
      verdict: "review.detail.verdict", defect: "review.detail.defect",
      rerun: "review.detail.rerun", aiFix: "review.detail.aiFix",
    });
    var REVIEW_DETAIL_TABS = Object.freeze([
      { key: "result", label: "结果" }, { key: "steps", label: "执行步骤" }, { key: "log", label: "日志" },
    ]);
    var REVIEW_STEP_STATUS_TEXT = Object.freeze({ ok: "正常", relaxed: "放宽通过", failed: "失败", not_run: "未执行" });
    var REVIEW_STEP_CHIP = Object.freeze({ ok: "passed", relaxed: "conditional", failed: "failed", not_run: "not_run" });

    function reviewDetailTextOf(value) { return typeof value === "string" ? value : ""; }

    function reviewStepStatusOf(step) {
      const status = step ? reviewDetailTextOf(step.status) : "";
      return Object.prototype.hasOwnProperty.call(REVIEW_STEP_STATUS_TEXT, status) ? status : "not_run";
    }

    function reviewStepTargetField(op) {
      if (op === "goto") return "path";
      if (op === "expect_url") return "url";
      return "selector";
    }

    function reviewStepValueField(op) { return op === "expect_text" ? "text" : "value"; }

    function reviewStepTargetOf(step) {
      return step ? reviewDetailTextOf(step[reviewStepTargetField(reviewDetailTextOf(step.op))]) : "";
    }

    function reviewStepValueOf(step) {
      return step ? reviewDetailTextOf(step[reviewStepValueField(reviewDetailTextOf(step.op))]) : "";
    }

    /** 编辑行只保留四个可编辑字段；保存时再按 op 组装成后端校验用的步骤对象。 */
    function reviewEditRowsOf(steps) {
      return (Array.isArray(steps) ? steps : []).map(step => ({
        op: reviewDetailTextOf(step && step.op) || "click",
        target: reviewStepTargetOf(step), value: reviewStepValueOf(step),
        label: reviewDetailTextOf(step && step.label), source: reviewDetailTextOf(step && step.source),
      }));
    }

    function reviewStepFromRow(row) {
      const op = reviewDetailTextOf(row && row.op).trim();
      const label = reviewDetailTextOf(row && row.label).trim();
      const target = reviewDetailTextOf(row && row.target).trim();
      const value = reviewDetailTextOf(row && row.value).trim();
      const step = { op, label };
      if (op === "goto") step.path = target;
      else if (op === "expect_url") step.url = target;
      else {
        if (target) step.selector = target;
        if (value) step[reviewStepValueField(op)] = value;
      }
      return step;
    }

    /** 把校验结果里的“第 N 步”转成行号集合，用于标红问题行。 */
    function reviewIssueRows(validation) {
      const issues = validation && Array.isArray(validation.issues) ? validation.issues : [];
      const rows = new Set();
      issues.forEach(issue => {
        const match = /第\s*(\d+)\s*步/.exec(reviewDetailTextOf(issue));
        if (match) rows.add(Number(match[1]) - 1);
      });
      return { issues, rows };
    }

    function reviewStepListText(steps) {
      return (Array.isArray(steps) ? steps : []).map((step, index) => {
        const label = reviewDetailTextOf(step && step.label) || reviewDetailTextOf(step && step.op) || "（未填写）";
        return `${index + 1}. ${label}`;
      });
    }

    /** 截图放大：左右方向键切换，Esc 由 Dialog 统一关闭。 */
    function ReviewScreenshotDialog(props) {
      const { open, shots, index, onChange, onClose, projectId, runId } = props || {};
      const indexRef = useRef(index);
      indexRef.current = index;
      useEffect(() => {
        if (!open || typeof document === "undefined") return undefined;
        const onKeyDown = event => {
          if (!Array.isArray(shots) || shots.length === 0) return;
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          const step = event.key === "ArrowRight" ? 1 : -1;
          const next = (indexRef.current + step + shots.length) % shots.length;
          if (typeof onChange === "function") onChange(next);
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
      }, [open, shots, onChange]);
      const list = Array.isArray(shots) ? shots : [];
      const current = list[index] || null;
      if (!open || !current) return null;
      const footer = h(Fragment, null,
        h(Button, {
          zcId: "review.detail.shot.prev", disabled: list.length < 2, disabledReason: "只有一张截图。",
          onClick: () => onChange((index - 1 + list.length) % list.length),
        }, "上一张"),
        h(Button, {
          zcId: "review.detail.shot.next", disabled: list.length < 2, disabledReason: "只有一张截图。",
          onClick: () => onChange((index + 1) % list.length),
        }, "下一张"),
        h(Button, { zcId: "review.detail.shot.close", onClick: onClose }, "关闭"));
      return h(Dialog, {
        open: true, width: "92vw", title: `截图 ${formatNumber(index + 1)} / ${formatNumber(list.length)}`,
        onClose, footer, zcId: "review.detail.shot",
      },
      h("div", { className: "zc-col" },
        h("p", { className: "zc-muted" }, reviewDetailTextOf(current.label) || "本步截图"),
        h("img", {
          src: downloadUrl({ download: "evidence", projectId, runId, path: current.path }),
          alt: "用例步骤截图", style: { maxWidth: "-webkit-fill-available", maxHeight: "70vh", objectFit: "contain" },
        })));
    }

    /** 日志页签：只在有日志时读取文本；读取失败给出可重试的说明。 */
    function ReviewLogPane(props) {
      const { projectId, runId, path } = props || {};
      const [state, setState] = useState({ text: "", loading: false, error: null });
      useEffect(() => {
        if (!path) { setState({ text: "", loading: false, error: null }); return undefined; }
        let cancelled = false;
        setState({ text: "", loading: true, error: null });
        fetch(downloadUrl({ download: "evidence", projectId, runId, path }))
          .then(response => {
            if (!response.ok) {
              throw new ZcApiError("EVIDENCE_READ", `日志读取失败（HTTP ${formatNumber(response.status)}）。`,
                "可以重新评审这一条，生成新的日志。");
            }
            return response.text();
          })
          .then(text => { if (!cancelled) setState({ text, loading: false, error: null }); })
          .catch(error => { if (!cancelled) setState({ text: "", loading: false, error }); });
        return () => { cancelled = true; };
      }, [projectId, runId, path]);
      if (!path) return h("p", { className: "zc-muted" }, "无日志");
      if (state.loading) return h("p", { className: "zc-muted" }, "正在读取日志…");
      if (state.error) return h(ErrorBox, { error: state.error, zcId: "review.detail.logError" });
      return h("pre", { className: "zc-task-log zc-scroll", style: { maxHeight: "380px" } }, state.text || "日志是空的。");
    }

    /** 结果页签：步骤状态、放宽原因、截图入口、录屏与失败原因。 */
    function ReviewResultPane(props) {
      const { result, resultSteps, shots, baseStatus, projectId, runId, loading, onOpenShot } = props || {};
      if (!result) return h("p", { className: "zc-muted" }, loading ? "正在读取执行结果…" : "还没有执行结果。");
      return h("div", { className: "zc-col", "data-zc-id": "review.detail.result" },
        resultSteps.length === 0
          ? h("p", { className: "zc-muted" }, "这一条没有执行步骤记录。")
          : h("div", { className: "zc-col" }, resultSteps.map((step, index) => {
            const stepStatus = reviewStepStatusOf(step);
            return h("div", {
              key: step.index === undefined ? `step-${index}` : String(step.index),
              className: "zc-col", "data-zc-id": "review.detail.step",
            },
            h("div", { className: "zc-row" },
              h("span", { className: "zc-muted" }, formatNumber(index + 1)),
              h("span", null, reviewDetailTextOf(step.label) || reviewDetailTextOf(step.op) || "—"),
              h("span", { className: `zc-chip zc-chip--${REVIEW_STEP_CHIP[stepStatus]}` }, REVIEW_STEP_STATUS_TEXT[stepStatus]),
              h("span", { className: "zc-muted" }, Number(step.ms) > 0 ? formatDuration(step.ms) : "—"),
              reviewDetailTextOf(step.screenshot)
                ? h(Button, { variant: "text", zcId: "review.detail.screenshot", onClick: () => onOpenShot(step.screenshot) }, "截图")
                : h("span", { className: "zc-muted" }, "本步没有截图")),
            stepStatus === "relaxed" && step.relax && reviewDetailTextOf(step.relax.detail)
              ? h("p", { className: "zc-muted" }, `原因：${step.relax.detail}`) : null,
            stepStatus === "failed" && reviewDetailTextOf(step.error)
              ? h("p", { className: "zc-muted" }, `错误：${step.error}`) : null);
          })),
        h("h3", null, "录屏"),
        reviewDetailTextOf(result.video)
          ? h(EvidenceVideo, {
            zcId: "review.detail.video", className: "zc-vid--tall",
            src: downloadUrl({ download: "evidence", projectId, runId, path: result.video }),
            downloadName: "video.webm",
          })
          : h("p", { className: "zc-muted" }, "无录像"),
        baseStatus === "conditional"
          ? h(Notice, { tone: "info", zcId: "review.detail.conditional" },
            "步骤都执行成功，但有断言是按条件规则判断的，不计入通过率。点开查看原因。")
          : null,
        baseStatus === "not_run"
          ? h(Notice, { tone: "info", zcId: "review.detail.notRun" },
            "这条用例没有执行完成，结果不能作为通过或失败的依据。")
          : null,
        baseStatus === "failed" || reviewDetailTextOf(result.error)
          ? h(Notice, { tone: "err", title: "失败原因" },
            reviewDetailTextOf(result.error) || "执行器没有记录具体错误信息，可以查看日志或重跑这一条。")
          : null);
    }

    /** 执行步骤页签：可编辑表格、保存校验、AI 修复建议对比。 */
    function ReviewStepsPane(props) {
      const {
        entrySteps, editing, rows, validation, issueInfo, suggestion, dismissed, busy,
        onStartEdit, onUpdateRow, onAddRow, onRemoveRow, onSave, onCancel, onAdopt, onDiscard,
      } = props || {};
      const cell = (key, content) => h("td", { key, className: "zc-table__cell" }, content);
      const input = (key, row, field, index, label) => cell(key, h(TextInput, {
        value: row[field], zcId: `review.detail.step.${field}`, ariaLabel: `第 ${index + 1} 步${label}`,
        onChange: event => onUpdateRow(index, { [field]: event.target.value }),
      }));
      const displayRows = editing ? rows : reviewEditRowsOf(entrySteps);
      return h("div", { className: "zc-col", "data-zc-id": "review.detail.steps" },
        entrySteps.length === 0 && !editing
          ? h(Empty, { title: "还没有执行步骤", description: "回到评审页点「生成执行步骤」，或让 AI 修复失败用例的步骤。" }) : null,
        displayRows.length > 0
          ? h("table", { className: "zc-table" },
            h("thead", null, h("tr", null,
              h("th", { className: "zc-table__cell" }, "操作"),
              h("th", { className: "zc-table__cell" }, "目标选择器"),
              h("th", { className: "zc-table__cell" }, "输入值"),
              h("th", { className: "zc-table__cell" }, "说明"),
              editing ? h("th", { className: "zc-table__cell" }, "操作") : null)),
            h("tbody", null, displayRows.map((row, index) => h("tr", {
              key: `row-${index}`, className: "zc-table__row", "data-zc-id": "review.detail.stepRow",
              style: editing && issueInfo.rows.has(index) ? { background: "var(--zc-err-soft)" } : undefined,
            },
            editing
              ? [
                input("op", row, "op", index, "操作"),
                input("target", row, "target", index, "目标"),
                input("value", row, "value", index, "输入值"),
                input("label", row, "label", index, "说明"),
                cell("remove", h(Button, { variant: "text", zcId: "review.detail.step.remove", onClick: () => onRemoveRow(index) }, "删除")),
              ]
              : [
                cell("op", h("span", { className: "zc-mono" }, row.op || "—")),
                cell("target", h("span", { className: "zc-mono" }, row.target || "—")),
                cell("value", h("span", { className: "zc-mono" }, row.value || "—")),
                cell("label", h(Fragment, null, row.label || "—",
                  row.source ? h("span", { className: "zc-muted" }, ` · 出处 ${row.source}`) : null)),
              ]))))
          : null,
        h("div", { className: "zc-row" },
          editing
            ? h(Fragment, null,
              h(Button, { zcId: "review.detail.steps.add", onClick: onAddRow }, "添加一行"),
              h(Button, { variant: "primary", zcId: "review.detail.steps.save", onClick: onSave, disabled: busy, disabledReason: "正在保存，请稍候。" }, busy ? "保存中…" : "保存"),
              h(Button, { zcId: "review.detail.steps.cancel", onClick: onCancel, disabled: busy, disabledReason: "正在保存，请稍候。" }, "取消"))
            : h(Button, { zcId: "review.detail.steps.edit", onClick: onStartEdit, disabled: entrySteps.length === 0 || busy, disabledReason: "还没有执行步骤，无法编辑。" }, "编辑")),
        validation && validation.ok === false
          ? h(Notice, { tone: "err", title: "执行步骤校验没有通过" },
            h("ul", { className: "zc-col" }, issueInfo.issues.map((issue, index) => h("li", { key: `issue-${index}` }, issue))))
          : null,
        suggestion && !dismissed
          ? h("div", { className: "zc-col", "data-zc-id": "review.detail.suggestion" },
            h("h3", null, "AI 修复建议（未采用）"),
            suggestion.verdict === "product_bug"
              ? h(Fragment, null,
                h("p", null, "模型判断为被测系统缺陷，没有给出新的执行步骤。"),
                h("p", { className: "zc-muted" }, reviewDetailTextOf(suggestion.reason) || "没有填写原因。"),
                h(Button, { zcId: "review.detail.suggestion.discard", onClick: onDiscard }, "放弃"))
              : h(Fragment, null,
                suggestion.validation && suggestion.validation.ok === false
                  ? h(Notice, { tone: "warn", title: "建议步骤也没有通过校验" },
                    h("ul", { className: "zc-col" }, (suggestion.validation.issues || []).map((issue, index) => h("li", { key: `s-issue-${index}` }, issue))))
                  : null,
                h("div", { className: "zc-row", style: { alignItems: "flex-start" } },
                  h("div", { className: "zc-col", style: { flex: "1 1 0" } }, h("h4", null, "原步骤"),
                    reviewStepListText(entrySteps).map((text, index) => h("p", { key: `old-${index}`, className: "zc-muted" }, text))),
                  h("div", { className: "zc-col", style: { flex: "1 1 0" } }, h("h4", null, "建议步骤"),
                    reviewStepListText(suggestion.steps).map((text, index) => h("p", { key: `new-${index}`, className: "zc-muted" }, text)))),
                (Array.isArray(suggestion.changes) ? suggestion.changes : []).length > 0
                  ? h("div", { className: "zc-col" }, h("h4", null, "改了什么"),
                    suggestion.changes.map((change, index) => h("p", { key: `change-${index}`, className: "zc-muted" }, change)))
                  : null,
                h("div", { className: "zc-row" },
                  h(Button, { variant: "primary", zcId: "review.detail.suggestion.adopt", onClick: onAdopt, disabled: busy, disabledReason: "正在保存，请稍候。" }, "采用"),
                  h(Button, { zcId: "review.detail.suggestion.discard", onClick: onDiscard }, "放弃"))))
          : null);
    }

    function ReviewDetailDrawer(props) {
      const {
        open, projectId, runId, caseId, cases, stepsMap, onClose, onSaved, openTask, ctx, zcIds,
      } = props || {};
      const ids = zcIds && zcIds.verdict ? zcIds : REVIEW_DETAIL_DEFAULT_ZC_IDS;
      const [run, setRun] = useState(null);
      const [stepsFile, setStepsFile] = useState({ items: {} });
      const [loading, setLoading] = useState(false);
      const [loadError, setLoadError] = useState(null);
      const [actionError, setActionError] = useState(null);
      const [tab, setTab] = useState("result");
      const [editing, setEditing] = useState(false);
      const [rows, setRows] = useState([]);
      const [validation, setValidation] = useState(null);
      const [dismissed, setDismissed] = useState(false);
      const [zoomIndex, setZoomIndex] = useState(-1);
      const [verdictOpen, setVerdictOpen] = useState(false);
      const [defectOpen, setDefectOpen] = useState(false);
      const [aiFixTaskId, setAiFixTaskId] = useState("");
      const [rerunTaskId, setRerunTaskId] = useState("");
      const [busy, setBusy] = useState(false);
      const aiDoneRef = useRef("");
      const rerunDoneRef = useRef("");
      const runIdRef = useRef(runId);

      const load = useCallback(async (options = {}) => {
        if (!open || !projectId) return null;
        const wantRunId = options.latest === true ? "" : runIdRef.current;
        setLoading(true);
        try {
          const [runData, stepsData] = await Promise.all([
            api("review.getRun", { projectId, runId: wantRunId || undefined }),
            api("review.getSteps", { projectId }),
          ]);
          setRun(runData && runData.id ? runData : null);
          setStepsFile(stepsData && stepsData.items ? stepsData : { items: {} });
          setLoadError(null);
          return runData;
        } catch (requestError) {
          setLoadError(requestError);
          return null;
        } finally {
          setLoading(false);
        }
      }, [open, projectId, runId]);

      useEffect(() => {
        setTab("result"); setEditing(false); setRows([]); setValidation(null); setDismissed(false);
        setZoomIndex(-1); setActionError(null); setLoadError(null); setVerdictOpen(false); setDefectOpen(false);
        setAiFixTaskId(""); setRerunTaskId(""); setBusy(false);
        aiDoneRef.current = ""; rerunDoneRef.current = "";
        if (!open) { setRun(null); setStepsFile({ items: {} }); return; }
        load();
      }, [open, projectId, runId, caseId, load]);

      const aiFixHook = useTask(aiFixTaskId, {
        onUpdate: current => {
          if (!current || !isTaskTerminal(current.status) || aiDoneRef.current === current.id) return;
          aiDoneRef.current = current.id;
          if (current.error) { setActionError(taskErrorOf(current, "AI 修复步骤失败。")); return; }
          setTab("steps"); setDismissed(false);
          load().then(() => showToast("AI 修复建议已生成，采用前不会改动原步骤。", { tone: "ok" }));
        },
      });
      const rerunHook = useTask(rerunTaskId, {
        onUpdate: current => {
          if (!current || !isTaskTerminal(current.status) || rerunDoneRef.current === current.id) return;
          rerunDoneRef.current = current.id;
          if (current.error) { setActionError(taskErrorOf(current, "重跑这一条失败。")); return; }
          load({ latest: true }).then(() => showToast("重跑完成，结果已刷新。", { tone: "ok" }));
        },
      });
      const aiFixing = Boolean(aiFixTaskId) && !aiFixHook.error
        && (!aiFixHook.task || !isTaskTerminal(aiFixHook.task.status));
      const rerunning = Boolean(rerunTaskId) && !rerunHook.error
        && (!rerunHook.task || !isTaskTerminal(rerunHook.task.status));

      const caseItem = (Array.isArray(cases) ? cases : []).find(item => item && item.id === caseId) || null;
      const title = caseItem && reviewDetailTextOf(caseItem.title) ? caseItem.title : "用例结果详情";
      // 跨页流程用例在详情里标出途经页数；单页仍是原来那行元信息，不额外占位。
      const pageCount = caseItem && Array.isArray(caseItem.pageIds) ? caseItem.pageIds.length : 0;
      const result = run && run.results && run.results[caseId] ? run.results[caseId] : null;
      const baseStatus = result && reviewDetailTextOf(result.status) ? result.status : "not_run";
      const manual = result && result.manualVerdict ? result.manualVerdict : null;
      const displayStatus = manual && reviewDetailTextOf(manual.status) ? manual.status : baseStatus;
      const effectiveRunId = run && run.id ? run.id : runId;
      runIdRef.current = effectiveRunId;
      const entry = (stepsFile && stepsFile.items && stepsFile.items[caseId])
        || (stepsMap && stepsMap[caseId]) || null;
      const entrySteps = entry && Array.isArray(entry.steps) ? entry.steps : [];
      const suggestion = entry && entry.suggestion ? entry.suggestion : null;
      const resultSteps = useMemo(() => (result && Array.isArray(result.steps) ? result.steps : []), [result]);
      const shots = useMemo(() => resultSteps.filter(step => step && reviewDetailTextOf(step.screenshot))
        .map(step => ({ path: step.screenshot, label: reviewDetailTextOf(step.label) || reviewDetailTextOf(step.op) })), [resultSteps]);
      const issueInfo = reviewIssueRows(validation);

      const startEdit = () => { setRows(reviewEditRowsOf(entrySteps)); setValidation(null); setEditing(true); };
      const updateRow = (index, patch) => {
        setRows(previous => previous.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
      };
      const saveSteps = async () => {
        setBusy(true); setActionError(null);
        try {
          const steps = rows.map(reviewStepFromRow);
          const data = await api("review.updateSteps", { projectId, caseId, steps });
          const next = data && data.validation ? data.validation : null;
          setValidation(next);
          if (next && next.ok === true) {
            setEditing(false); await load(); showToast("执行步骤已保存", { tone: "ok" });
          }
        } catch (requestError) { setActionError(requestError); } finally { setBusy(false); }
      };
      const adoptSuggestion = async () => {
        if (!suggestion || !Array.isArray(suggestion.steps)) return;
        setBusy(true); setActionError(null);
        try {
          const data = await api("review.updateSteps", { projectId, caseId, steps: suggestion.steps });
          const next = data && data.validation ? data.validation : null;
          if (!next || next.ok !== true) { setValidation(next); setEditing(false); setTab("steps"); return; }
          setDismissed(true); showToast("已采用 AI 修复建议", { tone: "ok" });
          if (typeof onSaved === "function") onSaved();
        } catch (requestError) { setActionError(requestError); } finally { setBusy(false); }
      };
      const startAiFix = async () => {
        setBusy(true); setActionError(null);
        try {
          const task = await api("review.aiFixSteps", { projectId, runId: effectiveRunId, caseId });
          if (!task || !task.taskId) {
            throw new ZcApiError("INTERNAL", "AI 修复没有返回任务编号。", "请重试；如果反复出现，请查看插件日志。");
          }
          setAiFixTaskId(String(task.taskId));
          if (typeof openTask === "function") openTask(task.taskId);
        } catch (requestError) { setActionError(requestError); } finally { setBusy(false); }
      };
      const rerun = async () => {
        setBusy(true); setActionError(null);
        try {
          const task = await api("review.run", { projectId, caseIds: [caseId] });
          if (!task || !task.taskId) {
            throw new ZcApiError("INTERNAL", "重跑没有返回任务编号。", "请重试；如果反复出现，请查看插件日志。");
          }
          setRerunTaskId(String(task.taskId));
          if (typeof openTask === "function") openTask(task.taskId);
        } catch (requestError) { setActionError(requestError); } finally { setBusy(false); }
      };

      const failedReason = "只有结果为失败的用例才能使用这个操作。";
      const footer = h(Fragment, null,
        h(Button, {
          zcId: ids.verdict, disabled: !result, disabledReason: "这一条还没有执行结果，不能改判。",
          onClick: () => setVerdictOpen(true),
        }, "改判…"),
        h(Button, { zcId: ids.defect, disabled: baseStatus !== "failed", disabledReason: failedReason, onClick: () => setDefectOpen(true) }, "推送缺陷…"),
        h(Button, {
          zcId: ids.aiFix, disabled: baseStatus !== "failed" || busy || aiFixing, disabledReason: failedReason, onClick: startAiFix,
        }, aiFixing ? "修复中…" : "AI 修复步骤"),
        h(Button, {
          zcId: ids.rerun, disabled: busy || rerunning || aiFixing,
          disabledReason: "正在处理其它操作，请稍候。", onClick: rerun,
        }, rerunning ? "重跑中…" : "重跑这一条"));

      const titleNode = h("span", { className: "zc-row" },
        h("span", { className: "zc-truncate", title: `${caseId} ${title}` }, `${caseId} ${title}`),
        h(StatusChip, { status: displayStatus }));
      const stepsProps = {
        entrySteps, editing, rows, validation, issueInfo, suggestion, dismissed, busy,
        onStartEdit: startEdit, onUpdateRow: updateRow,
        onAddRow: () => setRows(previous => previous.concat([{ op: "click", target: "", value: "", label: "" }])),
        onRemoveRow: index => setRows(previous => previous.filter((unused, rowIndex) => rowIndex !== index)),
        onSave: saveSteps, onCancel: () => { setEditing(false); setValidation(null); },
        onAdopt: adoptSuggestion, onDiscard: () => setDismissed(true),
      };
      return h(Fragment, null,
        h(Drawer, { open: Boolean(open), title: titleNode, width: 420, onClose, footer, zcId: "review.detail" },
          h("div", { className: "zc-col zc-scroll", "data-zc-id": "review.detail.body", style: { maxHeight: "calc(100vh - 160px)" } },
            manual && reviewDetailTextOf(manual.status)
              ? h("p", { className: "zc-muted", "data-zc-id": "review.detail.manual" },
                `人工改判：${STATUS_LABELS[manual.status] || manual.status}（原：${STATUS_LABELS[baseStatus] || baseStatus}）`)
              : null,
            h("div", { className: "zc-row" },
              h(CaseMetaRow, { run, caseItem, zcId: "review.detail.meta" }),
              pageCount > 1 ? h("span", { className: "zc-muted", "data-zc-id": "review.detail.pageCount" }, `途经 ${formatNumber(pageCount)} 页`) : null),
            baseStatus === "skipped"
              ? h("p", { className: "zc-muted", "data-zc-id": "review.detail.skipReason" },
                h(SkipReasonMark, { result }), " ",
                reviewDetailTextOf(result && result.reason) || "这条没有记录跳过原因。")
              : null,
            loadError ? h(ErrorBox, { error: loadError, onRetry: () => load(), zcId: "review.detail.error" }) : null,
            actionError ? h(ErrorBox, { error: actionError, zcId: "review.detail.actionError" }) : null,
            h("div", { className: "zc-row", role: "tablist", "aria-label": "用例详情页签", "data-zc-id": "review.detail.tabs" },
              REVIEW_DETAIL_TABS.map(item => h("button", {
                key: item.key, type: "button", role: "tab",
                className: `zc-btn ${tab === item.key ? "zc-btn--primary" : "zc-btn--default"}`,
                "aria-selected": tab === item.key, "data-zc-id": `review.detail.tab.${item.key}`,
                onClick: () => setTab(item.key),
              }, item.label))),
            h("div", { role: "tabpanel", "aria-label": REVIEW_DETAIL_TABS.find(item => item.key === tab).label },
              tab === "result" ? h(ReviewResultPane, {
                result, resultSteps, shots, baseStatus, projectId, runId: effectiveRunId, loading,
                onOpenShot: path => {
                  const index = shots.findIndex(item => item.path === path);
                  setZoomIndex(index >= 0 ? index : 0);
                },
              }) : null,
              tab === "steps" ? h(ReviewStepsPane, stepsProps) : null,
              tab === "log" && result ? h(ReviewLogPane, { projectId, runId: effectiveRunId, path: reviewDetailTextOf(result.log) }) : null,
              tab === "log" && !result ? h("p", { className: "zc-muted" }, "还没有执行结果，暂无日志。") : null))),
        h(ReviewScreenshotDialog, {
          open: zoomIndex >= 0 && shots.length > 0, shots, index: zoomIndex,
          onChange: setZoomIndex, onClose: () => setZoomIndex(-1), projectId, runId: effectiveRunId,
        }),
        h(ManualVerdictDialog, {
          open: verdictOpen, projectId, runId: effectiveRunId, caseId,
          onClose: () => setVerdictOpen(false),
          onSaved: () => { setVerdictOpen(false); setActionError(null); if (typeof onSaved === "function") onSaved(); },
        }),
        h(DefectDialog, {
          open: defectOpen, projectId, runId: effectiveRunId, caseId,
          onClose: () => setDefectOpen(false), onPushed: () => setDefectOpen(false),
        }));
    }

    // ---- 37-report.js ----
    // T28 第四步：S5 报告页（列表 / 预览 / 生成 / 导出）。
    // 列表与生成来自 report.list / report.generate；预览用 GET download=report&format=html 取原始 HTML，
    // 放进 sandbox 为空字符串的 iframe，不在界面里执行报告脚本（6.5 节）。
    // 源文件共享同一 factory 作用域，不写 import/export。

    var REPORT_ACTIONS = { openGenerate: null, export: null, state: null };
    var zcReportState = { hasRun: false, hasReport: false, busy: false, generating: false };
    var zcReportStateListeners = [];

    function publishReportState(patch) {
      zcReportState = { ...zcReportState, ...patch };
      REPORT_ACTIONS.state = zcReportState;
      zcReportStateListeners.slice().forEach(listener => listener(zcReportState));
    }

    function useReportState() {
      const [state, setState] = useState(zcReportState);
      useEffect(() => {
        zcReportStateListeners.push(setState);
        setState(zcReportState);
        return () => { zcReportStateListeners = zcReportStateListeners.filter(listener => listener !== setState); };
      }, []);
      return state;
    }

    function reportTextOf(value) { return typeof value === "string" ? value : ""; }

    function reportFailedCount(run) {
      if (!run) return 0;
      if (run.summary && Number.isFinite(Number(run.summary.failed))) return Number(run.summary.failed);
      const results = run.results && typeof run.results === "object" ? run.results : {};
      return Object.keys(results).filter(id => results[id] && results[id].status === "failed").length;
    }

    /** 粗估：失败用例数 × 600 + 固定 800；只是提示，不写入报告。 */
    function reportEstimateTokens(run) {
      return reportFailedCount(run) * 600 + 800;
    }

    function ReportGenerateDialog(props) {
      const {
        open, latestRun, models, loading, error, busy, withAi, onWithAi, onClose, onGenerate,
      } = props || {};
      const failed = reportFailedCount(latestRun);
      const busyReason = "正在生成报告，请稍候。";
      const footer = h(Fragment, null,
        h(Button, { zcId: "report.generate.cancel", onClick: onClose, disabled: busy, disabledReason: busyReason }, "取消"),
        h(Button, {
          variant: "primary", zcId: "report.generate.confirm", onClick: onGenerate,
          disabled: !latestRun || busy, disabledReason: busy ? busyReason : "至少有一次评审运行后才能生成报告。",
        }, busy ? "生成中…" : "生成"));
      return h(Dialog, { open: Boolean(open), title: "生成报告", onClose, width: 560, footer, zcId: "report.generate.dialog" },
        loading ? h("p", { className: "zc-muted" }, "正在读取评审运行与模型信息…") : null,
        error ? h(ErrorBox, { error, zcId: "report.generate.dialog.error" }) : null,
        !latestRun && !loading
          ? h(Notice, { tone: "warn", title: "还没有评审运行" },
            "至少有一次评审运行后才能生成报告。先到「评审」步骤运行一次评审，再回来生成报告。")
          : null,
        latestRun
          ? h("div", { className: "zc-col" },
            h(Field, { label: "基于哪次评审运行", hint: "目前只能基于最近一次评审运行生成报告。" },
              h(Select, {
                value: latestRun.id, zcId: "report.generate.run", ariaLabel: "基于哪次评审运行",
                options: [{ value: latestRun.id, label: `最近一次 · ${formatTime(latestRun.startedAt)}` }],
                onChange: () => {},
              })),
            h(Switch, { checked: Boolean(withAi), zcId: "report.generate.withAi", ariaLabel: "附加 AI 分析", onChange: onWithAi }, "附加 AI 分析"),
            withAi
              ? h("p", { className: "zc-muted" },
                `将使用：${models && reportTextOf(models.name) ? models.name : "宿主模型"}；`
                + `预计约 ${formatNumber(reportEstimateTokens(latestRun))} tokens（估算，实际用量以生成后为准）。`)
              : null,
            h("p", { className: "zc-muted" },
              `本次报告会汇总 ${formatNumber(failed)} 条失败用例，并列出有条件通过、未执行与接口测试摘要。`))
          : null);
    }

    function ReportPage(props) {
      const { project, refreshToken, openTask, onNavigateStep, onOpenSettings, onComplete, ctx } = props || {};
      const projectId = project && project.id ? project.id : "";
      const [reports, setReports] = useState([]);
      const [latestRun, setLatestRun] = useState(null);
      const [loading, setLoading] = useState(false);
      const [error, setError] = useState(null);
      const [actionError, setActionError] = useState(null);
      const [selectedId, setSelectedId] = useState("");
      const [preview, setPreview] = useState({ html: "", loading: false, error: null });
      const [previewToken, setPreviewToken] = useState(0);
      const [generateOpen, setGenerateOpen] = useState(false);
      const [generateLoading, setGenerateLoading] = useState(false);
      const [models, setModels] = useState(null);
      const [withAi, setWithAi] = useState(false);
      const [genError, setGenError] = useState(null);
      const [genTaskId, setGenTaskId] = useState("");
      const [exportOpen, setExportOpen] = useState(false);
      const [previewModalOpen, setPreviewModalOpen] = useState(false);
      const [busy, setBusy] = useState(false);
      const genDoneRef = useRef("");

      const load = useCallback(async () => {
        if (!projectId) return null;
        setLoading(true);
        try {
          const [list, run] = await Promise.all([
            api("report.list", { projectId }),
            api("review.getRun", { projectId }).catch(requestError => {
              // 没有评审运行是正常状态；其他错误只影响生成按钮的可用性，不阻断报告列表。
              if (!(isZcApiError(requestError) && requestError.code === "NOT_FOUND")) {
                console.warn("[zhice] 读取最近一次评审运行失败：", requestError);
              }
              return null;
            }),
          ]);
          const next = Array.isArray(list) ? list : [];
          setReports(next);
          setLatestRun(run && run.id ? run : null);
          setSelectedId(previous => {
            if (previous && next.some(item => item.id === previous)) return previous;
            return next.length > 0 ? next[0].id : "";
          });
          setError(null);
          return next;
        } catch (requestError) {
          setError(requestError);
          return null;
        } finally {
          setLoading(false);
        }
      }, [projectId]);

      useEffect(() => {
        setReports([]); setLatestRun(null); setSelectedId(""); setError(null); setActionError(null);
        setPreview({ html: "", loading: false, error: null }); setGenerateOpen(false); setGenerateLoading(false);
        setModels(null); setWithAi(false); setGenError(null); setGenTaskId(""); setExportOpen(false); setBusy(false);
        genDoneRef.current = "";
      }, [projectId]);
      useEffect(() => { load(); }, [load, refreshToken]);

      const genHook = useTask(genTaskId, {
        onUpdate: current => {
          if (!current || !isTaskTerminal(current.status) || genDoneRef.current === current.id) return;
          genDoneRef.current = current.id;
          if (current.error) { setActionError(taskErrorOf(current, "生成报告失败。")); return; }
          load().then(list => {
            if (Array.isArray(list) && list.length > 0) setSelectedId(list[0].id);
            showToast("报告已生成", { tone: "ok" });
          });
        },
      });
      const generating = Boolean(genTaskId) && !genHook.error
        && (!genHook.task || !isTaskTerminal(genHook.task.status));
      const taskProgress = genHook.task && genHook.task.progress ? genHook.task.progress : null;

      const selected = useMemo(() => reports.find(item => item.id === selectedId) || null, [reports, selectedId]);
      useEffect(() => {
        // 只在弹窗打开时才取报告 HTML：列表页不再内嵌预览，避免整页滚动。
        if (!selected || !previewModalOpen) { setPreview({ html: "", loading: false, error: null }); return undefined; }
        let cancelled = false;
        setPreview({ html: "", loading: true, error: null });
        fetch(downloadUrl({ download: "report", projectId, reportId: selected.id, format: "html" }))
          .then(response => {
            if (!response.ok) {
              throw new ZcApiError("REPORT_READ", `报告预览加载失败（HTTP ${formatNumber(response.status)}）。`,
                "可以先下载 HTML 报告再看，或重新生成报告。");
            }
            return response.text();
          })
          .then(html => { if (!cancelled) setPreview({ html, loading: false, error: null }); })
          .catch(requestError => { if (!cancelled) setPreview({ html: "", loading: false, error: requestError }); });
        return () => { cancelled = true; };
      }, [projectId, selected, previewToken, previewModalOpen]);

      useEffect(() => {
        publishReportState({
          hasRun: Boolean(latestRun), hasReport: reports.length > 0,
          busy: busy || generating || loading, generating,
        });
      }, [latestRun, reports.length, busy, generating, loading]);
      useEffect(() => () => {
        zcReportState = { hasRun: false, hasReport: false, busy: false, generating: false };
        REPORT_ACTIONS.state = zcReportState;
      }, []);

      const openGenerate = useCallback(async () => {
        setGenerateOpen(true); setGenError(null); setGenerateLoading(true); setModels(null); setWithAi(false);
        try {
          const [data, run] = await Promise.all([
            api("models.list").catch(requestError => {
              // 模型名称只是提示；取不到时显示“宿主模型”，不阻断生成。
              console.warn("[zhice] 读取模型列表失败：", requestError);
              return null;
            }),
            api("review.getRun", { projectId }).catch(requestError => {
              // 没有评审运行是正常状态；取不到时对话框按“还没有评审运行”禁用生成。
              if (!(isZcApiError(requestError) && requestError.code === "NOT_FOUND")) {
                console.warn("[zhice] 读取最近一次评审运行失败：", requestError);
              }
              return null;
            }),
          ]);
          setModels(data && data.host ? data.host : null);
          setLatestRun(run && run.id ? run : null);
        } catch (requestError) {
          setGenError(requestError);
        } finally {
          setGenerateLoading(false);
        }
      }, [projectId]);
      const startGenerate = async () => {
        if (!latestRun) return;
        setBusy(true); setActionError(null); setGenError(null);
        try {
          const task = await api("report.generate", { projectId, runId: latestRun.id, withAi });
          if (!task || !task.taskId) {
            throw new ZcApiError("INTERNAL", "生成报告没有返回任务编号。", "请重试；如果反复出现，请查看插件日志。");
          }
          setGenTaskId(String(task.taskId));
          setGenerateOpen(false);
          if (typeof openTask === "function") openTask(task.taskId);
        } catch (requestError) {
          setGenError(requestError); setActionError(requestError);
        } finally {
          setBusy(false);
        }
      };
      useEffect(() => {
        REPORT_ACTIONS.openGenerate = openGenerate;
        REPORT_ACTIONS.export = () => setExportOpen(true);
        return () => { REPORT_ACTIONS.openGenerate = null; REPORT_ACTIONS.export = null; };
      }, [openGenerate]);

      const safePreviewHtml = useMemo(
        () => (preview.html ? preview.html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "") : ""),
        [preview.html],
      );
      const generateDisabledReason = !latestRun ? "至少有一次评审运行后才能生成报告。" : (loading ? "正在读取报告列表，请稍候。" : "");
      const rows = reports.map(report => h("div", { key: report.id, className: "zc-row zc-report-row", "data-zc-id": "report.row" },
        h("span", null, formatTime(report.generatedAt)),
        h("span", { className: "zc-muted" }, `基于评审 ${report.runId || "—"}`),
        h("span", null, `通过率 ${formatPassRate(report.passRate)}`),
        h(Button, {
          variant: selectedId === report.id ? "primary" : "default", zcId: "report.view",
          onClick: () => { setSelectedId(report.id); setPreviewModalOpen(true); },
        }, "弹窗预览"),
        h(Button, {
          zcId: "report.download.html",
          onClick: () => triggerDownload({ download: "report", projectId, reportId: report.id, format: "html" }),
        }, "下载 HTML"),
        h(Button, {
          zcId: "report.download.zip",
          onClick: () => triggerDownload({ download: "report", projectId, reportId: report.id, format: "zip" }),
        }, "下载 ZIP")));

      return h(Fragment, null,
        h("section", { className: "zc-col", "aria-label": "报告", "data-zc-id": "report.page" },
          generating
            ? h("div", { className: "zc-col", "data-zc-id": "report.generating" },
              h(Notice, { tone: "info", title: "正在生成报告…" }, "报告生成在后台进行，可以继续查看已有报告；完成后列表自动刷新。"),
              taskProgress ? h(ProgressBar, { done: taskProgress.done, total: taskProgress.total, label: "生成进度" }) : null)
            : null,
          latestRun && latestRun.summary
            ? h(StatStrip, { items: reviewStatItems(latestRun.summary, latestRun, "report.stats"), zcId: "report.stats" })
            : null,
          latestRun
            ? h("div", { className: "zc-row", "data-zc-id": "report.authRow" },
              h(AuthBadge, { run: latestRun, zcId: "report.auth", showHint: true }),
              h("span", { className: "zc-muted" }, `基于评审 ${latestRun.id || "—"}`))
            : null,
          reports[0] && reports[0].requirementCoverage
            ? h("div", { className: "zc-row", "data-zc-id": "report.coverage" },
              h("span", { className: "zc-muted" },
                `需求覆盖 ${formatNumber(reports[0].requirementCoverage.covered)} / ${formatNumber(reports[0].requirementCoverage.total)}`),
              h("span", { className: "zc-muted" }, reports[0].requirementCoverage.sourceName || "未命名需求"))
            : null,
          error ? h(ErrorBox, { error, onRetry: () => load(), zcId: "report.error" }) : null,
          actionError ? h(ErrorBox, { error: actionError, zcId: "report.actionError" }) : null,
          loading && reports.length === 0 ? h("p", { className: "zc-muted" }, "正在读取报告列表…") : null,
          reports.length === 0 && !loading
            ? h(Empty, {
              zcId: "report.empty", title: "还没有生成报告",
              description: "完成一次评审后，点右上角「生成报告…」就能得到带证据的报告。",
            })
            : null,
          reports.length > 0 ? h("div", { className: "zc-col", "data-zc-id": "report.list" }, rows) : null,
          reports.length > 0
            ? h("div", { className: "zc-row", "data-zc-id": "report.exportRow" },
              h(Button, {
                zcId: "report.export", onClick: () => setExportOpen(true),
                disabled: reports.length === 0, disabledReason: "还没有生成报告。",
              }, "导出到源码目录 / 提交 Git…"))
            : null),
        h(ReportGenerateDialog, {
          open: generateOpen, latestRun, models, loading: generateLoading, error: genError, busy,
          withAi, onWithAi: setWithAi, onClose: () => { setGenerateOpen(false); setGenError(null); }, onGenerate: startGenerate,
        }),
        h(GitExportDialog, {
          open: exportOpen, projectId, onClose: () => setExportOpen(false),
          onDone: () => { setExportOpen(false); setActionError(null); },
        }),
        h(Dialog, {
          open: Boolean(previewModalOpen && selected), title: selected ? `报告预览 · ${formatTime(selected.generatedAt)}` : "报告预览",
          onClose: () => setPreviewModalOpen(false), width: 960, zcId: "report.preview.dialog",
          footer: selected ? h(Fragment, null,
            h(Button, { onClick: () => setPreviewModalOpen(false) }, "关闭"),
            h(Button, { onClick: () => triggerDownload({ download: "report", projectId, reportId: selected.id, format: "zip" }) }, "下载证据包 ZIP"),
            h(Button, { variant: "primary", onClick: () => triggerDownload({ download: "report", projectId, reportId: selected.id, format: "html" }) }, "下载 HTML 报告")) : null,
        },
        preview.loading ? h("p", { className: "zc-muted" }, "正在读取报告预览…") : null,
        preview.error ? h(ErrorBox, { error: preview.error, onRetry: () => setPreviewToken(v => v + 1) }) : null,
        !preview.loading && !preview.error
          ? h("iframe", {
            sandbox: "", srcDoc: safePreviewHtml, title: "报告预览",
            style: { width: "-webkit-fill-available", height: "70vh", border: "1px solid var(--zc-border-2)", background: "var(--zc-surface)" },
          })
          : null));
    }

    STEP_PAGES.report = ReportPage;

    STEP_ACTIONS.report = function ReportActions() {
      const state = useReportState();
      const reason = !state.hasRun
        ? "至少有一次评审运行后才能生成报告。"
        : (state.busy ? "正在处理其它操作，请稍候。" : "");
      return h(Fragment, null,
        h(Button, {
          variant: "primary", zcId: "report.generate", disabled: Boolean(reason), disabledReason: reason,
          onClick: () => { if (typeof REPORT_ACTIONS.openGenerate === "function") REPORT_ACTIONS.openGenerate(); },
        }, state.generating ? "生成中…" : "生成报告…"),
        h(Button, {
          zcId: "report.export", disabled: !state.hasReport, disabledReason: "还没有生成报告。",
          onClick: () => { if (typeof REPORT_ACTIONS.export === "function") REPORT_ACTIONS.export(); },
        }, "导出 / 提交 Git…"));
    };

    // ---- 40-settings.js ----
    // T29 设置页：设置对话框外壳与「模型」页签（说明书 6.4 / 7.4 S6）。
    // 余额按 state 渲染；宿主模型未授权时只显示授权按钮，不调用 models.balance（T15）。
    // 源文件共享同一 factory 作用域，不写 import/export。

    var SETTINGS_TABS = Object.freeze([
      { key: "models", label: "模型" },
      { key: "runtime", label: "运行环境" },
      { key: "repo", label: "代码仓库与缺陷平台" },
      { key: "safety", label: "安全规则" },
    ]);

    var SETTINGS_ROUTING_ROWS = Object.freeze([
      { key: "case_fast", label: "快速生成用例" },
      { key: "case_deep", label: "深度生成用例" },
      { key: "review_steps", label: "生成执行步骤" },
      { key: "diagnose", label: "诊断与分析" },
    ]);

    var SETTINGS_LIMIT_RESETS = Object.freeze([
      { value: "daily", label: "每日" },
      { value: "monthly", label: "每月" },
      { value: "none", label: "不重置" },
    ]);

    function settingsTabKeyOf(value) {
      const found = SETTINGS_TABS.find(item => item.key === value);
      return found ? found.key : "models";
    }

    function settingsLimitLabel(reset) {
      const found = SETTINGS_LIMIT_RESETS.find(item => item.value === reset);
      return found ? found.label : "不重置";
    }

    /** 上限百分比：只在设置了上限时使用；超过上限按已达上限显示。 */
    function settingsLimitPercent(limit) {
      const tokens = limit && Number(limit.tokens) > 0 ? Number(limit.tokens) : 0;
      const used = limit && Number(limit.used) > 0 ? Number(limit.used) : 0;
      if (tokens <= 0) return 0;
      return Math.min(100, Math.round((used / tokens) * 100));
    }

    /** 设置对话框：左侧页签、右侧内容；初始页签优先用 tab，其次 initialTab。 */
    function SettingsDialog(props) {
      const { open, ctx, tab, initialTab, onClose } = props || {};
      const [active, setActive] = useState(settingsTabKeyOf(tab || initialTab || "models"));
      useEffect(() => {
        if (open) setActive(settingsTabKeyOf(tab || initialTab || "models"));
      }, [open, tab, initialTab]);
      const panels = {
        models: SettingsModelsTab, runtime: SettingsRuntimeTab, repo: SettingsRepoTab, safety: SettingsSafetyTab,
      };
      const Panel = panels[active] || SettingsModelsTab;
      return h(Dialog, { open: Boolean(open), title: "设置", onClose, width: 720, zcId: "settings" },
        h("div", { style: { display: "flex", gap: "var(--zc-sp-4)", minHeight: "420px", alignItems: "stretch" } },
          h("div", {
            role: "tablist", "aria-label": "设置页签", "aria-orientation": "vertical",
            style: { display: "flex", flex: "0 0 auto", flexDirection: "column", gap: "var(--zc-sp-1)", minWidth: "156px" },
          }, SETTINGS_TABS.map(item => h("button", {
            key: item.key, type: "button", role: "tab", "aria-selected": item.key === active,
            "data-zc-id": `set.tab.${item.key}`,
            style: {
              padding: "6px 10px", border: "1px solid var(--zc-border-2)", borderRadius: "var(--zc-radius)",
              background: item.key === active ? "var(--zc-accent-soft)" : "transparent",
              color: item.key === active ? "var(--zc-accent)" : "var(--zc-text)",
              font: "inherit", textAlign: "left", cursor: "pointer",
            },
            onClick: () => setActive(item.key),
          }, item.label))),
          h("div", { style: { display: "flex", flex: "1 1 auto", flexDirection: "column", gap: "var(--zc-sp-3)", minWidth: 0 } },
            h(Panel, { ctx, onClose }))));
    }

    function SettingsModelsTab({ ctx, onClose }) {
      const [data, setData] = useState(null);
      const [routing, setRouting] = useState(null);
      const [concurrency, setConcurrency] = useState("3");
      const [loading, setLoading] = useState(true);
      const [error, setError] = useState(null);
      const [actionError, setActionError] = useState(null);
      const [busy, setBusy] = useState("");
      const [tests, setTests] = useState({});
      const [drafts, setDrafts] = useState({});
      const [consentOpen, setConsentOpen] = useState(false);
      const [editTarget, setEditTarget] = useState(null);
      const [editOpen, setEditOpen] = useState(false);
      const [deleteTarget, setDeleteTarget] = useState(null);
      const [deleteBusy, setDeleteBusy] = useState(false);

      const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
          const next = await api("models.list");
          setData(next);
          setRouting(next && next.routing ? next.routing : null);
          return next;
        } catch (requestError) {
          setError(requestError);
          return null;
        } finally {
          setLoading(false);
        }
      }, []);

      const applyBalance = useCallback((id, balance) => {
        setData(previous => {
          if (!previous) return previous;
          if (id === "host") return previous.host ? { ...previous, host: { ...previous.host, balance } } : previous;
          return { ...previous, custom: (previous.custom || []).map(card => (card.id === id ? { ...card, balance } : card)) };
        });
      }, []);

      /** 只查还没查过的余额；宿主模型只有在已授权（不是 need_consent）时才自动查询。 */
      const autoBalance = useCallback(async list => {
        if (!list) return;
        const jobs = [];
        if (list.host && list.host.enabled && list.host.balance && list.host.balance.state === "not_checked") {
          jobs.push({ id: "host", refresh: true });
        }
        (list.custom || []).forEach(card => {
          if (card.balance && card.balance.state === "not_checked") jobs.push({ id: card.id, refresh: false });
        });
        for (const job of jobs) {
          try {
            applyBalance(job.id, await api("models.balance", job.refresh ? { id: job.id, refresh: true } : { id: job.id }));
          } catch (requestError) {
            // 余额失败不阻断设置页：写回卡片，用户可点「重试」。
            applyBalance(job.id, {
              state: "error", display: "", source: "", checkedAt: "", detail: apiErrorMessage(requestError),
            });
          }
        }
      }, [applyBalance]);

      useEffect(() => {
        let cancelled = false;
        load().then(list => { if (!cancelled) autoBalance(list); });
        api("app.bootstrap").then(result => {
          if (cancelled) return;
          const settings = result && result.settings ? result.settings : {};
          const value = settings.concurrency !== undefined
            ? settings.concurrency
            : (settings.models ? settings.models.concurrency : undefined);
          if (value !== undefined && value !== null) setConcurrency(String(value));
        }).catch(requestError => {
          // 并发数只是输入框初值；取不到时保留默认值，不影响其它设置。
          console.warn("[zhice] 读取模型并发设置失败：", requestError);
        });
        return () => { cancelled = true; };
      }, [load, autoBalance]);

      const runAction = async (key, action) => {
        setBusy(key);
        setActionError(null);
        try {
          const result = await action();
          if (result) setData(result);
          return result;
        } catch (requestError) {
          setActionError(requestError);
          return null;
        } finally {
          setBusy("");
        }
      };

      const toggle = (card, isHost, next) => runAction(`${card.id}:toggle`, () => (isHost
        ? api("models.updateHost", { use: next })
        : api("models.updateCustom", { op: next ? "enable" : "disable", id: card.id })));

      const testModel = async id => {
        setBusy(`test:${id}`);
        setActionError(null);
        try {
          const result = await api("models.test", { id });
          setTests(previous => ({ ...previous, [id]: result }));
        } catch (requestError) {
          setTests(previous => ({ ...previous, [id]: { ok: false, error: apiErrorMessage(requestError) } }));
        } finally {
          setBusy("");
        }
      };

      const draftOf = card => {
        const current = drafts[card.id];
        if (current) return current;
        const limit = card.limit || {};
        return { tokens: limit.tokens > 0 ? String(limit.tokens) : "", reset: limit.reset || "none" };
      };
      const changeDraft = (id, patch) => setDrafts(previous => ({
        ...previous, [id]: { ...(previous[id] || { tokens: "", reset: "none" }), ...patch },
      }));

      const saveLimit = async (card, isHost) => {
        const draft = draftOf(card);
        const limit = { tokens: Math.max(0, Number(draft.tokens) || 0), reset: draft.reset };
        setBusy(`${card.id}:limit`);
        setActionError(null);
        try {
          if (isHost) {
            setData(await api("models.updateHost", { limit }));
          } else {
            // 上限保存要重建整份配置；Base URL 与模型 ID 按当前值从详情里取。
            const detail = await api("models.getCustom", { id: card.id });
            setData(await api("models.updateCustom", {
              op: "save", id: card.id, name: detail.name, baseUrl: detail.baseUrl, model: detail.model, limit,
            }));
          }
          setDrafts(previous => ({ ...previous, [card.id]: undefined }));
          showToast("已保存", { tone: "ok" });
        } catch (requestError) {
          setActionError(requestError);
        } finally {
          setBusy("");
        }
      };

      const refreshBalance = async id => {
        setBusy(`${id}:balance`);
        setActionError(null);
        try {
          applyBalance(id, await api("models.balance", { id, refresh: true }));
        } catch (requestError) {
          applyBalance(id, {
            state: "error", display: "", source: "", checkedAt: "", detail: apiErrorMessage(requestError),
          });
        } finally {
          setBusy("");
        }
      };

      const revokeConsent = async () => {
        setBusy("consent");
        setActionError(null);
        try {
          await api("models.hostBalanceConsent", { grant: false });
          await load();
          showToast("已取消授权", { tone: "ok" });
        } catch (requestError) {
          setActionError(requestError);
        } finally {
          setBusy("");
        }
      };

      const consentDone = async () => {
        setConsentOpen(false);
        showToast("已授权查询余额", { tone: "ok" });
        await autoBalance(await load());
      };

      const removeModel = async () => {
        if (!deleteTarget) return;
        setDeleteBusy(true);
        setActionError(null);
        try {
          setData(await api("models.updateCustom", { op: "delete", id: deleteTarget.id }));
          showToast("已删除模型", { tone: "ok" });
          setDeleteTarget(null);
        } catch (requestError) {
          setActionError(requestError);
        } finally {
          setDeleteBusy(false);
        }
      };

      const updateRouting = (task, field, value) => setRouting(previous => {
        const base = previous || {};
        const entry = base[task] || { primary: "host", fallback: "" };
        return { ...base, [task]: { ...entry, [field]: value } };
      });

      const saveRouting = async () => {
        const next = {};
        SETTINGS_ROUTING_ROWS.forEach(row => {
          const entry = (routing && routing[row.key]) || { primary: "host", fallback: "" };
          next[row.key] = { primary: entry.primary || "", fallback: entry.fallback || "" };
        });
        setBusy("routing");
        setActionError(null);
        try {
          setRouting(await api("models.saveRouting", { routing: next }));
          showToast("已保存", { tone: "ok" });
        } catch (requestError) {
          setActionError(requestError);
        } finally {
          setBusy("");
        }
      };

      const changeConcurrency = async value => {
        setConcurrency(String(value));
        setBusy("concurrency");
        setActionError(null);
        try {
          const settings = await api("settings.update", { concurrency: Number(value) });
          if (settings && settings.concurrency !== undefined) setConcurrency(String(settings.concurrency));
          showToast("已保存", { tone: "ok" });
        } catch (requestError) {
          setActionError(requestError);
        } finally {
          setBusy("");
        }
      };

      const custom = data && Array.isArray(data.custom) ? data.custom : [];
      const modelOptions = [{ value: "host", label: "宿主模型" }]
        .concat(custom.filter(card => card.enabled).map(card => ({ value: card.id, label: card.name || card.id })))
        .concat([{ value: "", label: "无" }]);

      const renderBalance = (card, isHost) => {
        const balance = card.balance || {};
        const state = balance.state || "not_checked";
        const refresh = h(Button, {
          zcId: "set.models.balanceRefresh", disabled: busy === `${card.id}:balance`,
          disabledReason: "正在查询余额。", onClick: () => refreshBalance(card.id),
        }, state === "error" ? "重试" : "刷新");
        let content = null;
        if (state === "ok") {
          content = h(Fragment, null, h("span", null, balance.display || "—"),
            h("span", { className: "zc-muted" }, `${balance.source || "服务商"} · ${formatTime(balance.checkedAt)} 查询`),
            refresh);
        } else if (state === "need_consent") {
          content = h(Fragment, null, h("span", { className: "zc-muted" }, "未授权查询"),
            h(Button, {
              variant: "primary", zcId: "set.models.hostConsent", disabled: !card.enabled,
              disabledReason: "宿主模型未启用，启用后才能查询余额。", onClick: () => setConsentOpen(true),
            }, "允许用宿主密钥查询余额…"));
        } else if (state === "unsupported") {
          content = h("span", { className: "zc-muted" }, "该服务商不支持查询余额");
        } else if (state === "error") {
          content = h(Fragment, null,
            h("span", { className: "zc-field__error" }, `查询失败：${balance.detail || "服务商没有返回原因。"}`), refresh);
        } else {
          content = h(Fragment, null, h("span", { className: "zc-muted" }, "还没查询"), refresh);
        }
        return h("div", { className: "zc-row" }, h("span", { className: "zc-field__label-text" }, "余额"), content,
          isHost && state !== "need_consent" ? h(Button, {
            variant: "text", zcId: "set.models.hostConsent.revoke", disabled: busy === "consent",
            disabledReason: "正在取消授权。", onClick: revokeConsent,
          }, "取消授权") : null);
      };

      const renderLimit = (card, isHost) => {
        const limit = card.limit || {};
        const draft = draftOf(card);
        return h("details", { className: "zc-details" },
          h("summary", { className: "zc-details__summary" },
            limit.tokens > 0
              ? `用量上限：${formatNumber(limit.tokens)} / ${settingsLimitLabel(limit.reset)}（已用 ${settingsLimitPercent(limit)}%）`
              : "高级：用量上限（未设置）"),
          h("div", { className: "zc-col" },
            limit.tokens > 0 ? h(ProgressBar, { done: limit.used, total: limit.tokens, label: "用量上限" }) : null,
            h("div", { className: "zc-toolbar-filters" },
              h(TextInput, {
                value: draft.tokens, type: "number", inputMode: "numeric", zcId: "set.models.limit",
                placeholder: "上限 tokens，0 不设", ariaLabel: `${card.name || "模型"} 用量上限`,
                onChange: event => changeDraft(card.id, { tokens: event.target.value }),
              }),
              h(Select, {
                value: draft.reset, zcId: "set.models.limit.reset", ariaLabel: `${card.name || "模型"} 上限周期`,
                options: SETTINGS_LIMIT_RESETS,
                onChange: event => changeDraft(card.id, { reset: event.target.value }),
              }),
              h(Button, {
                zcId: "set.models.limit.save", disabled: busy === `${card.id}:limit`,
                disabledReason: "正在保存上限。", onClick: () => saveLimit(card, isHost),
              }, "保存上限"))));
      };

      const renderCard = (card, isHost) => {
        const result = tests[card.id];
        return h("div", {
          key: card.id, className: "zc-col", "data-zc-id": `set.models.card.${card.id}`,
          style: {
            padding: "var(--zc-sp-3)", border: "1px solid var(--zc-border-2)",
            borderRadius: "var(--zc-radius)", background: "var(--zc-surface)",
          },
        },
        h("div", { className: "zc-row" },
          h("span", { className: "zc-field__label-text" }, card.name || (isHost ? "宿主模型" : "自配模型")),
          h(Switch, {
            checked: Boolean(card.enabled), zcId: "set.models.enabled",
            ariaLabel: `${card.name || "模型"} 启用`, onChange: next => toggle(card, isHost, next),
          }, "启用"),
          h(Button, {
            zcId: "set.models.test", disabled: busy === `test:${card.id}`,
            disabledReason: "正在测试模型连接。", onClick: () => testModel(card.id),
          }, "测试"),
          !isHost ? h(Button, { zcId: "set.models.edit", onClick: () => { setEditTarget(card); setEditOpen(true); } }, "编辑") : null,
          !isHost ? h(Button, { variant: "danger", zcId: "set.models.delete", onClick: () => setDeleteTarget(card) }, "删除") : null,
          result ? h("span", { className: result.ok ? "zc-muted" : "zc-field__error" }, result.ok
            ? `可用 · ${formatNumber(result.latencyMs)} 毫秒`
            : `测试失败：${result.error || result.reply || "原因未知"}`) : null),
        h("p", { className: "zc-muted", style: { margin: 0 } },
          `今日 ${formatNumber(card.usage && card.usage.today)} · 本月 ${formatNumber(card.usage && card.usage.month)}`
          + ` · 累计 ${formatNumber(card.usage && card.usage.total)} tokens`
          + ` · ${formatNumber(card.usage && card.usage.requests)} 次调用`),
        renderLimit(card, isHost),
        renderBalance(card, isHost));
      };

      return h("section", { className: "zc-col", "data-zc-id": "set.models.page", "aria-label": "模型设置" },
        h("div", { className: "zc-row" },
          h("h3", { style: { margin: 0 } }, "模型"),
          h("span", { className: "zc-spacer" }),
          h(Button, {
            variant: "primary", zcId: "set.models.add",
            onClick: () => { setEditTarget(null); setEditOpen(true); },
          }, "+ 添加自配模型")),
        error ? h(ErrorBox, { error, onRetry: () => load(), zcId: "set.models.error" }) : null,
        actionError ? h(ErrorBox, { error: actionError, zcId: "set.models.actionError" }) : null,
        loading && !data ? h("p", { className: "zc-muted" }, "正在读取模型列表…") : null,
        data ? h("div", { className: "zc-col" },
          data.host ? renderCard(data.host, true) : h(Notice, { tone: "warn", title: "宿主没有可用的默认模型" },
            "请先在宿主里选择一个默认模型，或添加自配模型后使用。"),
          custom.length === 0
            ? h("p", { className: "zc-muted" }, "还没有自配模型。可以添加一个，用于中转或备用。")
            : custom.map(card => renderCard(card, false))) : null,
        data ? h("details", { className: "zc-details", "data-zc-id": "set.models.routing" },
          h("summary", { className: "zc-details__summary" }, "高级：任务分配与并发设置"),
          h("div", { className: "zc-col" },
            SETTINGS_ROUTING_ROWS.map(row => {
              const entry = (routing && routing[row.key]) || { primary: "host", fallback: "" };
              return h("div", { key: row.key, className: "zc-toolbar-filters" },
                h("span", { style: { minWidth: "96px", fontWeight: 600 } }, row.label),
                h(Select, {
                  value: entry.primary || "", zcId: `set.models.routing.${row.key}.primary`,
                  ariaLabel: `${row.label} 首选模型`, options: modelOptions,
                  onChange: event => updateRouting(row.key, "primary", event.target.value),
                }),
                h(Select, {
                  value: entry.fallback || "", zcId: `set.models.routing.${row.key}.fallback`,
                  ariaLabel: `${row.label} 备选模型`, options: modelOptions,
                  onChange: event => updateRouting(row.key, "fallback", event.target.value),
                }));
            }),
            h("div", { className: "zc-row" },
              h(Button, {
                variant: "primary", zcId: "set.models.routing.save", disabled: busy === "routing",
                disabledReason: "正在保存任务分配。", onClick: saveRouting,
              }, "保存"),
              h("span", { className: "zc-muted" }, "达到用量上限的模型会被跳过，下一次生成自动使用备选模型。")),
            h("div", { className: "zc-row" },
              h("span", null, "同时运行的模型请求数"),
              h(Select, {
                value: concurrency, zcId: "set.models.concurrency", ariaLabel: "同时运行的模型请求数",
                options: [1, 2, 3, 4, 5, 6].map(value => ({ value: String(value), label: String(value) })),
                disabled: busy === "concurrency", disabledReason: "正在保存。",
                onChange: event => changeConcurrency(event.target.value),
              })))) : null,
        h(BalanceConsentDialog, { open: consentOpen, ctx, onClose: () => setConsentOpen(false), onDone: consentDone }),
        h(ModelEditDialog, {
          open: editOpen, ctx, model: editTarget,
          onClose: () => { setEditOpen(false); setEditTarget(null); },
          onSaved: cards => setData(cards),
        }),
        h(ConfirmDialog, {
          open: Boolean(deleteTarget), title: "删除自配模型", danger: true, confirmText: "删除", busy: deleteBusy,
          description: deleteTarget
            ? `删除后这个模型的配置与 API Key 都会被清除，已产生的用量记录保留。确定删除「${deleteTarget.name || deleteTarget.id}」吗？`
            : "",
          onCancel: () => setDeleteTarget(null), onConfirm: removeModel, zcId: "set.models.deleteConfirm",
        }));
    }

    // ---- 41-settings-more.js ----
    // T29 设置页：运行环境 / 代码仓库与缺陷平台 / 安全规则三个页签，以及自配模型编辑对话框。
    // 安装运行环境由本页轮询任务并显示实时日志（外壳没有向设置页传任务栏回调）。
    // 源文件共享同一 factory 作用域，不写 import/export。

    var SETTINGS_REPO_PLATFORMS = Object.freeze([
      { value: "github", label: "GitHub" },
      { value: "gitee", label: "Gitee" },
      { value: "gitlab", label: "GitLab" },
      { value: "gitee-enterprise", label: "Gitee 企业版" },
    ]);

    var SETTINGS_WRITE_MODES = Object.freeze([
      { value: "never", label: "从不" },
      { value: "ask", label: "每次询问" },
      { value: "always", label: "总是允许" },
    ]);

    var SETTINGS_GATE_MODES = Object.freeze([
      { value: "warn", label: "仅提示" },
      { value: "strict", label: "严格" },
      { value: "off", label: "关闭" },
    ]);

    /** 运行环境来源：环境变量 / 托管虚拟环境 / 系统 PATH。 */
    function settingsRuntimeSourceLabel(source) {
      if (source === "DUMATE_PYTHON") return "环境变量";
      if (source === "managed") return "托管虚拟环境";
      if (source === "PATH") return "系统 PATH";
      return "未找到";
    }

    function SettingsRuntimeTab({ ctx }) {
      const [status, setStatus] = useState(null);
      const [loading, setLoading] = useState(true);
      const [error, setError] = useState(null);
      const [actionError, setActionError] = useState(null);
      const [taskId, setTaskId] = useState("");
      const settledRef = useRef("");
      const load = useCallback(async refresh => {
        setLoading(true);
        setError(null);
        try {
          setStatus(await api("runtime.status", refresh ? { refresh: true } : {}));
        } catch (requestError) {
          setError(requestError);
        } finally {
          setLoading(false);
        }
      }, []);
      useEffect(() => { load(false); }, [load]);
      useEffect(() => {
        let cancelled = false;
        api("task.list").then(tasks => {
          if (cancelled) return;
          const active = (Array.isArray(tasks) ? tasks : []).find(item => item
            && item.kind === "runtime.install" && (item.status === "queued" || item.status === "running"));
          if (active) setTaskId(active.id);
        }).catch(requestError => console.warn("[zhice] 读取安装任务失败：", requestError));
        return () => { cancelled = true; };
      }, []);
      const { task, error: taskError, refresh: refreshTask } = useTask(taskId, {
        onUpdate: current => {
          if (!current || !isTaskTerminal(current.status) || settledRef.current === current.id) return;
          settledRef.current = current.id;
          if (current.status === "succeeded") {
            showToast("运行环境已可用", { tone: "ok" });
            load(false);
          }
        },
      });
      const installing = Boolean(taskId) && !(task && isTaskTerminal(task.status));
      const startInstall = async () => {
        setActionError(null);
        try {
          const result = await api("runtime.install", { force: false });
          const id = result && result.taskId ? String(result.taskId) : "";
          if (!id) throw new ZcApiError("INTERNAL", "安装没有返回任务编号。", "请重试；如果反复出现，请查看插件日志。");
          settledRef.current = "";
          setTaskId(id);
        } catch (requestError) {
          setActionError(requestError);
        }
      };
      const python = status && status.python ? status.python : {};
      const playwright = status && status.playwright ? status.playwright : {};
      const chromium = status && status.chromium ? status.chromium : {};
      const problems = status && Array.isArray(status.problems) ? status.problems : [];
      const logTail = task && Array.isArray(task.logTail) ? task.logTail : [];
      const progress = task && task.progress ? task.progress : null;
      const infoRow = (label, value, extra) => h("div", { className: "zc-row" },
        h("span", { className: "zc-field__label-text" }, label), value,
        extra ? h("span", { className: "zc-muted" }, extra) : null);
      return h("section", { className: "zc-col", "data-zc-id": "set.runtime", "aria-label": "运行环境" },
        h("div", { className: "zc-row" },
          h("h3", { style: { margin: 0 } }, "运行环境"),
          status ? h("span", { className: status.ready ? "zc-muted" : "zc-field__error" },
            status.ready ? "可用" : "需要安装或修复") : null,
          h("span", { className: "zc-spacer" }),
          h(Button, { zcId: "set.runtime.recheck", disabled: loading,
            disabledReason: "正在检查运行环境。", onClick: () => load(true) }, "重新检查"),
          h(Button, { variant: "primary", zcId: "set.runtime.install", disabled: installing,
            disabledReason: "正在安装运行环境，完成后可以重新检查。", onClick: startInstall },
          installing ? "正在安装…" : "一键安装运行环境")),
        actionError ? h(ErrorBox, { error: actionError }) : null,
        error ? h(ErrorBox, { error, onRetry: () => load(true) }) : null,
        loading && !status ? h("p", { className: "zc-muted" }, "正在检查运行环境…") : null,
        status
          ? h("div", { className: "zc-col" },
            infoRow("Python 路径", h("span", { className: "zc-mono", style: { wordBreak: "break-all" } }, python.path || "未找到")),
            infoRow("Python 版本", h("span", null, python.version || "未知"), `来源：${settingsRuntimeSourceLabel(python.source)}`),
            infoRow("Playwright", h("span", null, playwright.version || "未安装")),
            infoRow("Chromium", h("span", null, chromium.installed ? "已安装" : "未安装")),
            problems.length > 0
              ? h(Notice, { tone: "err", title: "发现以下问题" },
                h("ul", { style: { margin: 0, paddingLeft: "var(--zc-sp-4)" } },
                  problems.map((item, index) => h("li", { key: `${index}-${item.slice(0, 16)}` }, item))))
              : null)
          : null,
        taskId
          ? h("div", { className: "zc-col", "data-zc-id": "set.runtime.progress" },
            h("h4", { style: { margin: 0 } }, "安装进度"),
            progress
              ? h(ProgressBar, { done: progress.done, total: progress.total, label: "安装运行环境" })
              : h("p", { className: "zc-muted" }, "正在启动安装任务…"),
            taskError ? h(ErrorBox, { error: taskError, onRetry: refreshTask }) : null,
            task && task.status === "failed"
              ? h(Notice, { tone: "err", title: "安装没有成功" },
                `${task.error && task.error.message ? task.error.message : "未知原因"}。`
                + "请检查网络与 Python 安装后重试，或点「重新检查」查看问题列表。")
              : null,
            task && task.status === "cancelled"
              ? h(Notice, { tone: "warn", title: "安装已停止" }, "已完成的部分会保留。")
              : null,
            h("div", {
              className: "zc-mono zc-scroll", "aria-live": "polite",
              style: {
                maxHeight: "200px", padding: "var(--zc-sp-2)", border: "1px solid var(--zc-border-2)",
                borderRadius: "var(--zc-radius)", background: "var(--zc-surface)",
              },
            },
            logTail.length > 0
              ? logTail.map((line, index) => h("div", {
                key: `${index}-${line.slice(0, 16)}`,
                style: { whiteSpace: "pre-wrap", wordBreak: "break-all" },
              }, line))
              : h("p", { className: "zc-muted" }, "暂无日志。")))
          : null);
    }

    function SettingsRepoTab({ ctx }) {
      const [form, setForm] = useState({ platform: "", url: "", defaultBranch: "main", token: "" });
      const [repo, setRepo] = useState(null);
      const [loading, setLoading] = useState(true);
      const [error, setError] = useState(null);
      const [actionError, setActionError] = useState(null);
      const [busy, setBusy] = useState("");
      const [testResult, setTestResult] = useState(null);
      const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
          const boot = await api("app.bootstrap");
          const stored = boot && boot.settings && boot.settings.repo ? boot.settings.repo : {};
          setRepo(stored);
          setForm({ platform: stored.platform || "", url: stored.url || "", defaultBranch: stored.defaultBranch || "main", testCasesUrl: stored.testCasesUrl || "", token: "" });
        } catch (requestError) {
          setError(requestError);
        } finally {
          setLoading(false);
        }
      }, []);
      useEffect(() => { load(); }, [load]);
      const save = async () => {
        const params = { platform: form.platform, url: form.url.trim(), defaultBranch: form.defaultBranch.trim(), testCasesUrl: (form.testCasesUrl || "").trim() };
        if (form.token.trim()) params.token = form.token.trim();
        setBusy("save");
        setActionError(null);
        try {
          const stored = await api("repo.save", params);
          setRepo(stored);
          setForm(previous => ({
            ...previous, platform: stored.platform || previous.platform,
            url: stored.url || previous.url, defaultBranch: stored.defaultBranch || previous.defaultBranch, token: "",
          }));
          showToast("已保存", { tone: "ok" });
        } catch (requestError) {
          setActionError(requestError);
        } finally {
          setBusy("");
        }
      };
      const test = async () => {
        setBusy("test");
        setActionError(null);
        setTestResult(null);
        try {
          setTestResult(await api("repo.test"));
        } catch (requestError) {
          setActionError(requestError);
        } finally {
          setBusy("");
        }
      };
      const hasToken = Boolean(repo && repo.hasToken);
      const canSave = Boolean(form.platform && form.url.trim());
      return h("section", { className: "zc-col", "data-zc-id": "set.repo", "aria-label": "代码仓库与缺陷平台" },
        h("h3", { style: { margin: 0 } }, "代码仓库与缺陷平台"),
        h("p", { className: "zc-muted", style: { margin: 0 } }, "推送缺陷时会在这个仓库创建 Issue。"),
        error ? h(ErrorBox, { error, onRetry: load }) : null,
        actionError ? h(ErrorBox, { error: actionError }) : null,
        loading ? h("p", { className: "zc-muted" }, "正在读取仓库配置…") : null,
        !loading
          ? h(Fragment, null,
            h(Field, { label: "平台", required: true },
              h(Select, { value: form.platform, zcId: "set.repo.platform", placeholder: "请选择平台", ariaLabel: "平台",
                options: SETTINGS_REPO_PLATFORMS,
                onChange: event => setForm(previous => ({ ...previous, platform: event.target.value })) })),
            h(Field, { label: "仓库地址", required: true, hint: "填写仓库的网页地址，例如 https://github.com/owner/repo。" },
              h(TextInput, { value: form.url, zcId: "set.repo.url", placeholder: "https://github.com/owner/repo", ariaLabel: "仓库地址",
                onChange: event => setForm(previous => ({ ...previous, url: event.target.value })) })),
            h(Field, { label: "默认分支" },
              h(TextInput, { value: form.defaultBranch, zcId: "set.repo.defaultBranch", ariaLabel: "默认分支",
                onChange: event => setForm(previous => ({ ...previous, defaultBranch: event.target.value })) })),
            h(Field, { label: "测试用例库网址", hint: "保存后推送测试用例时自动填入，例如 https://e.gitee.com/企业名/projects/项目编号/tests/test_cases" },
              h(TextInput, { value: form.testCasesUrl || "", zcId: "set.repo.testCasesUrl", ariaLabel: "测试用例库网址", placeholder: "https://e.gitee.com/my-testing-projects/projects/928806/tests/test_cases", onChange: event => setForm(previous => ({ ...previous, testCasesUrl: event.target.value })) })),
            h(Field, { label: "访问令牌", hint: hasToken ? "已保存令牌。留空表示保持不变。" : "还没有保存访问令牌。" },
              h(TextInput, { type: "password", value: form.token, zcId: "set.repo.token", ariaLabel: "访问令牌",
                placeholder: hasToken ? "已保存，留空不变" : "填写访问令牌",
                onChange: event => setForm(previous => ({ ...previous, token: event.target.value })) })),
            h("div", { className: "zc-row" },
              h(Button, { variant: "primary", zcId: "set.repo.save", disabled: !canSave || busy === "save",
                disabledReason: canSave ? "正在保存。" : "请先选择平台并填写仓库地址。", onClick: save },
              busy === "save" ? "保存中…" : "保存"),
              h(Button, { zcId: "set.repo.test", disabled: busy === "test" || !hasToken,
                disabledReason: busy === "test" ? "正在测试连接。" : "保存访问令牌后才能测试连接。", onClick: test },
              busy === "test" ? "测试中…" : "测试连接")),
            testResult
              ? h(Notice, { tone: testResult.ok ? "ok" : "err", title: testResult.ok ? "连接成功" : "连接失败" },
                testResult.detail || (testResult.ok ? "已连通仓库。" : "没有返回失败原因。"))
              : null)
          : null);
    }

    function SettingsSafetyTab({ ctx }) {
      const [settings, setSettings] = useState(null);
      const [keyword, setKeyword] = useState("");
      const [hostsText, setHostsText] = useState("");
      const [timezone, setTimezone] = useState("");
      const [loading, setLoading] = useState(true);
      const [error, setError] = useState(null);
      const [actionError, setActionError] = useState(null);
      const [busy, setBusy] = useState("");
      const [confirmOpen, setConfirmOpen] = useState(false);
      const [confirmBusy, setConfirmBusy] = useState(false);
      const apply = next => {
        const value = next && typeof next === "object" ? next : {};
        const safety = value.safety && typeof value.safety === "object" ? value.safety : {};
        setSettings(value); setHostsText((Array.isArray(safety.allowedHosts) ? safety.allowedHosts : []).join("\n"));
        setTimezone(typeof value.timezone === "string" ? value.timezone : "");
      };
      const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
          const boot = await api("app.bootstrap");
          apply(boot && boot.settings ? boot.settings : {});
        } catch (requestError) {
          setError(requestError);
        } finally {
          setLoading(false);
        }
      }, []);
      useEffect(() => { load(); }, [load]);
      const save = async (key, patch, message) => {
        setBusy(key);
        setActionError(null);
        try {
          apply(await api("settings.update", patch));
          showToast(message || "已保存", { tone: "ok" });
          return true;
        } catch (requestError) {
          setActionError(requestError);
          return false;
        } finally {
          setBusy("");
        }
      };
      const safety = settings && settings.safety ? settings.safety : {};
      const mode = safety.allowWriteRequests || "ask";
      const keywords = Array.isArray(safety.blockedPathKeywords) ? safety.blockedPathKeywords : [];
      const gateDefault = settings && settings.gateDefault ? settings.gateDefault : "warn";
      const changeMode = value => {
        if (value === "always") { setConfirmOpen(true); return; }
        save("writeRequests", { safety: { allowWriteRequests: value } });
      };
      const confirmAlways = async () => {
        setConfirmBusy(true);
        setActionError(null);
        try {
          const preview = await api("settings.updatePreview");
          const token = preview && preview.confirmToken ? preview.confirmToken : "";
          apply(await api("settings.update", { safety: { allowWriteRequests: "always" }, confirmToken: token }));
          setConfirmOpen(false);
          showToast("已保存", { tone: "ok" });
        } catch (requestError) {
          setActionError(requestError);
          setConfirmOpen(false);
        } finally {
          setConfirmBusy(false);
        }
      };
      const addKeyword = async () => {
        const value = keyword.trim();
        if (!value) return;
        if (keywords.includes(value)) { setKeyword(""); return; }
        if (await save("keywords", { safety: { blockedPathKeywords: keywords.concat([value]) } })) setKeyword("");
      };
      const removeKeyword = value => save("keywords", {
        safety: { blockedPathKeywords: keywords.filter(item => item !== value) },
      });
      const saveHosts = () => {
        const list = hostsText.split(/[,，\n]/).map(item => item.trim()).filter(Boolean);
        save("hosts", { safety: { allowedHosts: Array.from(new Set(list)) } });
      };
      return h("section", { className: "zc-col zc-settings-scroll-pad", "data-zc-id": "set.safety", "aria-label": "安全规则" },
        h("h3", { style: { margin: 0 } }, "安全规则"),
        error ? h(ErrorBox, { error, onRetry: load }) : null,
        actionError ? h(ErrorBox, { error: actionError }) : null,
        loading ? h("p", { className: "zc-muted" }, "正在读取安全规则…") : null,
        !loading
          ? h(Fragment, null,
            h("div", { className: "zc-col" },
              h("span", { className: "zc-field__label-text" }, "写请求策略"),
              h("div", { className: "zc-row" }, SETTINGS_WRITE_MODES.map(item => h(RadioOption, {
                key: item.value, name: "zc-safety-write", value: item.value,
                zcId: `set.safety.writeRequests.${item.value}`, checked: mode === item.value,
                onChange: () => changeMode(item.value),
              }, item.label))),
              h("p", { className: "zc-field__hint" },
                "「每次询问」会在发送写入请求前弹确认框；「总是允许」会直接发送，请只在你信任被测系统时使用。")),
            h("div", { className: "zc-col" },
              h("span", { className: "zc-field__label-text" }, "额外拦截的路径关键词"),
              h("p", { className: "zc-field__hint" }, "命中这些关键词的接口会被直接跳过。"),
              h("div", { className: "zc-inline-input-row" },
                h(TextInput, { value: keyword, zcId: "set.safety.keywords", placeholder: "输入关键词后按回车添加",
                  ariaLabel: "额外拦截的路径关键词", onChange: event => setKeyword(event.target.value),
                  onKeyDown: event => { if (event.key !== "Enter") return; event.preventDefault(); addKeyword(); } }),
                h(Button, { zcId: "set.safety.keywords.add", disabled: !keyword.trim(),
                  disabledReason: "请先输入关键词。", onClick: addKeyword }, "添加")),
              keywords.length > 0 ? h("div", { className: "zc-row" }, keywords.map(item => h("span", {
                key: item, className: "zc-chip", "data-zc-id": "set.safety.keywords.tag",
              }, item, h(Button, { variant: "text", zcId: "set.safety.keywords.remove",
                ariaLabel: `删除关键词 ${item}`, onClick: () => removeKeyword(item) }, "×"))))
                : h("p", { className: "zc-muted" }, "还没有添加关键词。")),
            h("div", { className: "zc-col" },
              h("span", { className: "zc-field__label-text" }, "允许请求的主机"),
              h("p", { className: "zc-field__hint" },
                "默认只允许项目里配置的前端与后端地址所在的主机。每行一个，也可以用逗号分隔。"),
              h("textarea", {
                className: "zc-input zc-mono", rows: 3, value: hostsText, "data-zc-id": "set.safety.hosts",
                "aria-label": "允许请求的主机", onChange: event => setHostsText(event.target.value),
              }),
              h("div", { className: "zc-row" },
                h(Button, { zcId: "set.safety.hosts.save", onClick: saveHosts }, "保存主机"))),
            h("div", { className: "zc-row" },
              h("span", { className: "zc-field__label-text", style: { minWidth: "120px" } }, "新项目默认门禁"),
              h(Select, { value: gateDefault, zcId: "set.safety.gateDefault", options: SETTINGS_GATE_MODES,
                ariaLabel: "新项目默认门禁",
                onChange: event => save("gateDefault", { gateDefault: event.target.value }) })),
            h("div", { className: "zc-inline-input-row" },
              h("span", { className: "zc-field__label-text", style: { minWidth: "100px" } }, "时区"),
              h(TextInput, { value: timezone, zcId: "set.safety.timezone", placeholder: "跟随系统，例如 Asia/Shanghai",
                ariaLabel: "时区", onChange: event => setTimezone(event.target.value) }),
              h(Button, { zcId: "set.safety.timezone.save", disabled: busy === "timezone",
                disabledReason: "正在保存时区。", onClick: () => save("timezone", { timezone: timezone.trim() }) },
              "保存时区")))
          : null,
        h(ConfirmDialog, {
          open: confirmOpen, title: "总是允许写请求", danger: true, confirmText: "确认", busy: confirmBusy,
          zcId: "set.safety.confirm",
          description: "总是允许会不经过确认就发送写入请求，可能修改被测系统的数据。确定吗？",
          onCancel: () => setConfirmOpen(false), onConfirm: confirmAlways,
        }));
    }

    /** 添加 / 编辑自配模型：Base URL 与模型 ID 不在卡片里返回，编辑时单独读取。 */
    function ModelEditDialog(props) {
      const { open, model, onClose, onSaved } = props || {};
      const isEdit = Boolean(model && model.id);
      const [detail, setDetail] = useState(null);
      const [loading, setLoading] = useState(false);
      const [error, setError] = useState(null);
      const [saving, setSaving] = useState(false);
      const [form, setForm] = useState({ name: "", baseUrl: "", model: "", apiKey: "", tokens: "", reset: "none" });
      const fill = data => setForm({
        name: data && data.name ? data.name : "",
        baseUrl: data && data.baseUrl ? data.baseUrl : "",
        model: data && data.model ? data.model : "",
        apiKey: "",
        tokens: data && data.limit && data.limit.tokens > 0 ? String(data.limit.tokens) : "",
        reset: data && data.limit && data.limit.reset ? data.limit.reset : "none",
      });
      useEffect(() => {
        if (!open) return undefined;
        setError(null); setDetail(null); setLoading(false);
        if (!isEdit) { fill(null); return undefined; }
        let cancelled = false;
        setLoading(true);
        api("models.getCustom", { id: model.id })
          .then(data => {
            if (cancelled) return;
            setDetail(data);
            fill(data);
          })
          .catch(requestError => {
            if (!cancelled) setError(requestError);
          })
          .then(() => {
            if (!cancelled) setLoading(false);
          });
        return () => { cancelled = true; };
      }, [open, isEdit, model && model.id]);
      const save = async () => {
        const name = form.name.trim();
        const baseUrl = form.baseUrl.trim();
        const modelId = form.model.trim();
        if (!name || !baseUrl || !modelId) {
          setError(new ZcApiError("BAD_INPUT", "名称、Base URL 与模型 ID 都要填写。", "补全后再保存。"));
          return;
        }
        const params = {
          op: "save", name, baseUrl, model: modelId,
          limit: { tokens: Math.max(0, Number(form.tokens) || 0), reset: form.reset },
        };
        if (isEdit) params.id = model.id;
        if (form.apiKey.trim()) params.apiKey = form.apiKey.trim();
        setSaving(true);
        setError(null);
        try {
          const result = await api("models.updateCustom", params);
          showToast("已保存", { tone: "ok" });
          if (typeof onSaved === "function") onSaved(result);
          onClose();
        } catch (requestError) {
          setError(requestError);
        } finally {
          setSaving(false);
        }
      };
      const masked = detail && detail.apiKeyMasked ? detail.apiKeyMasked : "";
      const footer = h(Fragment, null,
        h(Button, { zcId: "set.models.edit.cancel", onClick: onClose, disabled: saving, disabledReason: "正在保存。" }, "取消"),
        h(Button, {
          variant: "primary", zcId: "set.models.edit.save", onClick: save,
          disabled: saving || loading, disabledReason: saving ? "正在保存。" : "正在读取模型配置。",
        }, saving ? "保存中…" : "保存"));
      return h(Dialog, {
        open: Boolean(open), title: isEdit ? "编辑自配模型" : "添加自配模型",
        onClose, width: 560, footer, zcId: "set.models.edit",
      },
      loading ? h("p", { className: "zc-muted" }, "正在读取模型配置…") : null,
      error ? h(ErrorBox, { error }) : null,
      h(Field, { label: "名称", required: true },
        h(TextInput, {
          ariaLabel: "名称", value: form.name, maxLength: 40, zcId: "set.models.edit.name",
          onChange: event => setForm(previous => ({ ...previous, name: event.target.value })),
        })),
      h(Field, { label: "Base URL", required: true, hint: "以 http:// 或 https:// 开头的服务地址。" },
        h(TextInput, {
          ariaLabel: "Base URL", value: form.baseUrl, zcId: "set.models.edit.baseUrl", placeholder: "https://api.example.com/v1",
          onChange: event => setForm(previous => ({ ...previous, baseUrl: event.target.value })),
        })),
      h(Field, { label: "模型 ID", required: true, hint: "由服务商提供，例如 deepseek-chat。" },
        h(TextInput, {
          ariaLabel: "模型 ID", value: form.model, zcId: "set.models.edit.model",
          onChange: event => setForm(previous => ({ ...previous, model: event.target.value })),
        })),
      h(Field, { label: "API Key", hint: masked ? `当前：${masked}` : "只保存在本机加密凭据里，不会返回明文。" },
        h(TextInput, {
          ariaLabel: "API Key", type: "password", value: form.apiKey, zcId: "set.models.edit.apiKey",
          placeholder: masked ? "已保存，留空不变" : "填写服务商提供的 API Key",
          onChange: event => setForm(previous => ({ ...previous, apiKey: event.target.value })),
        })),
      h("div", { className: "zc-row" },
        h(Field, { label: "用量上限（tokens）", hint: "0 表示不设上限。" },
          h(TextInput, {
            ariaLabel: "用量上限（tokens）", value: form.tokens, type: "number", inputMode: "numeric", zcId: "set.models.edit.limit",
            onChange: event => setForm(previous => ({ ...previous, tokens: event.target.value })),
          })),
        h(Field, { label: "上限周期" },
          h(Select, {
            ariaLabel: "上限周期", value: form.reset, zcId: "set.models.edit.limit.reset", options: SETTINGS_LIMIT_RESETS,
            onChange: event => setForm(previous => ({ ...previous, reset: event.target.value })),
          }))));
    }

    // ---- 45-legacy-banner.js ----
    // T32 旧版数据迁移提示条：导入项目、用例、自配模型、用量累计值与仓库配置。
    // 提示条只使用 app.bootstrap 返回的 legacy 计数，不读取旧文件内容。
    function LegacyBanner(props) {
      const { legacy, onImported, onDismiss } = props || {};
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState(null);
      if (!legacy || legacy.found !== true) return null;
      const countOf = value => (Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0);
      const projects = countOf(legacy.projects);
      const models = countOf(legacy.models);
      const runImport = async () => {
        setBusy(true);
        setError(null);
        try {
          const result = await api("migrate.import");
          const imported = result && result.imported && typeof result.imported === "object" ? result.imported : {};
          const skipped = result && Array.isArray(result.skipped) ? result.skipped : [];
          showToast(`已导入 ${formatNumber(imported.projects || 0)} 个项目、${formatNumber(imported.models || 0)} 个模型`, { tone: "ok" });
          if (skipped.length > 0) {
            showToast(`另有 ${formatNumber(skipped.length)} 项旧数据没有导入，详情见旧目录里的 MIGRATED_TO_V2.txt。`, { tone: "warn" });
          }
          if (typeof onImported === "function") await onImported();
        } catch (requestError) {
          setError(requestError);
        } finally {
          setBusy(false);
        }
      };
      const runDismiss = async () => {
        try {
          await api("migrate.dismiss");
          if (typeof onDismiss === "function") await onDismiss();
        } catch (requestError) {
          showToast(apiErrorMessage(requestError), { tone: "err" });
        }
      };
      return h("div", { className: "zc-legacy-banner" }, h(Notice, {
        tone: "warn",
        zcId: "legacy.banner",
        title: `发现旧版数据（${formatNumber(projects)} 个项目、${formatNumber(models)} 个模型），是否导入？`,
        action: h("div", { className: "zc-row" },
          h(Button, {
            variant: "primary", zcId: "legacy.import", onClick: runImport,
            disabled: busy, disabledReason: "正在导入旧数据，请稍等。",
          }, busy ? "导入中…" : "导入"),
          h(Button, {
            zcId: "legacy.dismiss", onClick: runDismiss,
            disabled: busy, disabledReason: "正在导入旧数据，请稍等。",
          }, "不再提示")),
      },
      h("p", { className: "zc-muted", "data-zc-id": "legacy.description" },
        "只导入项目、用例、自配模型、用量累计值和仓库配置；旧的评审记录与接口测试记录格式不兼容，不会导入。旧文件会保留。"),
      error ? h(ErrorBox, { error, zcId: "legacy.error" }) : null));
    }

    // ---- 50-dialogs.js ----
    // T28 对话框（D1～D8）：新建项目、删除项目、目录选择、写请求确认、推送缺陷、
    // 导出与 Git 提交、宿主余额授权、改判。焦点、Esc 与遮罩由 Dialog 统一处理。
    // 源文件共享同一 factory 作用域，不写 import/export。

    /** 打开时加载预览的通用钩子：open 变化或 reload 时重新请求；错误留在对话框内。 */
    function useDialogPreview(open, loader, key) {
      const [state, setState] = useState({ data: null, error: null, loading: false, token: 0 });
      const loaderRef = useRef(loader);
      loaderRef.current = loader;
      useEffect(() => {
        if (!open) {
          setState({ data: null, error: null, loading: false, token: 0 });
          return undefined;
        }
        let cancelled = false;
        setState(previous => ({ data: null, error: null, loading: true, token: previous.token }));
        Promise.resolve().then(() => loaderRef.current())
          .then(data => {
            if (!cancelled) setState(previous => ({ data, error: null, loading: false, token: previous.token }));
          })
          .catch(error => {
            if (!cancelled) setState(previous => ({ data: null, error, loading: false, token: previous.token }));
          });
        return () => { cancelled = true; };
      }, [open, key, state.token]);
      const reload = useCallback(() => setState(previous => ({ ...previous, token: previous.token + 1 })), []);
      return { data: state.data, error: state.error, loading: state.loading, reload };
    }

    /** 对话框底部按钮：取消 + 主按钮；准备中时两个都禁用，主按钮显示进度文字。 */
    function dialogFooter(id, onCancel, options = {}) {
      const busy = options.busy === true;
      return h(Fragment, null,
        h(Button, { zcId: `${id}.cancel`, onClick: onCancel, disabled: busy, disabledReason: "正在处理，请稍候。" }, "取消"),
        h(Button, {
          variant: options.danger ? "danger" : "primary", zcId: `${id}.confirm`, onClick: options.onClick,
          disabled: busy || options.disabled === true,
          disabledReason: busy ? "正在处理，请稍候。" : (options.disabledReason || "当前不可用。"),
        }, busy ? (options.busyText || "处理中…") : (options.label || "确认")));
    }

    function logDateStamp() {
      const now = new Date();
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    }

    /** D1 新建项目：复用 S1 的项目表单；成功后由父级切到「用例」步骤。 */
    function NewProjectDialog({ open, ctx, onClose, onCreated }) {
      const formRef = useRef({ submit: null });
      const [saving, setSaving] = useState(false);
      useEffect(() => { if (open) setSaving(false); }, [open]);
      const submit = async form => {
        setSaving(true);
        try {
          const project = await api("project.create", form);
          showToast("已创建项目", { tone: "ok" });
          if (typeof onCreated === "function") onCreated(project);
          onClose();
          return { ok: true };
        } catch (requestError) {
          const text = apiErrorMessage(requestError);
          const field = text.includes("项目名称") ? "name" : (text.includes("源码") ? "sourcePath" : "");
          return { ok: false, error: text, field };
        } finally {
          setSaving(false);
        }
      };
      const footer = dialogFooter("newProject", onClose, {
        label: "创建", busy: saving, busyText: "创建中…",
        onClick: () => { if (formRef.current.submit) formRef.current.submit(); },
      });
      return h(Dialog, { open: Boolean(open), title: "新建项目", onClose, width: 620, footer, zcId: "newProject" },
        h(ProjectForm, { initial: null, mode: "create", onSubmit: submit, formRef: formRef.current, ctx }));
    }

    /** D2 删除项目：显示数据量与确认令牌；输入项目名后才能点删除。 */
    function DeleteProjectDialog({ open, projectId, name, preview, onClose, onDeleted }) {
      const targetId = projectId || (preview && preview.projectId) || "";
      const load = useDialogPreview(open && !preview, () => api("project.deletePreview", { projectId: targetId }), targetId);
      const data = preview || load.data;
      const [input, setInput] = useState("");
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState(null);
      useEffect(() => { if (open) { setInput(""); setBusy(false); setError(null); } }, [open]);
      const expected = (data && data.name) || name || "";
      const matched = Boolean(expected) && input.trim() === expected;
      const remove = async () => {
        if (!data) return;
        setBusy(true); setError(null);
        try {
          await api("project.delete", { projectId: targetId, confirmToken: data.confirmToken });
          if (typeof onDeleted === "function") onDeleted();
        } catch (requestError) {
          setError(requestError);
        } finally {
          setBusy(false);
        }
      };
      const counts = (data && data.counts) || {};
      const footer = dialogFooter("project.delete", onClose, {
        label: "删除", danger: true, busy, onClick: remove,
        disabled: !matched, disabledReason: "请先输入项目名称确认。",
      });
      return h(Dialog, { open: Boolean(open), title: "删除项目", onClose, width: 540, footer, zcId: "project.delete" },
        load.error ? h(ErrorBox, { error: load.error, onRetry: load.reload }) : null,
        data
          ? h("div", { className: "zc-col" },
            h("p", null, `将删除项目「${expected}」的全部数据：用例 ${formatNumber(counts.cases)} 条、`
              + `评审记录 ${formatNumber(counts.reviewRuns)} 次、报告 ${formatNumber(counts.reports)} 份、`
              + `截图和录屏共 ${formatBytes(data.sizeBytes)}。源码目录不会被删除。此操作不能撤销。`),
            h(Field, { label: `请输入项目名称确认（${expected}）` },
              h(TextInput, {
                ariaLabel: "项目名称确认", value: input, zcId: "project.delete.confirmName",
                onChange: event => setInput(event.target.value),
              })))
          : (load.error ? null : h("p", { className: "zc-muted" }, "正在读取删除预览…")),
        error ? h(ErrorBox, { error }) : null);
    }

    /** D7 目录选择器：盘符、当前路径、子文件夹与上一级。 */
    function DirectoryPickerDialog({ open, initialPath, onClose, onPick }) {
      const [path, setPath] = useState(initialPath || "");
      const [listing, setListing] = useState(null);
      const [error, setError] = useState(null);
      const [loading, setLoading] = useState(false);
      const browse = useCallback(async target => {
        setLoading(true); setError(null);
        try {
          const data = await api("fs.browse", target ? { path: target } : {});
          setListing(data);
          setPath(data.current);
        } catch (requestError) {
          setError(requestError);
        } finally {
          setLoading(false);
        }
      }, []);
      useEffect(() => { if (open) { setListing(null); browse(initialPath || ""); } }, [open, initialPath, browse]);
      const go = () => browse(path.trim());
      const footer = dialogFooter("dirPicker", onClose, {
        label: "选择此目录", disabled: !listing,
        onClick: () => { if (listing) onPick(listing.current); },
      });
      return h(Dialog, { open: Boolean(open), title: "选择源码目录", onClose, width: 580, footer, zcId: "dirPicker" },
        h("div", { className: "zc-row" },
          h(TextInput, {
            value: path, zcId: "dirPicker.path", ariaLabel: "当前路径",
            onChange: event => setPath(event.target.value),
            onKeyDown: event => { if (event.key === "Enter") { event.preventDefault(); go(); } },
          }),
          h(Button, { zcId: "dirPicker.go", onClick: go, disabled: loading, disabledReason: "正在读取目录。" }, "转到")),
        h("div", { className: "zc-row" },
          (listing ? listing.roots : []).map(root => h(Button, {
            key: root, zcId: `dirPicker.root.${root}`, onClick: () => browse(root),
          }, root)),
          h(Button, {
            zcId: "dirPicker.parent", disabled: !listing || !listing.parent,
            disabledReason: "已经是顶层目录。",
            onClick: () => { if (listing && listing.parent) browse(listing.parent); },
          }, "上一级")),
        error ? h(ErrorBox, { error, onRetry: () => browse(path) }) : null,
        loading ? h("p", { className: "zc-muted" }, "正在读取目录…") : null,
        listing
          ? h("div", { className: "zc-col zc-scroll", style: { maxHeight: "260px" } },
            listing.dirs.length === 0 ? h("p", { className: "zc-muted" }, "这个目录下没有子文件夹。") : null,
            listing.dirs.map(dir => h(Button, {
              key: dir.path, variant: "text", zcId: "dirPicker.open", onClick: () => browse(dir.path),
            }, dir.name)))
          : null,
        h("p", { className: "zc-field__hint" }, "只能选择本机上已存在的文件夹。"));
    }

    /** D3 写请求确认：危险请求必须逐个勾选，未勾选时不能开始。 */
    function WriteConfirmDialog({ open, preview, onClose, onConfirm }) {
      const writes = preview && Array.isArray(preview.write) ? preview.write : [];
      const blocked = preview && Array.isArray(preview.blocked) ? preview.blocked : [];
      const [includeWrite, setIncludeWrite] = useState(true);
      const [acked, setAcked] = useState({});
      useEffect(() => { if (open) setAcked({}); }, [open]);
      const keyOf = item => `${item.method} ${item.path}`;
      const unacked = writes.filter(item => item.dangerous && !acked[keyOf(item)]).length;
      const footer = dialogFooter("writeConfirm", onClose, {
        label: "开始测试", onClick: () => onConfirm(includeWrite),
        disabled: includeWrite && unacked > 0, disabledReason: "请先勾选所有高风险写入请求。",
      });
      return h(Dialog, { open: Boolean(open), title: "确认写入请求", onClose, width: 580, footer, zcId: "writeConfirm" },
        h("p", null, `这次接口测试将发送 ${formatNumber(writes.length)} 个写入请求，可能修改被测系统的数据。请确认目标是测试环境。`),
        h("p", { className: "zc-muted" },
          `只读请求 ${formatNumber(preview ? preview.read : 0)} 个；被安全规则拦截 ${formatNumber(blocked.length)} 个。`),
        h("div", { className: "zc-col" }, writes.map(item => h("div", { key: keyOf(item), className: "zc-row" },
          item.dangerous
            ? h(Checkbox, {
              checked: Boolean(acked[keyOf(item)]), zcId: `writeConfirm.ack.${keyOf(item)}`,
              ariaLabel: `确认发送 ${keyOf(item)}`,
              onChange: event => setAcked(previous => ({ ...previous, [keyOf(item)]: event.target.checked })),
            })
            : null,
          h("span", { className: "zc-mono" }, keyOf(item)),
          item.dangerous ? h("span", { style: { color: "var(--zc-warn)" } }, "高风险，默认不勾选") : null))),
        blocked.length > 0
          ? h(Notice, { tone: "warn", title: "已被拦截的请求" },
            blocked.map(item => `${item.method} ${item.path}：${item.reason}`).join("；"))
          : null,
        h("div", { className: "zc-row" },
          h(RadioOption, {
            name: "zc-write", value: "read", zcId: "writeConfirm.readOnly",
            checked: !includeWrite, onChange: () => setIncludeWrite(false),
          }, "只运行只读接口"),
          h(RadioOption, {
            name: "zc-write", value: "write", zcId: "writeConfirm.includeWrite",
            checked: includeWrite, onChange: () => setIncludeWrite(true),
          }, "包括这些写入请求")));
    }

    /** D4 推送缺陷：预览可改标题与正文；确认令牌在预览时签发。 */
    function DefectDialog({ open, projectId, runId, caseId, onClose, onPushed }) {
      const load = useDialogPreview(open, () => api("defect.preview", { projectId, runId, caseId }), `${projectId}:${runId}:${caseId}`);
      const [title, setTitle] = useState("");
      const [body, setBody] = useState("");
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState(null);
      useEffect(() => {
        if (!load.data) return;
        setTitle(load.data.title || "");
        setBody(load.data.body || "");
        setError(null);
      }, [load.data]);
      const push = async () => {
        if (!load.data) return;
        setBusy(true); setError(null);
        try {
          const result = await api("defect.push", {
            projectId, runId, caseId, title: title.trim(), body, confirmToken: load.data.confirmToken,
          });
          const url = result && result.url ? result.url : "";
          showToast(`已创建缺陷：${url || "平台没有返回链接，请到仓库 Issue 列表查看。"}`, { tone: "ok" });
          if (typeof onPushed === "function") onPushed(url);
        } catch (requestError) {
          setError(requestError);
        } finally {
          setBusy(false);
        }
      };
      const footer = dialogFooter("defect", onClose, {
        label: "创建缺陷", busy, onClick: push,
        disabled: !load.data || !title.trim() || !body.trim(), disabledReason: "标题与正文不能为空。",
      });
      return h(Dialog, { open: Boolean(open), title: "推送缺陷", onClose, width: 700, footer, zcId: "defect" },
        load.loading ? h("p", { className: "zc-muted" }, "正在生成缺陷预览…") : null,
        load.error ? h(ErrorBox, { error: load.error, onRetry: load.reload }) : null,
        load.data
          ? h(Fragment, null,
            h(Field, { label: "目标仓库" },
              h(TextInput, { value: load.data.repo || "未配置", readOnly: true, zcId: "defect.repo", ariaLabel: "目标仓库" })),
            h(Field, { label: "标题" },
              h(TextInput, { value: title, zcId: "defect.title", ariaLabel: "标题", onChange: event => setTitle(event.target.value) })),
            h(Field, { label: "正文（Markdown，已脱敏）" },
              h("textarea", {
                className: "zc-input zc-mono", rows: 12, value: body, "data-zc-id": "defect.body",
                "aria-label": "正文（Markdown，已脱敏）",
                onChange: event => setBody(event.target.value),
              })),
            h("p", { className: "zc-field__hint" },
              "确认令牌在生成预览时签发；改动标题或正文后推送时可能提示确认已过期，遇到时请重新打开对话框。"))
          : null,
        error ? h(ErrorBox, { error }) : null);
    }

    /** D5 导出 / 提交 Git：先预览再确认；提交只在本机仓库进行。 */
    function GitExportDialog({ open, projectId, onClose, onDone }) {
      const [kinds, setKinds] = useState({ cases: true, report: false });
      const [subdir, setSubdir] = useState("tests/zhice");
      const [syncWeb, setSyncWeb] = useState(true);
      const [targetUrl, setTargetUrl] = useState("");
      const [preview, setPreview] = useState(null);
      const [previewing, setPreviewing] = useState(false);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState(null);
      useEffect(() => {
        if (!open) return;
        setKinds({ cases: true, report: false }); setSubdir("tests/zhice"); setSyncWeb(true);
        setPreview(null); setError(null);
        api("app.bootstrap").then(boot => {
          const saved = boot && boot.settings && boot.settings.repo && boot.settings.repo.testCasesUrl ? boot.settings.repo.testCasesUrl : "";
          if (saved) setTargetUrl(saved);
        }).catch(err => console.warn("[zhice] 读取测试用例库地址失败：", err));
      }, [open]);
      const selectedKinds = () => Object.keys(kinds).filter(key => kinds[key]);
      const params = () => ({
        projectId, kinds: selectedKinds(), subdir: subdir.trim(), commit: false, branch: "",
        targetUrl: syncWeb ? targetUrl.trim() : "",
      });
      const resetPreview = () => { setPreview(null); setError(null); };
      const runPreview = async () => {
        setPreviewing(true); setError(null);
        try { setPreview(await api("gitExport.preview", params())); }
        catch (requestError) { setError(requestError); }
        finally { setPreviewing(false); }
      };
      const run = async () => {
        setBusy(true); setError(null);
        try {
          const p = params();
          const pv = preview || await api("gitExport.preview", p);
          const result = await api("gitExport.run", { ...p, confirmToken: pv.confirmToken });
          const written = result && Array.isArray(result.written) ? result.written.length : 0;
          let message = `已写入 ${formatNumber(written)} 个文件`;
          if (result && result.synced) {
            message += `，已同步 ${formatNumber(result.synced.count || 0)} 条用例到目标测试页`;
          }
          showToast(message, { tone: "ok" });
          if (typeof onDone === "function") onDone(result);
        } catch (requestError) {
          setError(requestError);
        } finally {
          setBusy(false);
        }
      };
      const footer = dialogFooter("gitExport", onClose, {
        label: syncWeb ? "直接推送" : "直接导出", busy, onClick: run,
        disabled: selectedKinds().length === 0 || (syncWeb && !targetUrl.trim()),
        disabledReason: selectedKinds().length === 0 ? "请至少选择一种导出内容。" : "请填写目标测试页网址（或在设置→代码平台中保存）。",
      });
      return h(Dialog, { open: Boolean(open), title: "导出 / 推送测试用例", onClose, width: 660, footer, zcId: "gitExport" },
        h("div", { className: "zc-row" },
          h(Checkbox, {
            ariaLabel: "用例 CSV", checked: kinds.cases, zcId: "gitExport.kind.cases",
            onChange: event => { setKinds(previous => ({ ...previous, cases: event.target.checked })); resetPreview(); },
          }, "用例 CSV"),
          h(Checkbox, {
            ariaLabel: "报告 HTML", checked: kinds.report, zcId: "gitExport.kind.report",
            onChange: event => { setKinds(previous => ({ ...previous, report: event.target.checked })); resetPreview(); },
          }, "报告 HTML")),
        h(Field, { label: "源码目录下的子目录" },
          h(TextInput, {
            ariaLabel: "源码目录下的子目录", value: subdir, zcId: "gitExport.subdir",
            onChange: event => { setSubdir(event.target.value); resetPreview(); },
          })),
        h(Switch, {
          ariaLabel: "推送到 Gitee 测试用例库", checked: syncWeb, zcId: "gitExport.commit",
          onChange: next => { setSyncWeb(next); resetPreview(); },
        }, "推送到 Gitee 测试用例库"),
        syncWeb
          ? h(Field, { label: "目标测试页网址", hint: "例如 https://e.gitee.com/企业名/projects/项目编号/tests/test_cases" },
            h(TextInput, {
              ariaLabel: "目标测试页网址", value: targetUrl, zcId: "gitExport.targetUrl",
              placeholder: "https://e.gitee.com/my-testing-projects/projects/928806/tests/test_cases",
              onChange: event => { setTargetUrl(event.target.value); resetPreview(); },
            }))
          : null,
        h("div", { className: "zc-row" },
          h(Button, {
            zcId: "gitExport.preview", onClick: runPreview,
            disabled: previewing || selectedKinds().length === 0,
            disabledReason: "请至少选择一种导出内容。",
          }, previewing ? "预览中…" : "预览"),
          h("span", { className: "zc-muted" }, syncWeb ? "填写测试页网址后将直接同步用例到对应测试库。" : "仅导出到本地目录。")),
        error ? h(ErrorBox, { error }) : null,
        preview
          ? h("div", { className: "zc-col" },
            h("p", null, `将在 ${preview.targetDir} 写入 ${formatNumber(preview.files.length)} 个文件：`),
            h("ul", { className: "zc-col" }, preview.files.map(file => h("li", { key: file.name },
              `${file.name} · ${file.description}`))),
            preview.targetUrl ? h("p", { className: "zc-muted" }, `同步目标：${preview.targetUrl}`) : null,
            (preview.warnings || []).map(item => h("p", { key: item, style: { color: "var(--zc-warn)" } }, item)))
          : null);
    }

    /** D6 宿主余额授权：展示服务商与地址，允许后才查询余额。 */
    function BalanceConsentDialog({ open, ctx, onClose, onDone }) {
      const load = useDialogPreview(open, () => api("models.hostBalanceConsentPreview"), "hostBalance");
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState(null);
      const allow = async () => {
        if (!load.data) return;
        setBusy(true); setError(null);
        try {
          const result = await api("models.hostBalanceConsent", { grant: true, confirmToken: load.data.confirmToken });
          if (typeof onDone === "function") onDone(result);
        } catch (requestError) {
          setError(requestError);
        } finally {
          setBusy(false);
        }
      };
      const footer = dialogFooter("balance.consent", onClose, {
        label: "允许", busy, onClick: allow, disabled: !load.data, disabledReason: "正在读取宿主模型信息。",
      });
      const provider = load.data && load.data.provider ? load.data.provider : "当前服务商";
      const endpoint = load.data && load.data.endpoint ? load.data.endpoint : "余额查询地址";
      return h(Dialog, { open: Boolean(open), title: "宿主余额授权", onClose, width: 580, footer, zcId: "balance.consent" },
        load.loading ? h("p", { className: "zc-muted" }, "正在读取宿主模型信息…") : null,
        load.error ? h(ErrorBox, { error: load.error, onRetry: load.reload }) : null,
        load.data
          ? h("p", null, `查询余额需要把宿主里「${provider}」的 API Key 发送到 ${endpoint}。`
            + "智测工坊不会保存这个 Key，也不会用于其他用途。可以随时取消授权。")
          : null,
        error ? h(ErrorBox, { error }) : null);
    }

    /** D8 改判：新结论与理由都必填。 */
    function ManualVerdictDialog({ open, projectId, runId, caseId, onClose, onSaved }) {
      const [status, setStatus] = useState("");
      const [reason, setReason] = useState("");
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState(null);
      useEffect(() => {
        if (!open) return;
        setStatus(""); setReason(""); setError(null); setBusy(false);
      }, [open]);
      const save = async () => {
        if (!status) {
          setError(new ZcApiError("BAD_INPUT", "请选择新结论。", "选择通过、有条件通过或失败。"));
          return;
        }
        setBusy(true); setError(null);
        try {
          const result = await api("review.setManualVerdict", {
            projectId, runId, caseId, status, reason: reason.trim(),
          });
          if (typeof onSaved === "function") onSaved(result);
        } catch (requestError) {
          setError(requestError);
        } finally {
          setBusy(false);
        }
      };
      const footer = dialogFooter("verdict", onClose, {
        label: "保存", busy, onClick: save,
        disabled: !status || !reason.trim(), disabledReason: "请选择新结论并填写理由。",
      });
      return h(Dialog, { open: Boolean(open), title: "改判", onClose, width: 540, footer, zcId: "verdict" },
        h("div", { className: "zc-row" },
          h(RadioOption, {
            name: "zc-verdict", value: "passed", zcId: "verdict.passed",
            checked: status === "passed", onChange: () => setStatus("passed"),
          }, "通过"),
          h(RadioOption, {
            name: "zc-verdict", value: "conditional", zcId: "verdict.conditional",
            checked: status === "conditional", onChange: () => setStatus("conditional"),
          }, "有条件通过"),
          h(RadioOption, {
            name: "zc-verdict", value: "failed", zcId: "verdict.failed",
            checked: status === "failed", onChange: () => setStatus("failed"),
          }, "失败")),
        h(Field, { label: "理由", required: true },
          h(TextInput, {
            ariaLabel: "理由", value: reason, maxLength: 500, zcId: "verdict.reason",
            placeholder: "写清改判依据，最多 500 字",
            onChange: event => setReason(event.target.value),
          })),
        error ? h(ErrorBox, { error }) : null);
    }

    function PluginUpdateDialog(props) {
      const { open, info, onClose, onUpdated } = props || {};
      const [busy, setBusy] = useState(false);
      const [checking, setChecking] = useState(false);
      const [error, setError] = useState(null);
      const [doneMsg, setDoneMsg] = useState("");
      const data = info || {};
      useEffect(() => { if (open) { setError(null); setDoneMsg(""); } }, [open]);
      const recheck = async () => {
        setChecking(true); setError(null);
        try { const next = await api("plugin.checkUpdate", { force: true }); if (typeof onUpdated === "function") onUpdated(next); }
        catch (err) { setError(err); }
        finally { setChecking(false); }
      };
      const apply = async () => {
        setBusy(true); setError(null);
        try {
          const res = await api("plugin.applyUpdate", {});
          setDoneMsg((res && res.message) || "已更新到最新版本，重启 DeepSeek Harness 后生效。");
          showToast("插件代码已更新", { tone: "ok" });
          if (typeof onUpdated === "function") onUpdated({ ...data, hasUpdate: false });
        } catch (err) { setError(err); }
        finally { setBusy(false); }
      };
      const canUpdateNow = (data.hasUpdate || (!data.localShort && data.canAutoUpdate)) && !doneMsg;
      const footer = h(Fragment, null,
        h(Button, { zcId: "update.recheck", disabled: busy || checking, disabledReason: "正在检查更新。", onClick: recheck }, checking ? "检查中…" : "重新检查"),
        h(Button, { onClick: onClose, disabled: busy, disabledReason: "正在更新。" }, "关闭"),
        canUpdateNow ? h(Button, { variant: "primary", zcId: "update.apply", disabled: busy, disabledReason: "正在拉取更新。", onClick: apply }, busy ? "更新中…" : "立即更新") : null);
      return h(Dialog, { open: Boolean(open), title: "插件版本更新", onClose: busy ? undefined : onClose, width: 520, footer, zcId: "update" },
        error ? h(ErrorBox, { error, zcId: "update.error" }) : null,
        doneMsg ? h(Notice, { tone: "ok", title: "更新完成", zcId: "update.done" }, doneMsg) : null,
        h("p", null, `当前版本：v${data.localVersion || "2.0.0"}${data.localShort ? `（${data.localShort}）` : ""}`),
        data.remoteShort ? h("p", null, `GitHub 最新：${data.remoteShort}${data.remoteMessage ? ` — ${data.remoteMessage}` : ""}`) : h("p", { className: "zc-muted" }, "暂未获取到远端版本信息。"),
        data.hasUpdate ? h(Notice, { tone: "info", zcId: "update.available" }, "检测到 GitHub 有新版本，点击「立即更新」自动拉取最新代码。") : (!data.localShort && data.canAutoUpdate ? h(Notice, { tone: "info", zcId: "update.unknownLocal" }, "未能识别本地提交号，可点击「立即更新」直接从 GitHub 拉取最新代码。") : h(Notice, { tone: "ok", zcId: "update.latest" }, "当前已是最新版本。")));
    }

    // ---- 99-register.js ----
    // T27 注册：只注册一个主面板和一个侧边栏入口。
    // key 沿用 PANEL_KEY（dumate-test-pipeline），保证用户已有的侧边栏入口继续有效。
    // 注意：不得再注册旧版会话行尾部入口或输入区停靠入口，
    // 也不得注入样式隐藏会话列表。

    var zcModule = {
      inject: ["slots", "uiWorkspace"],
      apply: function apply(ctx) {
        ensureStyles();
        ctx.slots.inject("main", function () {
          return ctx.slots.register({ name: "main", key: PANEL_KEY }, function (props) {
            return h(App, { ctx: ctx, ...props });
          });
        });
        ctx.slots.inject("sidebar.panellist", function () {
          return ctx.slots.register({
            name: "sidebar.panellist",
            id: PANEL_KEY,
            order: -20,
            label: "智测工坊",
          }, function (props) {
            return h("span", { "aria-hidden": true, style: { fontSize: props.size } }, "测");
          });
        });
      },
    };
    return typeof zcModule !== "undefined" ? zcModule : { inject: [], apply: function apply() {} };
  },
});
