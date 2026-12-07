// T32 旧版数据迁移提示条：导入项目、用例、自配模型、用量累计值与仓库配置。
// 提示条只使用 app.bootstrap 返回的 legacy 计数，不读取旧文件内容。
function LegacyBanner(props) {
  const { legacy, onImported, onDismiss } = props || {};
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (!legacy || legacy.found !== true) return null;
  const countOf = value => (Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0);
  const projects = countOf(legacy.projects);
  const models = countOf(legacy.models);
  const runImport = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api("migrate.import");
      const imported = result && result.imported && typeof result.imported === "object" ? result.imported : {};
      const skipped = result && Array.isArray(result.skipped) ? result.skipped : [];
      showToast(`已导入 ${formatNumber(imported.projects || 0)} 个项目、${formatNumber(imported.models || 0)} 个模型`, { tone: "ok" });
      if (skipped.length > 0) {
        showToast(`另有 ${formatNumber(skipped.length)} 项旧数据没有导入，详情见旧目录里的 MIGRATED_TO_V2.txt。`, { tone: "warn" });
      }
      if (typeof onImported === "function") await onImported();
    } catch (requestError) {
      setError(requestError);
    } finally {
      setBusy(false);
    }
  };
  const runDismiss = async () => {
    try {
      await api("migrate.dismiss");
      if (typeof onDismiss === "function") await onDismiss();
    } catch (requestError) {
      showToast(apiErrorMessage(requestError), { tone: "err" });
    }
  };
  return h("div", { className: "zc-legacy-banner" }, h(Notice, {
    tone: "warn",
    zcId: "legacy.banner",
    title: `发现旧版数据（${formatNumber(projects)} 个项目、${formatNumber(models)} 个模型），是否导入？`,
    action: h("div", { className: "zc-row" },
      h(Button, {
        variant: "primary", zcId: "legacy.import", onClick: runImport,
        disabled: busy, disabledReason: "正在导入旧数据，请稍等。",
      }, busy ? "导入中…" : "导入"),
      h(Button, {
        zcId: "legacy.dismiss", onClick: runDismiss,
        disabled: busy, disabledReason: "正在导入旧数据，请稍等。",
      }, "不再提示")),
  },
  h("p", { className: "zc-muted", "data-zc-id": "legacy.description" },
    "只导入项目、用例、自配模型、用量累计值和仓库配置；旧的评审记录与接口测试记录格式不兼容，不会导入。旧文件会保留。"),
  error ? h(ErrorBox, { error, zcId: "legacy.error" }) : null));
}
