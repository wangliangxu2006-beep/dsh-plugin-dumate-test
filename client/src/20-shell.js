// T27 外壳：顶栏、项目列表、步骤导航、内容区、欢迎页与对话框挂载。
// 源文件共享同一 factory 作用域，不写 import/export。
// STEP_PAGES / STEP_ACTIONS 由 T28 的页面文件写入，用 var 保证提升。
var STEP_PAGES = {};
var STEP_ACTIONS = {};

function stepPageOf(stepKey) {
  return typeof STEP_PAGES[stepKey] === "function" ? STEP_PAGES[stepKey] : null;
}
const STEPS = [{ key: "config", label: "配置" }, { key: "design", label: "用例" },
  { key: "apitest", label: "接口", optional: true }, { key: "review", label: "评审" },
  { key: "report", label: "报告" }];
const STEP_DESCRIPTIONS = Object.freeze({
  config: "填写被测系统的信息，保存后可以测试连接。", design: "扫描页面、生成并定稿测试用例。",
  apitest: "扫描后端接口并发送请求验证。", review: "在真实浏览器里执行用例并录制证据。",
  report: "汇总评审结果，生成可下载的报告。",
});
const UNLOCK_TARGET = Object.freeze({ design: "config", apitest: "config", review: "design", report: "review" });
const LAST_PROJECT_KEY = "zc.lastProjectId";
const LAST_STEP_KEY = "zc.lastStep";
const IMMERSIVE_KEY = "zc.immersive";

function stepOf(key) { return STEPS.find(step => step.key === key) || null; }

function stepLabelOf(key) { const step = stepOf(key); return step ? step.label : key; }

/** 浏览器本地记录：读写都包 try/catch，失败只告警，不影响主流程。 */
function readLocalStorage(key) {
  try {
    if (typeof window === "undefined" || !window.localStorage) return "";
    const value = window.localStorage.getItem(key);
    return typeof value === "string" ? value : "";
  } catch (error) {
    console.warn("[zhice] 读取浏览器本地记录失败：", error);
    return "";
  }
}

function writeLocalStorage(key, value) {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(key, String(value));
  } catch (error) {
    console.warn("[zhice] 写入浏览器本地记录失败：", error);
  }
}

function readStoredStep() {
  const value = readLocalStorage(LAST_STEP_KEY);
  return stepOf(value) ? value : "config";
}
/** 阶段状态既支持 project.get 的对象结构，也支持列表摘要的字符串结构。 */
function stageStatusOf(project, key) {
  const stage = project && project.stages ? project.stages[key] : null;
  if (typeof stage === "string" && STAGE_LABELS[stage]) return stage;
  if (stage && typeof stage.status === "string" && STAGE_LABELS[stage.status]) return stage.status;
  return "todo";
}
/** 项目列表里的"当前最需要关注的阶段"：需更新 → 进行中 → 待开始。 */

function stageSummaryText(project) {
  let text = "全部完成";
  let found = false;
  for (const target of ["stale", "in_progress", "todo"]) {
    for (const step of STEPS) {
      if (stageStatusOf(project, step.key) !== target) continue;
      text = `${step.label} ${STAGE_LABELS[target]}`;
      found = true;
      break;
    }
    if (found) break;
  }
  if (!found && STEPS.every(step => stageStatusOf(project, step.key) === "locked")) text = "配置 待开始";
  const rateSource = (project && project.lastReport) || (project && project.lastReview);
  if (rateSource) text = `${text} · 通过率 ${formatPassRate(rateSource.passRate)}`;
  return text;
}

function hasRunningTask(projectId, tasks) {
  return (tasks || []).some(task => task && task.projectId === projectId
    && (task.status === "queued" || task.status === "running"));
}

function runningTaskIdOf(projectId, tasks) {
  const task = (tasks || []).find(item => item && item.projectId === projectId
    && (item.status === "queued" || item.status === "running"));
  return task ? task.id : "";
}
function summaryStagesOf(project) { const stages = {}; for (const step of STEPS) stages[step.key] = stageStatusOf(project, step.key); return stages; }

