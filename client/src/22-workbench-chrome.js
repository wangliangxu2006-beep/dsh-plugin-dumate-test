// 22 · 工作站外壳：模式轨 / 运行栏 / 状态条 + 运行快照（供各页发布）。
// 全部中文；项目切换用自定义面板，不用原生下拉。
var zcRunSnap = { runId: "", executed: 0, total: 0, passed: 0, failed: 0, conditional: 0, skipped: 0, passRate: null, auth: null, at: "" };
var zcRunSnapListeners = [];

function publishRunSnap(patch) {
  zcRunSnap = { ...zcRunSnap, ...patch };
  zcRunSnapListeners.slice().forEach(listener => listener(zcRunSnap));
}

function useRunSnap() {
  const [snap, setSnap] = useState(zcRunSnap);
  useEffect(() => {
    zcRunSnapListeners.push(setSnap);
    setSnap(zcRunSnap);
    return () => { zcRunSnapListeners = zcRunSnapListeners.filter(item => item !== setSnap); };
  }, []);
  return snap;
}

/** 左侧模式轨：只有中文标签 + 一个状态点；选中反白成纸片。 */
function AppRail(props) {
  const { project, currentStep, onSelect, onOpenSettings } = props || {};
  return h("aside", { className: "zc-wb-rail", "aria-label": "工作模式" },
    h("div", { className: "zc-wb-rail__brand", title: "智测工坊" }, h("i", { "aria-hidden": "true" })),
    h("nav", { className: "zc-wb-rail__nav" }, STEPS.map(step => {
      const status = project ? stageStatusOf(project, step.key) : "todo";
      const cls = ["zc-wb-rail__item"];
      if (step.key === currentStep) cls.push("on");
      const markCls = ["zc-wb-rail__mark"];
      if (status === "done") markCls.push("done");
      if (status === "stale") markCls.push("stale");
      return h("button", {
        key: step.key, type: "button", className: cls.join(" "),
        "data-zc-id": "nav.step." + step.key,
        "aria-current": step.key === currentStep ? "page" : undefined,
        title: step.label + " · " + (STAGE_LABELS[status] || status),
        onClick: () => onSelect(step.key),
      },
      h("span", { className: "zc-wb-rail__label" }, step.label),
      h("span", { className: markCls.join(" "), "aria-hidden": "true" }));
    })),
    h("div", { className: "zc-wb-rail__foot" },
      h("button", {
        type: "button", className: "zc-wb-rail__item", "data-zc-id": "top.settings",
        title: "设置", onClick: () => { if (typeof onOpenSettings === "function") onOpenSettings("models"); },
      },
      h("span", { className: "zc-wb-rail__label" }, "设置"))));
}

/** 项目切换：按钮 + 浮层，点击空白处关闭。 */
function ProjectSwitcher(props) {
  const { project, projects, onSelectProject, onNewProject } = props || {};
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [open]);
  return h("div", { className: "zc-wb-run__projwrap" },
    h("button", {
      type: "button", className: "zc-wb-run__proj", "data-zc-id": "top.projectMenu",
      "aria-haspopup": "menu", "aria-expanded": open ? "true" : "false",
      onClick: event => { event.stopPropagation(); setOpen(value => !value); },
    },
    h("span", null, project ? (project.name || "未命名项目") : "选择项目"),
    h("span", { className: "zc-wb-run__caret", "aria-hidden": "true" }, open ? "▲" : "▼")),
    open
      ? h("div", { className: "zc-wb-run__menu", role: "menu" },
        (projects || []).map(item => h("button", {
          key: item.id, type: "button", role: "menuitem",
          className: "zc-wb-run__mi" + (project && item.id === project.id ? " on" : ""),
          "data-zc-id": "nav.project." + item.id,
          onClick: event => { event.stopPropagation(); setOpen(false); onSelectProject(item.id); },
        },
        h("span", { className: "n" }, item.name || "未命名项目"),
        h("span", { className: "m" }, stageSummaryText(item)))),
        h("div", { className: "zc-wb-run__msep" }),
        h("button", {
          type: "button", role: "menuitem", className: "zc-wb-run__mi", "data-zc-id": "nav.newProject",
          onClick: event => { event.stopPropagation(); setOpen(false); onNewProject(); },
        }, h("span", { className: "n" }, "＋ 新建项目")))
      : null);
}

