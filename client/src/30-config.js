// T28 配置页（S1）：项目表单、源码选择、连接检查、策略设置与保存入口。
// 源文件由构建脚本拼进同一个 factory 作用域，不写 import/export。
/** S1 标题行的「保存」按钮通过这个文件级引用提交表单，20-shell 不参与。 */
var CONFIG_FORM_REF = { submit: null };
/** 表单状态：标题行的「保存」按钮据此显示未保存提示与可用条件。 */
var zcConfigState = { ready: false, dirty: false, valid: false, saving: false };
var zcConfigListeners = [];
function publishConfigState(patch) {
  zcConfigState = { ...zcConfigState, ...patch };
  zcConfigListeners.slice().forEach(listener => listener(zcConfigState));
}
function useConfigState() {
  const [state, setState] = useState(zcConfigState);
  useEffect(() => {
    zcConfigListeners.push(setState); setState(zcConfigState);
    return () => { zcConfigListeners = zcConfigListeners.filter(listener => listener !== setState); };
  }, []);
  return state;
}
var LOGIN_SOURCE_LABELS = Object.freeze({ manual: "手动填写", probe: "探测得到", scan: "接口扫描识别" });
var GATE_OPTIONS = Object.freeze([
  { value: "warn", label: "仅提示", hint: "接口测试有失败时，评审照常进行，报告中标注风险。" },
  { value: "strict", label: "严格", hint: "接口测试有失败时，必须填写放行理由才能评审。" },
  { value: "off", label: "关闭", hint: "不看接口测试结果。" },
]);
var CASE_MODE_OPTIONS = Object.freeze([
  { value: "fast", label: "快速", hint: "每个页面调用一次模型，速度快、花费少。" },
  { value: "deep", label: "深度", hint: "模型会自己读取源码文件再写用例，更贴近真实逻辑，耗时和花费是快速模式的 3～5 倍。" },
]);
/** 把 project.get 的返回摊平成表单值；数字字段用字符串保存，方便编辑。 */
function configValuesFrom(initial) {
  const project = initial && typeof initial === "object" ? initial : {};
  const target = project.target || {}; const login = target.login || {};
  const policy = project.policy || {}; const source = project.source || {};
  return {
    name: project.name || "", sourceKind: source.kind === "zip" ? "zip" : "dir",
    sourcePath: source.path || "", uploadId: "", uploadName: "", uploadSize: 0,
    uploadPercent: 0, uploadBusy: false, uploadError: "",
    frontendUrl: target.frontendUrl || "", backendUrl: target.backendUrl || "",
    username: login.username || "", password: "",
    setupText: setupTextOf(target.setup), loginPath: login.path || "", loginMode: login.mode === "form" ? "form" : "json",
    loginSource: login.source || "manual", gate: policy.gate || "warn",
    caseMode: policy.caseMode === "deep" ? "deep" : "fast",
    reviewTimeoutSec: String(typeof policy.reviewTimeoutSec === "number" ? policy.reviewTimeoutSec : 60),
    retries: String(typeof policy.retries === "number" ? policy.retries : 1),
    autoLogin: policy.autoLogin !== false,
  };
}
function isHttpUrlText(value) {
  try {
    const url = new URL(String(value).trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch (error) {
    // 解析失败就是地址不合法，由调用方转成字段错误。
    return false;
  }
}
/** 与后端一致：Windows 盘符、UNC 路径或 POSIX 绝对路径。 */
function isAbsoluteDirPath(value) {
  const text = String(value).trim(); if (!text) return false;
  if (/^[a-zA-Z]:[\\/]/.test(text) || text.startsWith("\\\\")) return true;
  return text.startsWith("/");
}
function validateConfigValues(values, mode) {
  const errors = {};
  const name = values.name.trim();
  if (!name) errors.name = "请填写项目名称。";
  else if ([...name].length > 40) errors.name = "项目名称最多 40 个字符。";
  if (!isHttpUrlText(values.frontendUrl)) errors.frontendUrl = "前端地址必须以 http:// 或 https:// 开头。";
  if (values.backendUrl.trim() && !isHttpUrlText(values.backendUrl)) {
    errors.backendUrl = "后端地址必须以 http:// 或 https:// 开头，或留空。";
  }
  if (mode === "create") {
    if (values.sourceKind === "zip" && !values.uploadId) errors.sourcePath = "请先上传源码 ZIP 文件。";
    else if (values.sourceKind !== "zip" && !values.sourcePath.trim()) errors.sourcePath = "请选择源码目录。";
    else if (values.sourceKind !== "zip" && !isAbsoluteDirPath(values.sourcePath)) {
      errors.sourcePath = "源码目录必须是绝对路径。";
    }
  }
  const timeout = Number(values.reviewTimeoutSec);
  if (!Number.isInteger(timeout) || timeout < 5 || timeout > 600) {
    errors.reviewTimeoutSec = "单条用例超时必须是 5～600 之间的整数。";
  }
  const retries = Number(values.retries);
  if (!Number.isInteger(retries) || retries < 0 || retries > 3) {
    errors.retries = "失败重试次数必须是 0～3 之间的整数。";
  }
  return { errors, valid: Object.keys(errors).length === 0 };
}
/** 创建与更新使用不同的参数结构（见 6.4 节）。 */
function configPayload(values, mode) {
  const frontendUrl = values.frontendUrl.trim();
  const backendUrl = values.backendUrl.trim();
  if (mode === "create") {
    const payload = {
      name: values.name.trim(),
      source: values.sourceKind === "zip"
        ? { kind: "zip", uploadId: values.uploadId }
        : { kind: "dir", path: values.sourcePath.trim() },
      frontendUrl, backendUrl, username: values.username.trim(),
    };
    if (values.password) payload.password = values.password;
    return payload;
  }
  const patch = {
    name: values.name.trim(),
    target: {
      frontendUrl, backendUrl,
      login: { username: values.username.trim(), path: values.loginPath.trim(), mode: values.loginMode }, setup: setupActionsOfText(values.setupText),
    },
    policy: {
      gate: values.gate, caseMode: values.caseMode,
      reviewTimeoutSec: Number(values.reviewTimeoutSec), retries: Number(values.retries),
      autoLogin: Boolean(values.autoLogin),
    },
  };
  if (values.password) patch.password = values.password;
  return patch;
}
/** 解析上传路由的 { ok, data } / { ok, error } 响应。 */
function parseUploadResponse(request) {
  let body = null;
  try {
    body = JSON.parse(request.responseText || "{}");
  } catch (error) {
    return { ok: false, message: "上传失败：服务器返回的内容无法解析，请重试。" };
  }
  if (body && body.ok === true && body.data && body.data.uploadId) return { ok: true, data: body.data };
  const detail = body && body.error ? body.error : {};
  return { ok: false, message: apiErrorMessage(new ZcApiError(
    detail.code || "INTERNAL", detail.message || "上传没有成功，请重试。", detail.hint || "", request.status,
  )) };
}
/** 单选按钮：复用 zc-check 样式，原生 input 保证键盘可用。 */
function RadioOption({ name, value, checked, onChange, disabled, zcId, children }) {
  return h("label", { className: "zc-check" },
    h("input", {
      type: "radio", className: "zc-check__input", name, value, checked: Boolean(checked),
      disabled: Boolean(disabled), "data-zc-id": zcId, onChange: disabled ? undefined : onChange,
    }),
    h("span", { className: "zc-check__label" }, children));
}
function ConfigSection({ title, hint, children }) {
  return h("section", { className: "zc-card-section" },
    h("h3", { className: "zc-card-section__title" }, title),
    hint ? h("p", { className: "zc-field__hint" }, hint) : null,
    h("div", { className: "zc-col" }, children));
}
function ConnectionRow(props) {
  const { label, text, detail, bad } = props || {};
  return h("div", { className: "zc-row", "data-zc-id": "cfg.connection.row" },
    h("span", { className: "zc-field__label-text" }, label),
    h("span", { className: bad ? "zc-field__error" : "zc-muted" }, text),
    detail ? h("span", { className: "zc-field__error" }, detail) : null);
}

/** 连接检查的三行结果；只有失败行用错误色，并把建议一起显示。 */
function connectionRows(result, initial) {
  if (!result) {
    const last = initial && initial.target && initial.target.login ? initial.target.login.lastCheck : null;
    const text = last
      ? `上次检查：${formatTime(last.at)} · ${last.ok ? "登录成功" : "登录失败"}${last.detail ? ` · ${last.detail}` : ""}`
      : "还没检查过连接。建议先测试连接，确认地址与账号有效。";
    return [h("p", { key: last ? "last" : "none", className: "zc-muted" }, text)];
  }
  const frontend = result.frontend || {};
  const backend = result.backend;
  const login = result.login;
  const rows = [h(ConnectionRow, {
    key: "frontend", label: "前端", bad: frontend.ok !== true,
    text: frontend.ok === true ? `可访问 · HTTP ${frontend.status || "—"} · ${frontend.ms || 0} ms` : "无法访问",
    detail: frontend.ok === true ? "" : (frontend.detail || "请确认前端地址正确、服务已启动。"),
  })];
  rows.push(backend
    ? h(ConnectionRow, {
      key: "backend", label: "后端", bad: backend.ok !== true,
      text: backend.ok === true ? `可访问 · HTTP ${backend.status || "—"} · ${backend.ms || 0} ms` : `无法访问（HTTP ${backend.status || "—"}）`,
      detail: backend.ok === true ? "" : "请确认后端服务已启动、地址正确。",
    })
    : h(ConnectionRow, { key: "backend", label: "后端", text: "未填写后端地址（接口测试需要）" }));
  rows.push(login
    ? h(ConnectionRow, {
      key: "login", label: "登录", bad: login.ok !== true,
      text: login.ok === true ? `成功 · POST ${login.path || "/"}` : "登录失败",
      detail: login.ok === true ? "" : (login.detail || "请核对用户名密码，或手动填写登录接口。"),
    })
    : h(ConnectionRow, { key: "login", label: "登录", text: "没有填写用户名或没有保存密码，跳过登录检查。" }));
  return rows;
}
function ProjectForm({ initial, mode, onSubmit, onCancel, formRef, ctx, onTestConnection }) {
  const isCreate = mode === "create";
  const [values, setValues] = useState(() => configValuesFrom(initial));
  const [errors, setErrors] = useState({}); const [topError, setTopError] = useState(null);
  const [saving, setSaving] = useState(false); const [dirty, setDirty] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false); const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState(null); const [checkError, setCheckError] = useState(null);
  const fileRef = useRef(null);
  const baselineRef = useRef(JSON.stringify(configValuesFrom(initial)));
  const projectId = initial && initial.id ? initial.id : "";
  const update = changes => setValues(previous => ({ ...previous, ...changes }));
  const validation = validateConfigValues(values, mode);

  useEffect(() => {
    const next = configValuesFrom(initial);
    setValues(next);
    baselineRef.current = JSON.stringify(next);
    setDirty(false); setErrors({}); setTopError(null); setCheckResult(null); setCheckError(null);
  }, [initial && initial.id, initial && initial.updatedAt, mode]);
  useEffect(() => { setDirty(JSON.stringify(values) !== baselineRef.current); }, [values]);
  useEffect(() => {
    if (formRef !== CONFIG_FORM_REF) return undefined;
    publishConfigState({ ready: true, dirty, valid: validation.valid, saving });
    return undefined;
  }, [formRef, dirty, validation.valid, saving]);
  useEffect(() => {
    if (formRef !== CONFIG_FORM_REF) return undefined;
    return () => { publishConfigState({ ready: false, dirty: false, valid: false, saving: false }); };
  }, [formRef]);
  const showFieldError = field => {
    const report = validateConfigValues(values, mode);
    setErrors(previous => ({ ...previous, [field]: report.errors[field] || "" }));
  };
  const submit = async () => {
    const report = validateConfigValues(values, mode);
    setErrors(report.errors);
    setTopError(null);
    if (!report.valid) return;
    setSaving(true);
    try {
      const result = await onSubmit(configPayload(values, mode));
      if (result && result.ok) {
        baselineRef.current = JSON.stringify(values);
        setDirty(false);
      } else if (result) {
        setTopError(result.error || "保存没有成功，请重试。");
        if (result.field) setErrors(previous => ({ ...previous, [result.field]: result.error }));
      }
    } catch (error) {
      setTopError(error);
    } finally {
      setSaving(false);
    }
  };
  if (formRef) formRef.submit = submit;
  useEffect(() => () => { if (formRef) formRef.submit = null; }, [formRef]);

  const runCheck = async () => {
    if (typeof onTestConnection !== "function") return;
    setChecking(true); setCheckError(null);
    try {
      const result = await onTestConnection();
      setCheckResult(result || null);
      if (result && result.login && result.login.ok) {
        update({
          loginPath: result.login.path || values.loginPath,
          loginMode: result.login.mode === "form" ? "form" : "json",
          loginSource: "probe",
        });
      }
    } catch (error) {
      setCheckError(error);
    } finally {
      setChecking(false);
    }
  };

  const uploadZip = file => {
    const updateUpload = patch => setValues(previous => ({ ...previous, ...patch }));
    updateUpload({
      uploadBusy: true, uploadPercent: 0, uploadError: "", uploadId: "",
      uploadName: file.name, uploadSize: file.size,
    });
    const request = new XMLHttpRequest();
    request.open("POST", "/api/dumate-case-upload", true);
    request.setRequestHeader("X-Zhice-Upload-Name", encodeURIComponent(file.name));
    request.upload.onprogress = event => {
      if (!event.lengthComputable) return;
      updateUpload({ uploadPercent: Math.min(99, Math.round((event.loaded / event.total) * 100)) });
    };
    request.onload = () => {
      const parsed = parseUploadResponse(request);
      if (!parsed.ok) { updateUpload({ uploadBusy: false, uploadPercent: 0, uploadError: parsed.message }); return; }
      updateUpload({
        uploadBusy: false, uploadPercent: 100, uploadError: "", uploadId: parsed.data.uploadId,
        uploadName: parsed.data.fileName || file.name, uploadSize: parsed.data.sizeBytes || file.size,
      });
    };
    request.onerror = () => updateUpload({
      uploadBusy: false, uploadPercent: 0,
      uploadError: "上传失败：连接不到智测工坊后端，请确认插件已启用后重试。",
    });
    request.send(file);
  };

  const onFileChange = event => {
    const file = event && event.target && event.target.files ? event.target.files[0] : null;
    if (file) uploadZip(file);
    if (event && event.target) event.target.value = "";
  };

  const hasPassword = Boolean(initial && initial.target && initial.target.login && initial.target.login.hasPassword);
  const passwordHint = isCreate
    ? "可以留空。"
    : (hasPassword ? "已保存密码；不修改就留空。" : "还没有保存密码，可留空。");
  const passwordPlaceholder = isCreate || !hasPassword ? "填写密码（可选）" : "已保存，留空不变";
  const textField = (label, field, zcId, placeholder, extra = {}) => h(Field, {
    label, error: errors[field], required: extra.required === true, hint: extra.hint,
  }, h(TextInput, {
    value: values[field], zcId, placeholder, maxLength: extra.maxLength, ariaLabel: label,
    onChange: event => update({ [field]: event.target.value }), onBlur: () => showFieldError(field),
  }));
  const numberField = (label, field, zcId) => h(Field, { label, error: errors[field] },
    h(TextInput, {
      type: "number", inputMode: "numeric", value: values[field], zcId, ariaLabel: label,
      onChange: event => update({ [field]: event.target.value }),
    }));
  const radioGroup = (title, id, name, field, options) => h("div", { className: "zc-field" },
    h("span", { className: "zc-field__label-text" }, title),
    h("div", { className: "zc-row", "data-zc-id": id }, options.map(option => h(RadioOption, {
      key: option.value, name, value: option.value, zcId: `cfg.${field}.${option.value}`,
      checked: values[field] === option.value, onChange: () => update({ [field]: option.value }),
    }, option.label))),
    h("p", { className: "zc-field__hint" },
      (options.find(item => item.value === values[field]) || options[0]).hint));

  const sourceSection = h(ConfigSection, { title: "源码" }, isCreate ? [
    h("div", { className: "zc-row", key: "kind" },
      h(RadioOption, { name: "zc-source-kind", value: "dir", zcId: "cfg.sourceKind.dir",
        checked: values.sourceKind === "dir", onChange: () => update({ sourceKind: "dir" }) }, "本机目录"),
      h(RadioOption, { name: "zc-source-kind", value: "zip", zcId: "cfg.sourceKind.zip",
        checked: values.sourceKind === "zip", onChange: () => update({ sourceKind: "zip" }) }, "上传 ZIP")),
    values.sourceKind === "dir"
      ? h("div", { className: "zc-field", key: "dir" },
        h("span", { className: "zc-field__label-text" }, "目录路径"),
        h("div", { className: "zc-inline-input-row" },
          h(TextInput, { value: values.sourcePath, zcId: "cfg.sourcePath", ariaLabel: "源码目录", placeholder: "例如 D:\\code\\shop-admin",
            onChange: event => update({ sourcePath: event.target.value }), onBlur: () => showFieldError("sourcePath") }),
          h(Button, { zcId: "cfg.pickDir", onClick: () => setPickerOpen(true) }, "选择…")),
        errors.sourcePath ? h("p", { className: "zc-field__error" }, errors.sourcePath) : null)
      : h("div", { className: "zc-field", key: "zip" },
        h("span", { className: "zc-field__label-text" }, "源码 ZIP"),
        h("div", { className: "zc-row" },
          h(Button, { zcId: "cfg.uploadZip", disabled: values.uploadBusy, disabledReason: "正在上传，请稍候。",
            onClick: () => { if (fileRef.current) fileRef.current.click(); } },
          values.uploadBusy ? "上传中…" : "选择文件…"),
          h("input", { ref: fileRef, type: "file", accept: ".zip,application/zip", style: { display: "none" },
            "data-zc-id": "cfg.uploadFile", onChange: onFileChange })),
        values.uploadBusy ? h(ProgressBar, { done: values.uploadPercent, total: 100, label: `上传进度 ${values.uploadPercent}%` }) : null,
        values.uploadId ? h("p", { className: "zc-muted" }, `已上传：${values.uploadName} ${formatBytes(values.uploadSize)}`) : null,
        values.uploadError ? h("p", { className: "zc-field__error" }, values.uploadError) : null,
        errors.sourcePath ? h("p", { className: "zc-field__error" }, errors.sourcePath) : null,
        h("p", { className: "zc-field__hint" }, "上传后会自动解压，单个 ZIP 不超过 1 GiB。")),
  ] : [
    h("div", { className: "zc-field", key: "path" },
      h("span", { className: "zc-field__label-text" }, "源码目录（不可修改）"),
      h("div", { className: "zc-readonly-box", "data-zc-id": "cfg.sourcePath" }, values.sourcePath || "—")),
  ]);

  const accountFields = h("div", { className: "zc-grid-2" },
    h(Field, { label: "用户名", hint: "可选，用于需要登录的系统。" },
      h(TextInput, { value: values.username, zcId: "cfg.username", ariaLabel: "用户名", placeholder: "输入测试账号",
        onChange: event => update({ username: event.target.value }) })),
    h(Field, { label: "密码", hint: passwordHint },
      h(TextInput, { type: "password", value: values.password, zcId: "cfg.password", ariaLabel: "密码",
        placeholder: passwordPlaceholder, onChange: event => update({ password: event.target.value }) })));

  return h("div", { className: "zc-stack zc-config-layout" },
    topError ? h(Notice, { tone: "err", title: "保存没有成功" }, apiErrorMessage(topError)) : null,
    h(ConfigSection, { title: "基本信息" },
      textField("项目名称", "name", "cfg.name", "输入项目名称", { required: true, maxLength: 40 }),
      isCreate
        ? textField("前端地址", "frontendUrl", "cfg.frontendUrl", "http://127.0.0.1:5173", { required: true })
        : h("div", { className: "zc-grid-2" },
          textField("前端地址", "frontendUrl", "cfg.frontendUrl", "http://127.0.0.1:5173", { required: true }),
          textField("后端地址", "backendUrl", "cfg.backendUrl", "http://127.0.0.1:8080",
            { hint: "可选，填了才启用接口扫描。" }))),
    sourceSection,
    isCreate
      ? h("details", { className: "zc-details" },
        h("summary", { className: "zc-details__summary" }, "选填：后端地址与测试账号"),
        h("div", { className: "zc-col" },
          textField("后端地址", "backendUrl", "cfg.backendUrl", "http://127.0.0.1:8080",
            { hint: "可选。填写后接口测试才能扫描并发送请求。" }),
          accountFields))
      : h(Fragment, null,
        h(ConfigSection, { title: "测试账号" }, accountFields),
        h(ConfigSection, { title: "连接状态" },
          h("div", { className: "zc-row" },
            h(Button, { zcId: "cfg.testConnection", onClick: runCheck, disabled: checking,
              disabledReason: "正在检查，请稍候。" }, checking ? "检查中…" : "测试连接")),
          ...connectionRows(checkResult, initial),
          checkError ? h(ErrorBox, { key: "check-error", error: checkError }) : null),
        h("details", { className: "zc-details" },
          h("summary", { className: "zc-details__summary" }, "高级选项（登录接口、门禁与超时策略）"),
          h("div", { className: "zc-stack" },
            h(SetupEditor, { value: values.setupText, onChange: next => update({ setupText: next }) }),
            h("div", { className: "zc-grid-2" },
              h(Field, { label: "登录接口", hint: `来源：${LOGIN_SOURCE_LABELS[values.loginSource] || LOGIN_SOURCE_LABELS.manual}` },
                h(TextInput, { value: values.loginPath, zcId: "cfg.loginPath", ariaLabel: "登录接口", placeholder: "/api/auth/login",
                  onChange: event => update({ loginPath: event.target.value }) })),
              h(Field, { label: "登录方式" },
                h(Select, { value: values.loginMode, zcId: "cfg.loginMode", ariaLabel: "登录方式",
                  options: [{ value: "json", label: "JSON" }, { value: "form", label: "表单" }],
                  onChange: event => update({ loginMode: event.target.value }) }))),
            radioGroup("门禁", "cfg.gate", "zc-gate", "gate", GATE_OPTIONS),
            radioGroup("用例模式", "cfg.caseMode", "zc-case-mode", "caseMode", CASE_MODE_OPTIONS),
            h("div", { className: "zc-row" },
              numberField("单条用例超时（秒）", "reviewTimeoutSec", "cfg.reviewTimeout"),
              numberField("失败重试（次）", "retries", "cfg.retries"),
              h(Field, { label: "自动登录" },
                h(Switch, { checked: values.autoLogin, zcId: "cfg.autoLogin", ariaLabel: "自动登录",
                  onChange: next => update({ autoLogin: next }) }, values.autoLogin ? "开" : "关")))))),
    pickerOpen ? h(DirectoryPickerDialog, {
      open: true, initialPath: values.sourcePath, onClose: () => setPickerOpen(false),
      onPick: path => { setPickerOpen(false); update({ sourcePath: path, sourceKind: "dir" }); },
    }) : null);
}
function configSaveError(error) {
  const text = apiErrorMessage(error);
  if (error && error.code === "BAD_INPUT") {
    if (text.includes("项目名称")) return { ok: false, error: text, field: "name" };
    if (text.includes("前端地址")) return { ok: false, error: text, field: "frontendUrl" };
    if (text.includes("后端地址")) return { ok: false, error: text, field: "backendUrl" };
    if (text.includes("密码")) return { ok: false, error: text, field: "password" };
    if (text.includes("登录")) return { ok: false, error: text, field: "loginPath" };
  }
  return { ok: false, error: text };
}
function ConfigPage({ project, refreshToken, openTask, onNavigateStep, onOpenSettings, onComplete, ctx }) {
  const projectId = project && project.id ? project.id : "";
  const [data, setData] = useState(project || null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true); const [reloadToken, setReloadToken] = useState(0);
  useEffect(() => {
    if (!projectId) { setData(null); setLoading(false); return undefined; }
    let cancelled = false;
    setLoading(true);
    api("project.get", { projectId }).then(result => {
      if (cancelled) return;
      setData(result); setError(null); setLoading(false);
    }).catch(requestError => {
      if (cancelled) return;
      setError(requestError); setLoading(false);
    });
    return () => { cancelled = true; };
  }, [projectId, refreshToken, reloadToken]);
  const save = useCallback(async payload => {
    if (!projectId) return { ok: false, error: "缺少项目信息，请刷新页面后重试。" };
    try {
      const updated = await api("project.update", { projectId, patch: payload });
      setData(updated); setError(null);
      showToast("已保存", { tone: "ok" });
      if (typeof onComplete === "function") onComplete();
      return { ok: true };
    } catch (requestError) {
      return configSaveError(requestError);
    }
  }, [projectId, onComplete]);
  const testConnection = useCallback(async () => {
    if (!projectId) throw new ZcApiError("BAD_INPUT", "缺少项目信息。", "请刷新页面后重试。");
    return await api("project.testConnection", { projectId });
  }, [projectId]);
  const configState = useConfigState();
  useEffect(() => {
    if (!configState.dirty || typeof window === "undefined") return undefined;
    const onBeforeUnload = event => {
      event.preventDefault(); event.returnValue = "有未保存的修改"; return event.returnValue;
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [configState.dirty]);
  if (!projectId) return h(Empty, { title: "没有可配置的项目", description: "请先在左侧新建或选择一个项目。" });
  if ((loading && !data) || (data && data.id !== projectId)) {
    return h(Empty, { title: "正在读取项目配置", description: "正在读取这个项目的设置和最近一次连接检查结果。" });
  }
  if (error && !data) return h(ErrorBox, { error, onRetry: () => setReloadToken(value => value + 1) });
  if (!data) return h(Empty, { title: "没有可配置的项目", description: "请先在左侧新建或选择一个项目。" });
  return h("div", { className: "zc-stack" },
    error ? h(ErrorBox, { error, onRetry: () => setReloadToken(value => value + 1) }) : null,
    h(ProjectForm, {
      key: `${data.id}:${data.updatedAt}`, initial: data, mode: "edit", onSubmit: save,
      onCancel: null, formRef: CONFIG_FORM_REF, ctx, onTestConnection: testConnection,
    }));
}
STEP_PAGES.config = ConfigPage;
STEP_ACTIONS.config = function ConfigActions({ project, onComplete }) {
  const state = useConfigState();
  const save = () => { if (typeof CONFIG_FORM_REF.submit === "function") CONFIG_FORM_REF.submit(); };
  const disabledReason = !state.ready
    ? "配置还在载入。"
    : (state.saving ? "正在保存，请稍候。" : "请先填写必填项：项目名称、前端地址、源码。");
  return h(Fragment, null,
    state.dirty
      ? h("span", { className: "zc-muted", "data-zc-id": "cfg.dirty", style: { color: "var(--zc-warn)" } }, "有未保存的修改")
      : null,
    h(Button, {
      variant: "primary", zcId: "cfg.save", onClick: save,
      disabled: !state.ready || state.saving || !state.valid, disabledReason,
    }, state.saving ? "保存中…" : "保存"));
};