function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(query).matches;
  });
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const media = window.matchMedia(query);
    const onChange = event => setMatches(event.matches);
    setMatches(media.matches);
    if (typeof media.addEventListener === "function") media.addEventListener("change", onChange);
    else if (typeof media.addListener === "function") media.addListener(onChange);
    return () => {
      if (typeof media.removeEventListener === "function") media.removeEventListener("change", onChange);
      else if (typeof media.removeListener === "function") media.removeListener(onChange);
    };
  }, [query]);
  return matches;
}
function TopBar(props) {
  const { project, runtime, onOpenSettings, onSelectProject, onNewProject, projects, narrow, immersive, onToggleImmersive, updateInfo, onOpenUpdate } = props || {};
  const [menuOpen, setMenuOpen] = useState(false);
  const known = runtime !== null && runtime !== undefined;
  const ready = known && runtime.ready === true;
  const runtimeText = !known ? "运行环境：检查中" : (ready ? "运行环境：可用" : "运行环境：未安装");
  return h("header", { className: "zc-topbar" },
    h("div", { className: "zc-topbar__brand" },
      h("span", { className: "zc-topbar__title" }, "智测工坊")),
    narrow ? h("div", { className: "zc-topbar__project-wrap" },
      h(Button, {
        variant: "text", zcId: "top.projectMenu", title: "切换项目", ariaExpanded: menuOpen, ariaHaspopup: "menu",
        onClick: () => setMenuOpen(value => !value),
      }, project ? `${project.name || "未命名项目"} ▾` : "选择项目 ▾"),
      h(NarrowProjectMenu, {
        open: menuOpen, projects: projects || [], currentId: project ? project.id : "",
        onSelect: id => { setMenuOpen(false); onSelectProject(id); },
        onNew: () => { setMenuOpen(false); onNewProject(); },
        onClose: () => setMenuOpen(false),
      })) : null,
    h("div", { className: "zc-spacer" }),
    h(Button, {
      variant: updateInfo && updateInfo.hasUpdate ? "primary" : "default",
      zcId: "top.update",
      title: updateInfo && updateInfo.hasUpdate ? `发现新版本 ${updateInfo.remoteShort || ""}` : "检查插件更新",
      onClick: onOpenUpdate,
    }, updateInfo && updateInfo.hasUpdate ? `发现新版 ${updateInfo.remoteShort || ""}` : "检查更新"),
    onToggleImmersive ? h(Button, {
      variant: "default", zcId: "top.immersive", title: immersive ? "退出全屏（Esc）" : "全屏展开，遮挡左侧导航栏",
      onClick: onToggleImmersive,
    }, immersive ? "退出全屏" : "全屏展开") : null,
    h(Button, {
      variant: "default", className: known && !ready ? "zc-runtime--warn" : "", zcId: "top.runtime",
      title: known && !ready ? "点击打开设置里的运行环境页" : undefined,
      onClick: () => onOpenSettings("runtime"),
    }, runtimeText),
    h(Button, { variant: "default", zcId: "top.settings", onClick: () => onOpenSettings("models") }, "设置"));
}

function NarrowProjectMenu(props) {
  const { open, projects, currentId, onSelect, onNew, onClose } = props || {};
  if (!open) return null;
  const items = (projects || []).map(project => ({
    id: project.id,
    label: project.id === currentId ? `${project.name || "未命名项目"}（当前）` : (project.name || "未命名项目"),
    zcId: `nav.project.${project.id}`,
    onSelect: () => onSelect(project.id),
  }));
  items.push({ id: "new", label: "新建项目", zcId: "nav.newProject", onSelect: onNew });
  return h("div", { className: "zc-project-popover" },
    h(Menu, { open: true, items, onClose, zcId: "nav.projectMenu", label: "项目列表" }));
}

