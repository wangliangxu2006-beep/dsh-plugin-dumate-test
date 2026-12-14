// T29 设置页：运行环境 / 代码仓库与缺陷平台 / 安全规则三个页签，以及自配模型编辑对话框。
// 安装运行环境由本页轮询任务并显示实时日志（外壳没有向设置页传任务栏回调）。
// 源文件共享同一 factory 作用域，不写 import/export。

var SETTINGS_REPO_PLATFORMS = Object.freeze([
  { value: "github", label: "GitHub" },
  { value: "gitee", label: "Gitee" },
  { value: "gitlab", label: "GitLab" },
  { value: "gitee-enterprise", label: "Gitee 企业版" },
]);

var SETTINGS_WRITE_MODES = Object.freeze([
  { value: "never", label: "从不" },
  { value: "ask", label: "每次询问" },
  { value: "always", label: "总是允许" },
]);

var SETTINGS_GATE_MODES = Object.freeze([
  { value: "warn", label: "仅提示" },
  { value: "strict", label: "严格" },
  { value: "off", label: "关闭" },
]);

/** 运行环境来源：环境变量 / 托管虚拟环境 / 系统 PATH。 */
function settingsRuntimeSourceLabel(source) {
  if (source === "DUMATE_PYTHON") return "环境变量";
  if (source === "managed") return "托管虚拟环境";
  if (source === "PATH") return "系统 PATH";
  return "未找到";
}

