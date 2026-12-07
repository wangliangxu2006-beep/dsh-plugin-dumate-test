// 此文件由 scripts/build-client.mjs 生成，请勿手改。
window.__ModuleLoader__.load({
  id: "@dumate/harness-test-workbench",
  factory(require) {
    // ---- 00-core.js ----
    const { createElement: h, Fragment, useCallback, useEffect, useMemo, useRef, useState } = require("react");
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
      constructor(code, message, hint, status) {
        super(message);
        this.name = "ZcApiError";
        this.code = code || "INTERNAL";
        this.hint = hint || "";
        this.status = typeof status === "number" ? status : 0;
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
        );
      }
      return body.data;
    }

    /** 把错误转成"出了什么问题 + 该怎么做"的中文提示。 */
    function apiErrorMessage(error) {
      if (!error) return "操作没有成功，请重试。";
      if (isZcApiError(error)) {
        const message = error.message || "请求失败。";
        return error.hint ? `${message} ${error.hint}` : message;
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
    // 设计令牌与全部基础组件样式。
    // R9：这是唯一允许出现字面颜色的文件，且字面颜色只出现在下方令牌定义里；
    // 其余样式一律使用 var(--zc-*) 或 color-mix 派生。
    var ZC_STYLES = `
    [data-zc] {
      /* 颜色：优先取宿主变量 */
      --zc-bg:        var(--dsw-alias-bg-base, Canvas);
      --zc-text:      var(--dsw-alias-label-primary, CanvasText);
      --zc-text-2:    var(--dsw-alias-label-secondary, GrayText);
      --zc-border:    var(--dsw-alias-border-l1, color-mix(in srgb, CanvasText 16%, Canvas));
      --zc-border-2:  var(--dsw-alias-border-l3, color-mix(in srgb, CanvasText 9%, Canvas));
      --zc-surface:   color-mix(in srgb, var(--zc-text) 3%, var(--zc-bg));
      --zc-surface-2: color-mix(in srgb, var(--zc-text) 6%, var(--zc-bg));
      --zc-accent:    var(--dsw-alias-state-business-primary, #2f6bd6);
      --zc-ok:        var(--dsw-alias-state-success-primary, #23784a);
      --zc-warn:      var(--dsw-alias-state-warning-primary, #8a5a00);
      --zc-err:       var(--dsw-alias-state-error-primary, #b3261e);
      /* 派生的浅底色：一律用 color-mix，不另写颜色 */
      --zc-accent-soft: color-mix(in srgb, var(--zc-accent) 12%, transparent);
      --zc-ok-soft:     color-mix(in srgb, var(--zc-ok) 12%, transparent);
      --zc-warn-soft:   color-mix(in srgb, var(--zc-warn) 14%, transparent);
      --zc-err-soft:    color-mix(in srgb, var(--zc-err) 12%, transparent);
      /* 形状 */
      --zc-radius:    var(--dsw-radius-md, 6px);
      --zc-radius-lg: var(--dsw-radius-lg, 10px);
      --zc-shadow:    var(--dsw-elevation-panel, none);
      /* 字号与间距 */
      --zc-fs-xs: 12px; --zc-fs-sm: 13px; --zc-fs-md: 14px; --zc-fs-lg: 16px; --zc-fs-xl: 20px;
      --zc-sp-1: 4px; --zc-sp-2: 8px; --zc-sp-3: 12px; --zc-sp-4: 16px; --zc-sp-5: 24px; --zc-sp-6: 32px;
      --zc-mono: ui-monospace, "SFMono-Regular", Consolas, monospace;
      color: var(--zc-text);
      background: var(--zc-bg);
      font-size: var(--zc-fs-md);
      line-height: 1.6;
    }
    @media (prefers-color-scheme: dark) {
      [data-zc] { --zc-accent: var(--dsw-alias-state-business-primary, #6ea2ff);
                  --zc-ok: var(--dsw-alias-state-success-primary, #6fd09c);
                  --zc-warn: var(--dsw-alias-state-warning-primary, #e6b45e);
                  --zc-err: var(--dsw-alias-state-error-primary, #f08a80); }
    }
    [data-zc] [class^="zc-"], [data-zc] [class*=" zc-"] { box-sizing: border-box; }
    [data-zc] [class^="zc-"]:focus-visible, [data-zc] [class*=" zc-"]:focus-visible {
      outline: 2px solid var(--zc-accent);
      outline-offset: 2px;
    }
    /* ---- 布局工具类 ---- */
    .zc-row { display: flex; align-items: center; gap: var(--zc-sp-2); flex-wrap: wrap; }
    .zc-col { display: flex; flex-direction: column; gap: var(--zc-sp-2); }
    .zc-stack { display: flex; flex-direction: column; gap: var(--zc-sp-3); }
    .zc-spacer { flex: 1 1 auto; }
    .zc-actions { display: flex; align-items: center; justify-content: flex-end; gap: var(--zc-sp-2); }
    .zc-muted { color: var(--zc-text-2); }
    .zc-mono { font-family: var(--zc-mono); }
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
    .zc-notice__title { font-weight: 600; }
    .zc-notice__body { flex: 1 1 auto; min-width: 0; }
    .zc-notice__action { flex: 0 0 auto; }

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
    .zc-overlay {
      position: fixed;
      inset: 0;
      z-index: 1000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: var(--zc-sp-4);
      background: color-mix(in srgb, var(--zc-text) 32%, transparent);
    }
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
      const style = document.createElement('style');
      style.setAttribute('data-zc-styles', '');
      style.textContent = ZC_STYLES;
      document.head.appendChild(style);
      zcStylesInserted = true;
    }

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
        title,
        disabled = false,
        disabledReason = "",
        onClick,
        children,
        zcId,
        variant = "text",
      } = props || {};
      return h(
        Button,
        {
          variant,
          className: "zc-icon-btn",
          ariaLabel: ariaLabel || title || "按钮",
          title,
          disabled,
          disabledReason,
          onClick,
          zcId,
        },
        children,
      );
    }

    /** 字段容器：标签、必填标记、错误或提示。 */
    function Field(props) {
      const {
        label,
        error,
        hint,
        required = false,
        children,
        zcId,
        className = "",
      } = props || {};
      const classes = ["zc-field"];
      if (className) classes.push(className);
      const control = label
        ? h(
          "label",
          { className: "zc-field__label" },
          h(
            "span",
            { className: "zc-field__label-text" },
            label,
            required ? h("span", { className: "zc-field__required", "aria-hidden": "true" }, " *") : null,
          ),
          children,
        )
        : children;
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

    /** 模块级 Toast 入口：T27/T28 在 action 成功或失败后直接调用。 */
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
      const { title = "暂无数据", description, action, zcId } = props || {};
      return h(
        "div",
        { className: "zc-empty", "data-zc-id": zcId },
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
        title ? h("div", { className: "zc-notice__title" }, title) : null,
        h("div", { className: "zc-notice__body" }, children),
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
        bodyRows = Array.from({ length: count }).map((unused, rowIndex) => h(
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
        ));
      } else if (rows.length === 0) {
        bodyRows = h(
          "tr",
          null,
          h(
            "td",
            { colSpan: Math.max(1, columnCount), className: "zc-table__empty-cell" },
            empty || h(Empty, { title: "暂无数据", description: "满足条件的数据会显示在这里。" }),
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
          { className: "zc-table" },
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
    return typeof zcModule !== "undefined" ? zcModule : { inject: [], apply: function apply() {} };
  },
});
