// T28 对话框（D1～D8）：新建项目、删除项目、目录选择、写请求确认、推送缺陷、
// 导出与 Git 提交、宿主余额授权、改判。焦点、Esc 与遮罩由 Dialog 统一处理。
// 源文件共享同一 factory 作用域，不写 import/export。

/** 打开时加载预览的通用钩子：open 变化或 reload 时重新请求；错误留在对话框内。 */
function useDialogPreview(open, loader, key) {
  const [state, setState] = useState({ data: null, error: null, loading: false, token: 0 });
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  useEffect(() => {
    if (!open) {
      setState({ data: null, error: null, loading: false, token: 0 });
      return undefined;
    }
    let cancelled = false;
    setState(previous => ({ data: null, error: null, loading: true, token: previous.token }));
    Promise.resolve().then(() => loaderRef.current())
      .then(data => {
        if (!cancelled) setState(previous => ({ data, error: null, loading: false, token: previous.token }));
      })
      .catch(error => {
        if (!cancelled) setState(previous => ({ data: null, error, loading: false, token: previous.token }));
      });
    return () => { cancelled = true; };
  }, [open, key, state.token]);
  const reload = useCallback(() => setState(previous => ({ ...previous, token: previous.token + 1 })), []);
  return { data: state.data, error: state.error, loading: state.loading, reload };
}

/** 对话框底部按钮：取消 + 主按钮；准备中时两个都禁用，主按钮显示进度文字。 */
function dialogFooter(id, onCancel, options = {}) {
  const busy = options.busy === true;
  return h(Fragment, null,
    h(Button, { zcId: `${id}.cancel`, onClick: onCancel, disabled: busy, disabledReason: "正在处理，请稍候。" }, "取消"),
    h(Button, {
      variant: options.danger ? "danger" : "primary", zcId: `${id}.confirm`, onClick: options.onClick,
      disabled: busy || options.disabled === true,
      disabledReason: busy ? "正在处理，请稍候。" : (options.disabledReason || "当前不可用。"),
    }, busy ? (options.busyText || "处理中…") : (options.label || "确认")));
}

function logDateStamp() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** D1 新建项目：复用 S1 的项目表单；成功后由父级切到「用例」步骤。 */
function NewProjectDialog({ open, ctx, onClose, onCreated }) {
  const formRef = useRef({ submit: null });
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) setSaving(false); }, [open]);
  const submit = async form => {
    setSaving(true);
    try {
      const project = await api("project.create", form);
      showToast("已创建项目", { tone: "ok" });
      if (typeof onCreated === "function") onCreated(project);
      onClose();
      return { ok: true };
    } catch (requestError) {
      const text = apiErrorMessage(requestError);
      const field = text.includes("项目名称") ? "name" : (text.includes("源码") ? "sourcePath" : "");
      return { ok: false, error: text, field };
    } finally {
      setSaving(false);
    }
  };
  const footer = dialogFooter("newProject", onClose, {
    label: "创建", busy: saving, busyText: "创建中…",
    onClick: () => { if (formRef.current.submit) formRef.current.submit(); },
  });
  return h(Dialog, { open: Boolean(open), title: "新建项目", onClose, width: 620, footer, zcId: "newProject" },
    h(ProjectForm, { initial: null, mode: "create", onSubmit: submit, formRef: formRef.current, ctx }));
}

