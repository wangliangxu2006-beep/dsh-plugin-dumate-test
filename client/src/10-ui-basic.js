// 基础控件：按钮、字段、输入、下拉、复选框与开关。
// 全部用 h(...) 创建；禁用时用 title 说明原因；键盘行为尽量交给原生控件。
function disabledTitle(disabled, disabledReason) {
  if (!disabled) return undefined;
  return disabledReason || "当前不可用。";
}

/** 普通按钮：Enter / Space 由原生 button 触发。 */
function Button(props) {
  const {
    variant = "default",
    disabled = false,
    disabledReason = "",
    onClick,
    children,
    zcId,
    ariaLabel,
    ariaExpanded,
    ariaHaspopup,
    title,
    type = "button",
    className = "",
  } = props || {};
  const classes = ["zc-btn", `zc-btn--${variant}`];
  if (className) classes.push(className);
  return h(
    "button",
    {
      type,
      className: classes.join(" "),
      disabled: Boolean(disabled),
      title: disabled ? disabledTitle(disabled, disabledReason) : title,
      "aria-label": ariaLabel || undefined,
      "aria-expanded": ariaExpanded === undefined ? undefined : Boolean(ariaExpanded),
      "aria-haspopup": ariaHaspopup,
      "data-zc-id": zcId,
      onClick: disabled ? undefined : onClick,
    },
    children,
  );
}

/** 图标按钮：aria-label 必填，供读屏与自动化定位使用。 */
function IconButton(props) {
  const {
    ariaLabel,
    ariaExpanded,
    ariaHaspopup,
    title,
    disabled = false,
    disabledReason = "",
    onClick,
    children,
    zcId,
    variant = "text",
  } = props || {};
  if (!ariaLabel && !title) {
    // 图标按钮没有文字，缺 aria-label 时读屏读不出用途；开发期直接告警（R3 不静默）。
    console.warn("[zhice] IconButton 缺少 aria-label，读屏无法读出按钮用途。", zcId || "");
  }
  return h(
    Button,
    {
      variant,
      className: "zc-icon-btn",
      ariaLabel: ariaLabel || title || "按钮",
      ariaExpanded,
      ariaHaspopup,
      title,
      disabled,
      disabledReason,
      onClick,
      zcId,
    },
    children,
  );
}

/** 字段序号：给没有显式 id 的输入控件生成稳定 id，配合 label 的 htmlFor。 */
var zcFieldSeq = 0;

function fieldControlId(htmlFor, idRef) {
  if (htmlFor) return htmlFor;
  if (!idRef.current) {
    zcFieldSeq += 1;
    idRef.current = `zc-field-${zcFieldSeq}`;
  }
  return idRef.current;
}

/** 字段容器：标签、必填标记、错误或提示；label 与输入控件通过 id / htmlFor 关联。 */
function Field(props) {
  const {
    label,
    error,
    hint,
    required = false,
    children,
    zcId,
    htmlFor,
    className = "",
  } = props || {};
  const idRef = useRef("");
  const controlId = label ? fieldControlId(htmlFor, idRef) : "";
  const ownsId = Boolean(controlId) && isValidElement(children)
    && (children.type === TextInput || children.type === Select
      || children.type === Checkbox || children.type === Switch)
    && !(children.props && children.props.id);
  const content = ownsId ? cloneElement(children, { id: controlId }) : children;
  const labelProps = { className: "zc-field__label" };
  if (controlId && (ownsId || htmlFor)) labelProps.htmlFor = controlId;
  const classes = ["zc-field"];
  if (className) classes.push(className);
  const control = label
    ? h(
      "label",
      labelProps,
      h(
        "span",
        { className: "zc-field__label-text" },
        label,
        required ? h("span", { className: "zc-field__required", "aria-hidden": "true" }, " *") : null,
      ),
      content,
    )
    : content;
  return h(
    "div",
    { className: classes.join(" "), "data-zc-id": zcId },
    control,
    error
      ? h("p", { className: "zc-field__error", role: "alert" }, String(error))
      : hint
        ? h("p", { className: "zc-field__hint" }, String(hint))
        : null,
  );
}

