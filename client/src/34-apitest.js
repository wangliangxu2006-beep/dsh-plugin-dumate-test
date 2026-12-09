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
