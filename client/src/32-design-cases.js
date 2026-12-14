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
  const [pushOpen, setPushOpen] = useState(false);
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
      }, "导出 CSV"),
      h(Button, { zcId: "design.pushCases", disabled: cases.length === 0 || busy, disabledReason: cases.length === 0 ? "还没有用例可以推送。" : "正在处理其它操作，请稍候。", onClick: () => setPushOpen(true) }, "推送测试用例…")),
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
    }),
    h(GitExportDialog, { open: pushOpen, projectId, selectedCaseIds: caseSelection instanceof Set ? [...caseSelection] : [], onClose: () => setPushOpen(false), onDone: () => setPushOpen(false) }));
}
