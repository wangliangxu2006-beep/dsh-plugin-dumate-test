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
