// 29 · 需求与验收标准（AC）区：挂在「用例」页顶部，可折叠，不是第 6 个步骤。
// 后端尚未提供 requirements.* action，因此这里只做「浏览器本地草稿」：
//   1) 不伪造 AC，不把本地解析结果说成模型切分；
//   2) 字段与后续接口契约对齐，接口接入后只需替换 submit 分支；
//   3) 读不到 / 写不进 localStorage 时降级为本次会话内存，并在界面说明。
// 预留契约（未实现）：requirements.get {projectId} → {sourceName, sourceText, acs[], confirmed, confirmedAt}
//                   requirements.save {projectId, sourceName, sourceText, acs[]}
//                   requirements.confirm {projectId, acIds[]}
var REQUIREMENTS_ACTIONS = { get: null, save: null, confirm: null };
var ZC_REQ_STORAGE_PREFIX = "zc.requirements.";
var ZC_REQ_MAX_ACS = 200;
var ZC_REQ_MAX_TEXT = 200000;

function reqStorageKey(projectId) { return ZC_REQ_STORAGE_PREFIX + String(projectId || "local"); }

function reqEmptyDraft() {
  return { sourceName: "", sourceText: "", acs: [], checked: {}, confirmed: false, confirmedAt: "" };
}

function reqReadDraft(projectId) {
  const key = reqStorageKey(projectId);
  try {
    if (typeof window === "undefined" || !window.localStorage) return reqEmptyDraft();
    const raw = window.localStorage.getItem(key);
    if (!raw) return reqEmptyDraft();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return reqEmptyDraft();
    return {
      sourceName: insightTextOf(parsed.sourceName),
      sourceText: insightTextOf(parsed.sourceText).slice(0, ZC_REQ_MAX_TEXT),
      acs: Array.isArray(parsed.acs) ? parsed.acs.filter(item => item && insightTextOf(item.text)) : [],
      checked: parsed.checked && typeof parsed.checked === "object" ? parsed.checked : {},
      confirmed: parsed.confirmed === true,
      confirmedAt: insightTextOf(parsed.confirmedAt),
    };
  } catch (error) {
    console.warn("[zhice] 读取需求草稿失败，本次按空草稿处理：", error);
    return reqEmptyDraft();
  }
}

function reqWriteDraft(projectId, draft) {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false;
    window.localStorage.setItem(reqStorageKey(projectId), JSON.stringify({
      sourceName: draft.sourceName, sourceText: draft.sourceText.slice(0, ZC_REQ_MAX_TEXT),
      acs: draft.acs, checked: draft.checked, confirmed: draft.confirmed, confirmedAt: draft.confirmedAt,
    }));
    return true;
  } catch (error) {
    console.warn("[zhice] 保存需求草稿失败（可能是浏览器存储已满）：", error);
    return false;
  }
}

/**
 * 本地切分：只按行/空行与列表符号做结构切分，不改写文字。
 * 这样界面可以诚实地说“本地切分”，而不是冒充模型理解。
 */
function reqSplitAcs(text) {
  // 不能用 insightTextOf：它会压平换行，导致多段需求只切出一条。
  const source = String(text == null ? "" : text).replace(/\r\n?/g, "\n");
  if (!source.trim()) return [];
  const lines = source.split("\n");
  const bullet = /^\s*(?:[-*•]|\d{1,3}[.)、]|AC[-\s]?\d{1,3}[:：.]?)\s*(.+)$/i;
  const picked = [];
  let inFence = false;
  lines.forEach(line => {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) { inFence = !inFence; return; }
    if (inFence || !trimmed) return;
    if (/^#{1,6}\s/.test(trimmed)) return;
    const match = bullet.exec(trimmed);
    if (match && match[1]) { picked.push(match[1].trim()); return; }
    if (/^(需求|验收|AC|Given|When|Then)/i.test(trimmed)) picked.push(trimmed);
  });
  let items = picked;
  if (items.length === 0) {
    items = source.split(/\n\s*\n/).map(part => part.replace(/\s+/g, " ").trim())
      .filter(part => part.length >= 6 && !/^#{1,6}\s/.test(part));
  }
  return items.slice(0, ZC_REQ_MAX_ACS).map((text, index) => ({
    id: "AC-" + String(index + 1).padStart(2, "0"),
    text: text.length > 500 ? text.slice(0, 500) + "…" : text,
  }));
}

