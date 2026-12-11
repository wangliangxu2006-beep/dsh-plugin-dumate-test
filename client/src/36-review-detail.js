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
