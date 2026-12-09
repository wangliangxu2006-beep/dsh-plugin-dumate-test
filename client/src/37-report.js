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
