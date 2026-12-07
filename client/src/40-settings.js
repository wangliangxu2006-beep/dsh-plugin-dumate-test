// T29 设置页：设置对话框外壳与「模型」页签（说明书 6.4 / 7.4 S6）。
// 余额按 state 渲染；宿主模型未授权时只显示授权按钮，不调用 models.balance（T15）。
// 源文件共享同一 factory 作用域，不写 import/export。

var SETTINGS_TABS = Object.freeze([
  { key: "models", label: "模型" },
  { key: "runtime", label: "运行环境" },
  { key: "repo", label: "代码仓库与缺陷平台" },
  { key: "safety", label: "安全规则" },
]);

var SETTINGS_ROUTING_ROWS = Object.freeze([
  { key: "case_fast", label: "快速生成用例" },
  { key: "case_deep", label: "深度生成用例" },
  { key: "review_steps", label: "生成执行步骤" },
  { key: "diagnose", label: "诊断与分析" },
]);

var SETTINGS_LIMIT_RESETS = Object.freeze([
  { value: "daily", label: "每日" },
  { value: "monthly", label: "每月" },
  { value: "none", label: "不重置" },
]);

function settingsTabKeyOf(value) {
  const found = SETTINGS_TABS.find(item => item.key === value);
  return found ? found.key : "models";
}

function settingsLimitLabel(reset) {
  const found = SETTINGS_LIMIT_RESETS.find(item => item.value === reset);
  return found ? found.label : "不重置";
}

/** 上限百分比：只在设置了上限时使用；超过上限按已达上限显示。 */
function settingsLimitPercent(limit) {
  const tokens = limit && Number(limit.tokens) > 0 ? Number(limit.tokens) : 0;
  const used = limit && Number(limit.used) > 0 ? Number(limit.used) : 0;
  if (tokens <= 0) return 0;
  return Math.min(100, Math.round((used / tokens) * 100));
}

/** 设置对话框：左侧页签、右侧内容；初始页签优先用 tab，其次 initialTab。 */
function SettingsDialog(props) {
  const { open, ctx, tab, initialTab, onClose } = props || {};
  const [active, setActive] = useState(settingsTabKeyOf(tab || initialTab || "models"));
  useEffect(() => {
    if (open) setActive(settingsTabKeyOf(tab || initialTab || "models"));
  }, [open, tab, initialTab]);
  const panels = {
    models: SettingsModelsTab, runtime: SettingsRuntimeTab, repo: SettingsRepoTab, safety: SettingsSafetyTab,
  };
  const Panel = panels[active] || SettingsModelsTab;
  return h(Dialog, { open: Boolean(open), title: "设置", onClose, width: 720, zcId: "settings" },
    h("div", { style: { display: "flex", gap: "var(--zc-sp-4)", minHeight: "420px", alignItems: "stretch" } },
      h("div", {
        role: "tablist", "aria-label": "设置页签", "aria-orientation": "vertical",
        style: { display: "flex", flex: "0 0 auto", flexDirection: "column", gap: "var(--zc-sp-1)", minWidth: "156px" },
      }, SETTINGS_TABS.map(item => h("button", {
        key: item.key, type: "button", role: "tab", "aria-selected": item.key === active,
        "data-zc-id": `set.tab.${item.key}`,
        style: {
          padding: "6px 10px", border: "1px solid var(--zc-border-2)", borderRadius: "var(--zc-radius)",
          background: item.key === active ? "var(--zc-accent-soft)" : "transparent",
          color: item.key === active ? "var(--zc-accent)" : "var(--zc-text)",
          font: "inherit", textAlign: "left", cursor: "pointer",
        },
        onClick: () => setActive(item.key),
      }, item.label))),
      h("div", { style: { display: "flex", flex: "1 1 auto", flexDirection: "column", gap: "var(--zc-sp-3)", minWidth: 0 } },
        h(Panel, { ctx, onClose }))));
}

