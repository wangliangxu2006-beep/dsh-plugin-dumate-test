// 30b · 配置页的两块折叠区：「接口登录（可选）」与「高级选项（门禁与超时策略）」。
// 从 30-config.js 拆出来（那边正好 500 行上限，R7）；仍共享同一个 factory 作用域。

/** 当前登录方式的一句话结论：没填接口地址就按页面登录，不猜。 */
function loginModeSummaryOf(loginPath, loginMode) {
  const path = String(loginPath || "").trim();
  if (!path) return "当前：页面登录（执行器会打开登录页填账号密码）；填了下面的接口地址就改为接口登录。";
  return "当前：接口登录（POST " + path + "，" + (loginMode === "form" ? "form-urlencoded 表单" : "JSON body") + "）。";
}

/** 接口登录：只有「没有前端登录页、只能调接口拿凭据」的系统才需要填。 */
function ConfigLoginSection(props) {
  const { values, update } = props || {};
  return h("details", { className: "zc-details", "data-zc-id": "cfg.loginSection" },
    h("summary", { className: "zc-details__summary" }, "接口登录（可选：被测系统没有登录页时才需要）"),
    h("div", { className: "zc-col" },
      h("p", { className: "zc-muted" }, "留空就是页面登录：执行器自己打开登录页、填下面的账号密码。只有被测系统没有登录页、只能调接口换 token 时，才填这里的地址与请求体格式。"),
      h("p", { className: "zc-field__hint", "data-zc-id": "cfg.loginSummary" }, loginModeSummaryOf(values.loginPath, values.loginMode)),
      h("div", { className: "zc-grid-2" },
        h(Field, { label: "接口登录地址", hint: `相对前端地址，例如 /api/auth/login；来源：${LOGIN_SOURCE_LABELS[values.loginSource] || LOGIN_SOURCE_LABELS.manual}` },
          h(TextInput, {
            value: values.loginPath, zcId: "cfg.loginPath", ariaLabel: "接口登录地址", placeholder: "/api/auth/login",
            onChange: event => update({ loginPath: event.target.value }),
          })),
        h(Field, { label: "请求体格式", hint: "按接口要求选；它只决定请求怎么编码，不是“要不要登录”。" },
          h(Select, {
            value: values.loginMode, zcId: "cfg.loginMode", ariaLabel: "请求体格式",
            options: [{ value: "json", label: "JSON body" }, { value: "form", label: "表单（form-urlencoded）" }],
            onChange: event => update({ loginMode: event.target.value }),
          }))),
      String(values.loginPath || "").trim()
        ? h(Button, { variant: "text", zcId: "cfg.loginClear", onClick: () => update({ loginPath: "" }) }, "改回页面登录")
        : null));
}

/** 高级选项：门禁、用例模式、超时与自动登录；开场动作收在最后，默认折叠。 */
function ConfigAdvancedSection(props) {
  // numberField / radioGroup 是 ConfigPage 里的局部渲染函数（依赖 errors 与 update），必须由调用方传进来。
  const { values, update, numberField, radioGroup } = props || {};
  return h("details", { className: "zc-details", "data-zc-id": "cfg.advancedSection" },
    h("summary", { className: "zc-details__summary" }, "高级选项（门禁、用例模式与超时策略）"),
    h("div", { className: "zc-stack" },
      radioGroup("门禁", "cfg.gate", "zc-gate", "gate", GATE_OPTIONS),
      radioGroup("用例模式", "cfg.caseMode", "zc-case-mode", "caseMode", CASE_MODE_OPTIONS),
      h("div", { className: "zc-row" },
        numberField("单条用例超时（秒）", "reviewTimeoutSec", "cfg.reviewTimeout"),
        numberField("失败重试（次）", "retries", "cfg.retries"),
        h(Field, { label: "自动登录" },
          h(Switch, {
            checked: values.autoLogin, zcId: "cfg.autoLogin", ariaLabel: "自动登录",
            onChange: next => update({ autoLogin: next }),
          }, values.autoLogin ? "开" : "关"))),
      h("details", { className: "zc-details", "data-zc-id": "cfg.setupSection" },
        h("summary", { className: "zc-details__summary" }, "开场动作（只有需要前置状态时才写）"),
        h("div", { className: "zc-stack" },
          h(SetupEditor, { value: values.setupText, onChange: next => update({ setupText: next }) }),
          h("p", { className: "zc-field__hint" },
            "它是执行器用的前置脚本，给会写选择器的人：不清楚就留空，留空表示不执行任何开场动作；写错的选择器只会让日志提示“开场动作失败”，不会改变用例结论。")))));
}