function SettingsRuntimeTab({ ctx }) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [taskId, setTaskId] = useState("");
  const settledRef = useRef("");
  const load = useCallback(async refresh => {
    setLoading(true);
    setError(null);
    try {
      setStatus(await api("runtime.status", refresh ? { refresh: true } : {}));
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(false); }, [load]);
  useEffect(() => {
    let cancelled = false;
    api("task.list").then(tasks => {
      if (cancelled) return;
      const active = (Array.isArray(tasks) ? tasks : []).find(item => item
        && item.kind === "runtime.install" && (item.status === "queued" || item.status === "running"));
      if (active) setTaskId(active.id);
    }).catch(requestError => console.warn("[zhice] 读取安装任务失败：", requestError));
    return () => { cancelled = true; };
  }, []);
  const { task, error: taskError, refresh: refreshTask } = useTask(taskId, {
    onUpdate: current => {
      if (!current || !isTaskTerminal(current.status) || settledRef.current === current.id) return;
      settledRef.current = current.id;
      if (current.status === "succeeded") {
        showToast("运行环境已可用", { tone: "ok" });
        load(false);
      }
    },
  });
  const installing = Boolean(taskId) && !(task && isTaskTerminal(task.status));
  const startInstall = async () => {
    setActionError(null);
    try {
      const result = await api("runtime.install", { force: false });
      const id = result && result.taskId ? String(result.taskId) : "";
      if (!id) throw new ZcApiError("INTERNAL", "安装没有返回任务编号。", "请重试；如果反复出现，请查看插件日志。");
      settledRef.current = "";
      setTaskId(id);
    } catch (requestError) {
      setActionError(requestError);
    }
  };
  const python = status && status.python ? status.python : {};
  const playwright = status && status.playwright ? status.playwright : {};
  const chromium = status && status.chromium ? status.chromium : {};
  const problems = status && Array.isArray(status.problems) ? status.problems : [];
  const logTail = task && Array.isArray(task.logTail) ? task.logTail : [];
  const progress = task && task.progress ? task.progress : null;
  const infoRow = (label, value, extra) => h("div", { className: "zc-row" },
    h("span", { className: "zc-field__label-text" }, label), value,
    extra ? h("span", { className: "zc-muted" }, extra) : null);
  return h("section", { className: "zc-col", "data-zc-id": "set.runtime", "aria-label": "运行环境" },
    h("div", { className: "zc-row" },
      h("h3", { style: { margin: 0 } }, "运行环境"),
      status ? h("span", { className: status.ready ? "zc-muted" : "zc-field__error" },
        status.ready ? "可用" : "需要安装或修复") : null,
      h("span", { className: "zc-spacer" }),
      h(Button, { zcId: "set.runtime.recheck", disabled: loading,
        disabledReason: "正在检查运行环境。", onClick: () => load(true) }, "重新检查"),
      h(Button, { variant: "primary", zcId: "set.runtime.install", disabled: installing,
        disabledReason: "正在安装运行环境，完成后可以重新检查。", onClick: startInstall },
      installing ? "正在安装…" : "一键安装运行环境")),
    actionError ? h(ErrorBox, { error: actionError }) : null,
    error ? h(ErrorBox, { error, onRetry: () => load(true) }) : null,
    loading && !status ? h("p", { className: "zc-muted" }, "正在检查运行环境…") : null,
    status
      ? h("div", { className: "zc-col" },
        infoRow("Python 路径", h("span", { className: "zc-mono", style: { wordBreak: "break-all" } }, python.path || "未找到")),
        infoRow("Python 版本", h("span", null, python.version || "未知"), `来源：${settingsRuntimeSourceLabel(python.source)}`),
        infoRow("Playwright", h("span", null, playwright.version || "未安装")),
        infoRow("Chromium", h("span", null, chromium.installed ? "已安装" : "未安装")),
        problems.length > 0
          ? h(Notice, { tone: "err", title: "发现以下问题" },
            h("ul", { style: { margin: 0, paddingLeft: "var(--zc-sp-4)" } },
              problems.map((item, index) => h("li", { key: `${index}-${item.slice(0, 16)}` }, item))))
          : null)
      : null,
    taskId
      ? h("div", { className: "zc-col", "data-zc-id": "set.runtime.progress" },
        h("h4", { style: { margin: 0 } }, "安装进度"),
        progress
          ? h(ProgressBar, { done: progress.done, total: progress.total, label: "安装运行环境" })
          : h("p", { className: "zc-muted" }, "正在启动安装任务…"),
        taskError ? h(ErrorBox, { error: taskError, onRetry: refreshTask }) : null,
        task && task.status === "failed"
          ? h(Notice, { tone: "err", title: "安装没有成功" },
            `${task.error && task.error.message ? task.error.message : "未知原因"}。`
            + "请检查网络与 Python 安装后重试，或点「重新检查」查看问题列表。")
          : null,
        task && task.status === "cancelled"
          ? h(Notice, { tone: "warn", title: "安装已停止" }, "已完成的部分会保留。")
          : null,
        h("div", {
          className: "zc-mono zc-scroll", "aria-live": "polite",
          style: {
            maxHeight: "200px", padding: "var(--zc-sp-2)", border: "1px solid var(--zc-border-2)",
            borderRadius: "var(--zc-radius)", background: "var(--zc-surface)",
          },
        },
        logTail.length > 0
          ? logTail.map((line, index) => h("div", {
            key: `${index}-${line.slice(0, 16)}`,
            style: { whiteSpace: "pre-wrap", wordBreak: "break-all" },
          }, line))
          : h("p", { className: "zc-muted" }, "暂无日志。")))
      : null);
}