/** D2 删除项目：显示数据量与确认令牌；输入项目名后才能点删除。 */
function DeleteProjectDialog({ open, projectId, name, preview, onClose, onDeleted }) {
  const targetId = projectId || (preview && preview.projectId) || "";
  const load = useDialogPreview(open && !preview, () => api("project.deletePreview", { projectId: targetId }), targetId);
  const data = preview || load.data;
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { if (open) { setInput(""); setBusy(false); setError(null); } }, [open]);
  const expected = (data && data.name) || name || "";
  const matched = Boolean(expected) && input.trim() === expected;
  const remove = async () => {
    if (!data) return;
    setBusy(true); setError(null);
    try {
      await api("project.delete", { projectId: targetId, confirmToken: data.confirmToken });
      if (typeof onDeleted === "function") onDeleted();
    } catch (requestError) {
      setError(requestError);
    } finally {
      setBusy(false);
    }
  };
  const counts = (data && data.counts) || {};
  const footer = dialogFooter("project.delete", onClose, {
    label: "删除", danger: true, busy, onClick: remove,
    disabled: !matched, disabledReason: "请先输入项目名称确认。",
  });
  return h(Dialog, { open: Boolean(open), title: "删除项目", onClose, width: 540, footer, zcId: "project.delete" },
    load.error ? h(ErrorBox, { error: load.error, onRetry: load.reload }) : null,
    data
      ? h("div", { className: "zc-col" },
        h("p", null, `将删除项目「${expected}」的全部数据：用例 ${formatNumber(counts.cases)} 条、`
          + `评审记录 ${formatNumber(counts.reviewRuns)} 次、报告 ${formatNumber(counts.reports)} 份、`
          + `截图和录屏共 ${formatBytes(data.sizeBytes)}。源码目录不会被删除。此操作不能撤销。`),
        h(Field, { label: `请输入项目名称确认（${expected}）` },
          h(TextInput, {
            ariaLabel: "项目名称确认", value: input, zcId: "project.delete.confirmName",
            onChange: event => setInput(event.target.value),
          })))
      : (load.error ? null : h("p", { className: "zc-muted" }, "正在读取删除预览…")),
    error ? h(ErrorBox, { error }) : null);
}