/** 把 requirements.importDoc 的草稿映射成面板草稿：勾选按服务端结果保留，确认状态一律重置。 */
function reqDraftFromDoc(data, fileName) {
  const acs = Array.isArray(data && data.acs) ? data.acs.filter(item => item && insightTextOf(item.text)) : [];
  const checked = {};
  acs.forEach(item => { checked[item.id] = item.checked !== false; });
  return {
    sourceName: insightTextOf(data && data.sourceName) || fileName || "",
    sourceText: insightTextOf(data && data.sourceText).slice(0, ZC_REQ_MAX_TEXT),
    acs, checked, confirmed: false, confirmedAt: "",
  };
}

/** 覆盖率：比例 + 未覆盖 AC 清单；AC 文字从面板草稿里取，取不到就说取不到，不编。 */
function reqCoverageView(coverage, acs) {
  const total = Number(coverage && coverage.total) || 0;
  const covered = Number(coverage && coverage.covered) || 0;
  const rate = coverage && typeof coverage.rate === "number" ? coverage.rate : 0;
  const uncovered = coverage && Array.isArray(coverage.uncovered) ? coverage.uncovered : [];
  const byId = new Map((Array.isArray(acs) ? acs : []).map(item => [item.id, item.text]));
  if (total === 0) return h("p", { className: "zc-field__hint" }, "勾选的验收标准为 0 条，覆盖率暂时无法计算。");
  return h(Fragment, null,
    h("p", { "data-zc-id": "design.coverage.rate" },
      "覆盖 " + formatNumber(Math.round(rate * 100)) + "%：" + formatNumber(covered) + " / " + formatNumber(total) + " 条勾选的 AC 有用例引用"),
    uncovered.length === 0
      ? h("p", { className: "zc-field__hint" }, "勾选的 AC 都有用例覆盖。")
      : h(Fragment, null,
        h("p", { className: "zc-field__hint" }, "还没覆盖 " + formatNumber(uncovered.length) + " 条，补用例时先看这些："),
        h("ul", { className: "zc-col", "data-zc-id": "design.coverage.uncovered" },
          uncovered.slice(0, 8).map(id => h("li", { key: id }, id + " " + (byId.get(id) || "（当前草稿里没有这条 AC 的文字）")))),
        uncovered.length > 8 ? h("p", { className: "zc-muted" }, "还有 " + formatNumber(uncovered.length - 8) + " 条没有列出。") : null),
    coverage && Array.isArray(coverage.casesWithoutAc) && coverage.casesWithoutAc.length > 0
      ? h("p", { className: "zc-field__hint" }, "另有 " + formatNumber(coverage.casesWithoutAc.length) + " 条用例没有挂任何 AC。")
      : null);
}

