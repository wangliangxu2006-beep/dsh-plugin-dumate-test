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
