// T28 第二步：S2 用例编辑抽屉（字段、步骤与预期结果列表、保存 / 删除）。
var CASE_PRIORITIES = Object.freeze(["P0", "P1", "P2"]);
var CASE_CATEGORIES = Object.freeze(["功能", "校验", "边界", "权限", "异常"]);
var CASE_EDITOR_MAX_LINES = 50;
var CASE_EDITOR_TITLE_MIN = 4;
var CASE_EDITOR_TITLE_MAX = 60;

function blankCaseForm(pages) {
  return {
    title: "",
    pageId: pages && pages.length > 0 ? pages[0].id : "",
    priority: "P1",
    category: "功能",
    precondition: "",
    steps: [""],
    expected: [""],
    negative: false,
    included: true,
  };
}

function caseFormOf(caseItem, pages) {
  if (!caseItem) return blankCaseForm(pages);
  const fallbackPage = pages && pages.length > 0 ? pages[0].id : "";
  const steps = Array.isArray(caseItem.steps) && caseItem.steps.length > 0
    ? caseItem.steps.slice()
    : [""];
  const expected = Array.isArray(caseItem.expected) && caseItem.expected.length > 0
    ? caseItem.expected.slice()
    : [""];
  return {
    title: caseItem.title || "",
    pageId: caseItem.pageId || fallbackPage,
    priority: CASE_PRIORITIES.indexOf(caseItem.priority) >= 0 ? caseItem.priority : "P1",
    category: CASE_CATEGORIES.indexOf(caseItem.category) >= 0 ? caseItem.category : "功能",
    precondition: caseItem.precondition || "",
    steps,
    expected,
    negative: caseItem.negative === true,
    included: caseItem.included !== false,
  };
}

function cleanCaseLines(lines) {
  return (Array.isArray(lines) ? lines : [])
    .map(line => String(line === undefined || line === null ? "" : line).trim())
    .filter(line => line.length > 0);
}

function validateCaseForm(form) {
  const errors = {};
  const title = String(form.title || "").trim();
  const titleSize = [...title].length;
  if (titleSize < CASE_EDITOR_TITLE_MIN || titleSize > CASE_EDITOR_TITLE_MAX) {
    errors.title = `标题需要 ${CASE_EDITOR_TITLE_MIN}～${CASE_EDITOR_TITLE_MAX} 个字符。`;
  }
  if (!form.pageId) errors.pageId = "请选择页面。";
  if (cleanCaseLines(form.steps).length === 0) errors.steps = "至少填写 1 条步骤。";
  if (cleanCaseLines(form.expected).length === 0) errors.expected = "至少填写 1 条预期结果。";
  return errors;
}

function CaseLineEditor(props) {
  const { label, kind, lines, error, onLine, onAdd, onRemove, onMove, zcPrefix } = props || {};
  const list = Array.isArray(lines) ? lines : [];
  return h(Field, { label, required: true, error },
    h("div", { className: "zc-col" },
      list.map((line, index) => h("div", { key: `${kind}-${index}`, className: "zc-row" },
        h(TextInput, {
          ariaLabel: `${label}第 ${index + 1} 条`,
          value: line,
          zcId: `${zcPrefix}.${index}`,
          placeholder: `第 ${index + 1} 条`,
          onChange: event => onLine(index, event.target.value),
        }),
        h(IconButton, {
          ariaLabel: `上移${label}第 ${index + 1} 条`,
          title: "上移",
          zcId: `${zcPrefix}Up.${index}`,
          disabled: index === 0,
          disabledReason: "已经在第一条。",
          onClick: () => onMove(index, -1),
        }, "↑"),
        h(IconButton, {
          ariaLabel: `下移${label}第 ${index + 1} 条`,
          title: "下移",
          zcId: `${zcPrefix}Down.${index}`,
          disabled: index === list.length - 1,
          disabledReason: "已经在最后一条。",
          onClick: () => onMove(index, 1),
        }, "↓"),
        h(IconButton, {
          ariaLabel: `删除${label}第 ${index + 1} 条`,
          title: "删除这一条",
          zcId: `${zcPrefix}Remove.${index}`,
          disabled: list.length <= 1,
          disabledReason: "至少要保留 1 条。",
          onClick: () => onRemove(index),
        }, "×"))),
      h(Button, {
        zcId: `${zcPrefix}Add`,
        disabled: list.length >= CASE_EDITOR_MAX_LINES,
        disabledReason: `最多 ${CASE_EDITOR_MAX_LINES} 条。`,
        onClick: onAdd,
      }, "+ 添加一条")));
}