function SettingsModelsTab({ ctx, onClose }) {
  const [data, setData] = useState(null);
  const [routing, setRouting] = useState(null);
  const [concurrency, setConcurrency] = useState("3");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState("");
  const [tests, setTests] = useState({});
  const [drafts, setDrafts] = useState({});
  const [consentOpen, setConsentOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api("models.list");
      setData(next);
      setRouting(next && next.routing ? next.routing : null);
      return next;
    } catch (requestError) {
      setError(requestError);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const applyBalance = useCallback((id, balance) => {
    setData(previous => {
      if (!previous) return previous;
      if (id === "host") return previous.host ? { ...previous, host: { ...previous.host, balance } } : previous;
      return { ...previous, custom: (previous.custom || []).map(card => (card.id === id ? { ...card, balance } : card)) };
    });
  }, []);

  /** 只查还没查过的余额；宿主模型只有在已授权（不是 need_consent）时才自动查询。 */
  const autoBalance = useCallback(async list => {
    if (!list) return;
    const jobs = [];
    if (list.host && list.host.enabled && list.host.balance && list.host.balance.state === "not_checked") {
      jobs.push({ id: "host", refresh: true });
    }
    (list.custom || []).forEach(card => {
      if (card.balance && card.balance.state === "not_checked") jobs.push({ id: card.id, refresh: false });
    });
    for (const job of jobs) {
      try {
        applyBalance(job.id, await api("models.balance", job.refresh ? { id: job.id, refresh: true } : { id: job.id }));
      } catch (requestError) {
        // 余额失败不阻断设置页：写回卡片，用户可点「重试」。
        applyBalance(job.id, {
          state: "error", display: "", source: "", checkedAt: "", detail: apiErrorMessage(requestError),
        });
      }
    }
  }, [applyBalance]);

  useEffect(() => {
    let cancelled = false;
    load().then(list => { if (!cancelled) autoBalance(list); });
    api("app.bootstrap").then(result => {
      if (cancelled) return;
      const settings = result && result.settings ? result.settings : {};
      const value = settings.concurrency !== undefined
        ? settings.concurrency
        : (settings.models ? settings.models.concurrency : undefined);
      if (value !== undefined && value !== null) setConcurrency(String(value));
    }).catch(requestError => {
      // 并发数只是输入框初值；取不到时保留默认值，不影响其它设置。
      console.warn("[zhice] 读取模型并发设置失败：", requestError);
    });
    return () => { cancelled = true; };
  }, [load, autoBalance]);

  const runAction = async (key, action) => {
    setBusy(key);
    setActionError(null);
    try {
      const result = await action();
      if (result) setData(result);
      return result;
    } catch (requestError) {
      setActionError(requestError);
      return null;
    } finally {
      setBusy("");
    }
  };

  const toggle = (card, isHost, next) => runAction(`${card.id}:toggle`, () => (isHost
    ? api("models.updateHost", { use: next })
    : api("models.updateCustom", { op: next ? "enable" : "disable", id: card.id })));

  const testModel = async id => {
    setBusy(`test:${id}`);
    setActionError(null);
    try {
      const result = await api("models.test", { id });
      setTests(previous => ({ ...previous, [id]: result }));
    } catch (requestError) {
      setTests(previous => ({ ...previous, [id]: { ok: false, error: apiErrorMessage(requestError) } }));
    } finally {
      setBusy("");
    }
  };

  const draftOf = card => {
    const current = drafts[card.id];
    if (current) return current;
    const limit = card.limit || {};
    return { tokens: limit.tokens > 0 ? String(limit.tokens) : "", reset: limit.reset || "none" };
  };
  const changeDraft = (id, patch) => setDrafts(previous => ({
    ...previous, [id]: { ...(previous[id] || { tokens: "", reset: "none" }), ...patch },
  }));

  const saveLimit = async (card, isHost) => {
    const draft = draftOf(card);
    const limit = { tokens: Math.max(0, Number(draft.tokens) || 0), reset: draft.reset };
    setBusy(`${card.id}:limit`);
    setActionError(null);
    try {
      if (isHost) {
        setData(await api("models.updateHost", { limit }));
      } else {
        // 上限保存要重建整份配置；Base URL 与模型 ID 按当前值从详情里取。
        const detail = await api("models.getCustom", { id: card.id });
        setData(await api("models.updateCustom", {
          op: "save", id: card.id, name: detail.name, baseUrl: detail.baseUrl, model: detail.model, limit,
        }));
      }
      setDrafts(previous => ({ ...previous, [card.id]: undefined }));
      showToast("已保存", { tone: "ok" });
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setBusy("");
    }
  };

  const refreshBalance = async id => {
    setBusy(`${id}:balance`);
    setActionError(null);
    try {
      applyBalance(id, await api("models.balance", { id, refresh: true }));
    } catch (requestError) {
      applyBalance(id, {
        state: "error", display: "", source: "", checkedAt: "", detail: apiErrorMessage(requestError),
      });
    } finally {
      setBusy("");
    }
  };

  const revokeConsent = async () => {
    setBusy("consent");
    setActionError(null);
    try {
      await api("models.hostBalanceConsent", { grant: false });
      await load();
      showToast("已取消授权", { tone: "ok" });
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setBusy("");
    }
  };

  const consentDone = async () => {
    setConsentOpen(false);
    showToast("已授权查询余额", { tone: "ok" });
    await autoBalance(await load());
  };

  const removeModel = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setActionError(null);
    try {
      setData(await api("models.updateCustom", { op: "delete", id: deleteTarget.id }));
      showToast("已删除模型", { tone: "ok" });
      setDeleteTarget(null);
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setDeleteBusy(false);
    }
  };

  const updateRouting = (task, field, value) => setRouting(previous => {
    const base = previous || {};
    const entry = base[task] || { primary: "host", fallback: "" };
    return { ...base, [task]: { ...entry, [field]: value } };
  });

  const saveRouting = async () => {
    const next = {};
    SETTINGS_ROUTING_ROWS.forEach(row => {
      const entry = (routing && routing[row.key]) || { primary: "host", fallback: "" };
      next[row.key] = { primary: entry.primary || "", fallback: entry.fallback || "" };
    });
    setBusy("routing");
    setActionError(null);
    try {
      setRouting(await api("models.saveRouting", { routing: next }));
      showToast("已保存", { tone: "ok" });
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setBusy("");
    }
  };

  const changeConcurrency = async value => {
    setConcurrency(String(value));
    setBusy("concurrency");
    setActionError(null);
    try {
      const settings = await api("settings.update", { concurrency: Number(value) });
      if (settings && settings.concurrency !== undefined) setConcurrency(String(settings.concurrency));
      showToast("已保存", { tone: "ok" });
    } catch (requestError) {
      setActionError(requestError);
    } finally {
      setBusy("");
    }
  };

  const custom = data && Array.isArray(data.custom) ? data.custom : [];
  const modelOptions = [{ value: "host", label: "宿主模型" }]
    .concat(custom.filter(card => card.enabled).map(card => ({ value: card.id, label: card.name || card.id })))
    .concat([{ value: "", label: "无" }]);

  const renderBalance = (card, isHost) => {
    const balance = card.balance || {};
    const state = balance.state || "not_checked";
    const refresh = h(Button, {
      zcId: "set.models.balanceRefresh", disabled: busy === `${card.id}:balance`,
      disabledReason: "正在查询余额。", onClick: () => refreshBalance(card.id),
    }, state === "error" ? "重试" : "刷新");
    let content = null;
    if (state === "ok") {
      content = h(Fragment, null, h("span", null, balance.display || "—"),
        h("span", { className: "zc-muted" }, `${balance.source || "服务商"} · ${formatTime(balance.checkedAt)} 查询`),
        refresh);
    } else if (state === "need_consent") {
      content = h(Fragment, null, h("span", { className: "zc-muted" }, "未授权查询"),
        h(Button, {
          variant: "primary", zcId: "set.models.hostConsent", disabled: !card.enabled,
          disabledReason: "宿主模型未启用，启用后才能查询余额。", onClick: () => setConsentOpen(true),
        }, "允许用宿主密钥查询余额…"));
    } else if (state === "unsupported") {
      content = h("span", { className: "zc-muted" }, "该服务商不支持查询余额");
    } else if (state === "error") {
      content = h(Fragment, null,
        h("span", { className: "zc-field__error" }, `查询失败：${balance.detail || "服务商没有返回原因。"}`), refresh);
    } else {
      content = h(Fragment, null, h("span", { className: "zc-muted" }, "还没查询"), refresh);
    }
    return h("div", { className: "zc-row" }, h("span", { className: "zc-field__label-text" }, "余额"), content,
      isHost && state !== "need_consent" ? h(Button, {
        variant: "text", zcId: "set.models.hostConsent.revoke", disabled: busy === "consent",
        disabledReason: "正在取消授权。", onClick: revokeConsent,
      }, "取消授权") : null);
  };

  const renderLimit = (card, isHost) => {
    const limit = card.limit || {};
    const draft = draftOf(card);
    return h("div", { className: "zc-col" },
      h("div", { className: "zc-row" },
        h("span", null, limit.tokens > 0
          ? `用量上限 ${formatNumber(limit.tokens)} / ${settingsLimitLabel(limit.reset)}`
          : "用量上限 未设置"),
        limit.tokens > 0 ? h("span", { className: "zc-muted" }, `已用 ${settingsLimitPercent(limit)}%`) : null,
        limit.reached ? h("span", { className: "zc-chip zc-chip--failed" }, "已达上限") : null),
      limit.tokens > 0 ? h(ProgressBar, { done: limit.used, total: limit.tokens, label: "用量上限" }) : null,
      h("div", { className: "zc-row" },
        h(TextInput, {
          value: draft.tokens, type: "number", inputMode: "numeric", zcId: "set.models.limit",
          placeholder: "上限 tokens，0 表示不设", ariaLabel: `${card.name || "模型"} 用量上限`,
          onChange: event => changeDraft(card.id, { tokens: event.target.value }),
        }),
        h(Select, {
          value: draft.reset, zcId: "set.models.limit.reset", ariaLabel: `${card.name || "模型"} 上限周期`,
          options: SETTINGS_LIMIT_RESETS,
          onChange: event => changeDraft(card.id, { reset: event.target.value }),
        }),
        h(Button, {
          zcId: "set.models.limit.save", disabled: busy === `${card.id}:limit`,
          disabledReason: "正在保存上限。", onClick: () => saveLimit(card, isHost),
        }, "保存上限")));
  };

  const renderCard = (card, isHost) => {
    const result = tests[card.id];
    return h("div", {
      key: card.id, className: "zc-col", "data-zc-id": `set.models.card.${card.id}`,
      style: {
        padding: "var(--zc-sp-3)", border: "1px solid var(--zc-border-2)",
        borderRadius: "var(--zc-radius)", background: "var(--zc-surface)",
      },
    },
    h("div", { className: "zc-row" },
      h("span", { className: "zc-field__label-text" }, card.name || (isHost ? "宿主模型" : "自配模型")),
      h(Switch, {
        checked: Boolean(card.enabled), zcId: "set.models.enabled",
        ariaLabel: `${card.name || "模型"} 启用`, onChange: next => toggle(card, isHost, next),
      }, "启用"),
      h(Button, {
        zcId: "set.models.test", disabled: busy === `test:${card.id}`,
        disabledReason: "正在测试模型连接。", onClick: () => testModel(card.id),
      }, "测试"),
      !isHost ? h(Button, { zcId: "set.models.edit", onClick: () => { setEditTarget(card); setEditOpen(true); } }, "编辑") : null,
      !isHost ? h(Button, { variant: "danger", zcId: "set.models.delete", onClick: () => setDeleteTarget(card) }, "删除") : null,
      result ? h("span", { className: result.ok ? "zc-muted" : "zc-field__error" }, result.ok
        ? `可用 · ${formatNumber(result.latencyMs)} 毫秒`
        : `测试失败：${result.error || result.reply || "原因未知"}`) : null),
    h("p", { className: "zc-muted", style: { margin: 0 } },
      `今日 ${formatNumber(card.usage && card.usage.today)} · 本月 ${formatNumber(card.usage && card.usage.month)}`
      + ` · 累计 ${formatNumber(card.usage && card.usage.total)} tokens`
      + ` · ${formatNumber(card.usage && card.usage.requests)} 次调用`),
    renderLimit(card, isHost),
    renderBalance(card, isHost));
  };

  return h("section", { className: "zc-col", "data-zc-id": "set.models.page", "aria-label": "模型设置" },
    h("div", { className: "zc-row" },
      h("h3", { style: { margin: 0 } }, "模型"),
      h("span", { className: "zc-spacer" }),
      h(Button, {
        variant: "primary", zcId: "set.models.add",
        onClick: () => { setEditTarget(null); setEditOpen(true); },
      }, "+ 添加自配模型")),
    error ? h(ErrorBox, { error, onRetry: () => load(), zcId: "set.models.error" }) : null,
    actionError ? h(ErrorBox, { error: actionError, zcId: "set.models.actionError" }) : null,
    loading && !data ? h("p", { className: "zc-muted" }, "正在读取模型列表…") : null,
    data ? h("div", { className: "zc-col" },
      data.host ? renderCard(data.host, true) : h(Notice, { tone: "warn", title: "宿主没有可用的默认模型" },
        "请先在宿主里选择一个默认模型，或添加自配模型后使用。"),
      custom.length === 0
        ? h("p", { className: "zc-muted" }, "还没有自配模型。可以添加一个，用于中转或备用。")
        : custom.map(card => renderCard(card, false))) : null,
    data ? h("div", { className: "zc-col", "data-zc-id": "set.models.routing" },
      h("h3", { style: { margin: 0 } }, "任务分配"),
      SETTINGS_ROUTING_ROWS.map(row => {
        const entry = (routing && routing[row.key]) || { primary: "host", fallback: "" };
        return h("div", { key: row.key, className: "zc-row" },
          h("span", { style: { minWidth: "96px" } }, row.label),
          h("span", { className: "zc-muted" }, "首选"),
          h(Select, {
            value: entry.primary || "", zcId: `set.models.routing.${row.key}.primary`,
            ariaLabel: `${row.label} 首选模型`, options: modelOptions,
            onChange: event => updateRouting(row.key, "primary", event.target.value),
          }),
          h("span", { className: "zc-muted" }, "备选"),
          h(Select, {
            value: entry.fallback || "", zcId: `set.models.routing.${row.key}.fallback`,
            ariaLabel: `${row.label} 备选模型`, options: modelOptions,
            onChange: event => updateRouting(row.key, "fallback", event.target.value),
          }));
      }),
      h("div", { className: "zc-row" },
        h(Button, {
          variant: "primary", zcId: "set.models.routing.save", disabled: busy === "routing",
          disabledReason: "正在保存任务分配。", onClick: saveRouting,
        }, "保存"),
        h("span", { className: "zc-muted" }, "达到用量上限的模型会被跳过，下一次生成自动使用备选模型。"))) : null,
    data ? h("div", { className: "zc-row" },
      h("span", null, "同时运行的模型请求数"),
      h(Select, {
        value: concurrency, zcId: "set.models.concurrency", ariaLabel: "同时运行的模型请求数",
        options: [1, 2, 3, 4, 5, 6].map(value => ({ value: String(value), label: String(value) })),
        disabled: busy === "concurrency", disabledReason: "正在保存。",
        onChange: event => changeConcurrency(event.target.value),
      })) : null,
    h(BalanceConsentDialog, { open: consentOpen, ctx, onClose: () => setConsentOpen(false), onDone: consentDone }),
    h(ModelEditDialog, {
      open: editOpen, ctx, model: editTarget,
      onClose: () => { setEditOpen(false); setEditTarget(null); },
      onSaved: cards => setData(cards),
    }),
    h(ConfirmDialog, {
      open: Boolean(deleteTarget), title: "删除自配模型", danger: true, confirmText: "删除", busy: deleteBusy,
      description: deleteTarget
        ? `删除后这个模型的配置与 API Key 都会被清除，已产生的用量记录保留。确定删除「${deleteTarget.name || deleteTarget.id}」吗？`
        : "",
      onCancel: () => setDeleteTarget(null), onConfirm: removeModel, zcId: "set.models.deleteConfirm",
    }));
}
