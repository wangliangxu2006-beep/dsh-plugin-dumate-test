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