function CaseEditorDrawer(props) {
  const { open, project, caseItem, pages, onClose, onSaved, onDeleted } = props || {};
  const projectId = project && project.id ? project.id : "";
  const [form, setForm] = useState(() => blankCaseForm(pages));
  const [errors, setErrors] = useState({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [requestError, setRequestError] = useState(null);
  const [closeConfirm, setCloseConfirm] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(caseFormOf(caseItem, pages));
    setErrors({});
    setDirty(false);
    setRequestError(null);
    setCloseConfirm(false);
    setDeleteConfirm(false);
  }, [open, caseItem]);

  const patchForm = values => {
    setForm(previous => ({ ...previous, ...values }));
    setDirty(true);
  };

  const setLine = (kind, index, value) => {
    patchForm({ [kind]: form[kind].map((line, current) => (current === index ? value : line)) });
  };

  const addLine = kind => {
    if (form[kind].length >= CASE_EDITOR_MAX_LINES) return;
    patchForm({ [kind]: form[kind].concat("") });
  };

  const removeLine = (kind, index) => {
    if (form[kind].length <= 1) return;
    patchForm({ [kind]: form[kind].filter((line, current) => current !== index) });
  };

  const moveLine = (kind, index, step) => {
    const list = form[kind].slice();
    const target = index + step;
    if (target < 0 || target >= list.length) return;
    const row = list.splice(index, 1)[0];
    list.splice(target, 0, row);
    patchForm({ [kind]: list });
  };

  const requestClose = () => {
    if (saving) return;
    if (dirty) {
      setCloseConfirm(true);
      return;
    }
    if (typeof onClose === "function") onClose();
  };

  const save = async () => {
    const nextErrors = validateCaseForm(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setSaving(true);
    setRequestError(null);
    try {
      const payload = {
        title: form.title.trim(),
        pageId: form.pageId,
        priority: form.priority,
        category: form.category,
        precondition: form.precondition.trim(),
        steps: cleanCaseLines(form.steps),
        expected: cleanCaseLines(form.expected),
        negative: Boolean(form.negative),
        included: Boolean(form.included),
      };
      const ops = caseItem
        ? [{ type: "edit", caseId: caseItem.id, case: payload }]
        : [{ type: "add", case: { ...payload, origin: "manual" } }];
      await api("design.updateCases", { projectId, ops });
      setDirty(false);
      if (typeof onSaved === "function") await onSaved();
    } catch (requestErrorValue) {
      setRequestError(requestErrorValue);
      showToast(apiErrorMessage(requestErrorValue), { tone: "err" });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!caseItem || !projectId) return;
    setDeleteConfirm(false);
    setSaving(true);
    setRequestError(null);
    try {
      await api("design.updateCases", {
        projectId,
        ops: [{ type: "delete", caseId: caseItem.id }],
      });
      setDirty(false);
      if (typeof onDeleted === "function") await onDeleted();
    } catch (requestErrorValue) {
      setRequestError(requestErrorValue);
      showToast(apiErrorMessage(requestErrorValue), { tone: "err" });
    } finally {
      setSaving(false);
    }
  };

  const originLabel = caseItem
    ? (ORIGIN_LABELS[caseItem.origin] || caseItem.origin || "未知")
    : "手动";
  const generatedAt = caseItem && caseItem.originDetail ? caseItem.originDetail.at : "";
  // 模型生成的用例补上具体模型名；没记录就不写，不猜。
  const originModel = caseItem ? caseOriginModelOf(caseItem) : "";
  const originText = caseItem
    ? `来源：${originLabel}${originModel ? `（${originModel}）` : ""}${generatedAt ? ` · 生成于 ${formatTime(generatedAt)}` : ""}${caseItem.edited ? " · 已编辑" : ""}`
    : "来源：手动新增，保存后记为手动";

  const footer = h(Fragment, null,
    caseItem
      ? h(Button, {
        zcId: "design.caseDelete",
        variant: "danger",
        disabled: saving,
        disabledReason: "正在保存。",
        onClick: () => setDeleteConfirm(true),
      }, "删除")
      : null,
    h("span", { className: "zc-spacer" }),
    h(Button, {
      zcId: "design.caseCancel",
      disabled: saving,
      disabledReason: "正在保存。",
      onClick: requestClose,
    }, "取消"),
    h(Button, {
      zcId: "design.caseSave",
      variant: "primary",
      disabled: saving,
      disabledReason: "正在保存。",
      onClick: save,
    }, saving ? "保存中…" : "保存"));

  return h(Fragment, null,
    h(Drawer, {
      open: Boolean(open),
      title: caseItem ? "编辑用例" : "新增用例",
      width: 420,
      onClose: requestClose,
      footer,
      zcId: "design.caseEditor",
    },
    requestError ? h(ErrorBox, { error: requestError, zcId: "design.caseEditor.error" }) : null,
    h(Field, { label: "标题", required: true, error: errors.title },
      h(TextInput, {
        ariaLabel: "标题",
        value: form.title,
        maxLength: CASE_EDITOR_TITLE_MAX,
        zcId: "design.caseEditor.title",
        onChange: event => patchForm({ title: event.target.value }),
      })),
    h(Field, { label: "页面", required: true, error: errors.pageId },
      h(Select, {
        ariaLabel: "页面",
        value: form.pageId,
        zcId: "design.caseEditor.page",
        options: (pages || []).map(page => ({
          value: page.id,
          label: page.name || page.route || page.id,
        })),
        onChange: event => patchForm({ pageId: event.target.value }),
      })),
    h("div", { className: "zc-row" },
      h(Field, { label: "优先级", required: true },
        h(Select, {
          ariaLabel: "优先级",
          value: form.priority,
          zcId: "design.caseEditor.priority",
          options: CASE_PRIORITIES.map(value => ({ value, label: value })),
          onChange: event => patchForm({ priority: event.target.value }),
        })),
      h(Field, { label: "类别", required: true },
        h(Select, {
          ariaLabel: "类别",
          value: form.category,
          zcId: "design.caseEditor.category",
          options: CASE_CATEGORIES.map(value => ({ value, label: value })),
          onChange: event => patchForm({ category: event.target.value }),
        }))),
    h(Field, { label: "前置条件", hint: "最多 500 个字符。" },
      h(TextInput, {
        ariaLabel: "前置条件",
        value: form.precondition,
        maxLength: 500,
        zcId: "design.caseEditor.precondition",
        onChange: event => patchForm({ precondition: event.target.value }),
      })),
    h(CaseLineEditor, {
      label: "步骤",
      kind: "steps",
      lines: form.steps,
      error: errors.steps,
      zcPrefix: "design.caseEditor.step",
      onLine: (index, value) => setLine("steps", index, value),
      onAdd: () => addLine("steps"),
      onRemove: index => removeLine("steps", index),
      onMove: (index, step) => moveLine("steps", index, step),
    }),
    h(CaseLineEditor, {
      label: "预期结果",
      kind: "expected",
      lines: form.expected,
      error: errors.expected,
      zcPrefix: "design.caseEditor.expected",
      onLine: (index, value) => setLine("expected", index, value),
      onAdd: () => addLine("expected"),
      onRemove: index => removeLine("expected", index),
      onMove: (index, step) => moveLine("expected", index, step),
    }),
    h("div", { className: "zc-row" },
      h(Switch, {
        ariaLabel: "负向用例",
        checked: Boolean(form.negative),
        zcId: "design.caseEditor.negative",
        onChange: checked => patchForm({ negative: checked }),
      }, "负向用例"),
      h(Switch, {
        ariaLabel: "纳入评审",
        checked: Boolean(form.included),
        zcId: "design.caseEditor.included",
        onChange: checked => patchForm({ included: checked }),
      }, "纳入评审")),
    h(CaseMetaRow, { caseItem, zcId: "design.caseEditor.basis" }),
    h("p", { className: "zc-muted", "data-zc-id": "design.caseEditor.origin" }, originText),
    h(ConfirmDialog, {
      open: closeConfirm,
      title: "关闭用例编辑",
      confirmText: "关闭",
      zcId: "design.caseEditor.closeConfirm",
      description: "有未保存的修改，确定关闭？",
      onCancel: () => setCloseConfirm(false),
      onConfirm: () => {
        setCloseConfirm(false);
        setDirty(false);
        if (typeof onClose === "function") onClose();
      },
    }),
    h(ConfirmDialog, {
      open: deleteConfirm,
      title: "删除用例",
      danger: true,
      confirmText: "删除",
      zcId: "design.caseEditor.deleteConfirm",
      description: caseItem ? `确定删除用例 ${caseItem.id}？删除后编号不会回收，且不能撤销。` : "",
      onCancel: () => setDeleteConfirm(false),
      onConfirm: remove,
    })));
}