function RequirementsPanel(props) {
  const { project } = props || {};
  const projectId = project && project.id ? project.id : "";
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => reqReadDraft(projectId));
  const [pasted, setPasted] = useState("");
  const [notice, setNotice] = useState("");
  const [importing, setImporting] = useState(false);
  const [coverage, setCoverage] = useState(null);
  const [coverageError, setCoverageError] = useState(null);
  const [coverageTick, setCoverageTick] = useState(0);
  const fileRef = useRef(null);

  useEffect(() => {
    let alive = true;
    setDraft(reqReadDraft(projectId));
    setPasted("");
    setNotice("");
    if (!projectId || typeof api !== "function") return () => { alive = false; };
    // 项目里已经存过就覆盖本地草稿；读不到就继续用本地，界面不报错。
    api("requirements.get", { projectId }).then(data => {
      if (!alive || !data || !Array.isArray(data.acs) || data.acs.length === 0) return;
      const checked = {};
      data.acs.forEach(item => { checked[item.id] = item.checked !== false; });
      setDraft({ sourceName: data.sourceName || "", sourceText: data.sourceText || "", acs: data.acs, checked, confirmed: false, confirmedAt: "" });
    }).catch(error => { console.warn("[zhice] 读取项目需求失败，改用本地草稿：", error); });
    return () => { alive = false; };
  }, [projectId]);

  // 覆盖率单独取，失败不影响需求编辑；只读接口，改动后按需刷新。
  useEffect(() => {
    let alive = true;
    if (!projectId || typeof api !== "function") { setCoverage(null); setCoverageError(null); return () => { alive = false; }; }
    api("design.coverage", { projectId })
      .then(data => { if (alive) { setCoverage(data || null); setCoverageError(null); } })
      .catch(error => { if (alive) { setCoverage(null); setCoverageError(error); } });
    return () => { alive = false; };
  }, [projectId, coverageTick]);

  const acs = Array.isArray(draft.acs) ? draft.acs : [];
  const checkedCount = acs.filter(item => draft.checked[item.id] === true).length;
  const confirmed = draft.confirmed === true && checkedCount > 0;
  // 写项目优先、本地兜底：远端失败也保住本机草稿，不丢用户输入。
  const pushRemote = next => {
    if (!projectId || typeof api !== "function") return;
    const list = (Array.isArray(next.acs) ? next.acs : []).map(item => ({ id: item.id, text: item.text, checked: next.checked[item.id] === true }));
    api("requirements.save", { projectId, sourceName: next.sourceName, sourceText: next.sourceText, acs: list })
      .catch(error => {
        console.warn("[zhice] 写入项目需求失败，已保留本地草稿：", error);
        setNotice("已存在本机，但写入项目失败；换设备或换浏览器看不到这份需求。");
      });
  };
  const commit = next => {
    setDraft(next);
    const saved = reqWriteDraft(projectId, next);
    if (!saved) setNotice("浏览器本地存储不可用，本次改动只在当前页面有效。");
    pushRemote(next);
    setCoverageTick(value => value + 1);
    return saved;
  };
  const applyText = (text, sourceName) => {
    const trimmed = String(text == null ? "" : text).replace(/\r\n?/g, "\n").trim();
    if (!trimmed) { setNotice("先把需求内容粘贴或导入，再点解析。"); return; }
    const list = reqSplitAcs(trimmed);
    if (list.length === 0) { setNotice("没有识别到可切分的条目，检查是否每行一条，或用空行分段。"); return; }
    const checked = {};
    list.forEach(item => { checked[item.id] = true; });
    setNotice("已本地切分为 " + formatNumber(list.length) + " 条，未调用模型，请逐条核对。");
    commit({ ...draft, sourceName: sourceName || draft.sourceName, sourceText: trimmed.slice(0, ZC_REQ_MAX_TEXT), acs: list, checked, confirmed: false, confirmedAt: "" });
  };
  const applyImported = (data, fileName) => {
    const next = reqDraftFromDoc(data, fileName);
    if (next.acs.length === 0) {
      setNotice("文档读到了正文，但没有识别出验收标准；可以把关键条目粘贴到下面再解析。");
      return;
    }
    const saved = commit(next);
    setNotice("已从 " + fileName + " 解析出 " + formatNumber(next.acs.length) + " 条草稿" + (saved ? "" : "（只存在本机）") + "，请逐条核对。");
  };
  const onPickFile = event => {
    const file = event && event.target && event.target.files ? event.target.files[0] : null;
    if (event.target) event.target.value = "";
    if (!file) return;
    if (!projectId || typeof api !== "function") { setNotice("没有打开项目时只能粘贴正文；文件导入需要连到项目。"); return; }
    const reader = new FileReader();
    reader.onerror = () => setNotice("文件读取失败，可以改用粘贴。");
    // docx 是二进制，只能交给服务端解包；md/txt 也走同一入口，解析规则保持一致。
    reader.onload = () => {
      const raw = String(reader.result || "");
      const comma = raw.indexOf(",");
      const contentBase64 = comma >= 0 ? raw.slice(comma + 1) : "";
      if (!contentBase64) { setNotice("文件内容是空的，可以改用粘贴。"); return; }
      setImporting(true);
      api("requirements.importDoc", { projectId, fileName: file.name, contentBase64 })
        .then(data => applyImported(data, file.name))
        .catch(error => setNotice(apiErrorMessage(error) || "文档解析失败，可以改用粘贴正文。"))
        .finally(() => setImporting(false));
    };
    reader.readAsDataURL(file);
  };
  const toggle = id => commit({ ...draft, checked: { ...draft.checked, [id]: !(draft.checked[id] === true) }, confirmed: false, confirmedAt: "" });
  const toggleAll = next => {
    const checked = {};
    acs.forEach(item => { checked[item.id] = next; });
    commit({ ...draft, checked, confirmed: false, confirmedAt: "" });
  };
  const confirm = () => {
    if (checkedCount === 0) { setNotice("至少要勾选 1 条 AC 才能确认。"); return; }
    const at = new Date().toISOString();
    commit({ ...draft, confirmed: true, confirmedAt: at });
    setNotice("已确认 " + formatNumber(checkedCount) + " 条 AC，生成用例时会作为出题依据。");
  };
  const clear = () => {
    commit(reqEmptyDraft());
    setPasted("");
    setNotice("已清空本地草稿。");
  };

  const summary = acs.length === 0
    ? "还没有导入需求；用例预期将缺少依据"
    : (confirmed
      ? "已确认 " + formatNumber(checkedCount) + " / " + formatNumber(acs.length) + " 条 AC"
      : "已切分 " + formatNumber(acs.length) + " 条，待勾选确认");
  const badge = draft.confirmed && checkedCount > 0 ? "已确认（本地）" : (acs.length > 0 ? "未确认" : "空");

  return h("section", { className: "zc-req" + (open ? " zc-req--open" : ""), "data-zc-id": "design.requirements" },
    h("button", {
      type: "button", className: "zc-req__head", "data-zc-id": "design.requirements.toggle",
      "aria-expanded": open ? "true" : "false", onClick: () => setOpen(value => !value),
    },
    h("span", { className: "zc-req__icon", "aria-hidden": "true" }, "AC"),
    h("span", { className: "zc-col", style: { gap: 0 } },
      h("span", { className: "zc-req__title" }, "需求与验收标准"),
      h("span", { className: "zc-req__sub" }, summary)),
    h("span", { className: "zc-spacer" }),
    h("span", { className: "zc-req__badge" }, badge),
    h("span", { className: "zc-req__badge" }, projectId ? "项目存储" : "本地草稿"),
    h("span", { className: "zc-req__caret", "aria-hidden": "true" }, "›")),
    open
      ? h("div", { className: "zc-req__body" },
        h("div", { className: "zc-col", "data-zc-id": "design.requirements.source" },
          h("p", { className: "zc-field__hint" }, "导入 PRD / 用户故事（.docx、.md、.txt），或直接粘贴验收标准。docx 与文件导入在服务端解析成草稿，粘贴的正文仍在本机按行切分；都不调用模型。"),
          h("div", { className: "zc-row" },
            h(Button, {
              zcId: "design.requirements.upload", disabled: importing, disabledReason: "正在解析文件，请稍候。",
              onClick: () => { if (fileRef.current) fileRef.current.click(); },
            }, importing ? "解析中…" : "选择文件…"),
            h("input", {
              type: "file", accept: ".docx,.md,.markdown,.txt,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document", ref: fileRef,
              style: { display: "none" }, onChange: onPickFile, "data-zc-id": "design.requirements.file",
            }),
            draft.sourceName ? h("span", { className: "zc-muted zc-truncate" }, draft.sourceName) : null,
            h("span", { className: "zc-spacer" }),
            h(Button, { variant: "text", zcId: "design.requirements.clear", onClick: clear }, "清空")),
          h("textarea", {
            className: "zc-input zc-req__textarea", value: pasted, "data-zc-id": "design.requirements.paste",
            placeholder: "例：\n- AC-1 使用有效邮箱与密码可登录，登录后进入账户页\n- AC-2 登录失败时提示错误并停留在登录页",
            "aria-label": "粘贴验收标准",
            onChange: event => setPasted(event.target.value),
          }),
          h("div", { className: "zc-row" },
            h(Button, {
              variant: "primary", zcId: "design.requirements.parse",
              disabled: !pasted.trim(), disabledReason: "先粘贴需求内容。",
              onClick: () => applyText(pasted, draft.sourceName),
            }, "解析为 AC 清单"),
            h("span", { className: "zc-muted", style: { fontSize: "var(--zc-fs-xs)" } },
              "切分规则：列表项 / AC 开头 / 空行分段")),
          notice ? h("p", { className: "zc-field__hint", "data-zc-id": "design.requirements.notice" }, notice) : null),
        h("div", { className: "zc-col", "data-zc-id": "design.requirements.acs" },
          h("div", { className: "zc-row" },
            h("span", { className: "zc-section-head__title" }, "AC 清单"),
            h("span", { className: "zc-muted", style: { fontSize: "var(--zc-fs-xs)" } },
              formatNumber(checkedCount) + " / " + formatNumber(acs.length)),
            h("span", { className: "zc-spacer" }),
            h(Button, { variant: "text", zcId: "design.requirements.all", onClick: () => toggleAll(true), disabled: acs.length === 0, disabledReason: "还没有 AC。" }, "全选"),
            h(Button, { variant: "text", zcId: "design.requirements.none", onClick: () => toggleAll(false), disabled: acs.length === 0, disabledReason: "还没有 AC。" }, "全不选")),
          acs.length === 0
            ? h("div", { className: "zc-req__drop" }, "导入或粘贴后会在这里列出 AC，每条都可单独勾选")
            : h("div", { className: "zc-req__list", role: "group", "aria-label": "AC 清单" },
              acs.map(item => h("label", { key: item.id, className: "zc-req__item", "data-zc-id": "design.requirements.ac" },
                h("input", {
                  type: "checkbox", className: "zc-check__input", checked: draft.checked[item.id] === true,
                  onChange: () => toggle(item.id), "aria-label": "确认 " + item.id,
                }),
                h("span", { className: "zc-req__id" }, item.id),
                h("span", { className: "zc-req__text" }, item.text)))),
          h("div", { className: "zc-row" },
            h(Button, {
              variant: "primary", zcId: "design.requirements.confirm", onClick: confirm,
              disabled: checkedCount === 0, disabledReason: "至少勾选 1 条 AC。",
            }, confirmed ? "重新确认" : "确认所选 AC"),
            h(Button, {
              zcId: "design.requirements.copy", disabled: acs.length === 0, disabledReason: "还没有 AC。",
              onClick: () => {
                const text = acs.filter(item => draft.checked[item.id] === true).map(item => item.id + " " + item.text).join("\n");
                if (typeof navigator !== "undefined" && navigator.clipboard) {
                  navigator.clipboard.writeText(text).then(() => setNotice("已复制到剪贴板。"))
                    .catch(error => { console.warn("[zhice] 复制失败：", error); setNotice("复制失败，可以手动选中复制。"); });
                } else setNotice("当前环境不支持剪贴板，可以手动选中复制。");
              },
            }, "复制已选")),
          confirmed
            ? h("p", { className: "zc-field__hint" }, "确认时间 " + formatTime(draft.confirmedAt) + "；该确认只存在本机浏览器，不会写入项目数据。")
            : null),
        h("div", { className: "zc-col", "data-zc-id": "design.coverage" },
          h("div", { className: "zc-row" },
            h("span", { className: "zc-section-head__title" }, "需求覆盖"),
            h("span", { className: "zc-spacer" }),
            h(Button, {
              variant: "text", zcId: "design.coverage.refresh",
              onClick: () => setCoverageTick(value => value + 1),
            }, "刷新")),
          coverageError
            ? h("p", { className: "zc-field__hint" }, "覆盖率读取失败：" + (apiErrorMessage(coverageError) || "稍后重试。"))
            : (coverage ? reqCoverageView(coverage, acs) : h("p", { className: "zc-muted" }, "正在计算覆盖率…"))))
      : null);
}