function ProjectList(props) {
  const { projects, currentId, tasks, onSelect, onNew, onDelete, onRename, narrow } = props || {};
  const [menuFor, setMenuFor] = useState("");
  const list = projects || [];
  return h("aside", { className: `zc-sidebar${narrow ? " zc-sidebar--narrow" : ""}`, "aria-label": "项目列表" },
    h("div", { className: "zc-sidebar__head" },
      h("h2", { className: "zc-sidebar__title" }, "项目"),
      h(Button, { variant: "primary", zcId: "nav.newProject", onClick: onNew }, "新建项目")),
    list.length === 0
      ? h(Empty, { title: "还没有项目", description: "新建项目后，这里会列出全部项目。" })
      : h("ul", { className: "zc-project-list" }, list.map(project => {
        const active = project.id === currentId;
        const busy = hasRunningTask(project.id, tasks);
        return h("li", { key: project.id, className: `zc-project-item${active ? " zc-project-item--active" : ""}` },
          h("div", { className: "zc-project-item__row" },
            h("button", {
              type: "button", className: "zc-project-item__main", "data-zc-id": "nav.project",
              "aria-current": active ? "true" : undefined, title: project.name || "未命名项目",
              onClick: () => onSelect(project.id),
            },
            h("span", { className: "zc-project-item__name zc-truncate" }, project.name || "未命名项目"),
            h("span", { className: "zc-project-item__meta zc-truncate" }, stageSummaryText(project))),
            h(IconButton, {
              ariaLabel: "项目菜单", title: "项目菜单", zcId: `nav.projectMenu.${project.id}`, ariaExpanded: menuFor === project.id, ariaHaspopup: "menu",
              onClick: () => setMenuFor(value => (value === project.id ? "" : project.id)),
            }, "⋯")),
          menuFor === project.id ? h(Menu, {
            open: true, zcId: "nav.projectMenu", label: "项目操作", onClose: () => setMenuFor(""),
            items: [
              { id: "rename", label: "重命名…", zcId: "nav.projectMenu.rename",
                onSelect: () => { setMenuFor(""); onRename(project); } },
              { id: "delete", label: "删除项目…", zcId: "nav.projectMenu.delete", danger: true,
                disabled: busy, disabledReason: "项目还有运行中的任务，等任务结束或先停止任务。",
                title: busy ? "项目还有运行中的任务" : undefined,
                onSelect: () => { setMenuFor(""); onDelete(project); } },
            ],
          }) : null);
      })));
}
function StepNav(props) {
  const { project, currentStep, onSelect } = props || {};
  return h("nav", { className: "zc-stepnav", "aria-label": "步骤导航" },
    STEPS.map((step, index) => {
      const status = project ? stageStatusOf(project, step.key) : "todo";
      const active = step.key === currentStep;
      const mod = status === "done" ? " zc-stepnav__item--done" : (status === "locked" ? " zc-stepnav__item--locked" : "");
      return h("button", {
        key: step.key, type: "button",
        className: `zc-stepnav__item${active ? " zc-stepnav__item--active" : ""}${mod}`,
        "data-zc-id": `nav.step.${step.key}`, "aria-current": active ? "step" : undefined,
        onClick: () => onSelect(step.key),
      },
      h("span", { className: "zc-stepnav__num", "aria-hidden": "true" }, status === "done" ? "✓" : String(index + 1)),
      h("span", { className: "zc-stepnav__name" }, step.label),
      step.optional ? h("span", { className: "zc-stepnav__optional zc-muted" }, "可选") : null,
      h(StageBadge, { status }));
    }));
}

function stageNotice(step, status, onNavigateStep, designStatus) {
  const targetKey = status === "locked" ? (UNLOCK_TARGET[step.key] || "config") : (step.key === "review" && designStatus !== "done" ? "design" : "");
  const targetLabel = targetKey ? stepLabelOf(targetKey) : "";
  const title = `「${step.label}」${STAGE_LABELS[status]}`;
  let body = status === "locked" ? `先完成「${targetLabel}」，这一步才能继续。`
    : (step.key === "review" ? (designStatus !== "done" ? "用例有改动尚未定稿，请先去「用例」确认定稿。" : "用例或配置已更新，当前评审结果基于旧版，请重新生成步骤或点右上角「开始评审」。")
      : (step.key === "report" ? "评审有新运行记录，当前报告不是最新，请点右上角「生成报告…」更新。" : "上游数据有改动，建议重新扫描或运行当前步骤。"));
  if (step.key === "apitest" && status === "locked") body = "配置里填写后端地址后才能做接口测试；接口测试是可选步骤，也可以直接去评审。";
  const actionText = status === "locked" ? `去完成${targetLabel}` : (targetLabel ? `去更新${targetLabel}` : "");
  return h(Notice, {
    tone: "warn", title, zcId: `workspace.notice.${step.key}`,
    action: actionText ? h(Button, { variant: "default", zcId: `workspace.notice.${step.key}.go`, onClick: () => onNavigateStep(targetKey) }, actionText) : null,
  }, body);
}