/** D7 目录选择器：盘符、当前路径、子文件夹与上一级。 */
function DirectoryPickerDialog({ open, initialPath, onClose, onPick }) {
  const [path, setPath] = useState(initialPath || "");
  const [listing, setListing] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const browse = useCallback(async target => {
    setLoading(true); setError(null);
    try {
      const data = await api("fs.browse", target ? { path: target } : {});
      setListing(data);
      setPath(data.current);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { if (open) { setListing(null); browse(initialPath || ""); } }, [open, initialPath, browse]);
  const go = () => browse(path.trim());
  const footer = dialogFooter("dirPicker", onClose, {
    label: "选择此目录", disabled: !listing,
    onClick: () => { if (listing) onPick(listing.current); },
  });
  return h(Dialog, { open: Boolean(open), title: "选择源码目录", onClose, width: 580, footer, zcId: "dirPicker" },
    h("div", { className: "zc-row" },
      h(TextInput, {
        value: path, zcId: "dirPicker.path", ariaLabel: "当前路径",
        onChange: event => setPath(event.target.value),
        onKeyDown: event => { if (event.key === "Enter") { event.preventDefault(); go(); } },
      }),
      h(Button, { zcId: "dirPicker.go", onClick: go, disabled: loading, disabledReason: "正在读取目录。" }, "转到")),
    h("div", { className: "zc-row" },
      (listing ? listing.roots : []).map(root => h(Button, {
        key: root, zcId: `dirPicker.root.${root}`, onClick: () => browse(root),
      }, root)),
      h(Button, {
        zcId: "dirPicker.parent", disabled: !listing || !listing.parent,
        disabledReason: "已经是顶层目录。",
        onClick: () => { if (listing && listing.parent) browse(listing.parent); },
      }, "上一级")),
    error ? h(ErrorBox, { error, onRetry: () => browse(path) }) : null,
    loading ? h("p", { className: "zc-muted" }, "正在读取目录…") : null,
    listing
      ? h("div", { className: "zc-col zc-scroll", style: { maxHeight: "260px" } },
        listing.dirs.length === 0 ? h("p", { className: "zc-muted" }, "这个目录下没有子文件夹。") : null,
        listing.dirs.map(dir => h(Button, {
          key: dir.path, variant: "text", zcId: "dirPicker.open", onClick: () => browse(dir.path),
        }, dir.name)))
      : null,
    h("p", { className: "zc-field__hint" }, "只能选择本机上已存在的文件夹。"));
}

/** D3 写请求确认：危险请求必须逐个勾选，未勾选时不能开始。 */
function WriteConfirmDialog({ open, preview, onClose, onConfirm }) {
  const writes = preview && Array.isArray(preview.write) ? preview.write : [];
  const blocked = preview && Array.isArray(preview.blocked) ? preview.blocked : [];
  const [includeWrite, setIncludeWrite] = useState(true);
  const [acked, setAcked] = useState({});
  useEffect(() => { if (open) setAcked({}); }, [open]);
  const keyOf = item => `${item.method} ${item.path}`;
  const unacked = writes.filter(item => item.dangerous && !acked[keyOf(item)]).length;
  const footer = dialogFooter("writeConfirm", onClose, {
    label: "开始测试", onClick: () => onConfirm(includeWrite),
    disabled: includeWrite && unacked > 0, disabledReason: "请先勾选所有高风险写入请求。",
  });
  return h(Dialog, { open: Boolean(open), title: "确认写入请求", onClose, width: 580, footer, zcId: "writeConfirm" },
    h("p", null, `这次接口测试将发送 ${formatNumber(writes.length)} 个写入请求，可能修改被测系统的数据。请确认目标是测试环境。`),
    h("p", { className: "zc-muted" },
      `只读请求 ${formatNumber(preview ? preview.read : 0)} 个；被安全规则拦截 ${formatNumber(blocked.length)} 个。`),
    h("div", { className: "zc-col" }, writes.map(item => h("div", { key: keyOf(item), className: "zc-row" },
      item.dangerous
        ? h(Checkbox, {
          checked: Boolean(acked[keyOf(item)]), zcId: `writeConfirm.ack.${keyOf(item)}`,
          ariaLabel: `确认发送 ${keyOf(item)}`,
          onChange: event => setAcked(previous => ({ ...previous, [keyOf(item)]: event.target.checked })),
        })
        : null,
      h("span", { className: "zc-mono" }, keyOf(item)),
      item.dangerous ? h("span", { style: { color: "var(--zc-warn)" } }, "高风险，默认不勾选") : null))),
    blocked.length > 0
      ? h(Notice, { tone: "warn", title: "已被拦截的请求" },
        blocked.map(item => `${item.method} ${item.path}：${item.reason}`).join("；"))
      : null,
    h("div", { className: "zc-row" },
      h(RadioOption, {
        name: "zc-write", value: "read", zcId: "writeConfirm.readOnly",
        checked: !includeWrite, onChange: () => setIncludeWrite(false),
      }, "只运行只读接口"),
      h(RadioOption, {
        name: "zc-write", value: "write", zcId: "writeConfirm.includeWrite",
        checked: includeWrite, onChange: () => setIncludeWrite(true),
      }, "包括这些写入请求")));
}

/** D4 推送缺陷：预览可改标题与正文；确认令牌在预览时签发。 */
function DefectDialog({ open, projectId, runId, caseId, onClose, onPushed }) {
  const load = useDialogPreview(open, () => api("defect.preview", { projectId, runId, caseId }), `${projectId}:${runId}:${caseId}`);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!load.data) return;
    setTitle(load.data.title || "");
    setBody(load.data.body || "");
    setError(null);
  }, [load.data]);
  const push = async () => {
    if (!load.data) return;
    setBusy(true); setError(null);
    try {
      const result = await api("defect.push", {
        projectId, runId, caseId, title: title.trim(), body, confirmToken: load.data.confirmToken,
      });
      const url = result && result.url ? result.url : "";
      showToast(`已创建缺陷：${url || "平台没有返回链接，请到仓库 Issue 列表查看。"}`, { tone: "ok" });
      if (typeof onPushed === "function") onPushed(url);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setBusy(false);
    }
  };
  const footer = dialogFooter("defect", onClose, {
    label: "创建缺陷", busy, onClick: push,
    disabled: !load.data || !title.trim() || !body.trim(), disabledReason: "标题与正文不能为空。",
  });
  return h(Dialog, { open: Boolean(open), title: "推送缺陷", onClose, width: 700, footer, zcId: "defect" },
    load.loading ? h("p", { className: "zc-muted" }, "正在生成缺陷预览…") : null,
    load.error ? h(ErrorBox, { error: load.error, onRetry: load.reload }) : null,
    load.data
      ? h(Fragment, null,
        h(Field, { label: "目标仓库" },
          h(TextInput, { value: load.data.repo || "未配置", readOnly: true, zcId: "defect.repo", ariaLabel: "目标仓库" })),
        h(Field, { label: "标题" },
          h(TextInput, { value: title, zcId: "defect.title", ariaLabel: "标题", onChange: event => setTitle(event.target.value) })),
        h(Field, { label: "正文（Markdown，已脱敏）" },
          h("textarea", {
            className: "zc-input zc-mono", rows: 12, value: body, "data-zc-id": "defect.body",
            "aria-label": "正文（Markdown，已脱敏）",
            onChange: event => setBody(event.target.value),
          })),
        h("p", { className: "zc-field__hint" },
          "确认令牌在生成预览时签发；改动标题或正文后推送时可能提示确认已过期，遇到时请重新打开对话框。"))
      : null,
    error ? h(ErrorBox, { error }) : null);
}

