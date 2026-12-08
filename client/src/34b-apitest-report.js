// 接口测试报告预览与 HTML/JSON 导出弹窗。
function escapeHtmlText(text) {
  return String(text == null ? "" : text)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function buildApiReportHtml(project, latestRun, rows) {
  const name = escapeHtmlText((project && project.name) || "未命名项目");
  const backendUrl = escapeHtmlText(apiBaseUrlOf(project));
  const summary = (latestRun && latestRun.summary) || {};
  const tdStyle = "border:1px solid lightgray;padding:8px 10px;text-align:left;vertical-align:top";
  const thStyle = `${tdStyle};background:whitesmoke`;
  const trs = rows.map(row => `<tr>
    <td style="${tdStyle}">${escapeHtmlText(row.method)}</td>
    <td style="${tdStyle}"><code>${escapeHtmlText(row.path)}</code></td>
    <td style="${tdStyle}">${escapeHtmlText(row.statusLabel)}</td>
    <td style="${tdStyle}">${escapeHtmlText(row.httpStatus)}</td>
    <td style="${tdStyle}">${escapeHtmlText(row.duration)}</td>
    <td style="${tdStyle}">${escapeHtmlText(row.reason || "—")}</td>
  </tr>`).join("");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${name} - 接口测试报告</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;margin:24px;line-height:1.5"><h1>${name} · 接口测试报告</h1>
<p>后端地址：<code>${backendUrl || "—"}</code> · 运行时间：${escapeHtmlText(formatTime(latestRun && latestRun.startedAt))}</p>
<p>统计：通过 ${formatNumber(summary.passed || 0)} · 失败 ${formatNumber(summary.failed || 0)} · 跳过 ${formatNumber(summary.skipped || 0)} · 未执行 ${formatNumber(summary.not_run || 0)}</p>
<table style="border-collapse:collapse;width:96%;margin-top:16px;font-size:13px"><thead><tr><th style="${thStyle}">方法</th><th style="${thStyle}">路径</th><th style="${thStyle}">结论</th><th style="${thStyle}">状态码</th><th style="${thStyle}">耗时</th><th style="${thStyle}">说明 / 错误原因</th></tr></thead><tbody>${trs}</tbody></table>
</body></html>`;
}

function downloadBlobText(fileName, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ApiReportDialog(props) {
  const { open, onClose, project, latestRun, endpoints, blockedMap, resultById } = props || {};
  const rows = useMemo(() => (endpoints || []).map(ep => {
    const res = resultById && resultById.get(ep.id);
    const bucket = apiBucketOf(ep, res || null, blockedMap);
    const httpStatus = res && res.response && res.response.status ? `HTTP ${res.response.status}` : "—";
    const diag = latestRun && latestRun.diagnosis && latestRun.diagnosis[ep.id] ? latestRun.diagnosis[ep.id].text : "";
    return {
      id: ep.id,
      method: apiTextOf(ep.method),
      path: apiTextOf(ep.path),
      statusLabel: bucket.label || bucket.key,
      httpStatus,
      duration: apiDurationOf(res || null),
      reason: bucket.reason || (res && res.error) || diag || "",
    };
  }), [endpoints, resultById, blockedMap, latestRun]);
  const summary = (latestRun && latestRun.summary) || {};
  const html = useMemo(() => (open && latestRun ? buildApiReportHtml(project, latestRun, rows) : ""), [open, project, latestRun, rows]);
  const footer = h(Fragment, null,
    h(Button, { onClick: onClose }, "关闭"),
    h(Button, {
      zcId: "api.report.downloadJson",
      onClick: () => downloadBlobText(`apitest-${(project && project.id) || "report"}.json`, JSON.stringify({ summary, results: rows }, null, 2), "application/json;charset=utf-8"),
    }, "下载 JSON"),
    h(Button, {
      variant: "primary", zcId: "api.report.downloadHtml",
      onClick: () => downloadBlobText(`apitest-${(project && project.id) || "report"}.html`, html, "text/html;charset=utf-8"),
    }, "下载 HTML 报告"));

  return h(Dialog, { open: Boolean(open && latestRun), title: "接口测试报告预览", onClose, width: 920, footer, zcId: "api.report.dialog" },
    h("div", { className: "zc-row" },
      h("span", null, `通过 ${formatNumber(summary.passed || 0)}`),
      h("span", null, `失败 ${formatNumber(summary.failed || 0)}`),
      h("span", null, `跳过 ${formatNumber(summary.skipped || 0)}`),
      h("span", { className: "zc-muted" }, `运行时间 ${formatTime(latestRun && latestRun.startedAt)}`)),
    h("iframe", {
      sandbox: "", srcDoc: html, title: "接口测试报告预览",
      style: { width: "-webkit-fill-available", height: "64vh", border: "1px solid var(--zc-border-2)", background: "var(--zc-surface)" },
    }));
}