/** 出题模式开关：源码出题 / PRD 出题，两套用例互不覆盖。 */
function BasisSwitch(props) {
  const { project } = props || {};
  const [mode, setMode] = useState(null);
  const projectId = project && project.id ? project.id : "";
  useEffect(() => {
    let alive = true;
    if (!projectId || typeof api !== "function") return () => { alive = false; };
    api("basis.get", { projectId }).then(data => {
      if (alive) setMode(data && data.mode === "prd" ? "prd" : "code");
    }).catch(error => { console.warn("[zhice] 读取出题模式失败：", error); });
    return () => { alive = false; };
  }, [projectId]);
  const toggle = () => {
    if (!projectId || typeof api !== "function") return;
    const next = mode === "prd" ? "code" : "prd";
    api("basis.set", { projectId, mode: next }).then(() => { window.location.reload(); })
      .catch(error => { console.warn("[zhice] 切换出题模式失败：", error); });
  };
  const label = mode === null ? "模式…" : (mode === "prd" ? "PRD 出题" : "源码出题");
  return h(Button, { zcId: "top.basis", onClick: toggle, title: "切换出题模式：两套用例分开存，互不覆盖" }, label);
}

function RunBar(props) {
  const { project, projects, runtime, updateInfo, onSelectProject, onNewProject, onOpenUpdate } = props || {};
  const snap = useRunSnap();
  const ready = runtime && runtime.ready === true;
  const rate = snap.passRate === null || snap.passRate === undefined ? null : snap.passRate;
  return h("header", { className: "zc-wb-run" },
    h(ProjectSwitcher, { project, projects, onSelectProject, onNewProject }),
    h("span", { className: "zc-wb-run__sep" }),
    h("span", { className: "zc-wb-run__run" },
      h("span", { className: "zc-wb-run__kick" }, "运行"),
      h("b", null, snap.runId ? snap.runId.replace(/^r_/, "").replace(/_/g, " ") : "尚未运行")),
    snap.total === 0
      ? h("div", { className: "zc-wb-run__stats" }, h("span", { className: "zc-wb-run__stat" }, "先定稿用例，再开始评审"))
      : h("div", { className: "zc-wb-run__stats" },
        h("span", { className: "zc-wb-run__stat ok" }, "通过 ", h("b", null, formatNumber(snap.passed))),
        h("span", { className: "zc-wb-run__stat warn" }, "有条件 ", h("b", null, formatNumber(snap.conditional))),
        h("span", { className: "zc-wb-run__stat bad" }, "失败 ", h("b", null, formatNumber(snap.failed))),
        h("span", { className: "zc-wb-run__stat" }, "跳过 ", h("b", null, formatNumber(snap.skipped))),
        h("span", { className: "zc-wb-run__stat" }, "已执行 ", h("b", null, formatNumber(snap.executed) + " / " + formatNumber(snap.total))),
        h("span", { className: "zc-wb-run__stat " + (rate !== null && rate < 0.8 ? "bad" : "ok") },
          "通过率 ", h("b", null, typeof formatPassRate === "function" ? formatPassRate(rate) : "—"))),
    h("div", { className: "zc-wb-run__actions" },
      h(BasisSwitch, { project }),
      h(Button, {
        zcId: "top.update", onClick: onOpenUpdate, title: "检查插件更新",
        className: updateInfo && updateInfo.hasUpdate ? "zc-btn--primary" : "",
      }, updateInfo && updateInfo.hasUpdate ? "有新版本 " + (updateInfo.remoteShort || "") : "检查更新"),
      h(Button, { zcId: "top.runtime", className: ready ? "" : "zc-runtime--warn" }, ready ? "环境就绪" : "环境未就绪")));
}

function WorkbenchStatusBar(props) {
  const { project, step, runtime } = props || {};
  const snap = useRunSnap();
  const auth = snap.auth;
  const authLabel = auth && auth.ok === true ? "已登录" : (auth && auth.ok === false ? "登录失败" : "登录状态未知");
  const authTone = auth && auth.ok === true ? "" : (auth && auth.ok === false ? "bad" : "mute");
  return h("footer", { className: "zc-wb-status", "data-zc-id": "workbench.status" },
    h("span", null, step ? step.label : "—"),
    h("span", null, project ? h("b", null, project.name || project.id) : "未选择项目"),
    h("span", null, "已执行 ", h("b", null, formatNumber(snap.executed) + " / " + formatNumber(snap.total))),
    h("span", { className: "sp" }),
    h("span", null, h("i", { className: "dot " + authTone }), authLabel),
    h("span", null, h("i", { className: "dot " + (runtime && runtime.ready === true ? "" : "bad") }),
      runtime && runtime.ready === true ? "运行环境就绪" : "运行环境未就绪"),
    h("span", null, "工作站"));
}
