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
      h(Button, { zcId: "task.log", onClick: onOpenLog }, "日志"),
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
  const { open, taskId, onClose } = props || {};
  const [lines, setLines] = useState([]);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!open || !taskId) {
      setLines([]);
      setError(null);
      return undefined;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const current = await api("task.get", { taskId });
        if (cancelled) return;
        setLines(Array.isArray(current.logTail) ? current.logTail : []);
        setError(null);
      } catch (requestError) {
        if (!cancelled) setError(requestError);
      }
    };
    load();
    const timer = setInterval(load, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [open, taskId]);
  return h(
    Dialog,
    { open: Boolean(open), title: "任务日志", onClose, width: 720, zcId: "task.log.dialog" },
    error ? h(ErrorBox, { error }) : null,
    h(
      "div",
      { className: "zc-task-log zc-mono zc-scroll", "aria-live": "polite" },
      lines.length > 0
        ? lines.map((line, index) => h(
          "div",
          { key: `${index}-${line.slice(0, 24)}`, className: "zc-task-log__line" },
          line,
        ))
        : h("p", { className: "zc-muted" }, "暂无日志。"),
    ),
  );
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
      open: logOpen,
      taskId: task.id,
      onClose: () => setLogOpen(false),
    }),
  );
}
