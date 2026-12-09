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