function Workspace(props) {
  const { project, step, refreshToken, onNavigateStep, onOpenSettings, onRefreshProject, openTask, ctx } = props || {};
  const [localRefresh, setLocalRefresh] = useState(0);
  const status = project ? stageStatusOf(project, step.key) : "todo";
  const Page = stepPageOf(step.key);
  const Actions = typeof STEP_ACTIONS[step.key] === "function" ? STEP_ACTIONS[step.key] : null;
  const showNotice = Boolean(project) && ((status === "locked" && step.key !== "apitest") || status === "stale");
  return h("section", { className: "zc-workspace", "aria-label": step.label },
    step.key !== "design" ? h("div", { className: "zc-workspace__head" },
      h("div", { className: "zc-workspace__heading" },
        h("h1", { className: "zc-workspace__title" }, step.label),
        h("p", { className: "zc-workspace__desc zc-muted" }, STEP_DESCRIPTIONS[step.key] || "")),
      h("div", { className: "zc-workspace__actions" },
        Actions ? h(Actions, { project, step, openTask, onNavigateStep, onOpenSettings }) : null)) : null,
    showNotice ? stageNotice(step, status, onNavigateStep, project ? stageStatusOf(project, "design") : "todo") : null,
    h("div", { className: "zc-workspace__body" },
      Page ? h(Page, {
        project, refreshToken: refreshToken + localRefresh, openTask, onNavigateStep, onOpenSettings,
        onComplete: () => { setLocalRefresh(v => v + 1); if (typeof onRefreshProject === "function") onRefreshProject(); }, ctx,
      }) : h(Empty, { title: "这个页面正在改版", description: "后续任务会接入该步骤的界面。" })));
}

function WelcomePage(props) {
  const { onNew, onCheckRuntime } = props || {};
  return h("div", { className: "zc-welcome" },
    h("h1", { className: "zc-welcome__title" }, "开始第一个测试项目"),
    h("p", { className: "zc-welcome__desc" },
      "选择被测系统的源码目录，填写访问地址，就可以开始扫描页面和生成用例。"),
    h("div", { className: "zc-welcome__actions" },
      h(Button, { variant: "primary", zcId: "nav.newProject", onClick: onNew }, "新建项目")),
    h(Button, { variant: "text", zcId: "welcome.runtime", onClick: onCheckRuntime }, "先检查运行环境"));
}

function RenameProjectDialog(props) {
  const { open, project, onClose, onSaved } = props || {};
  const [name, setName] = useState(project && project.name ? project.name : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setName(project && project.name ? project.name : ""); setError(""); }, [open, project && project.id]);
  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) { setError("项目名称不能为空。"); return; }
    setBusy(true); setError("");
    let updated = null;
    try { updated = await api("project.update", { projectId: project.id, patch: { name: trimmed } }); }
    catch (requestError) { setError(apiErrorMessage(requestError)); }
    finally { setBusy(false); }
    if (updated && typeof onSaved === "function") await onSaved(updated);
  };
  const footer = h(Fragment, null,
    h(Button, { onClick: onClose, disabled: busy, disabledReason: "正在保存。" }, "取消"),
    h(Button, { variant: "primary", zcId: "project.rename.save", onClick: save, disabled: busy || !name.trim(), disabledReason: "请填写项目名称。" }, busy ? "保存中…" : "保存"));
  return h(Dialog, { open: Boolean(open), title: "重命名项目", onClose, width: 420, footer, zcId: "project.rename" },
    h(Field, { label: "项目名称", error, required: true },
      h(TextInput, { value: name, maxLength: 40, autoFocus: true, zcId: "project.rename.name", ariaLabel: "项目名称", onChange: event => setName(event.target.value) })));
}