/** D5 导出 / 提交 Git：先预览再确认；提交只在本机仓库进行。 */
function GitExportDialog({ open, projectId, onClose, onDone }) {
  const [kinds, setKinds] = useState({ cases: true, report: false });
  const [subdir, setSubdir] = useState("tests/zhice");
  const [syncWeb, setSyncWeb] = useState(true);
  const [targetUrl, setTargetUrl] = useState("");
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!open) return;
    setKinds({ cases: true, report: false }); setSubdir("tests/zhice"); setSyncWeb(true);
    setPreview(null); setError(null);
    api("app.bootstrap").then(boot => {
      const saved = boot && boot.settings && boot.settings.repo && boot.settings.repo.testCasesUrl ? boot.settings.repo.testCasesUrl : "";
      if (saved) setTargetUrl(saved);
    }).catch(err => console.warn("[zhice] 读取测试用例库地址失败：", err));
  }, [open]);
  const selectedKinds = () => Object.keys(kinds).filter(key => kinds[key]);
  const params = () => ({
    projectId, kinds: selectedKinds(), subdir: subdir.trim(), commit: false, branch: "",
    targetUrl: syncWeb ? targetUrl.trim() : "",
  });
  const resetPreview = () => { setPreview(null); setError(null); };
  const runPreview = async () => {
    setPreviewing(true); setError(null);
    try { setPreview(await api("gitExport.preview", params())); }
    catch (requestError) { setError(requestError); }
    finally { setPreviewing(false); }
  };
  const run = async () => {
    setBusy(true); setError(null);
    try {
      const p = params();
      const pv = preview || await api("gitExport.preview", p);
      const result = await api("gitExport.run", { ...p, confirmToken: pv.confirmToken });
      const written = result && Array.isArray(result.written) ? result.written.length : 0;
      let message = `已写入 ${formatNumber(written)} 个文件`;
      if (result && result.synced) {
        message += `，已同步 ${formatNumber(result.synced.count || 0)} 条用例到目标测试页`;
      }
      showToast(message, { tone: "ok" });
      if (typeof onDone === "function") onDone(result);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setBusy(false);
    }
  };
  const footer = dialogFooter("gitExport", onClose, {
    label: syncWeb ? "直接推送" : "直接导出", busy, onClick: run,
    disabled: selectedKinds().length === 0 || (syncWeb && !targetUrl.trim()),
    disabledReason: selectedKinds().length === 0 ? "请至少选择一种导出内容。" : "请填写目标测试页网址（或在设置→代码平台中保存）。",
  });
  return h(Dialog, { open: Boolean(open), title: "导出 / 推送测试用例", onClose, width: 660, footer, zcId: "gitExport" },
    h("div", { className: "zc-row" },
      h(Checkbox, {
        ariaLabel: "用例 CSV", checked: kinds.cases, zcId: "gitExport.kind.cases",
        onChange: event => { setKinds(previous => ({ ...previous, cases: event.target.checked })); resetPreview(); },
      }, "用例 CSV"),
      h(Checkbox, {
        ariaLabel: "报告 HTML", checked: kinds.report, zcId: "gitExport.kind.report",
        onChange: event => { setKinds(previous => ({ ...previous, report: event.target.checked })); resetPreview(); },
      }, "报告 HTML")),
    h(Field, { label: "源码目录下的子目录" },
      h(TextInput, {
        ariaLabel: "源码目录下的子目录", value: subdir, zcId: "gitExport.subdir",
        onChange: event => { setSubdir(event.target.value); resetPreview(); },
      })),
    h(Switch, {
      ariaLabel: "推送到 Gitee 测试用例库", checked: syncWeb, zcId: "gitExport.commit",
      onChange: next => { setSyncWeb(next); resetPreview(); },
    }, "推送到 Gitee 测试用例库"),
    syncWeb
      ? h(Field, { label: "目标测试页网址", hint: "例如 https://e.gitee.com/企业名/projects/项目编号/tests/test_cases" },
        h(TextInput, {
          ariaLabel: "目标测试页网址", value: targetUrl, zcId: "gitExport.targetUrl",
          placeholder: "https://e.gitee.com/my-testing-projects/projects/928806/tests/test_cases",
          onChange: event => { setTargetUrl(event.target.value); resetPreview(); },
        }))
      : null,
    h("div", { className: "zc-row" },
      h(Button, {
        zcId: "gitExport.preview", onClick: runPreview,
        disabled: previewing || selectedKinds().length === 0,
        disabledReason: "请至少选择一种导出内容。",
      }, previewing ? "预览中…" : "预览"),
      h("span", { className: "zc-muted" }, syncWeb ? "填写测试页网址后将直接同步用例到对应测试库。" : "仅导出到本地目录。")),
    error ? h(ErrorBox, { error }) : null,
    preview
      ? h("div", { className: "zc-col" },
        h("p", null, `将在 ${preview.targetDir} 写入 ${formatNumber(preview.files.length)} 个文件：`),
        h("ul", { className: "zc-col" }, preview.files.map(file => h("li", { key: file.name },
          `${file.name} · ${file.description}`))),
        preview.targetUrl ? h("p", { className: "zc-muted" }, `同步目标：${preview.targetUrl}`) : null,
        (preview.warnings || []).map(item => h("p", { key: item, style: { color: "var(--zc-warn)" } }, item)))
      : null);
}