function SettingsRepoTab({ ctx }) {
  const [form, setForm] = useState({ platform: "", url: "", defaultBranch: "main", token: "" });
  const [repo, setRepo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState("");
  const [testResult, setTestResult] = useState(null);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const boot = await api("app.bootstrap");
      const stored = boot && boot.settings && boot.settings.repo ? boot.settings.repo : {};
      setRepo(stored);
      setForm({ platform: stored.platform || "", url: stored.url || "", defaultBranch: stored.defaultBranch || "main", testCasesUrl: stored.testCasesUrl || "", token: "" });
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    const params = { platform: form.platform, url: form.url.trim(), defaultBranch: form.defaultBranch.trim(), testCasesUrl: (form.testCasesUrl || "").trim() };
    if (form.token.trim()) params.token = form.token.trim();
    setBusy("save");
    setActionError(null);
    try {
      const stored = await api("repo.save", params);
      setRepo(stored);
      setForm(previous => ({
        ...previous, platform: stored.platform || previous.platform,
        url: stored.url || previous.url, defaultBranch: stored.defaultBranch || previous.defaultBranch, token: "",
      }));
      showToast("已保存", { tone: "ok" });
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setBusy("");
    }
  };
  const test = async () => {
    setBusy("test");
    setActionError(null);
    setTestResult(null);
    try {
      setTestResult(await api("repo.test"));
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setBusy("");
    }
  };
  const hasToken = Boolean(repo && repo.hasToken);
  const canSave = Boolean(form.platform && form.url.trim());
  return h("section", { className: "zc-col", "data-zc-id": "set.repo", "aria-label": "代码仓库与缺陷平台" },
    h("h3", { style: { margin: 0 } }, "代码仓库与缺陷平台"),
    h("p", { className: "zc-muted", style: { margin: 0 } }, "推送缺陷时会在这个仓库创建 Issue。"),
    error ? h(ErrorBox, { error, onRetry: load }) : null,
    actionError ? h(ErrorBox, { error: actionError }) : null,
    loading ? h("p", { className: "zc-muted" }, "正在读取仓库配置…") : null,
    !loading
      ? h(Fragment, null,
        h(Field, { label: "平台", required: true },
          h(Select, { value: form.platform, zcId: "set.repo.platform", placeholder: "请选择平台", ariaLabel: "平台",
            options: SETTINGS_REPO_PLATFORMS,
            onChange: event => setForm(previous => ({ ...previous, platform: event.target.value })) })),
        h(Field, { label: "仓库地址", required: true, hint: "填写仓库的网页地址，例如 https://github.com/owner/repo。" },
          h(TextInput, { value: form.url, zcId: "set.repo.url", placeholder: "https://github.com/owner/repo", ariaLabel: "仓库地址",
            onChange: event => setForm(previous => ({ ...previous, url: event.target.value })) })),
        h(Field, { label: "默认分支" },
          h(TextInput, { value: form.defaultBranch, zcId: "set.repo.defaultBranch", ariaLabel: "默认分支",
            onChange: event => setForm(previous => ({ ...previous, defaultBranch: event.target.value })) })),
        h(Field, { label: "测试用例库网址", hint: "保存后推送测试用例时自动填入，例如 https://e.gitee.com/企业名/projects/项目编号/tests/test_cases" },
          h(TextInput, { value: form.testCasesUrl || "", zcId: "set.repo.testCasesUrl", ariaLabel: "测试用例库网址", placeholder: "https://e.gitee.com/my-testing-projects/projects/928806/tests/test_cases", onChange: event => setForm(previous => ({ ...previous, testCasesUrl: event.target.value })) })),
        h(Field, { label: "访问令牌", hint: hasToken ? "已保存令牌。留空表示保持不变。" : "还没有保存访问令牌。" },
          h(TextInput, { type: "password", value: form.token, zcId: "set.repo.token", ariaLabel: "访问令牌",
            placeholder: hasToken ? "已保存，留空不变" : "填写访问令牌",
            onChange: event => setForm(previous => ({ ...previous, token: event.target.value })) })),
        h("div", { className: "zc-row" },
          h(Button, { variant: "primary", zcId: "set.repo.save", disabled: !canSave || busy === "save",
            disabledReason: canSave ? "正在保存。" : "请先选择平台并填写仓库地址。", onClick: save },
          busy === "save" ? "保存中…" : "保存"),
          h(Button, { zcId: "set.repo.test", disabled: busy === "test" || !hasToken,
            disabledReason: busy === "test" ? "正在测试连接。" : "保存访问令牌后才能测试连接。", onClick: test },
          busy === "test" ? "测试中…" : "测试连接")),
        testResult
          ? h(Notice, { tone: testResult.ok ? "ok" : "err", title: testResult.ok ? "连接成功" : "连接失败" },
            testResult.detail || (testResult.ok ? "已连通仓库。" : "没有返回失败原因。"))
          : null)
      : null);
}