function App(props) {
  const { ctx } = props || {};
  const [boot, setBoot] = useState({ loading: true, error: null, settings: null, projects: [], runtime: null, tasks: [], legacy: null });
  const [currentProjectId, setCurrentProjectId] = useState("");
  const [project, setProject] = useState(null);
  const [currentStep, setCurrentStep] = useState(readStoredStep);
  const [activeTaskId, setActiveTaskId] = useState("");
  const [dialog, setDialog] = useState(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [immersive, setImmersive] = useState(() => readLocalStorage(IMMERSIVE_KEY) === "1");
  const [updateInfo, setUpdateInfo] = useState(null);
  const checkUpdate = useCallback(() => {
    api("plugin.checkUpdate", {}).then(info => { if (mountedRef.current && info) setUpdateInfo(info); }).catch(err => console.warn("[zhice] 检查更新失败：", err));
  }, []);
  const toggleImmersive = useCallback(() => {
    setImmersive(prev => { const next = !prev; writeLocalStorage(IMMERSIVE_KEY, next ? "1" : ""); return next; });
  }, []);
  const narrow = useMediaQuery("(max-width: 899px)");
  const mountedRef = useRef(true);
  const loadProject = useCallback(async projectId => {
    if (!projectId) { setProject(null); return null; }
    try {
      const data = await api("project.get", { projectId });
      if (!mountedRef.current) return null;
      setProject(data);
      setBoot(previous => ({ ...previous, projects: previous.projects.map(item => (item.id === data.id ? { ...item, stages: summaryStagesOf(data) } : item)) }));
      return data;
    } catch (error) {
      if (!mountedRef.current) return null;
      setProject(null);
      showToast(`项目数据读取失败：${apiErrorMessage(error)}`, { tone: "err" });
      return null;
    }
  }, []);
  const loadBootstrap = useCallback(async options => {
    const showLoading = !options || options.showLoading !== false;
    if (showLoading) setBoot(previous => ({ ...previous, loading: true, error: null }));
    try {
      const data = await api("app.bootstrap");
      if (!mountedRef.current) return;
      const settings = data.settings && typeof data.settings === "object" ? data.settings : {};
      const projects = Array.isArray(data.projects) ? data.projects : [];
      const tasks = Array.isArray(data.tasks) ? data.tasks : [];
      setBoot({ loading: false, error: null, settings, projects, runtime: data.runtime || null, tasks, legacy: data.legacy && typeof data.legacy === "object" ? data.legacy : null });
      const stored = readLocalStorage(LAST_PROJECT_KEY);
      const settingsId = settings.ui && typeof settings.ui.lastProjectId === "string" ? settings.ui.lastProjectId : "";
      const exists = id => projects.some(item => item.id === id);
      let nextId = "";
      if (stored && exists(stored)) nextId = stored;
      else if (settingsId && exists(settingsId)) nextId = settingsId;
      else if (projects.length > 0) nextId = projects[0].id;
      setCurrentProjectId(nextId);
      setCurrentStep(readStoredStep());
      setActiveTaskId(nextId ? runningTaskIdOf(nextId, tasks) : "");
      if (nextId) { writeLocalStorage(LAST_PROJECT_KEY, nextId); await loadProject(nextId); }
      else setProject(null);
    } catch (error) {
      if (!mountedRef.current) return;
      if (showLoading) setBoot(previous => ({ ...previous, loading: false, error }));
      else showToast(apiErrorMessage(error), { tone: "err" });
    }
  }, [loadProject]);
  useEffect(() => {
    mountedRef.current = true;
    loadBootstrap();
    checkUpdate();
    return () => { mountedRef.current = false; };
  }, [loadBootstrap, checkUpdate]);
  const selectProject = useCallback(async projectId => {
    if (!projectId) return;
    setCurrentProjectId(projectId);
    setActiveTaskId(runningTaskIdOf(projectId, boot.tasks));
    writeLocalStorage(LAST_PROJECT_KEY, projectId);
    await loadProject(projectId);
  }, [boot.tasks, loadProject]);
  const selectStep = useCallback(stepKey => {
    if (!stepOf(stepKey)) return;
    setCurrentStep(stepKey);
    writeLocalStorage(LAST_STEP_KEY, stepKey);
    checkUpdate();
  }, [checkUpdate]);
  const openTask = useCallback(taskId => { if (taskId) setActiveTaskId(String(taskId)); }, []);
  const refreshTasks = useCallback(async () => {
    try {
      const tasks = await api("task.list");
      if (mountedRef.current) setBoot(previous => ({ ...previous, tasks: Array.isArray(tasks) ? tasks : [] }));
    } catch (error) {
      if (mountedRef.current) showToast(apiErrorMessage(error), { tone: "err" });
    }
  }, []);
  const onTaskSettled = useCallback(() => {
    setRefreshToken(value => value + 1);
    refreshTasks();
    if (currentProjectId) loadProject(currentProjectId);
  }, [currentProjectId, loadProject, refreshTasks]);
  const openSettings = useCallback(tab => setDialog({ type: "settings", payload: { tab: tab || "models" } }), []);
  const closeDialog = useCallback(() => setDialog(null), []);
  const openNewProject = useCallback(() => setDialog({ type: "newProject", payload: {} }), []);
  const requestRename = useCallback(target => setDialog({ type: "renameProject", payload: { project: target } }), []);
  const requestDelete = useCallback(async target => {
    try {
      const preview = await api("project.deletePreview", { projectId: target.id });
      setDialog({ type: "deleteProject", payload: { ...preview, projectId: target.id } });
    } catch (error) {
      showToast(apiErrorMessage(error), { tone: "err" });
    }
  }, []);
  const handleCreated = useCallback(async created => {
    setDialog(null);
    const id = typeof created === "string" ? created : (created && created.id ? created.id : "");
    await loadBootstrap({ showLoading: false });
    if (!id) return;
    setCurrentProjectId(id);
    setCurrentStep("design");
    writeLocalStorage(LAST_PROJECT_KEY, id);
    writeLocalStorage(LAST_STEP_KEY, "design");
    setActiveTaskId("");
    await loadProject(id);
  }, [loadBootstrap, loadProject]);
  const handleRenamed = useCallback(async () => {
    setDialog(null);
    await loadBootstrap({ showLoading: false });
    showToast("已保存", { tone: "ok" });
  }, [loadBootstrap]);
  const handleDeleted = useCallback(async projectId => {
    setDialog(null);
    if (projectId === currentProjectId) {
      setProject(null); setCurrentProjectId(""); setActiveTaskId("");
      writeLocalStorage(LAST_PROJECT_KEY, "");
    }
    await loadBootstrap({ showLoading: false });
    showToast("已删除项目", { tone: "ok" });
  }, [currentProjectId, loadBootstrap]);
  const confirmDelete = useCallback(async () => {
    if (!dialog || dialog.type !== "deleteProject") return;
    setDeleteBusy(true);
    try {
      await api("project.delete", {
        projectId: dialog.payload.projectId, confirmToken: dialog.payload.confirmToken,
      });
      await handleDeleted(dialog.payload.projectId);
    } catch (error) {
      showToast(apiErrorMessage(error), { tone: "err" });
    } finally {
      if (mountedRef.current) setDeleteBusy(false);
    }
  }, [dialog, handleDeleted]);
  const handleTaskDismiss = useCallback(() => setActiveTaskId(""), []);
  let dialogView = null;
  const closeSettings = useCallback(() => { setDialog(null); loadBootstrap({ showLoading: false }); }, [loadBootstrap]);
  if (dialog && dialog.type === "settings") {
    dialogView = typeof SettingsDialog === "function"
      ? h(SettingsDialog, { open: true, ctx, tab: dialog.payload.tab, initialTab: dialog.payload.tab, onClose: closeSettings })
      : h(Dialog, { open: true, title: "设置", onClose: closeSettings, width: 520, footer: h(Button, { onClick: closeSettings }, "关闭") },
        h(Notice, { tone: "info", title: "设置页面正在改版" }, "后续任务会接入设置页。现在可以先在项目配置里填写需要的信息。"));
  } else if (dialog && dialog.type === "newProject") {
    dialogView = typeof NewProjectDialog === "function"
      ? h(NewProjectDialog, { open: true, ctx, onClose: closeDialog, onCreated: handleCreated })
      : h(Dialog, { open: true, title: "新建项目", onClose: closeDialog, width: 520, footer: h(Button, { onClick: closeDialog }, "关闭") },
        h(Notice, { tone: "warn", title: "暂时不可用" }, "新建项目表单正在改版，后续任务会接入。"));
  } else if (dialog && dialog.type === "deleteProject") {
    const payload = dialog.payload;
    const counts = payload.counts || {};
    dialogView = typeof DeleteProjectDialog === "function"
      ? h(DeleteProjectDialog, { open: true, preview: payload, onClose: closeDialog, onDeleted: () => handleDeleted(payload.projectId) })
      : h(ConfirmDialog, {
        open: true, title: "删除项目", danger: true, confirmText: "删除", busy: deleteBusy,
        onCancel: closeDialog, onConfirm: confirmDelete,
        description: `将删除项目「${payload.name || "未命名项目"}」的全部数据：用例 ${formatNumber(counts.cases)} 条、`
          + `评审记录 ${formatNumber(counts.reviewRuns)} 次、报告 ${formatNumber(counts.reports)} 份、截图和录屏共 `
          + `${formatBytes(payload.sizeBytes)}。源码目录不会被删除。此操作不能撤销。`,
      });
  } else if (dialog && dialog.type === "renameProject") {
    dialogView = h(RenameProjectDialog, { open: true, project: dialog.payload.project, onClose: closeDialog, onSaved: handleRenamed });
  } else if (dialog && dialog.type === "pluginUpdate") {
    dialogView = typeof PluginUpdateDialog === "function"
      ? h(PluginUpdateDialog, { open: true, info: updateInfo, onClose: closeDialog, onUpdated: next => setUpdateInfo(next) })
      : null;
  }
  if (boot.loading) {
    return h("div", { className: "zc-app zc-app--single" }, h("main", { className: "zc-main zc-main--center" }, h(Empty, { title: "正在载入智测工坊", description: "正在读取项目和运行环境状态。" })), h(ToastViewport));
  }
  if (boot.error) {
    return h("div", { className: "zc-app zc-app--single" }, h("main", { className: "zc-main zc-main--center" }, h(ErrorBox, { error: boot.error, onRetry: () => loadBootstrap() })), h(ToastViewport));
  }
  const topbar = h(TopBar, { project, runtime: boot.runtime, projects: boot.projects, narrow, immersive, onToggleImmersive: toggleImmersive, updateInfo, onOpenUpdate: () => setDialog({ type: "pluginUpdate", payload: {} }), onSelectProject: selectProject, onNewProject: openNewProject, onOpenSettings: openSettings });
  const taskbar = activeTaskId ? h(TaskBarHost, { ctx, activeTaskId, onTaskSettled, onDismiss: handleTaskDismiss }) : null;
  const appCls = `zc-app${immersive ? " zc-app--immersive" : ""}`;
  if (boot.projects.length === 0) {
    return h("div", { className: `${appCls} zc-app--single` }, topbar, h(LegacyBanner, { legacy: boot.legacy, onImported: () => loadBootstrap({ showLoading: false }), onDismiss: () => loadBootstrap({ showLoading: false }) }),
      h("main", { className: "zc-main" }, h(WelcomePage, { onNew: openNewProject, onCheckRuntime: () => openSettings("runtime") })), dialogView, h(ToastViewport));
  }
  const step = stepOf(currentStep) || STEPS[0];
  return h("div", { className: appCls }, topbar, h(LegacyBanner, { legacy: boot.legacy, onImported: () => loadBootstrap({ showLoading: false }), onDismiss: () => loadBootstrap({ showLoading: false }) }),
    narrow ? null : h(ProjectList, { projects: boot.projects, currentId: currentProjectId, tasks: boot.tasks, narrow, onSelect: selectProject, onNew: openNewProject, onDelete: requestDelete, onRename: requestRename }),
    h("main", { className: "zc-main" }, h(StepNav, { project, currentStep: step.key, onSelect: selectStep }), h(Workspace, { project, step, refreshToken, onNavigateStep: selectStep, onOpenSettings: openSettings, onRefreshProject: onTaskSettled, openTask, ctx })),
    taskbar, dialogView, h(ToastViewport));
}