/** 单行文本输入（受控）。 */
function TextInput(props) {
  const {
    value,
    onChange,
    placeholder,
    disabled = false,
    disabledReason = "",
    zcId,
    type = "text",
    name,
    id,
    autoFocus = false,
    readOnly = false,
    required = false,
    maxLength,
    inputMode,
    onKeyDown,
    onBlur,
    ariaLabel,
    title,
  } = props || {};
  return h("input", {
    className: "zc-input",
    type,
    name,
    id,
    value: value === undefined || value === null ? "" : value,
    placeholder,
    disabled: Boolean(disabled),
    readOnly: Boolean(readOnly),
    required: Boolean(required),
    maxLength,
    inputMode,
    autoFocus,
    title: disabled ? disabledTitle(disabled, disabledReason) : title,
    "aria-label": ariaLabel || undefined,
    "data-zc-id": zcId,
    onChange: disabled ? undefined : onChange,
    onKeyDown,
    onBlur,
  });
}

/** 下拉选择（受控），options 支持字符串或 { value, label, disabled }。 */
function Select(props) {
  const {
    options = [],
    value,
    onChange,
    disabled = false,
    disabledReason = "",
    zcId,
    placeholder,
    name,
    id,
    ariaLabel,
  } = props || {};
  const items = options.map(option => (typeof option === "string" ? { value: option, label: option } : option));
  return h(
    "select",
    {
      className: "zc-select",
      value: value === undefined || value === null ? "" : value,
      disabled: Boolean(disabled),
      title: disabledTitle(disabled, disabledReason),
      "aria-label": ariaLabel || undefined,
      "data-zc-id": zcId,
      name,
      id,
      onChange: disabled ? undefined : onChange,
    },
    placeholder ? h("option", { value: "" }, placeholder) : null,
    items.map((option, index) => h(
      "option",
      {
        key: `${option.value}-${index}`,
        value: option.value,
        disabled: Boolean(option.disabled),
      },
      option.label === undefined ? String(option.value) : option.label,
    )),
  );
}

/** 复选框（受控），选中状态通过 event.target.checked 交给调用方。 */
function Checkbox(props) {
  const {
    checked = false,
    onChange,
    disabled = false,
    disabledReason = "",
    children,
    zcId,
    id,
    ariaLabel,
    title,
  } = props || {};
  return h(
    "label",
    {
      className: "zc-check",
      title: disabled ? disabledTitle(disabled, disabledReason) : title,
    },
    h("input", {
      type: "checkbox",
      className: "zc-check__input",
      id,
      checked: Boolean(checked),
      disabled: Boolean(disabled),
      "aria-label": ariaLabel || undefined,
      "data-zc-id": zcId,
      onChange: disabled ? undefined : onChange,
    }),
    children === undefined || children === null
      ? null
      : h("span", { className: "zc-check__label" }, children),
  );
}

/** 开关（受控）：原生 button 保证 Space / Enter 都能切换。 */
function Switch(props) {
  const {
    checked = false,
    onChange,
    disabled = false,
    disabledReason = "",
    children,
    label,
    zcId,
    id,
    ariaLabel,
  } = props || {};
  const text = children === undefined || children === null ? label : children;
  const toggle = () => {
    if (disabled) return;
    if (typeof onChange === "function") onChange(!checked);
  };
  return h(
    "button",
    {
      type: "button",
      role: "switch",
      className: "zc-switch",
      id,
      "aria-checked": Boolean(checked),
      "aria-label": ariaLabel || (typeof text === "string" ? text : undefined),
      disabled: Boolean(disabled),
      title: disabledTitle(disabled, disabledReason),
      "data-zc-id": zcId,
      onClick: toggle,
    },
    h(
      "span",
      { className: "zc-switch__track", "aria-hidden": "true" },
      h("span", { className: "zc-switch__thumb" }),
    ),
    text ? h("span", { className: "zc-switch__label" }, text) : null,
  );
}