function SettingsSafetyTab({ ctx }) {
  const [settings, setSettings] = useState(null);
  const [keyword, setKeyword] = useState("");
  const [hostsText, setHostsText] = useState("");
  const [timezone, setTimezone] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const apply = next => {
    const value = next && typeof next === "object" ? next : {};
    const safety = value.safety && typeof value.safety === "object" ? value.safety : {};
    setSettings(value); setHostsText((Array.isArray(safety.allowedHosts) ? safety.allowedHosts : []).join("\n"));
    setTimezone(typeof value.timezone === "string" ? value.timezone : "");
  };
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const boot = await api("app.bootstrap");
      apply(boot && boot.settings ? boot.settings : {});
    } catch (requestError) {
      setError(requestError);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  const save = async (key, patch, message) => {
    setBusy(key);
    setActionError(null);
    try {
      apply(await api("settings.update", patch));
      showToast(message || "已保存", { tone: "ok" });
      return true;
    } catch (requestError) {
      setActionError(requestError);
      return false;
    } finally {
      setBusy("");
    }
  };
  const safety = settings && settings.safety ? settings.safety : {};
  const mode = safety.allowWriteRequests || "ask";
  const keywords = Array.isArray(safety.blockedPathKeywords) ? safety.blockedPathKeywords : [];
  const gateDefault = settings && settings.gateDefault ? settings.gateDefault : "warn";
  const changeMode = value => {
    if (value === "always") { setConfirmOpen(true); return; }
    save("writeRequests", { safety: { allowWriteRequests: value } });
  };
  const confirmAlways = async () => {
    setConfirmBusy(true);
    setActionError(null);
    try {
      const preview = await api("settings.updatePreview");
      const token = preview && preview.confirmToken ? preview.confirmToken : "";
      apply(await api("settings.update", { safety: { allowWriteRequests: "always" }, confirmToken: token }));
      setConfirmOpen(false);
      showToast("已保存", { tone: "ok" });
    } catch (requestError) {
      setActionError(requestError);
      setConfirmOpen(false);
    } finally {
      setConfirmBusy(false);
    }
  };
  const addKeyword = async () => {
    const value = keyword.trim();
    if (!value) return;
    if (keywords.includes(value)) { setKeyword(""); return; }
    if (await save("keywords", { safety: { blockedPathKeywords: keywords.concat([value]) } })) setKeyword("");
  };
  const removeKeyword = value => save("keywords", {
    safety: { blockedPathKeywords: keywords.filter(item => item !== value) },
  });
  const saveHosts = () => {
    const list = hostsText.split(/[,，\n]/).map(item => item.trim()).filter(Boolean);
    save("hosts", { safety: { allowedHosts: Array.from(new Set(list)) } });
  };
  return h("section", { className: "zc-col zc-settings-scroll-pad", "data-zc-id": "set.safety", "aria-label": "安全规则" },
    h("h3", { style: { margin: 0 } }, "安全规则"),
    error ? h(ErrorBox, { error, onRetry: load }) : null,
    actionError ? h(ErrorBox, { error: actionError }) : null,
    loading ? h("p", { className: "zc-muted" }, "正在读取安全规则…") : null,
    !loading
      ? h(Fragment, null,
        h("div", { className: "zc-col" },
          h("span", { className: "zc-field__label-text" }, "写请求策略"),
          h("div", { className: "zc-row" }, SETTINGS_WRITE_MODES.map(item => h(RadioOption, {
            key: item.value, name: "zc-safety-write", value: item.value,
            zcId: `set.safety.writeRequests.${item.value}`, checked: mode === item.value,
            onChange: () => changeMode(item.value),
          }, item.label))),
          h("p", { className: "zc-field__hint" },
            "「每次询问」会在发送写入请求前弹确认框；「总是允许」会直接发送，请只在你信任被测系统时使用。")),
        h("div", { className: "zc-col" },
          h("span", { className: "zc-field__label-text" }, "额外拦截的路径关键词"),
          h("p", { className: "zc-field__hint" }, "命中这些关键词的接口会被直接跳过。"),
          h("div", { className: "zc-inline-input-row" },
            h(TextInput, { value: keyword, zcId: "set.safety.keywords", placeholder: "输入关键词后按回车添加",
              ariaLabel: "额外拦截的路径关键词", onChange: event => setKeyword(event.target.value),
              onKeyDown: event => { if (event.key !== "Enter") return; event.preventDefault(); addKeyword(); } }),
            h(Button, { zcId: "set.safety.keywords.add", disabled: !keyword.trim(),
              disabledReason: "请先输入关键词。", onClick: addKeyword }, "添加")),
          keywords.length > 0 ? h("div", { className: "zc-row" }, keywords.map(item => h("span", {
            key: item, className: "zc-chip", "data-zc-id": "set.safety.keywords.tag",
          }, item, h(Button, { variant: "text", zcId: "set.safety.keywords.remove",
            ariaLabel: `删除关键词 ${item}`, onClick: () => removeKeyword(item) }, "×"))))
            : h("p", { className: "zc-muted" }, "还没有添加关键词。")),
        h("div", { className: "zc-col" },
          h("span", { className: "zc-field__label-text" }, "允许请求的主机"),
          h("p", { className: "zc-field__hint" },
            "默认只允许项目里配置的前端与后端地址所在的主机。每行一个，也可以用逗号分隔。"),
          h("textarea", {
            className: "zc-input zc-mono", rows: 3, value: hostsText, "data-zc-id": "set.safety.hosts",
            "aria-label": "允许请求的主机", onChange: event => setHostsText(event.target.value),
          }),
          h("div", { className: "zc-row" },
            h(Button, { zcId: "set.safety.hosts.save", onClick: saveHosts }, "保存主机"))),
        h("div", { className: "zc-row" },
          h("span", { className: "zc-field__label-text", style: { minWidth: "120px" } }, "新项目默认门禁"),
          h(Select, { value: gateDefault, zcId: "set.safety.gateDefault", options: SETTINGS_GATE_MODES,
            ariaLabel: "新项目默认门禁",
            onChange: event => save("gateDefault", { gateDefault: event.target.value }) })),
        h("div", { className: "zc-inline-input-row" },
          h("span", { className: "zc-field__label-text", style: { minWidth: "100px" } }, "时区"),
          h(TextInput, { value: timezone, zcId: "set.safety.timezone", placeholder: "跟随系统，例如 Asia/Shanghai",
            ariaLabel: "时区", onChange: event => setTimezone(event.target.value) }),
          h(Button, { zcId: "set.safety.timezone.save", disabled: busy === "timezone",
            disabledReason: "正在保存时区。", onClick: () => save("timezone", { timezone: timezone.trim() }) },
          "保存时区")))
      : null,
    h(ConfirmDialog, {
      open: confirmOpen, title: "总是允许写请求", danger: true, confirmText: "确认", busy: confirmBusy,
      zcId: "set.safety.confirm",
      description: "总是允许会不经过确认就发送写入请求，可能修改被测系统的数据。确定吗？",
      onCancel: () => setConfirmOpen(false), onConfirm: confirmAlways,
    }));
}