/** D6 宿主余额授权：展示服务商与地址，允许后才查询余额。 */
function BalanceConsentDialog({ open, ctx, onClose, onDone }) {
  const load = useDialogPreview(open, () => api("models.hostBalanceConsentPreview"), "hostBalance");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const allow = async () => {
    if (!load.data) return;
    setBusy(true); setError(null);
    try {
      const result = await api("models.hostBalanceConsent", { grant: true, confirmToken: load.data.confirmToken });
      if (typeof onDone === "function") onDone(result);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setBusy(false);
    }
  };
  const footer = dialogFooter("balance.consent", onClose, {
    label: "允许", busy, onClick: allow, disabled: !load.data, disabledReason: "正在读取宿主模型信息。",
  });
  const provider = load.data && load.data.provider ? load.data.provider : "当前服务商";
  const endpoint = load.data && load.data.endpoint ? load.data.endpoint : "余额查询地址";
  return h(Dialog, { open: Boolean(open), title: "宿主余额授权", onClose, width: 580, footer, zcId: "balance.consent" },
    load.loading ? h("p", { className: "zc-muted" }, "正在读取宿主模型信息…") : null,
    load.error ? h(ErrorBox, { error: load.error, onRetry: load.reload }) : null,
    load.data
      ? h("p", null, `查询余额需要把宿主里「${provider}」的 API Key 发送到 ${endpoint}。`
        + "智测工坊不会保存这个 Key，也不会用于其他用途。可以随时取消授权。")
      : null,
    error ? h(ErrorBox, { error }) : null);
}

/** D8 改判：新结论与理由都必填。 */
function ManualVerdictDialog({ open, projectId, runId, caseId, onClose, onSaved }) {
  const [status, setStatus] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!open) return;
    setStatus(""); setReason(""); setError(null); setBusy(false);
  }, [open]);
  const save = async () => {
    if (!status) {
      setError(new ZcApiError("BAD_INPUT", "请选择新结论。", "选择通过、有条件通过或失败。"));
      return;
    }
    setBusy(true); setError(null);
    try {
      const result = await api("review.setManualVerdict", {
        projectId, runId, caseId, status, reason: reason.trim(),
      });
      if (typeof onSaved === "function") onSaved(result);
    } catch (requestError) {
      setError(requestError);
    } finally {
      setBusy(false);
    }
  };
  const footer = dialogFooter("verdict", onClose, {
    label: "保存", busy, onClick: save,
    disabled: !status || !reason.trim(), disabledReason: "请选择新结论并填写理由。",
  });
  return h(Dialog, { open: Boolean(open), title: "改判", onClose, width: 540, footer, zcId: "verdict" },
    h("div", { className: "zc-row" },
      h(RadioOption, {
        name: "zc-verdict", value: "passed", zcId: "verdict.passed",
        checked: status === "passed", onChange: () => setStatus("passed"),
      }, "通过"),
      h(RadioOption, {
        name: "zc-verdict", value: "conditional", zcId: "verdict.conditional",
        checked: status === "conditional", onChange: () => setStatus("conditional"),
      }, "有条件通过"),
      h(RadioOption, {
        name: "zc-verdict", value: "failed", zcId: "verdict.failed",
        checked: status === "failed", onChange: () => setStatus("failed"),
      }, "失败")),
    h(Field, { label: "理由", required: true },
      h(TextInput, {
        ariaLabel: "理由", value: reason, maxLength: 500, zcId: "verdict.reason",
        placeholder: "写清改判依据，最多 500 字",
        onChange: event => setReason(event.target.value),
      })),
    error ? h(ErrorBox, { error }) : null);
}

function PluginUpdateDialog(props) {
  const { open, info, onClose, onUpdated } = props || {};
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(null);
  const [doneMsg, setDoneMsg] = useState("");
  const data = info || {};
  useEffect(() => { if (open) { setError(null); setDoneMsg(""); } }, [open]);
  const recheck = async () => {
    setChecking(true); setError(null);
    try { const next = await api("plugin.checkUpdate", { force: true }); if (typeof onUpdated === "function") onUpdated(next); }
    catch (err) { setError(err); }
    finally { setChecking(false); }
  };
  const apply = async () => {
    setBusy(true); setError(null);
    try {
      const res = await api("plugin.applyUpdate", {});
      setDoneMsg((res && res.message) || "已更新到最新版本，重启 DeepSeek Harness 后生效。");
      showToast("插件代码已更新", { tone: "ok" });
      if (typeof onUpdated === "function") onUpdated({ ...data, hasUpdate: false });
    } catch (err) { setError(err); }
    finally { setBusy(false); }
  };
  const canUpdateNow = (data.hasUpdate || (!data.localShort && data.canAutoUpdate)) && !doneMsg;
  const footer = h(Fragment, null,
    h(Button, { zcId: "update.recheck", disabled: busy || checking, disabledReason: "正在检查更新。", onClick: recheck }, checking ? "检查中…" : "重新检查"),
    h(Button, { onClick: onClose, disabled: busy, disabledReason: "正在更新。" }, "关闭"),
    canUpdateNow ? h(Button, { variant: "primary", zcId: "update.apply", disabled: busy, disabledReason: "正在拉取更新。", onClick: apply }, busy ? "更新中…" : "立即更新") : null);
  return h(Dialog, { open: Boolean(open), title: "插件版本更新", onClose: busy ? undefined : onClose, width: 520, footer, zcId: "update" },
    error ? h(ErrorBox, { error, zcId: "update.error" }) : null,
    doneMsg ? h(Notice, { tone: "ok", title: "更新完成", zcId: "update.done" }, doneMsg) : null,
    h("p", null, `当前版本：v${data.localVersion || "2.0.0"}${data.localShort ? `（${data.localShort}）` : ""}`),
    data.remoteShort ? h("p", null, `GitHub 最新：${data.remoteShort}${data.remoteMessage ? ` — ${data.remoteMessage}` : ""}`) : h("p", { className: "zc-muted" }, "暂未获取到远端版本信息。"),
    data.hasUpdate ? h(Notice, { tone: "info", zcId: "update.available" }, "检测到 GitHub 有新版本，点击「立即更新」自动拉取最新代码。") : (!data.localShort && data.canAutoUpdate ? h(Notice, { tone: "info", zcId: "update.unknownLocal" }, "未能识别本地提交号，可点击「立即更新」直接从 GitHub 拉取最新代码。") : h(Notice, { tone: "ok", zcId: "update.latest" }, "当前已是最新版本。")));
}