/** 添加 / 编辑自配模型：Base URL 与模型 ID 不在卡片里返回，编辑时单独读取。 */
function ModelEditDialog(props) {
  const { open, model, onClose, onSaved } = props || {};
  const isEdit = Boolean(model && model.id);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", baseUrl: "", model: "", apiKey: "", tokens: "", reset: "none" });
  const fill = data => setForm({
    name: data && data.name ? data.name : "",
    baseUrl: data && data.baseUrl ? data.baseUrl : "",
    model: data && data.model ? data.model : "",
    apiKey: "",
    tokens: data && data.limit && data.limit.tokens > 0 ? String(data.limit.tokens) : "",
    reset: data && data.limit && data.limit.reset ? data.limit.reset : "none",
  });
  useEffect(() => {
    if (!open) return undefined;
    setError(null); setDetail(null); setLoading(false);
    if (!isEdit) { fill(null); return undefined; }
    let cancelled = false;
    setLoading(true);
    api("models.getCustom", { id: model.id })
      .then(data => {
        if (cancelled) return;
        setDetail(data);
        fill(data);
      })
      .catch(requestError => {
        if (!cancelled) setError(requestError);
      })
      .then(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [open, isEdit, model && model.id]);
  const save = async () => {
    const name = form.name.trim();
    const baseUrl = form.baseUrl.trim();
    const modelId = form.model.trim();
    if (!name || !baseUrl || !modelId) {
      setError(new ZcApiError("BAD_INPUT", "名称、Base URL 与模型 ID 都要填写。", "补全后再保存。"));
      return;
    }
    const params = {
      op: "save", name, baseUrl, model: modelId,
      limit: { tokens: Math.max(0, Number(form.tokens) || 0), reset: form.reset },
    };
    if (isEdit) params.id = model.id;
    if (form.apiKey.trim()) params.apiKey = form.apiKey.trim();
    setSaving(true);
    setError(null);
    try {
      const result = await api("models.updateCustom", params);
      showToast("已保存", { tone: "ok" });
      if (typeof onSaved === "function") onSaved(result);
      onClose();
    } catch (requestError) {
      setError(requestError);
    } finally {
      setSaving(false);
    }
  };
  const masked = detail && detail.apiKeyMasked ? detail.apiKeyMasked : "";
  const footer = h(Fragment, null,
    h(Button, { zcId: "set.models.edit.cancel", onClick: onClose, disabled: saving, disabledReason: "正在保存。" }, "取消"),
    h(Button, {
      variant: "primary", zcId: "set.models.edit.save", onClick: save,
      disabled: saving || loading, disabledReason: saving ? "正在保存。" : "正在读取模型配置。",
    }, saving ? "保存中…" : "保存"));
  return h(Dialog, {
    open: Boolean(open), title: isEdit ? "编辑自配模型" : "添加自配模型",
    onClose, width: 560, footer, zcId: "set.models.edit",
  },
  loading ? h("p", { className: "zc-muted" }, "正在读取模型配置…") : null,
  error ? h(ErrorBox, { error }) : null,
  h(Field, { label: "名称", required: true },
    h(TextInput, {
      ariaLabel: "名称", value: form.name, maxLength: 40, zcId: "set.models.edit.name",
      onChange: event => setForm(previous => ({ ...previous, name: event.target.value })),
    })),
  h(Field, { label: "Base URL", required: true, hint: "以 http:// 或 https:// 开头的服务地址。" },
    h(TextInput, {
      ariaLabel: "Base URL", value: form.baseUrl, zcId: "set.models.edit.baseUrl", placeholder: "https://api.example.com/v1",
      onChange: event => setForm(previous => ({ ...previous, baseUrl: event.target.value })),
    })),
  h(Field, { label: "模型 ID", required: true, hint: "由服务商提供，例如 deepseek-chat。" },
    h(TextInput, {
      ariaLabel: "模型 ID", value: form.model, zcId: "set.models.edit.model",
      onChange: event => setForm(previous => ({ ...previous, model: event.target.value })),
    })),
  h(Field, { label: "API Key", hint: masked ? `当前：${masked}` : "只保存在本机加密凭据里，不会返回明文。" },
    h(TextInput, {
      ariaLabel: "API Key", type: "password", value: form.apiKey, zcId: "set.models.edit.apiKey",
      placeholder: masked ? "已保存，留空不变" : "填写服务商提供的 API Key",
      onChange: event => setForm(previous => ({ ...previous, apiKey: event.target.value })),
    })),
  h("div", { className: "zc-row" },
    h(Field, { label: "用量上限（tokens）", hint: "0 表示不设上限。" },
      h(TextInput, {
        ariaLabel: "用量上限（tokens）", value: form.tokens, type: "number", inputMode: "numeric", zcId: "set.models.edit.limit",
        onChange: event => setForm(previous => ({ ...previous, tokens: event.target.value })),
      })),
    h(Field, { label: "上限周期" },
      h(Select, {
        ariaLabel: "上限周期", value: form.reset, zcId: "set.models.edit.limit.reset", options: SETTINGS_LIMIT_RESETS,
        onChange: event => setForm(previous => ({ ...previous, reset: event.target.value })),
      }))));
}
