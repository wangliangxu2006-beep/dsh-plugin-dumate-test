window.__ModuleLoader__.load({
  id: "@dumate/harness-test-workbench",
  factory(require) {
    const { createElement: h, Fragment, useEffect, useId, useMemo, useRef, useState } = require("react");
    const PANEL = "dumate-test-workbench";
    const PIPELINE_PANEL = "dumate-test-pipeline";
    const CASE_PANEL = "dumate-test-cases";
    const API_WHITEBOX_PANEL = "dumate-api-whitebox";
    const REVIEW_PANEL = "dumate-auto-review";
    const CHAT = "dumate.test-workbench.conversation";
    const ROUTE = "api/dumate-workbench";
    const UPDATED = "dumate-workbench:updated";
    const MODELS_UPDATED = "dumate-workbench:models-updated";
    const styles = [
      "[data-dumate-qaw] {color:var(--dsw-alias-label-primary,#1c2636);font-size:14px;line-height:1.5;}",
      "[data-dumate-qaw].qa-page {height:100%;min-height:0;overflow:hidden;background:var(--dsw-alias-bg-base,#fff);}",
      ".qa-case-page {display:flex;flex-direction:column;}",
      ".qa-case-page .qa-case-top {flex:none;display:flex;align-items:center;justify-content:space-between;gap:10px 18px;flex-wrap:wrap;padding:14px clamp(16px,4vw,48px);}",
      ".qa-case-page .qa-case-top h1 {font-size:20px;margin:0;}",
      ".qa-case-page .qa-case-title {min-width:0;display:grid;gap:3px;overflow-wrap:anywhere;}",
      ".qa-case-page .qa-case-title p {font-size:12px;}",
      ".qa-case-page .qa-recent-runs {display:flex;gap:6px;align-items:center;flex-wrap:wrap;}",
      ".qa-case-page .qa-recent-runs select {width:min(250px,72vw);}",
      ".qa-case-page .qa-coverage-list {margin-block:0;padding-inline-start:20px;overflow-wrap:anywhere;}",
      ".qa-case-page .qa-coverage-list li+li {margin-top:8px;}",
      ".qa-case-page .qa-transcript {flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;}",
      ".qa-case-page .qa-thread {max-width:1000px;margin:auto;padding:24px clamp(16px,4vw,40px);}",
      ".qa-case-page .qa-setup-heading {display:grid;gap:5px;}",
      "[data-dumate-qaw].qa-case-page .qa-setup-heading h2 {font-size:clamp(21px,3vw,28px);line-height:1.2;letter-spacing:-.025em;}",
      ".qa-case-page .qa-case-views {flex:none;overflow-x:auto;padding:0 clamp(12px,3vw,48px);border-block:1px solid var(--dsw-alias-border-l1,#dce3ee);}",
      ".qa-case-page .qa-case-views ol {display:grid;grid-template-columns:repeat(4,minmax(140px,1fr));min-width:560px;max-width:1040px;margin:0 auto;padding:0;list-style:none;}",
      ".qa-case-page .qa-subtabs {display:inline-flex;flex-wrap:nowrap;flex:none;gap:4px;padding:3px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 4%,transparent);max-width:100%;overflow-x:auto;}",
      "[data-dumate-qaw] .qa-subtabs button {min-height:32px;padding:4px 12px;border:0;border-radius:7px;background:none;font-size:13px;font-weight:600;white-space:nowrap;flex:none;}",
      "[data-dumate-qaw] .qa-subtabs button[aria-pressed=true] {background:var(--dsw-alias-bg-base,#fff);color:#245fce;box-shadow:0 1px 3px rgba(0,0,0,.12);}",
      ".qa-case-page .qa-case-views li {display:flex;min-width:0;}",
      "[data-dumate-qaw] .qa-case-views button[data-case-step] {display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-rows:auto auto;align-items:center;gap:0 7px;width:100%;min-height:58px;padding:8px;border:0;border-bottom:2px solid transparent;border-radius:0;background:none;text-align:start;white-space:nowrap;}",
      "[data-dumate-qaw] .qa-case-views button[data-case-step][aria-pressed=true] {border-bottom-color:#4879d6;background:color-mix(in srgb,#4879d6 8%,transparent);}",
      "[data-dumate-qaw] .qa-case-views button[data-case-step]:focus-visible {outline-offset:-3px;}",
      ".qa-case-page .qa-step-marker {grid-row:span 2;display:grid;place-items:center;width:21px;height:21px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:50%;font-size:11px;font-variant-numeric:tabular-nums;}",
      ".qa-case-page .qa-case-views [aria-current=step] .qa-step-marker {background:#245fce;border-color:#245fce;color:#fff;}",
      ".qa-case-page .qa-step-title {font-weight:650;}",
      ".qa-case-page .qa-step-state {font-size:11px;color:var(--dsw-alias-label-secondary,#55647a);}",
      ".qa-case-page :is(.qa-step-state,.qa-page-state)[data-state=complete] {color:var(--dsw-alias-state-success-primary,#25764d);}",
      ".qa-case-page :is(.qa-step-state,.qa-page-state)[data-state=failed] {color:var(--dsw-alias-state-error-primary,#ab2530);}",
      ".qa-case-page :is(.qa-step-state,.qa-page-state):is([data-state=partial],[data-state=attention],[data-state=needs_input]) {color:var(--dsw-alias-state-warning-primary,#805308);}",
      ".qa-case-page :is(.qa-step-state,.qa-page-state)[data-state=running] {color:var(--dsw-alias-label-primary,#1c2636);}",
      ".qa-case-page .qa-page-scope,.qa-case-page .qa-page-groups {display:grid;gap:14px;min-width:0;}",
      ".qa-case-page .qa-page-filters {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:10px;}",
      ".qa-case-page .qa-page-filters label {display:grid;gap:4px;min-width:0;}",
      ".qa-case-page .qa-page-picked {display:grid;gap:5px;min-width:0;}",
      ".qa-case-page .qa-page-picked ul {display:flex;flex-wrap:wrap;gap:5px;max-height:132px;overflow:auto;list-style:none;margin:0;padding:3px;}",
      ".qa-case-page .qa-page-picked li {display:flex;align-items:center;gap:4px;max-width:100%;padding-inline-start:8px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:7px;font-size:12px;}",
      ".qa-case-page .qa-page-picked li>span {min-width:0;overflow-wrap:anywhere;}",
      "[data-dumate-qaw] .qa-page-picked button {min-width:28px;min-height:28px;border:0;background:none;padding:0 6px;}",
      ".qa-case-page .qa-page-group {min-width:0;margin:0;padding:0;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:9px;}",
      ".qa-case-page .qa-page-group legend {margin-inline-start:10px;padding-inline:4px;font-weight:650;overflow-wrap:anywhere;}",
      ".qa-case-page .qa-group-actions {display:flex;justify-content:end;padding:2px 11px 5px;}",
      ".qa-case-page .qa-page-choice {display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:10px;align-items:center;min-height:50px;padding:6px 12px;overflow-wrap:anywhere;}",
      ".qa-case-page .qa-page-choice+.qa-page-choice {border-top:1px solid var(--dsw-alias-border-l3,#dce3ee);}",
      ".qa-case-page .qa-page-choice:has(:checked) {background:color-mix(in srgb,#4879d6 7%,transparent);}",
      "[data-dumate-qaw] .qa-page-choice input[type=checkbox] {width:17px;height:17px;min-height:0;padding:0;margin:0;accent-color:#245fce;}",
      ".qa-case-page .qa-page-state {font-size:12px;font-weight:550;}",
      ".qa-case-page .qa-page-scope-footer {position:sticky;bottom:0;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:10px 0;border-top:1px solid var(--dsw-alias-border-l1,#dce3ee);background:var(--dsw-alias-bg-base,#fff);}",
      ".qa-case-page .qa-run-list {display:grid;gap:10px;margin:0;padding:0;list-style:none;}",
      ".qa-case-page .qa-run-list>li {display:grid;gap:9px;min-width:0;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:9px;overflow-wrap:anywhere;}",
      ".qa-case-page .qa-run-heading {display:flex;align-items:start;justify-content:space-between;gap:6px 12px;flex-wrap:wrap;}",
      ".qa-case-page .qa-run-heading h3 {font-size:15px;margin:0;}",
      ".qa-case-page .qa-page-blocks {display:grid;gap:8px;list-style:none;margin:0;padding:2px 0 2px 12px;border-inline-start:2px solid var(--dsw-alias-border-l1,#dce3ee);}",
      ".qa-case-page .qa-page-blocks>li {display:grid;gap:3px;padding:4px 0;}",
      ".qa-case-page .qa-diagnostic-issues {display:grid;gap:4px;margin:2px 0;padding-inline-start:20px;font-size:13px;}",
      ".qa-case-page .qa-diagnostic-issues code {display:inline;font-weight:600;}",
      ".qa-case-page .qa-batch-stages {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,135px),1fr));gap:8px;list-style:none;margin:0;padding:0;}",
      ".qa-case-page .qa-batch-stages li {display:grid;gap:3px;align-content:start;padding:7px 9px;border-block-start:2px solid var(--dsw-alias-border-l1,#dce3ee);background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 4%,transparent);border-radius:0 0 6px 6px;}",
      ".qa-case-page .qa-batch-stages li[data-state=running] {border-block-start-color:#4879d6;}",
      ".qa-case-page .qa-batch-stages li[data-state=failed] {border-block-start-color:var(--dsw-alias-state-error-primary,#ab2530);}",
      ".qa-case-page .qa-batch-stages strong {font-size:13px;}",
      ".qa-case-page .qa-batch-features summary {cursor:pointer;font-size:13px;}",
      ".qa-case-page .qa-batch-features ul {margin:3px 0;padding-inline-start:22px;}",
      ".qa-case-page .qa-author-pages {display:grid;gap:18px;}",
      ".qa-case-page .qa-author-pages :is(h3,h4) {margin:0;}",
      ".qa-case-page .qa-author-pages h4 {font-size:13px;color:var(--dsw-alias-label-secondary,#55647a);}",
      ".qa-case-page .qa-case-facts {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:16px;margin:0;padding:16px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:10px;}",
      ".qa-case-page .qa-case-facts dt {font-size:12px;color:var(--dsw-alias-label-secondary,#55647a);}",
      ".qa-case-page .qa-case-facts dd {margin:4px 0 0;overflow-wrap:anywhere;}",
      ".qa-case-page .qa-activity {display:grid;gap:7px;padding:13px 15px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:10px;}",
      ".qa-case-page .qa-trace-nav {display:grid;grid-auto-flow:column;grid-auto-columns:minmax(108px,1fr);gap:6px;list-style:none;margin:0;padding:3px;overflow-x:auto;}",
      "[data-dumate-qaw] .qa-trace-nav button {display:grid;gap:2px;justify-items:start;width:100%;min-height:46px;text-align:start;font-size:12px;}",
      "[data-dumate-qaw] .qa-trace-nav button[aria-pressed=true] {border-color:#4879d6;background:color-mix(in srgb,#4879d6 8%,transparent);}",
      ".qa-case-page .qa-trace-detail {display:grid;gap:11px;min-width:0;padding:12px;border:1px solid var(--dsw-alias-border-l3,#dce3ee);border-radius:9px;overflow-wrap:anywhere;}",
      ".qa-case-page .qa-trace-events {margin:0;padding-inline-start:22px;}",
      ".qa-case-page .qa-trace-events li+li {margin-top:6px;overflow-wrap:anywhere;}",
      ".qa-case-page .qa-trace-events time {white-space:nowrap;margin-inline-end:8px;font-size:12px;font-variant-numeric:tabular-nums;}",
      ".qa-case-page .qa-trace-calls {display:grid;gap:6px;list-style:none;margin:0;padding:0;}",
      ".qa-case-page .qa-trace-calls li {display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 9px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 4%,transparent);border-radius:7px;}",
      ".qa-case-page .qa-trace-calls span {display:block;font-size:12px;}",
      ".qa-case-page .qa-hflow {display:grid;gap:16px;min-width:0;}",
      ".qa-case-page .qa-hflow-head {display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;}",
      ".qa-case-page .qa-hflow-kpis {display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;}",
      ".qa-case-page .qa-hflow-kpi {display:grid;gap:3px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 3%,transparent);}",
      ".qa-case-page .qa-hflow-kpi span {font-size:12px;color:var(--dsw-alias-label-secondary,#55647a);}",
      ".qa-case-page .qa-hflow-kpi strong {font-size:15px;font-variant-numeric:tabular-nums;}",
      ".qa-case-page .qa-hflow-track-wrap {overflow-x:auto;padding:4px 2px 14px;}",
      ".qa-case-page .qa-hflow-master {display:flex;align-items:stretch;gap:0;min-width:780px;margin:0;padding:0;list-style:none;}",
      ".qa-case-page .qa-hflow-master>li {display:flex;align-items:center;flex:1 1 0;min-width:0;}",
      ".qa-case-page .qa-hflow-arrow {flex:none;display:grid;place-items:center;width:28px;color:var(--dsw-alias-label-secondary,#55647a);font-size:13px;user-select:none;}",
      "[data-dumate-qaw] .qa-hflow-node {position:relative;display:grid;gap:5px;align-content:start;width:100%;min-height:92px;padding:12px 12px 11px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-top-width:3px;border-radius:11px;background:var(--dsw-alias-bg-base,#fff);text-align:start;transition:border-color .15s,background-color .15s,transform .15s;}",
      "[data-dumate-qaw] .qa-hflow-node:hover {border-color:#4879d6;transform:translateY(-1px);}",
      "[data-dumate-qaw] .qa-hflow-node[data-state=complete] {border-top-color:var(--dsw-alias-state-success-primary,#25764d);}",
      "[data-dumate-qaw] .qa-hflow-node[data-state=running] {border-top-color:#4879d6;}",
      "[data-dumate-qaw] .qa-hflow-node:is([data-state=partial],[data-state=attention],[data-state=waiting]) {border-top-color:var(--dsw-alias-state-warning-primary,#b4690e);}",
      "[data-dumate-qaw] .qa-hflow-node[data-state=failed] {border-top-color:var(--dsw-alias-state-error-primary,#ab2530);}",
      "[data-dumate-qaw] .qa-hflow-node[aria-pressed=true] {border-color:#4879d6;background:color-mix(in srgb,#4879d6 9%,var(--dsw-alias-bg-base,#fff));box-shadow:0 4px 16px color-mix(in srgb,#4879d6 14%,transparent);}",
      "[data-dumate-qaw] .qa-hflow-node[aria-pressed=true]::after {content:'';position:absolute;left:50%;bottom:-9px;transform:translateX(-50%);border-inline:7px solid transparent;border-top:8px solid #4879d6;}",
      ".qa-case-page .qa-hflow-node-top {display:flex;align-items:center;justify-content:space-between;gap:6px;}",
      ".qa-case-page .qa-hflow-num {display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;font-size:11px;font-weight:700;background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 10%,transparent);font-variant-numeric:tabular-nums;}",
      "[data-dumate-qaw] .qa-hflow-node[aria-pressed=true] .qa-hflow-num {background:#245fce;color:#fff;}",
      ".qa-case-page .qa-hflow-title {font-size:13px;font-weight:650;line-height:1.3;}",
      ".qa-case-page .qa-hflow-metric {font-size:12px;color:var(--dsw-alias-label-secondary,#55647a);line-height:1.35;}",
      ".qa-case-page .qa-hflow-subpanel {display:grid;gap:14px;min-width:0;padding:16px;border:1px solid color-mix(in srgb,#4879d6 45%,var(--dsw-alias-border-l1,#dce3ee));border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 2.5%,var(--dsw-alias-bg-base,#fff));}",
      ".qa-case-page .qa-hflow-subhead {display:flex;align-items:start;justify-content:space-between;gap:10px 16px;flex-wrap:wrap;}",
      ".qa-case-page .qa-hflow-subhead h3 {font-size:15px;margin:0;}",
      ".qa-case-page .qa-hflow-rail {display:flex;align-items:stretch;gap:8px;overflow-x:auto;padding:2px 2px 6px;margin:0;list-style:none;}",
      ".qa-case-page .qa-hflow-rail>li {flex:0 0 auto;min-width:176px;max-width:236px;display:flex;}",
      "[data-dumate-qaw] .qa-hflow-pill {display:grid;gap:4px;align-content:start;width:100%;padding:9px 11px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-left-width:3px;border-radius:9px;background:var(--dsw-alias-bg-base,#fff);text-align:start;font-size:12px;}",
      "[data-dumate-qaw] .qa-hflow-pill[data-state=complete] {border-left-color:var(--dsw-alias-state-success-primary,#25764d);}",
      "[data-dumate-qaw] .qa-hflow-pill[data-state=running] {border-left-color:#4879d6;}",
      "[data-dumate-qaw] .qa-hflow-pill:is([data-state=partial],[data-state=attention],[data-state=waiting],[data-state=needs_input]) {border-left-color:var(--dsw-alias-state-warning-primary,#b4690e);}",
      "[data-dumate-qaw] .qa-hflow-pill[data-state=failed] {border-left-color:var(--dsw-alias-state-error-primary,#ab2530);}",
      "[data-dumate-qaw] .qa-hflow-pill[aria-pressed=true] {border-color:#4879d6;background:color-mix(in srgb,#4879d6 9%,var(--dsw-alias-bg-base,#fff));}",
      ".qa-case-page .qa-hflow-pipeline {display:flex;align-items:stretch;gap:0;overflow-x:auto;padding:2px 0;margin:0;list-style:none;}",
      ".qa-case-page .qa-hflow-pipeline>li {display:flex;align-items:center;flex:1 1 175px;min-width:175px;}",
      ".qa-case-page .qa-hflow-stepcard {display:grid;gap:5px;align-content:start;width:100%;min-height:84px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-top-width:3px;border-radius:9px;background:var(--dsw-alias-bg-base,#fff);}",
      ".qa-case-page .qa-hflow-stepcard[data-state=complete] {border-top-color:var(--dsw-alias-state-success-primary,#25764d);}",
      ".qa-case-page .qa-hflow-stepcard[data-state=running] {border-top-color:#4879d6;}",
      ".qa-case-page .qa-hflow-stepcard:is([data-state=partial],[data-state=attention],[data-state=waiting]) {border-top-color:var(--dsw-alias-state-warning-primary,#b4690e);}",
      ".qa-case-page .qa-hflow-stepcard[data-state=failed] {border-top-color:var(--dsw-alias-state-error-primary,#ab2530);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#ab2530) 6%,var(--dsw-alias-bg-base,#fff));}",
      ".qa-case-page .qa-hflow-diag {display:grid;gap:6px;padding:11px 13px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#ab2530) 40%,var(--dsw-alias-border-l1,#dce3ee));border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#ab2530) 6%,var(--dsw-alias-bg-base,#fff));}",
      ".qa-case-page .qa-hflow-logs {border-top:1px solid var(--dsw-alias-border-l3,#dce3ee);padding-top:10px;}",
      ".qa-case-page .qa-hflow-logs summary {cursor:pointer;font-size:13px;font-weight:600;color:var(--dsw-alias-label-secondary,#55647a);}",
      "@keyframes qaPulse {0%,100%{opacity:1;transform:scale(1);}50%{opacity:.4;transform:scale(.82);}}",
      ".qa-case-page .qa-live-banner {display:grid;gap:8px;padding:12px 14px;border:1px solid color-mix(in srgb,#4879d6 40%,var(--dsw-alias-border-l1,#dce3ee));border-radius:11px;background:color-mix(in srgb,#4879d6 6%,var(--dsw-alias-bg-base,#fff));}",
      ".qa-case-page .qa-live-top {display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;}",
      ".qa-case-page .qa-live-title {display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:650;}",
      ".qa-case-page .qa-live-dot {width:8px;height:8px;border-radius:50%;background:#4879d6;animation:qaPulse 1.3s ease-in-out infinite;flex:none;}",
      ".qa-case-page .qa-live-bar {height:5px;width:100%;border-radius:99px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 10%,transparent);overflow:hidden;}",
      ".qa-case-page .qa-live-fill {height:100%;border-radius:99px;background:#4879d6;transition:width .35s ease;}",
      ".qa-case-page .qa-live-fill[data-done=true] {background:var(--dsw-alias-state-success-primary,#25764d);}",
      ".qa-case-page .qa-live-feed {display:grid;gap:6px;padding:11px 13px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 2.5%,var(--dsw-alias-bg-base,#fff));}",
      ".qa-case-page .qa-live-feed ul {display:grid;gap:5px;margin:0;padding:0;list-style:none;max-height:170px;overflow-y:auto;}",
      ".qa-case-page .qa-live-feed li {display:flex;align-items:baseline;gap:8px;font-size:12px;line-height:1.4;}",
      ".qa-case-page .qa-live-feed time {flex:none;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary,#55647a);}",
      ".qa-case-page .qa-composer {--qa-composer-border:var(--dsw-alias-border-l1,#dbe2eb);--qa-composer-surface:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 3%,var(--dsw-alias-bg-base,#fff));min-width:0;border:1px solid var(--qa-composer-border);border-radius:16px;background:var(--dsw-alias-bg-base,#fff);}",
      ".qa-case-page .qa-compose-body {display:grid;gap:18px;padding:clamp(13px,2.5vw,22px);}",
      ".qa-case-page .qa-project-source {margin:0;padding:0;border:0;min-width:0;display:grid;gap:7px;}",
      ".qa-case-page .qa-project-source legend {margin-bottom:5px;padding:0;font-weight:650;font-size:13px;}",
      ".qa-case-page .qa-source-grid,.qa-case-page .qa-setup-options {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}",
      "[data-dumate-qaw] .qa-source-grid .qa-source-choice {display:grid;grid-template-columns:36px minmax(0,1fr) auto;align-items:center;gap:12px;min-height:62px;padding:10px 14px;border:1.5px solid #CBD5E1;border-radius:12px;text-align:start;background:#ffffff;color:#0f172a;transition:border-color .15s,background .15s,box-shadow .15s;}",
      "[data-dumate-qaw] .qa-source-grid .qa-source-choice:not(:disabled):hover {border-color:#60a5fa;background:#f0f7ff;color:#0f172a;box-shadow:0 3px 10px rgba(37,99,235,.1);}",
      "[data-dumate-qaw] .qa-source-grid button.qa-source-choice[aria-pressed=true] {border-color:#2563eb;background:linear-gradient(135deg,#eff6ff 0%,#EFF6FF 100%);color:#0f172a;box-shadow:0 3px 12px rgba(37,99,235,.14);}",
      "[data-dumate-qaw] .qa-source-grid button.qa-source-choice[aria-pressed=true]:hover {border-color:#1d4ed8;background:linear-gradient(135deg,#dbeafe 0%,#DBEAFE 100%);color:#0f172a;}",
      ".qa-case-page .qa-source-glyph {display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:#f3e8ff;color:#2563EB;font-size:17px;line-height:1;}",
      ".qa-case-page .qa-source-glyph[data-kind='local'] {position:relative;background:#dbeafe;color:#1d4ed8;}",
      ".qa-case-page .qa-source-glyph[data-kind='local']::before {content:'';width:16px;height:11px;border:1.8px solid currentColor;border-radius:2.5px;}",
      ".qa-case-page .qa-source-glyph[data-kind='local']::after {content:'';position:absolute;inset:10px auto auto 10px;width:6px;height:3px;border:1.8px solid currentColor;border-bottom:0;border-radius:2px 2px 0 0;}",
      ".qa-case-page .qa-source-choice small {display:block;font-size:12px;color:#475569;margin-top:2px;}",
      ".qa-case-page .qa-source-indicator {font-size:12px;white-space:nowrap;font-weight:700;padding:3px 10px;border-radius:999px;background:#dbeafe;color:#1d4ed8;}",
      "[data-dumate-qaw] .qa-source-grid button.qa-source-choice[aria-pressed=true] .qa-source-indicator {background:#10b981;color:#ffffff;}",
      ".qa-case-page .qa-source-selected {display:grid;grid-template-columns:minmax(220px,1.2fr) minmax(260px,1.8fr);align-items:center;gap:10px 16px;padding:10px 14px;border-radius:10px;border:1px solid #bfdbfe;border-left:4px solid #2563eb;background:#f8fbff;}",
      ".qa-case-page .qa-source-selected>div {min-width:0;overflow-wrap:anywhere;}",
      "[data-dumate-qaw] .qa-source-selected :is(select,button) {min-height:30px;padding-block:3px;font-size:12px;}",
      ".qa-case-page .qa-compose-target {display:grid;gap:5px;min-width:0;}",
      ".qa-case-page .qa-compose-target textarea {box-sizing:border-box;width:100%;min-height:46px;border:1px solid var(--qa-composer-border);border-radius:8px;padding:6px 9px;resize:vertical;color:inherit;background:var(--qa-composer-surface);font:inherit;}",
      ".qa-case-page .qa-options-note {font-size:12px;}",
      ".qa-case-page .qa-setup-options>.qa-field {padding:0;border:0;align-content:start;}",
      ".qa-case-page .qa-setup-options .qa-row input {flex-basis:135px;}",
      ".qa-case-page .qa-template-option {display:grid;gap:6px;padding-top:10px;border-top:1px solid var(--qa-composer-border);overflow-wrap:anywhere;}",
      ".qa-case-page .qa-template-option>.qa-row {justify-content:space-between;}",
      ".qa-case-page .qa-template-option details {font-size:13px;}",
      ".qa-case-page .qa-compose-footer {flex:none;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:10px 16px;padding:12px 20px;border-top:1px solid #dbeafe;background:linear-gradient(90deg,#f0f7ff 0%,#EFF6FF 100%);}",
      ".qa-case-page .qa-compose-footer > :first-child {justify-self:start;padding:4px 11px;border-radius:999px;background:#ecfdf5;border:1px solid #a7f3d0;color:#047857;font-weight:600;}",
      ".qa-case-page .qa-compose-footer > :nth-child(2) {justify-self:center;}",
      ".qa-case-page .qa-compose-footer > :nth-child(3) {justify-self:end;}",
      "@media(max-width:760px){.qa-case-page .qa-compose-footer {display:flex;flex-wrap:wrap;justify-content:center;}}",
      ".qa-mp-wrap {margin-top:20px;padding:20px 22px;border-radius:14px;border:1px solid #bfdbfe;background:#ffffff;box-shadow:0 4px 18px rgba(37,99,235,.06);display:grid;gap:16px;width:100%;box-sizing:border-box;color:#0f172a;}",
      ".qa-mp-header {display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;padding:12px 16px;margin:-20px -22px 0;border-radius:13px 13px 0 0;border-bottom:1px solid #dbeafe;background:linear-gradient(90deg,#eff6ff 0%,#EFF6FF 55%,#EFF6FF 100%);}",
      ".qa-mp-title {margin:0;font-size:15.5px;font-weight:700;color:#1e3a8a;letter-spacing:-0.01em;}",
      ".qa-mp-sub {margin:4px 0 0;font-size:12.5px;color:#475569;line-height:1.45;}",
      ".qa-mp-toolbar {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;padding:12px;border-radius:12px;border:1px solid #dbeafe;background:#f8fbff;align-items:stretch;}",
      "@media(max-width:720px){.qa-mp-toolbar {grid-template-columns:1fr;}}",
      ".qa-mp-tool-cell {display:flex;flex-direction:column;justify-content:space-between;gap:8px;padding:11px 13px;border-radius:10px;background:#ffffff;border:1px solid #e2e8f0;border-top:3px solid #2563eb;min-width:0;box-shadow:0 1px 4px rgba(15,23,42,.03);}",
      ".qa-mp-tool-cell:nth-child(2) {border-top-color:#2563EB;}",
      ".qa-mp-tool-cell:nth-child(3) {border-top-color:#10b981;}",
      ".qa-mp-tool-label {font-size:12px;font-weight:700;color:#334155;line-height:1.3;}",
      ".qa-mp-tool-cell select {min-width:0;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".qa-mp-pipeline {display:flex;align-items:center;justify-content:space-between;gap:10px 16px;flex-wrap:wrap;padding:10px 14px;border-radius:10px;border:1px solid #93c5fd;background:linear-gradient(90deg,#eff6ff 0%,#EFF6FF 100%);font-size:12.5px;color:#1e40af;line-height:1.5;}",
      ".qa-mp-grid {display:grid;grid-template-columns:repeat(auto-fill,minmax(285px,1fr));gap:14px;align-items:stretch;}",
      ".qa-mp-card {display:flex;flex-direction:column;gap:11px;padding:15px 16px;border-radius:12px;border:1px solid #e2e8f0;background:var(--dsw-alias-bg-base,#fff);transition:border-color .15s,box-shadow .15s;min-width:0;}",
      ".qa-mp-card:hover {border-color:#93c5fd;box-shadow:0 4px 14px rgba(37,99,235,.07);}",
      ".qa-mp-card[data-enabled=true] {border-color:#60a5fa;background:linear-gradient(180deg,#ffffff 0%,#f8fbff 100%);}",
      ".qa-mp-card-head {display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:28px;}",
      ".qa-mp-card-name-wrap {display:flex;align-items:center;gap:8px;min-width:0;flex:1;}",
      ".qa-mp-dot {width:8px;height:8px;border-radius:999px;flex:none;background:#CBD5E1;}",
      ".qa-mp-card[data-enabled=true] .qa-mp-dot {background:#22c55e;box-shadow:0 0 0 3px rgba(34,197,94,.16);}",
      ".qa-mp-card-name {font-size:14.5px;font-weight:700;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".qa-mp-meta {display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px;color:#64748b;min-height:22px;}",
      ".qa-mp-pill {display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;background:#f1f5f9;border:1px solid #e2e8f0;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;color:#334155;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".qa-mp-stats {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:9px 11px;border-radius:9px;background:#f8fafc;border:1px solid #edf2f7;font-variant-numeric:tabular-nums;}",
      ".qa-mp-stat {display:flex;flex-direction:column;gap:2px;min-width:0;}",
      ".qa-mp-stat-k {font-size:11px;color:#64748b;white-space:nowrap;}",
      ".qa-mp-stat-v {font-size:12.5px;font-weight:700;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".qa-mp-card-foot {margin-top:auto;padding-top:10px;border-top:1px solid #eef2f7;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}",
      ".qa-mp-switch {display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;cursor:pointer;user-select:none;border:1px solid #CBD5E1;background:#fff;color:#475569;line-height:1.2;white-space:nowrap;flex:none;}",
      ".qa-mp-switch[data-on=true] {border-color:#93c5fd;background:#eff6ff;color:#1d4ed8;}",
      ".qa-mp-form {display:grid;gap:12px;padding:16px 18px;border-radius:12px;border:1px solid #93c5fd;background:#f8fbff;}",
      ".qa-mp-form-grid {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;}",
      "@media(max-width:700px){.qa-mp-form-grid {grid-template-columns:1fr;}}",
      ".qa-case-page .qa-compose-footer p {font-size:12px;}",
      "@media(max-width:700px){.qa-case-page .qa-compose-target textarea {font-size:16px;}}",
      "[data-dumate-qaw] .qa-content {box-sizing:border-box;height:100%;max-width:1032px;margin:auto;padding:clamp(12px,2vw,28px) clamp(16px,3vw,36px) 0;display:flex;flex-direction:column;}",
      "[data-dumate-qaw] .qa-controls {flex:0 1 auto;max-height:58%;min-height:0;overflow:auto;}",
      "[data-dumate-qaw] .qa-header {display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:20px;}",
      "[data-dumate-qaw] :is(h1,h2,p):not(.qa-chat *) {margin:0;}",
      "[data-dumate-qaw] h1 {font-size:26px;font-weight:650;line-height:1.25;margin-bottom:6px;}",
      "[data-dumate-qaw] h2:not(.qa-chat *) {font-size:17px;font-weight:650;}",
      "[data-dumate-qaw] .qa-muted,[data-dumate-qaw] code:not(.qa-chat *) {color:var(--dsw-alias-label-secondary,#55647a);}",
      "[data-dumate-qaw] .qa-list {display:grid;gap:14px;}",
      "[data-dumate-qaw] .qa-context {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,275px),1fr));gap:10px;}",
      "[data-dumate-qaw] .qa-context .qa-field {padding:10px 12px;}",
      "[data-dumate-qaw] .qa-session-context {display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px 14px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l3,#dce3ee);border-radius:10px;}",
      "[data-dumate-qaw] .qa-session-context code {margin-top:3px;}",
      "[data-dumate-qaw] .qa-chat {flex:1;min-height:0;display:flex;flex-direction:column;margin-top:12px;border-top:1px solid var(--dsw-alias-border-l3,#dce3ee);}",
      "[data-dumate-qaw] .qa-chat [data-conversation-content] {flex:1;min-height:0;}",
      "[data-dumate-qaw] .qa-chat-empty {display:grid;place-content:center;text-align:center;}",
      "[data-dumate-qaw] .qa-chat .qa-status {padding:8px 0;}",
      "[data-dumate-qaw] .qa-workflow {flex:1;min-height:0;overflow:auto;align-content:start;margin-top:12px;padding:12px 3px 20px;}",
      "[data-dumate-qaw] .qa-workflow-header {display:flex;justify-content:space-between;align-items:center;gap:8px 16px;flex-wrap:wrap;}",
      "[data-dumate-qaw] .qa-result-summary {display:grid;gap:10px;padding:14px 0 12px;border-bottom:1px solid var(--dsw-alias-border-l1,#dce3ee);}",
      "[data-dumate-qaw] .qa-result-title {display:flex;align-items:center;justify-content:space-between;gap:8px 12px;flex-wrap:wrap;}",
      "[data-dumate-qaw] .qa-outcome {font-size:12px;color:var(--dsw-alias-label-secondary,#55647a);font-weight:550;}",
      "[data-dumate-qaw] .qa-outcome[data-state='approved'] {color:var(--dsw-alias-state-success-primary,#25764d);}",
      "[data-dumate-qaw] .qa-outcome[data-state='needs_changes'] {color:var(--dsw-alias-state-error-primary,#ab2530);}",
      "[data-dumate-qaw] .qa-case-form {display:grid;gap:12px;padding-block:8px;}",
      "[data-dumate-qaw] .qa-case-form label {display:grid;gap:6px;}",
      "[data-dumate-qaw] .qa-case-form textarea {box-sizing:border-box;width:100%;min-height:64px;resize:vertical;color:inherit;background:var(--dsw-alias-bg-base,#fff);border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:8px;padding:8px;font:inherit;}",
      "[data-dumate-qaw] .qa-case-path {display:grid;gap:7px;padding:11px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:8px;}",
      "[data-dumate-qaw] .qa-case-path .qa-path-toggle {display:flex;align-items:center;gap:7px;}",
      "[data-dumate-qaw] .qa-path-toggle input[type='checkbox'] {width:16px;height:16px;min-height:0;flex:none;}",
      "[data-dumate-qaw] .qa-case-metrics {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,120px),1fr));gap:10px;margin:0;}",
      "[data-dumate-qaw] .qa-case-metrics div {padding:8px 10px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:8px;}",
      "[data-dumate-qaw] .qa-case-metrics dt {font-size:12px;color:var(--dsw-alias-label-secondary,#55647a);}",
      "[data-dumate-qaw] .qa-case-metrics dd {margin:0;font-weight:600;font-size:16px;}",
      "[data-dumate-qaw] .qa-export {display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:var(--dsw-radius-md,8px);font-size:13px;font-weight:600;text-decoration:none;color:var(--dsw-alias-label-primary,#1c2636);white-space:nowrap;}",
      "[data-dumate-qaw] .qa-export:hover {background:var(--dsw-specific-menu,#f1f4f8);}",
      "[data-dumate-qaw] .qa-export[aria-disabled='true'] {opacity:.6;cursor:progress;}",
      "[data-dumate-qaw] .qa-download {display:grid;gap:4px;}",
      "[data-dumate-qaw] .qa-workflow ol {padding-left:1.5rem;}",
      "[data-dumate-qaw] .qa-workflow li {margin-block:5px;overflow-wrap:anywhere;}",
      "[data-dumate-qaw] .qa-workflow details {padding:10px;border-bottom:1px solid var(--dsw-alias-border-l3,#dce3ee);}",
      "[data-dumate-qaw] .qa-workflow summary {cursor:pointer;font-weight:600;}",
      "[data-dumate-qaw] .qa-task-scope {display:grid;gap:10px;padding:12px 0;}",
      "[data-dumate-qaw] .qa-task-scope label {display:flex;align-items:center;gap:8px;flex-wrap:wrap;}",
      "[data-dumate-qaw] .qa-task-scope label :is(input,select) {flex:1 1 180px;min-width:0;}",
      "[data-dumate-qaw] .qa-path-list li code {margin-block:3px;}",
      "[data-dumate-qaw] .qa-history code {margin-top:8px;}",
      "[data-dumate-qaw] .qa-view-tabs {display:flex;align-items:center;flex-wrap:wrap;gap:2px;}",
      "[data-dumate-qaw] .qa-view-tabs button:not(.qa-chat *) {font-size:13px;border-color:transparent;color:var(--dsw-alias-label-secondary,#55647a);}",
      "[data-dumate-qaw] .qa-view-tabs button[aria-pressed='true'] {background:var(--dsw-specific-menu,#f1f4f8);color:var(--dsw-alias-label-primary,#1c2636);}",
      '[data-dumate-qaw] .qa-chat button[aria-label^="访问模式"], [data-dumate-qaw] .qa-chat button[aria-label^="Access mode"] {display:none;}',
      "[data-dumate-qaw] .qa-field {display:grid;gap:7px;padding:15px;border:1px solid var(--dsw-alias-border-l3,#dce3ee);border-radius:9px;min-width:0;}",
      "[data-dumate-qaw] .qa-field label {font-weight:600;}",
      "[data-dumate-qaw] .qa-row {display:flex;gap:8px;align-items:center;flex-wrap:wrap;min-width:0;}",
      "[data-dumate-qaw] .qa-row > button,[data-dumate-qaw] .qa-row > .qa-export {white-space:nowrap;flex:none;}",
      "[data-dumate-qaw] .qa-row input:not([type=checkbox]):not([type=radio]),[data-dumate-qaw] .qa-row select:not(.qa-mp-wrap *) {flex:1 1 200px;}",
      "[data-dumate-qaw] input:is([type=checkbox],[type=radio]):not(.qa-chat *) {width:15px;height:15px;min-height:0;padding:0;margin:0;flex:none;accent-color:#2563eb;cursor:pointer;}",
      "[data-dumate-qaw] :is(input:not([type=checkbox]):not([type=radio]),select):not(.qa-chat *) {box-sizing:border-box;font:inherit;min-height:36px;color:#0f172a;background:#ffffff;padding:6px 10px;border:1.5px solid #CBD5E1;border-radius:8px;max-width:100%;min-width:0;transition:border-color .15s,box-shadow .15s;}",
      "[data-dumate-qaw] :is(input:not([type=checkbox]):not([type=radio]),select):not(.qa-chat *):focus {border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,.15);outline:none;}",
      "[data-dumate-qaw] button:not(.qa-chat *) {box-sizing:border-box;font:inherit;min-height:34px;color:#1d4ed8;background:#eff6ff;padding:6px 12px;border:1px solid #93c5fd;border-radius:8px;font-weight:600;max-width:100%;min-width:0;transition:background-color .15s,border-color .15s,color .15s,box-shadow .15s;}",
      "[data-dumate-qaw] button:not(:disabled,.qa-chat *) {cursor:pointer;}",
      "[data-dumate-qaw] button:not(:disabled,.qa-chat *,.qa-primary,.qa-source-choice,.qa-status-card,.qa-group-btn,[data-case-step],.qa-case-link,.qa-sheet-tab,[data-open-clear-modal]):hover {background:#dbeafe;color:#1e3a8a;border-color:#3b82f6;box-shadow:0 2px 6px rgba(37,99,235,.14);}",
      "[data-dumate-qaw] button[data-open-clear-modal]:not(:disabled) {background:#fef2f2;color:#dc2626;border-color:#fca5a5;}",
      "[data-dumate-qaw] button[data-open-clear-modal]:not(:disabled):hover {background:#fee2e2;color:#b91c1c;border-color:#ef4444;box-shadow:0 2px 6px rgba(220,38,38,.14);}",
      "[data-dumate-qaw] :focus-visible:not(.qa-chat *) {outline:2px solid #2563eb;outline-offset:2px;}",
      "[data-dumate-qaw] button.qa-primary:not(.qa-chat *) {background:linear-gradient(135deg,#2563eb 0%,#2563EB 100%);color:#ffffff;border-color:#2563eb;font-weight:700;padding-inline:18px;min-height:40px;box-shadow:0 3px 10px rgba(37,99,235,.26);}",
      "[data-dumate-qaw] button.qa-primary:not(:disabled,.qa-chat *):hover {background:linear-gradient(135deg,#1d4ed8 0%,#1D4ED8 100%);color:#ffffff;border-color:#1d4ed8;box-shadow:0 4px 14px rgba(37,99,235,.36);}",
      "[data-dumate-qaw] button:disabled:not(.qa-chat *) {opacity:.52;cursor:not-allowed;}",
      "[data-dumate-qaw] code:not(.qa-chat *) {display:block;overflow-wrap:anywhere;white-space:pre-wrap;font-size:12px;}",
      "[data-dumate-qaw] .qa-info {display:grid;gap:5px;padding:10px 12px;border-radius:var(--dsw-radius-md,8px);background:var(--dsw-specific-menu,#f2f5fa);}",
      "[data-dumate-qaw] .qa-error {color:var(--dsw-alias-state-error-primary,#ab2530);overflow-wrap:anywhere;}",
      "[data-dumate-qaw] dialog {color:inherit;background:var(--dsw-alias-bg-base,#fff);border:1px solid var(--dsw-alias-border-l3,#dce3ee);border-radius:12px;padding:22px;width:min(540px,calc(100% - 24px));max-height:calc(100% - 24px);overflow:auto;margin:auto;}",
      "[data-dumate-qaw] dialog::backdrop {background:#151b2f66;}",
      // 一键全流程：阶段进度条
      "[data-dumate-qaw] ol.qa-pipeline {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,120px),1fr));gap:4px 12px;margin:0;padding:10px 0;list-style:none;border-bottom:1px solid var(--dsw-alias-border-l1,#dce3ee);}",
      "[data-dumate-qaw] .qa-pipeline-step {display:flex;align-items:center;gap:7px;font-size:12px;color:var(--dsw-alias-label-secondary,#55647a);}",
      "[data-dumate-qaw] .qa-pipeline-step[data-state='done'] {color:var(--dsw-alias-state-success-primary,#25764d);}",
      "[data-dumate-qaw] .qa-pipeline-step[data-state='active'] {color:var(--dsw-alias-state-business-primary,#2458c5);font-weight:650;}",
      "[data-dumate-qaw] .qa-pipeline-step[data-state='failed'] {color:var(--dsw-alias-state-error-primary,#ab2530);font-weight:650;}",
      "[data-dumate-qaw] .qa-pipeline-step .qa-pipeline-dot {display:inline-grid;place-content:center;width:19px;height:19px;flex:none;border:1px solid currentColor;border-radius:6px;font-size:10px;}",
      // 结果总览卡片
      "[data-dumate-qaw] .qa-overview {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:10px;padding:12px 0;}",
      "[data-dumate-qaw] .qa-overview-card {padding:12px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:10px;background:var(--dsw-alias-bg-base,#fff);}",
      "[data-dumate-qaw] .qa-overview-card strong {display:block;font-size:22px;line-height:1.2;}",
      "[data-dumate-qaw] .qa-overview-card span {font-size:12px;color:var(--dsw-alias-label-secondary,#55647a);}",
      "[data-dumate-qaw] .qa-overview-card[data-state='passed'] strong {color:var(--dsw-alias-state-success-primary,#25764d);}",
      "[data-dumate-qaw] .qa-overview-card[data-state='failed'] strong {color:var(--dsw-alias-state-error-primary,#ab2530);}",
      // 用例修改 diff 审查面板
      "[data-dumate-qaw] .qa-diff {display:grid;gap:8px;padding:10px 0;}",
      "[data-dumate-qaw] .qa-diff-item {border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:10px;padding:10px 12px;display:grid;gap:6px;}",
      "[data-dumate-qaw] .qa-diff-item header {display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;}",
      "[data-dumate-qaw] .qa-diff-badge {font-size:12px;font-weight:650;padding:2px 8px;border-radius:999px;background:var(--dsw-specific-menu,#f1f4f8);}",
      "[data-dumate-qaw] .qa-diff-item[data-action='add'] .qa-diff-badge {color:var(--dsw-alias-state-success-primary,#25764d);}",
      "[data-dumate-qaw] .qa-diff-item[data-action='delete'] .qa-diff-badge {color:var(--dsw-alias-state-error-primary,#ab2530);}",
      "[data-dumate-qaw] .qa-diff-item pre {white-space:pre-wrap;margin:0;font-size:12px;color:var(--dsw-alias-label-secondary,#55647a);}",
      "[data-dumate-qaw] .qa-primary-action {display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;padding:15px 17px;margin-bottom:12px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:12px;background:color-mix(in srgb,#245fce 7%,var(--dsw-alias-bg-base,#fff));}",
      "[data-dumate-qaw] .qa-primary-action>div {flex:1 1 250px;min-width:0;}",
      "[data-dumate-qaw] .qa-primary-action p {margin-top:4px;font-size:13px;}",
      "[data-dumate-qaw] .qa-toolbar {display:flex;align-items:center;flex-wrap:wrap;gap:8px;}",
      "[data-dumate-qaw] .qa-execution-form {padding:16px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:12px;}",
      "[data-dumate-qaw] .qa-execution-form label {display:grid;gap:5px;min-width:0;font-weight:550;}",
      "[data-dumate-qaw] .qa-execution-form input {width:100%;font-weight:400;}",
      "[data-dumate-qaw] .qa-execution-form .qa-row>button {flex:none;}",
      "[data-dumate-qaw] .qa-author-header {display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;}",
      "[data-dumate-qaw] .qa-author-header p {font-size:13px;margin-top:3px;}",
      "[data-dumate-qaw] .qa-author-steps {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:0;padding:0!important;list-style:none;}",
      "[data-dumate-qaw] .qa-author-steps li {margin:0;padding:8px;border-top:2px solid var(--dsw-alias-border-l3,#dce3ee);font-size:12px;color:var(--dsw-alias-label-secondary,#55647a);}",
      "[data-dumate-qaw] .qa-author-steps li[aria-current='step'] {border-color:#3b73df;color:var(--dsw-alias-label-primary,#1c2636);font-weight:650;}",
      "[data-dumate-qaw] .qa-author-empty {display:grid;gap:8px;justify-items:start;padding:20px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);background:color-mix(in srgb,#245fce 6%,var(--dsw-alias-bg-base,#fff));}",
      "[data-dumate-qaw] .qa-author-grid {display:grid;grid-template-columns:minmax(0,2.3fr) minmax(215px,1fr);align-items:start;gap:18px;}",
      "[data-dumate-qaw] .qa-author-grid>* {min-width:0;}",
      "[data-dumate-qaw] .qa-author-source {padding:12px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:10px;}",
      "[data-dumate-qaw] .qa-author-source>details {padding:8px 0 0;border:0;}",
      "[data-dumate-qaw] .qa-author-source>button {margin-top:10px;}",
      "[data-dumate-qaw] .qa-toolbar>button[aria-pressed='true'] {border-color:#4879d6;background:color-mix(in srgb,#4278e0 12%,var(--dsw-alias-bg-base,#fff));}",
      "[data-dumate-qaw] .qa-author-count {padding:8px 10px;border-radius:8px;background:var(--dsw-specific-menu,#f2f5fa);font-size:13px;}",
      "[data-dumate-qaw] .qa-table-wrap {overflow:auto;max-width:100%;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:10px;}",
      "[data-dumate-qaw] .qa-case-table {width:100%;min-width:510px;border-collapse:collapse;font-size:13px;}",
      "[data-dumate-qaw] .qa-case-table :is(td,th) {text-align:start;vertical-align:top;padding:9px 10px;border-bottom:1px solid var(--dsw-alias-border-l1,#dce3ee);overflow-wrap:anywhere;}",
      "[data-dumate-qaw] .qa-case-table th {font-weight:600;background:var(--dsw-specific-menu,#f2f5fa);}",
      "[data-dumate-qaw] .qa-case-table tbody tr:last-child td {border-bottom:0;}",
      "[data-dumate-qaw] .qa-case-table tbody tr[data-selected='true'] {background:color-mix(in srgb,#245fce 8%,transparent);}",
      "[data-dumate-qaw] .qa-case-table button.qa-case-link {min-height:26px;padding:0;border:0;background:transparent;text-decoration:underline;text-underline-offset:3px;font-size:inherit;font-weight:650;white-space:nowrap;}",
      "[data-dumate-qaw] .qa-case-detail {display:grid;gap:8px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:10px;}",
      "[data-dumate-qaw] .qa-case-detail :is(ol,ul) {margin:0;}",
      "[data-dumate-qaw] .qa-case-detail .qa-result-steps>li+li {margin-top:8px;}",
      "[data-dumate-qaw] .qa-case-detail .qa-step-check {display:grid;gap:2px;margin:5px 0 2px;padding:7px 9px;border-inline-start:2px solid var(--dsw-alias-border-l1,#dce3ee);}",
      // 左右主从布局与 5 色强语义状态卡片
      ".qa-case-page .qa-thread {max-width:1180px;}",
      ".qa-case-page .qa-master-detail {display:grid;grid-template-columns:285px minmax(0,1fr);gap:16px;align-items:start;min-width:0;}",
      ".qa-case-page .qa-master-pane {display:grid;gap:10px;padding:12px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 2%,var(--dsw-alias-bg-base,#fff));max-height:660px;overflow-y:auto;}",
      ".qa-case-page .qa-master-filters {display:flex;flex-wrap:wrap;gap:4px;}",
      "[data-dumate-qaw] .qa-master-filters button {min-height:26px;padding:2px 8px;font-size:12px;border-radius:6px;}",
      "[data-dumate-qaw] .qa-master-filters button[aria-pressed=true] {background:#245fce;color:#fff;border-color:#245fce;}",
      ".qa-case-page .qa-master-list {display:grid;gap:7px;margin:0;padding:0;list-style:none;}",
      "[data-dumate-qaw] .qa-status-card {display:grid;gap:4px;width:100%;padding:9px 11px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-left-width:4px;border-radius:9px;text-align:start;font-size:12px;transition:box-shadow .15s,transform .1s;}",
      "[data-dumate-qaw] .qa-status-card[data-state=complete] {border-left-color:#1e8e5a;background:color-mix(in srgb,#1e8e5a 8%,var(--dsw-alias-bg-base,#fff));}",
      "[data-dumate-qaw] .qa-status-card:is([data-state=running],[data-state=writing],[data-state=validating]) {border-left-color:#245fce;background:color-mix(in srgb,#245fce 9%,var(--dsw-alias-bg-base,#fff));}",
      "[data-dumate-qaw] .qa-status-card:is([data-state=partial],[data-state=attention],[data-state=needs_input],[data-state=retry]) {border-left-color:#d47a0e;background:color-mix(in srgb,#d47a0e 10%,var(--dsw-alias-bg-base,#fff));}",
      "[data-dumate-qaw] .qa-status-card[data-state=failed] {border-left-color:#c92a35;background:color-mix(in srgb,#c92a35 10%,var(--dsw-alias-bg-base,#fff));}",
      "[data-dumate-qaw] .qa-status-card:is([data-state=queued],[data-state=pending]) {border-left-color:#8a99ad;background:color-mix(in srgb,#8a99ad 7%,var(--dsw-alias-bg-base,#fff));}",
      "[data-dumate-qaw] .qa-status-card[aria-pressed=true] {box-shadow:0 0 0 2px #245fce,0 4px 12px rgba(36,95,206,.16);}",
      ".qa-case-page .qa-status-badge {display:inline-flex;align-items:center;gap:4px;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:650;white-space:nowrap;}",
      ".qa-case-page .qa-status-badge[data-state=complete] {background:color-mix(in srgb,#1e8e5a 16%,transparent);color:#176b43;}",
      ".qa-case-page .qa-status-badge:is([data-state=running],[data-state=writing],[data-state=validating]) {background:color-mix(in srgb,#245fce 16%,transparent);color:#1d4ed8;}",
      ".qa-case-page .qa-status-badge:is([data-state=partial],[data-state=attention],[data-state=needs_input],[data-state=retry]) {background:color-mix(in srgb,#d47a0e 18%,transparent);color:#9a5406;}",
      ".qa-case-page .qa-status-badge[data-state=failed] {background:color-mix(in srgb,#c92a35 18%,transparent);color:#a51d28;}",
      ".qa-case-page .qa-status-badge:is([data-state=queued],[data-state=pending]) {background:color-mix(in srgb,#8a99ad 18%,transparent);color:#4b5563;}",
      // 紧凑范围总览条与大弹窗
      ".qa-case-page .qa-scope-bar {display:flex;align-items:center;justify-content:space-between;gap:10px 16px;flex-wrap:wrap;padding:11px 15px;border:1px solid color-mix(in srgb,#245fce 35%,var(--dsw-alias-border-l1,#dce3ee));border-radius:11px;background:color-mix(in srgb,#245fce 5%,var(--dsw-alias-bg-base,#fff));}",
      ".qa-case-page .qa-scope-bar-stats {display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px;}",
      ".qa-case-page .qa-scope-overlay {position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:18px;background:rgba(15,23,42,.48);backdrop-filter:blur(2px);}",
      ".qa-case-page .qa-scope-modal {display:flex;flex-direction:column;width:min(1080px,96vw);height:min(760px,90vh);border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:14px;background:var(--dsw-alias-bg-base,#fff);box-shadow:0 20px 48px rgba(0,0,0,.24);overflow:hidden;}",
      ".qa-case-page .qa-scope-modal-head {display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:14px 20px;border-bottom:1px solid var(--dsw-alias-border-l1,#dce3ee);}",
      ".qa-case-page .qa-scope-modal-body {flex:1;min-height:0;display:grid;grid-template-columns:300px minmax(0,1fr);overflow:hidden;}",
      ".qa-case-page .qa-scope-sidebar {display:flex;flex-direction:column;gap:8px;padding:12px;border-right:1px solid var(--dsw-alias-border-l1,#dce3ee);background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 2.5%,var(--dsw-alias-bg-base,#fff));overflow-y:auto;}",
      ".qa-case-page .qa-scope-main {display:flex;flex-direction:column;gap:12px;padding:14px 18px;overflow-y:auto;}",
      ".qa-case-page .qa-scope-modal-foot {display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 20px;border-top:1px solid var(--dsw-alias-border-l1,#dce3ee);background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 3%,var(--dsw-alias-bg-base,#fff));}",
      ".qa-case-page .qa-scope-page-item {display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:8px;padding:7px 9px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:8px;background:var(--dsw-alias-bg-base,#fff);cursor:pointer;font-size:12px;}",
      ".qa-case-page .qa-scope-page-item[data-active=true] {border-color:#245fce;box-shadow:0 0 0 1.5px #245fce;background:color-mix(in srgb,#245fce 7%,var(--dsw-alias-bg-base,#fff));}",
      // 第 1 / 2 次尝试分卡与失败处置操作
      ".qa-case-page .qa-attempt-grid {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:10px;}",
      ".qa-case-page .qa-attempt-card {display:grid;gap:6px;padding:11px 13px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-left-width:4px;border-radius:9px;background:var(--dsw-alias-bg-base,#fff);}",
      ".qa-case-page .qa-attempt-card[data-attempt='1'] {border-left-color:#d47a0e;background:color-mix(in srgb,#d47a0e 6%,var(--dsw-alias-bg-base,#fff));}",
      ".qa-case-page .qa-attempt-card[data-attempt='2'] {border-left-color:#c92a35;background:color-mix(in srgb,#c92a35 7%,var(--dsw-alias-bg-base,#fff));}",
      ".qa-case-page .qa-fail-actions {display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:11px 13px;border:1px solid color-mix(in srgb,#c92a35 35%,var(--dsw-alias-border-l1,#dce3ee));border-radius:9px;background:color-mix(in srgb,#c92a35 5%,var(--dsw-alias-bg-base,#fff));}",
      // Excel 在线表格预览与轨迹预览弹窗
      ".qa-case-page .qa-excel-wrap {flex:1;min-height:0;overflow:auto;border:1px solid #b8c4d6;border-radius:8px;background:#fff;}",
      ".qa-case-page .qa-excel-grid {width:100%;border-collapse:collapse;font-size:12px;line-height:1.45;}",
      ".qa-case-page .qa-excel-grid th,.qa-case-page .qa-excel-grid td {border:1px solid #d0d9e6;padding:6px 9px;vertical-align:top;text-align:start;white-space:pre-wrap;min-width:95px;max-width:340px;}",
      ".qa-case-page .qa-excel-grid thead tr:first-child th {position:sticky;top:0;z-index:2;background:#eef2f7;color:#475569;text-align:center;font-weight:600;font-size:11px;padding:3px 6px;}",
      ".qa-case-page .qa-excel-grid thead tr:nth-child(2) th {position:sticky;top:24px;z-index:2;background:#253a58;color:#fff;font-weight:650;}",
      ".qa-case-page .qa-excel-grid tbody tr:nth-child(even) td {background:#f8fafd;}",
      ".qa-case-page .qa-excel-grid .qa-excel-rownum {position:sticky;left:0;z-index:1;background:#eef2f7!important;color:#475569;text-align:center;font-weight:600;min-width:38px;width:38px;user-select:none;}",
      ".qa-case-page .qa-preview-pre {margin:0;padding:14px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 3%,var(--dsw-alias-bg-base,#fff));font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;}",
      // 五页五方案：一屏定高 + 单行统一紧凑导航栏 + 全宽偏低无留空主舞台
      "[data-dumate-qaw].qa-case-page {background:linear-gradient(180deg,#eef4ff 0%,#f5f7fc 100%);height:100%;overflow:hidden;display:flex;flex-direction:column;color:#0f172a;}",
      ".qa-case-page .qa-topbar {flex:none;min-height:54px;height:auto;background:linear-gradient(90deg,#ffffff 0%,#f0f6ff 100%);border-bottom:1px solid #dbeafe;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 10px;padding:6px 14px;box-shadow:0 2px 8px rgba(37,99,235,.06);}",
      ".qa-case-page .qa-brand {display:flex;align-items:center;gap:8px;min-width:0;max-width:220px;flex:0 1 auto;}",
      ".qa-case-page .qa-brand-logo {width:30px;height:30px;border-radius:8px;background:linear-gradient(135deg,#2563eb 0%,#2563EB 100%);color:#fff;display:grid;place-items:center;font-weight:800;font-size:12.5px;flex:none;box-shadow:0 2px 6px rgba(37,99,235,.28);}",
      ".qa-case-page .qa-brand h1 {font-size:14.5px;font-weight:700;margin:0;line-height:1.2;white-space:nowrap;color:#0f172a;}",
      ".qa-case-page .qa-brand p {font-size:11px;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#475569;}",
      ".qa-case-page .qa-topbar nav {display:flex;justify-content:center;min-width:0;flex:1 1 auto;max-width:100%;}",
      ".qa-case-page .qa-pill-stepper {display:inline-flex;align-items:center;gap:2px;background:#eef4ff;padding:3px 5px;border-radius:999px;border:1px solid #bfdbfe;list-style:none;margin:0;max-width:100%;overflow-x:auto;scrollbar-width:none;}",
      ".qa-case-page .qa-pill-stepper::-webkit-scrollbar {display:none;}",
      ".qa-case-page .qa-pill-stepper li {display:flex;align-items:center;gap:2px;flex:none;}",
      "[data-dumate-qaw] .qa-pill-stepper button[data-case-step] {display:inline-flex;align-items:center;gap:4px;min-height:28px;padding:3px 9px;border-radius:999px;border:1px solid transparent;background:transparent;font-size:12px;font-weight:600;color:#475569;white-space:nowrap;transition:all .15s;}",
      "[data-dumate-qaw] .qa-pill-stepper button[data-case-step]:not(:disabled):hover {background:#dbeafe;color:#1d4ed8;border-color:#93c5fd;}",
      "[data-dumate-qaw] .qa-pill-stepper button[data-case-step][data-state=complete],[data-dumate-qaw] .qa-pill-stepper button[data-case-step][data-state=saved] {background:#ecfdf5;color:#047857;border-color:#a7f3d0;}",
      "[data-dumate-qaw] .qa-pill-stepper button[data-case-step][data-state=complete]:not(:disabled):hover,[data-dumate-qaw] .qa-pill-stepper button[data-case-step][data-state=saved]:not(:disabled):hover {background:#d1fae5;color:#065f46;border-color:#34d399;}",
      "[data-dumate-qaw] .qa-pill-stepper button[data-case-step][data-state=failed] {background:#fef2f2;color:#dc2626;border-color:#fca5a5;}",
      "[data-dumate-qaw] .qa-pill-stepper button[data-case-step]:is([data-state=partial],[data-state=attention]) {background:#fffbeb;color:#b45309;border-color:#fcd34d;}",
      "[data-dumate-qaw] .qa-pill-stepper button[data-case-step][aria-pressed=true],[data-dumate-qaw] .qa-pill-stepper button[data-case-step][aria-pressed=true]:hover {background:linear-gradient(135deg,#2563eb 0%,#2563EB 100%)!important;color:#fff!important;border-color:#2563eb!important;box-shadow:0 2px 8px rgba(37,99,235,.32);}",
      ".qa-case-page .qa-pill-num {width:16px;height:16px;border-radius:50%;display:inline-grid;place-items:center;font-size:10.5px;font-weight:700;background:rgba(15,23,42,.08);}",
      "[data-dumate-qaw] .qa-pill-stepper button[data-case-step]:is([data-state=complete],[data-state=saved]) .qa-pill-num {background:#10b981;color:#fff;}",
      "[data-dumate-qaw] .qa-pill-stepper button[data-case-step][aria-pressed=true] .qa-pill-num {background:rgba(255,255,255,.25)!important;color:#fff!important;}",
      ".qa-case-page .qa-pill-arrow {color:#CBD5E1;font-size:11px;user-select:none;}",
      ".qa-case-page .qa-topbar-actions {display:flex;align-items:center;gap:6px;flex:0 0 auto;}",
      ".qa-case-page .qa-topbar-actions select {width:150px;min-height:30px;padding:3px 8px;font-size:12px;}",
      "[data-dumate-qaw] .qa-topbar-actions button[data-new-case-task] {min-height:30px;padding:3px 11px;font-size:12px;white-space:nowrap;}",
      ".qa-case-page .qa-stage-canvas {flex:1;min-height:0;overflow:hidden;padding:10px 14px;display:flex;flex-direction:column;}",
      ".qa-case-page .qa-stage-pane {flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;overflow:hidden;}",
      ".qa-case-page .qa-stage-pane[hidden] {display:none!important;}",
      // 方案 A（第①页）：全宽拉长偏低紧凑卡片（左右不留空、上下不遮挡）
      ".qa-case-page .qa-wizard-wrap {flex:1;min-height:0;display:flex;flex-direction:column;overflow-y:auto;padding:0;}",
      ".qa-case-page .qa-wizard-card {width:100%;flex:1;min-height:0;background:#ffffff;border:1px solid #bfdbfe;border-radius:14px;box-shadow:0 6px 24px rgba(37,99,235,.07);overflow:hidden;display:flex;flex-direction:column;}",
      ".qa-case-page .qa-wizard-head {flex:none;padding:13px 22px;border-bottom:1px solid #dbeafe;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:linear-gradient(90deg,#eff6ff 0%,#EFF6FF 55%,#EFF6FF 100%);}",
      ".qa-case-page .qa-wizard-body {flex:1;min-height:0;overflow-y:auto;padding:18px 22px;display:flex;flex-direction:column;gap:16px;justify-content:flex-start;}",
      ".qa-case-page .qa-wizard-grid {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:stretch;}",
      "@media(max-width:820px){.qa-case-page .qa-wizard-grid {grid-template-columns:1fr;}}",
      ".qa-case-page .qa-wizard-box {border:1px solid #dbeafe;border-top:3px solid #6366f1;border-radius:12px;padding:15px 18px;display:flex;flex-direction:column;gap:10px;justify-content:flex-start;background:linear-gradient(180deg,#ffffff 0%,#fafcff 100%);box-shadow:0 2px 8px rgba(15,23,42,.03);}",
      ".qa-case-page .qa-wizard-box:nth-child(2) {border-top-color:#0ea5e9;}",
      ".qa-case-page .qa-wizard-box .qa-field {padding:0;border:0;display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:10px;}",
      ".qa-case-page .qa-wizard-box .qa-field label {font-size:12.5px;white-space:nowrap;color:#334155;}",
      ".qa-case-page .qa-wizard-box .qa-field input {min-height:34px;font-size:12.5px;}",
      ".qa-case-page .qa-wizard-box .qa-field button {min-height:34px;font-size:12px;flex:none;}",
      ".qa-case-page .qa-col-pills {display:flex;flex-wrap:wrap;gap:5px;}",
      ".qa-case-page .qa-col-pill {background:#EFF6FF;color:#3730a3;border:1px solid #BFDBFE;border-radius:6px;padding:2px 8px;font-size:11.5px;font-weight:500;}",
      // 方案 B（第②页）：内嵌定高收纳盒 + 左分组 + 右 3 列网格卡片 + 吸底栏
      ".qa-case-page .qa-embed-box {flex:1;min-height:0;background:var(--dsw-alias-bg-base,#fff);border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:14px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 4px 16px rgba(15,23,42,.04);}",
      ".qa-case-page .qa-embed-head {flex:none;padding:12px 18px;border-bottom:1px solid var(--dsw-alias-border-l1,#e2e8f0);background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 2%,var(--dsw-alias-bg-base,#fff));display:flex;align-items:center;justify-content:space-between;gap:10px 16px;flex-wrap:wrap;}",
      ".qa-case-page .qa-embed-body {flex:1;min-height:0;display:grid;grid-template-columns:220px minmax(0,1fr);overflow:hidden;}",
      ".qa-case-page .qa-group-rail {border-right:1px solid var(--dsw-alias-border-l1,#e2e8f0);padding:11px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 1.5%,var(--dsw-alias-bg-base,#fff));display:flex;flex-direction:column;gap:5px;overflow-y:auto;}",
      "[data-dumate-qaw] .qa-group-btn {display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;min-height:36px;padding:6px 10px;border-radius:8px;border:1px solid transparent;background:transparent;color:#334155;font-size:12.5px;font-weight:600;text-align:start;}",
      "[data-dumate-qaw] .qa-group-btn:not(:disabled):hover {background:#dbeafe;color:#1d4ed8;border-color:#93c5fd;}",
      "[data-dumate-qaw] .qa-group-btn[aria-pressed=true],[data-dumate-qaw] .qa-group-btn[aria-pressed=true]:hover {background:linear-gradient(135deg,#2563eb 0%,#2563EB 100%);color:#fff;border-color:#2563eb;}",
      ".qa-case-page .qa-page-card-grid {padding:14px 16px;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(255px,1fr));gap:11px;align-content:start;}",
      ".qa-case-page .qa-page-card {border:1.5px solid var(--dsw-alias-border-l1,#e2e8f0);border-radius:10px;padding:11px 13px;display:grid;gap:5px;background:var(--dsw-alias-bg-base,#fff);cursor:pointer;transition:border-color .12s,background-color .12s,box-shadow .12s;}",
      ".qa-case-page .qa-page-card:hover {border-color:#4879d6;}",
      ".qa-case-page .qa-page-card:has(:checked) {border-color:#245fce;background:color-mix(in srgb,#245fce 7%,var(--dsw-alias-bg-base,#fff));box-shadow:0 2px 8px rgba(36,95,206,.1);}",
      ".qa-case-page .qa-embed-foot {flex:none;padding:11px 18px;border-top:1px solid var(--dsw-alias-border-l1,#e2e8f0);background:var(--dsw-alias-bg-base,#fff);display:flex;align-items:center;justify-content:space-between;gap:10px 16px;flex-wrap:wrap;}",
      // 方案 C（第③页）：顶部 4 格统计仪表盘 + 左 5 色队列 + 右侧功能成果看板
      ".qa-case-page .qa-kpi-bar {flex:none;display:grid;grid-template-columns:repeat(4,minmax(130px,1fr)) auto;gap:12px;align-items:center;background:var(--dsw-alias-bg-base,#fff);border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:12px;padding:11px 16px;}",
      ".qa-case-page .qa-kpi-cell {border-right:1px solid var(--dsw-alias-border-l3,#eef2f7);padding-right:10px;min-width:0;}",
      ".qa-case-page .qa-kpi-cell span {font-size:11.5px;color:var(--dsw-alias-label-secondary,#64748b);display:block;}",
      ".qa-case-page .qa-kpi-cell strong {font-size:15.5px;display:block;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
      ".qa-case-page .qa-split-board {flex:1;min-height:0;display:grid;grid-template-columns:310px minmax(0,1fr);gap:14px;overflow:hidden;}",
      ".qa-case-page .qa-board-left {background:var(--dsw-alias-bg-base,#fff);border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px;overflow:hidden;min-height:0;}",
      ".qa-case-page .qa-board-left-scroll {flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding-right:4px;align-items:stretch;}",
      ".qa-case-page .qa-board-left-scroll > * {flex:0 0 auto !important;}",
      ".qa-case-page .qa-board-right {background:var(--dsw-alias-bg-base,#fff);border:1px solid var(--dsw-alias-border-l1,#dce3ee);border-radius:12px;padding:16px 20px;display:flex;flex-direction:column;gap:12px;overflow:hidden;min-height:0;}",
      ".qa-case-page .qa-mini-steps {flex:none;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 2.5%,var(--dsw-alias-bg-base,#fff));padding:9px 12px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1,#e2e8f0);list-style:none;margin:0;}",
      ".qa-case-page .qa-mini-step {display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;min-width:0;}",
      ".qa-case-page .qa-mini-step[data-state=complete] {color:#15803d;}",
      ".qa-case-page .qa-mini-step[data-state=running] {color:#1d4ed8;}",
      ".qa-case-page .qa-mini-step[data-state=failed] {color:#b91c1c;}",
      ".qa-case-page .qa-board-scroll {flex:1;min-height:0;overflow-y:auto;padding-right:4px;display:flex;flex-direction:column;gap:12px;}",
      ".qa-case-page .qa-board-scroll > * {flex:0 0 auto;}",
      ".qa-case-page .qa-feature-grid {display:grid;grid-template-columns:repeat(auto-fill,minmax(275px,1fr));gap:12px;align-content:start;align-items:stretch;}",
      ".qa-case-page .qa-feat-card {border:1px solid #dbeafe;border-top:3px solid #3b82f6;border-radius:10px;padding:12px 14px;background:#ffffff;display:flex;flex-direction:column;justify-content:space-between;gap:8px;min-width:0;overflow:hidden;box-shadow:0 2px 6px rgba(15,23,42,.03);}",
      ".qa-case-page .qa-bottom-drawer {flex:none;border-top:1px solid var(--dsw-alias-border-l1,#e2e8f0);padding-top:8px;font-size:12px;max-height:190px;overflow-y:auto;}",
      ".qa-case-page .qa-bottom-drawer summary {cursor:pointer;font-weight:600;color:var(--dsw-alias-label-secondary,#475569);padding:4px 8px;border-radius:6px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 4%,transparent);}",
      // 方案 D（第④页）：高密度单行折叠功能表 + 批次处置台
      ".qa-case-page .qa-compact-row {border:1px solid var(--dsw-alias-border-l1,#e2e8f0);border-radius:8px;padding:7px 11px;display:grid;gap:7px;background:var(--dsw-alias-bg-base,#fff);transition:border-color .12s;}",
      ".qa-case-page .qa-compact-row[data-checked=true] {background:color-mix(in srgb,#245fce 4%,var(--dsw-alias-bg-base,#fff));border-color:color-mix(in srgb,#245fce 35%,var(--dsw-alias-border-l1,#e2e8f0));}",
      ".qa-case-page .qa-compact-row[data-expanded=true] {border-color:#245fce;box-shadow:0 2px 8px rgba(36,95,206,.1);}",
      ".qa-case-page .qa-compact-line {display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;min-height:28px;}",
      // 方案 E（第⑤页）：全屏类 Excel 冻结表头画布 + 底部工作表标签栏
      ".qa-case-page .qa-sheet-canvas {flex:1;min-height:0;background:var(--dsw-alias-bg-base,#fff);border:1px solid #b8c4d6;border-radius:10px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 4px 14px rgba(15,23,42,.04);}",
      ".qa-case-page .qa-sheet-tabs {flex:none;min-height:36px;background:#f1f5f9;border-top:1px solid #CBD5E1;display:flex;align-items:center;justify-content:space-between;padding:4px 12px;gap:8px;flex-wrap:wrap;}",
      "[data-dumate-qaw] .qa-sheet-tab {min-height:28px;padding:3px 12px;background:#fff;border:1px solid #CBD5E1;border-bottom:2px solid transparent;border-radius:6px 6px 0 0;font-size:12px;font-weight:600;color:#475569;}",
      "[data-dumate-qaw] .qa-sheet-tab[aria-pressed=true] {border-bottom-color:#16a34a;color:#15803d;font-weight:700;}",
      // 自定义模型中心（Model Hub）与持久化 Token 消耗统计
      "[data-dumate-qaw] .qa-model-pill {display:inline-flex;align-items:center;gap:6px;min-height:30px;max-width:210px;padding:3px 10px;border-radius:999px;border:1px solid color-mix(in srgb,#245fce 30%,var(--dsw-alias-border-l1,#CBD5E1));background:color-mix(in srgb,#245fce 7%,var(--dsw-alias-bg-base,#fff));color:#1e40af;font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;}",
      "[data-dumate-qaw] .qa-model-pill[data-custom=true] {border-color:color-mix(in srgb,#10b981 42%,transparent);background:color-mix(in srgb,#10b981 10%,var(--dsw-alias-bg-base,#fff));color:#047857;}",
      "[data-dumate-qaw] .qa-model-pill-dot {width:7px;height:7px;border-radius:50%;background:currentColor;flex:none;}",
      "[data-dumate-qaw] .qa-model-hub {display:grid;gap:14px;}",
      "[data-dumate-qaw] .qa-model-banner {display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 14px;border-radius:10px;border:1px solid var(--dsw-alias-border-l1,#dce3ee);background:color-mix(in srgb,#245fce 5%,var(--dsw-alias-bg-base,#fff));}",
      "[data-dumate-qaw] .qa-model-presets {display:flex;flex-wrap:wrap;gap:6px;}",
      "[data-dumate-qaw] .qa-model-preset-btn {min-height:26px;padding:2px 9px;border-radius:999px;font-size:11.5px;border:1px solid var(--dsw-alias-border-l1,#CBD5E1);background:var(--dsw-alias-bg-base,#fff);cursor:pointer;}",
      "[data-dumate-qaw] .qa-model-preset-btn:hover {border-color:#245fce;color:#1d4ed8;}",
      "[data-dumate-qaw] .qa-model-form {display:grid;gap:10px;padding:14px 16px;border-radius:10px;border:1px solid color-mix(in srgb,#245fce 32%,var(--dsw-alias-border-l1,#dce3ee));background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 2%,var(--dsw-alias-bg-base,#fff));}",
      "[data-dumate-qaw] .qa-model-form-grid {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}",
      "[data-dumate-qaw] .qa-model-field {display:grid;gap:4px;}",
      "[data-dumate-qaw] .qa-model-field label {font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#475569);}",
      "[data-dumate-qaw] .qa-model-field input {width:100%;min-height:34px;padding:5px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1,#CBD5E1);font-size:13px;}",
      "[data-dumate-qaw] .qa-model-cards {display:grid;gap:10px;}",
      "[data-dumate-qaw] .qa-model-card {display:grid;gap:9px;padding:13px 15px;border-radius:11px;border:1.5px solid var(--dsw-alias-border-l1,#dce3ee);background:var(--dsw-alias-bg-base,#fff);transition:border-color .14s,box-shadow .14s;}",
      "[data-dumate-qaw] .qa-model-card[data-active=true] {border-color:#10b981;box-shadow:0 3px 12px rgba(16,185,129,.12);background:color-mix(in srgb,#10b981 3%,var(--dsw-alias-bg-base,#fff));}",
      "[data-dumate-qaw] .qa-model-card-head {display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;}",
      "[data-dumate-qaw] .qa-model-meta {display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--dsw-alias-label-secondary,#475569);}",
      "[data-dumate-qaw] .qa-model-meta code {font-size:11.5px;padding:1px 6px;border-radius:5px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#182638) 6%,transparent);word-break:break-all;}",
      "[data-dumate-qaw] .qa-model-usage {display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 11px;border-radius:8px;background:color-mix(in srgb,#245fce 5%,var(--dsw-alias-bg-base,#f8fafc));border:1px solid color-mix(in srgb,#245fce 16%,var(--dsw-alias-border-l1,#e2e8f0));font-size:12.5px;}",
      "[data-dumate-qaw] .qa-model-diag {padding:8px 11px;border-radius:8px;font-size:12px;line-height:1.45;word-break:break-word;}",
      "[data-dumate-qaw] .qa-model-diag[data-ok=true] {background:color-mix(in srgb,#10b981 10%,var(--dsw-alias-bg-base,#fff));border:1px solid color-mix(in srgb,#10b981 35%,transparent);color:#065f46;}",
      "[data-dumate-qaw] .qa-model-diag[data-ok=false] {background:color-mix(in srgb,#dc2626 8%,var(--dsw-alias-bg-base,#fff));border:1px solid color-mix(in srgb,#dc2626 30%,transparent);color:#991b1b;}",
      "@media(max-width:720px){[data-dumate-qaw] .qa-model-form-grid {grid-template-columns:minmax(0,1fr);}}",
      "@media(max-width:1020px){[data-dumate-qaw] .qa-author-grid,.qa-case-page .qa-master-detail,.qa-case-page .qa-scope-modal-body,.qa-case-page .qa-embed-body,.qa-case-page .qa-split-board,.qa-case-page .qa-kpi-bar {grid-template-columns:minmax(0,1fr);}}",
      "@media (pointer:coarse) {[data-dumate-qaw] :is(button,input,select):not(.qa-chat *) {min-height:44px;}}",
    ].join("\n");
    const taskStyles = [
      "[data-dumate-task] {--qa-inset:calc(4 * var(--dsh-composer-dock-inset,8px));width:calc(100% - var(--qa-inset) - 2 * var(--dsh-composer-side-clearance,8px));max-width:calc(var(--dsh-composer-card-max-width,912px) - var(--qa-inset));margin:0 auto;}",
      "[data-dumate-task] .qa-task-card {border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-specific-menu,#f2f5fa);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-panel,none);}",
      "[data-dumate-task] .qa-task-copy {display:flex;align-items:center;gap:8px;min-width:0;}",
      "[data-dumate-task] .qa-task-copy strong {font-size:13px;font-weight:550;white-space:nowrap;}",
      "[data-dumate-task] .qa-task-summary {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--dsw-alias-label-secondary,#55647a);}",
      "[data-dumate-task] .qa-task-dot {width:7px;height:7px;flex:none;border:1px solid var(--dsw-alias-label-secondary,#55647a);border-radius:50%;}",
      "[data-dumate-task] [data-running='true'] .qa-task-dot {background:var(--dsw-alias-state-business-primary,#2458c5);border-color:transparent;}",
      "[data-dumate-task] :is(button,input,select) {box-sizing:border-box;font:inherit;min-height:34px;padding:5px 10px;color:inherit;background:var(--dsw-alias-bg-base,#fff);border:1px solid var(--dsw-alias-border-l3,#dce3ee);border-radius:8px;}",
      "[data-dumate-task] button:not(:disabled):hover {border-color:currentColor;}",
      "[data-dumate-task] :focus-visible {outline:2px solid #5383ef;outline-offset:2px;}",
      "[data-dumate-task] .qa-task-card button {display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center;text-align:start;width:100%;min-height:38px;padding:4px 12px;border:0;border-radius:inherit;background:transparent;}",
      "[data-dumate-task] .qa-task-card button:hover {background:color-mix(in srgb,var(--dsw-alias-label-primary,#1c2636) 6%,transparent);}",
      "[data-dumate-task] .qa-task-action {color:var(--dsw-alias-label-secondary,#55647a);font-size:12px;white-space:nowrap;}",
      "[data-dumate-task] .qa-task-dialog :is(h2,p) {margin:0;}",
      "[data-dumate-task] code {display:block;font-size:12px;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary,#55647a);}",
      "[data-dumate-task] .qa-task-dialog {box-sizing:border-box;inset:12px 12px 12px auto;width:min(640px,calc(100% - 24px));height:calc(100% - 24px);max-height:none;padding:0;margin:0;overflow:auto;border-radius:var(--dsw-radius-lg,14px);box-shadow:var(--dsw-elevation-panel,none);}",
      "[data-dumate-task] .qa-task-dialog::backdrop {background:#17203339;}",
      "[data-dumate-task] .qa-task-header {position:sticky;top:0;z-index:1;display:flex;justify-content:space-between;align-items:flex-start;gap:10px 12px;flex-wrap:wrap;padding:14px 18px;border-bottom:1px solid var(--dsw-alias-border-l1,#dce3ee);background:var(--dsw-alias-bg-base,#fff);}",
      "[data-dumate-task] .qa-task-header>div:first-child {flex:1 1 200px;min-width:0;}",
      "[data-dumate-task] .qa-task-header code {margin-top:3px;}",
      "[data-dumate-task] .qa-task-dialog .qa-workflow {margin:0;padding:16px 20px 20px;overflow:visible;}",
      "[data-dumate-task] .qa-task-dialog .qa-info {margin-top:0;}",
      "@media(max-width:540px){[data-dumate-task] .qa-task-header,[data-dumate-task] .qa-task-dialog .qa-workflow {padding-inline:12px;}[data-dumate-task] .qa-task-summary {display:none;}}",
      "@media(pointer:coarse){[data-dumate-task] .qa-task-card button,[data-dumate-task] .qa-export {min-height:44px;}}",
    ].join("\n");

    async function request(values, signal, query = "") {
      const response = await fetch(ROUTE + query, values === undefined ? { signal } : {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
        signal,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "工作台请求失败。");
      return data;
    }

    const workflowStages = {
      queued: "准备中", analyzing: "读取源码", checking: "检查源码",
      generating: "生成用例", awaiting_review: "待评审", reviewing: "独立评审",
      discovering: "发现应用", awaiting_scope: "待确认分析范围", selecting_sources: "选择相关源码",
      analyzing_project: "分层分析", reviewing_project: "评审项目分析",
      validating_project: "核对源码依据", validating_cases: "校验用例",
      complete: "评审已完成", failed: "任务失败",
      generating_cases: "正在生成用例", reviewing_cases: "正在评审用例",
      cases_complete: "用例评审完成", cases_failed: "用例任务失败", cases_partial: "部分用例已保存",
      cases_needs_input: "待补充验收要求",
      auto_scope: "自动选定范围", bridging_cases: "用例可执行化",
      executing: "浏览器执行", collecting_evidence: "归集取证", reporting: "生成报告",
      proposal_accepted: "已采纳修改", proposal_rejected: "已丢弃修改",
    };
    const pipelineOrder = ["discovering", "auto_scope", "selecting_sources", "analyzing_project",
      "reviewing_project", "generating_cases", "reviewing_cases", "bridging_cases",
      "executing", "collecting_evidence", "reporting", "complete"];
    const decisions = { approved: "通过评审", needs_changes: "需修改", needs_clarification: "待确认" };
    const artifactUrl = (job, artifact) => ROUTE + "?job=" + encodeURIComponent(job.id) + "&artifact=" + artifact;
    const canExport = job => Boolean(job?.analysis || job?.plan || job?.inventory);

    function ExcelDownload({ job, label = "下载 Excel" }) {
      if (!canExport(job)) return null;
      return h(ArtifactDownload, { job, artifact: "xlsx", label, pendingLabel: "正在生成…", fallbackName: "测试评审.xlsx" });
    }

    function ArtifactDownload({ job, artifact, label, pendingLabel, fallbackName }) {
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState("");
      const href = artifactUrl(job, artifact);
      async function download(event) {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        try {
          const response = await fetch(href, { credentials: "same-origin" });
          if (!response.ok) throw new Error(await response.json().then(data => data.error).catch(() => ""));
          const attachment = response.headers.get("Content-Disposition") || "";
          const encodedName = attachment.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
          const name = attachment.match(/filename="?([^";]+)"?/i)?.[1];
          const url = URL.createObjectURL(await response.blob());
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = encodedName ? decodeURIComponent(encodedName) : name || fallbackName;
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (failure) {
          setError(failure.message || label + "失败，请重试。");
        } finally {
          setBusy(false);
        }
      }
      return h("div", { className: "qa-download" },
        h("a", { className: "qa-export", href, onClick: event => void download(event),
          "data-diagnostic-download": artifact === "diagnostics" ? "" : undefined, "aria-disabled": busy, "aria-busy": busy },
          h("span", { "aria-hidden": true }, "↓"), busy ? pendingLabel : label),
        error && h(ErrorMessage, null, error));
    }

    const layerLabels = {
      entry: "入口", route: "路由", api: "接口", service: "业务处理", data: "数据依赖", test: "已有测试", other: "其他",
    };
    const caseRubric = { coverage: "验收要求覆盖", steps: "操作可复现", assertions: "预期可验证", evidence: "源码依据" };
    const caseIssues = {
      missing_assertion: "缺少关键断言", coverage_gap: "覆盖缺漏", unclear_steps: "操作不明确",
      unverifiable_assertion: "断言不可验证", unsupported_evidence: "源码依据不足",
    };

    function references(items) {
      return items?.length ? h("ul", null, items.map((item, index) =>
        h("li", { key: index }, h("code", null, item.path + ":" + item.line)))) : null;
    }

    function ProjectFindings({ job }) {
      const { analysis, review } = job;
      if (!analysis) return null;
      const findings = new Map(review?.findings.map(item => [item.pathId, item]));
      return h("div", { className: "qa-list" },
        h("div", { className: "qa-result-summary" },
          h("div", { className: "qa-result-title" }, h("h2", null, "项目分析结果"),
            h("span", { className: "qa-outcome", "data-state": review?.outcome },
              "整体结论 · " + (review?.validationOnly ? review.outcome === "approved" ? "已核对源码依据" : "部分功能待确认"
                : decisions[review?.outcome] ?? "待评审"))),
          h("p", null, analysis.overview)),
        review?.gaps?.length > 0 && h("details", { open: true },
          h("summary", null, "整体评审发现"),
          h("ul", null, review.gaps.map((item, index) => h("li", { key: index },
            h("strong", null, decisions[item.decision] + " · "), item.reason, references(item.evidence))))),
        analysis.paths.map(path => {
          const finding = findings.get(path.id);
          return h("details", { key: path.id },
            h("summary", null, path.name + " · ",
              h("span", { className: "qa-outcome", "data-state": finding?.decision },
                review?.validationOnly ? finding?.decision === "approved" ? "可生成用例" : "待补充依据"
                  : decisions[finding?.decision] ?? "待评审")),
            h("ol", { className: "qa-path-list" }, path.layers.map((layer, index) => h("li", { key: index },
              h("strong", null, layerLabels[layer.layer] + " · "),
              layer.description, references(layer.evidence)))),
            finding && h("div", { className: "qa-info" },
              h("p", null, finding.reason), references(finding.evidence)));
        }),
        analysis.questions.length > 0 && h("section", { className: "qa-info" },
          h("h2", null, "待确认问题"),
          h("ul", null, analysis.questions.map((item, index) => h("li", { key: index },
            h("strong", null, item.question), h("p", null, item.reason))))));
    }

    function PipelineProgress({ job }) {
      const failed = job?.stage === "failed";
      const activeIndex = failed
        ? pipelineOrder.indexOf(job.events.filter(event => pipelineOrder.includes(event.stage)).at(-1)?.stage)
        : pipelineOrder.indexOf(job?.stage);
      if (activeIndex < 0) return null;
      return h("ol", { className: "qa-pipeline", "aria-label": "流程进度" },
        pipelineOrder.map((stage, index) => {
          const state = failed && index === activeIndex ? "failed"
            : job.stage === "complete" || index < activeIndex ? "done" : index === activeIndex ? "active" : "todo";
          return h("li", { key: stage, className: "qa-pipeline-step", "data-state": state,
            "aria-current": index === activeIndex && job.stage !== "complete" ? "step" : undefined },
          h("span", { className: "qa-pipeline-dot", "aria-hidden": true },
            state === "done" ? "✓" : state === "failed" ? "!" : String(index + 1)),
          stage === "complete" ? "流程结束" : workflowStages[stage]);
        }));
    }

    function ResultOverview({ job }) {
      const results = job?.results;
      if (!results) return null;
      const summary = results.summary || {};
      const cards = [
        ["通过", summary.passed || 0, "passed"], ["断言失败", summary.failed || 0, "failed"],
        ["执行错误", summary.error || 0, "failed"], ["未运行", summary.not_run || 0, "todo"],
      ];
      const reportUrl = artifactUrl(job, "test-report");
      const videoUrl = artifactUrl(job, "video");
      return h("section", { className: "qa-list", "aria-label": "浏览器执行结果" },
        h("h2", null, "浏览器执行结果"),
        h("div", { className: "qa-overview" }, cards.map(([label, value, state]) =>
          h("div", { key: label, className: "qa-overview-card", "data-state": state },
            h("strong", null, value), h("span", null, label)))),
        h("div", { className: "qa-row" },
          job.stage === "complete" && h("a", { className: "qa-export", href: reportUrl, target: "_blank", rel: "noopener" }, "查看测试报告"),
          results.videos?.length > 0 && h("a", { className: "qa-export", href: videoUrl, download: "" }, "下载首段录屏")));
    }

    function ProposalPanel({ job, submit }) {
      const { proposals, pending } = job;
      const [busyId, setBusyId] = useState("");
      const actionLabels = { add: "新增", update: "修改", delete: "删除" };
      async function review(proposalId, decision) {
        setBusyId(proposalId);
        try {
          await submit({ action: "reviewProposal", id: job.id, proposalId, decision });
          announce("dumate-workbench:proposals");
        } finally { setBusyId(""); }
      }
      return h("section", { className: "qa-list", "aria-label": "用例修改审查" },
        h("h2", null, "用例修改审查"),
        h("p", { className: "qa-muted" }, "对话中提出的修改不会自动生效，请在此逐条采纳或丢弃。"),
        (proposals || []).filter(item => item.status === "pending").length === 0
          ? h("p", { className: "qa-muted" }, "暂无待审的修改提案。")
          : h("div", { className: "qa-diff" }, proposals.filter(item => item.status === "pending").map(item =>
            h("article", { key: item.id, className: "qa-diff-item", "data-action": item.action },
              h("header", null,
                h("span", { className: "qa-diff-badge" }, actionLabels[item.action] + " · " + item.caseId),
                h("span", { className: "qa-row" },
                  h("button", { type: "button", disabled: busyId === item.id || pending,
                    onClick: () => void review(item.id, "reject") }, "丢弃"),
                  h("button", { type: "button", className: "qa-primary", disabled: busyId === item.id || pending,
                    onClick: () => void review(item.id, "accept") }, "采纳"))),
              h("p", null, "修改理由 · " + item.reason),
              item.case && h("pre", null, "用例 · " + item.case.title + "\n"
                + (item.case.steps || []).map(step => typeof step === "string" ? step
                  : step.op + " " + Object.values(step).slice(1).join(" ")).join("\n"))))));
    }

    function cleanJargonText(text) {
      let val = String(text ?? "").trim();
      if (!val) return "";
      val = val.replace(/接口返回\s*code\s*为\s*200\s*时[，,]?\s*/gi, "等待处理完成后，");
      val = val.replace(/(?:后端)?接口(?:返回|响应)/g, "界面响应");
      val = val.replace(/状态码\s*\d{3}/g, "页面提示");
      val = val.replace(/[；;，,]\s*验收要求原文[:：][^；;\n]*/g, "");
      val = val.replace(/结合源码真实控件的测试要点[:：]\s*/g, "");
      val = val.replace(/依据\s*[A-Za-z0-9_./-]+\.(?:vue|tsx?|jsx?|html|svelte)\s*第?\s*\d+\s*行[^，,；;。]*[，,；;]?\s*/gi, "");
      val = val.replace(/按?源码第?\s*\d+\s*行(?:条件)?/g, "");
      val = val.replace(/[（(]\s*(?:compact\s*模式|aria-[a-z-]+[^）)]*|route\s*与\s*query[^）)]*|[a-zA-Z_][a-zA-Z0-9_.]*\s*(?:===?|!==?|=)\s*[^）)]*)\s*[）)]/gi, "");
      val = val.replace(/[，,]\s*子组件以\s*compact\s*模式渲染/gi, "");
      val = val.replace(/[；;，,]?\s*(?:监控页|当前页面)?以\s*compact\s*模式(?:传入|渲染)[，,]?\s*/gi, "");
      val = val.replace(/[；;，,]?\s*compact\s*(?:为\s*true|模式下?|文案)/gi, "");
      val = val.replace(/\b(?:v-if|v-else-if|v-show|v-model|:disabled|@click)\s*=\s*"[^"]*"/gi, "");
      val = val.replace(/\b(?:v-if|v-model|:disabled)\s*=\s*[^\s，,；;。]+/gi, "");
      val = val.replace(/\bv-if\b\s*/gi, "");
      val = val.replace(/\b(?:aria-label|aria-live)\s*=\s*[a-zA-Z0-9_-]+/gi, "");
      val = val.replace(/[（(]\s*\/[a-zA-Z0-9_:/-]+\s*[）)]/g, "");
      val = val.replace(/(?<![A-Za-z0-9_.])\/(?:[a-zA-Z][a-zA-Z0-9_-]*)(?:\/[a-zA-Z0-9_:-]+)*/g, "");
      val = val.replace(/「[“"]([^”"]+)[”"]按钮」/g, "「$1」按钮");
      val = val.replace(/「[“"]([^”"]+)[”"]输入框」/g, "「$1」输入框");
      val = val.replace(/「[“"]([^”"]+)[”"]」/g, "「$1」");
      val = val.replace(/\s+([，,。；;])/g, "$1");
      val = val.replace(/[，,]{2,}/g, "，");
      val = val.replace(/[；;]{2,}/g, "；");
      val = val.replace(/｜\s*[，,；;]/g, "｜ ");
      val = val.replace(/\s{2,}/g, " ");
      return val.replace(/^[ ，,；;]+|[ ，,；;]+$/g, "");
    }

    function filterActionSteps(rawSteps) {
      return (rawSteps ?? [])
        .map(s => String(s ?? "").trim())
        .filter(s => s && !/^打开.+[（(]\//.test(s))
        .map(s => cleanJargonText(s))
        .filter(Boolean);
    }

    function deriveStepExpectation(op, primaryExp, isLast = false) {
      if (isLast) return primaryExp;
      const mFill = op.match(/^在「(.+?)」(?:输入|填写)「(.*)」$/);
      if (mFill) return mFill[2] ? ("「" + mFill[1] + "」正常显示所填内容「" + mFill[2] + "」") : ("「" + mFill[1] + "」保持为空");
      const mEmpty = op.match(/^(?:将|清空)「(.+?)」/);
      if (mEmpty) return "「" + mEmpty[1] + "」内容已清空，当前处于空值状态";
      const mPress = op.match(/^在「(.+?)」按下「(.+?)」$/);
      if (mPress) return "在「" + mPress[1] + "」触发「" + mPress[2] + "」按键响应";
      const mSel = op.match(/^在「(.+?)」(?:选择|上传)「(.+?)」$/);
      if (mSel) return "「" + mSel[1] + "」已选定「" + mSel[2] + "」";
      const targetMatch = op.match(/「(.+)」/);
      const ctrl = targetMatch ? ("「" + targetMatch[1] + "」") : "目标控件";
      if (op.startsWith("取消勾选")) return ctrl + "切换为未勾选状态";
      if (op.startsWith("勾选")) return ctrl + "切换为已勾选状态";
      if (op.startsWith("查看")) return ctrl + "正常显示，当前状态清晰可见";
      if (op.startsWith("核对")) return ctrl + "展示状态清晰可辨";
      if (op.startsWith("点击")) return ctrl + "正常响应点击操作";
      return ctrl + "正常响应当前操作";
    }

    function enrichCaseForGitee(item, pathsMap, number = 1) {
      const rawStepsOrig = (item.steps ?? []).map(s => String(s ?? "").trim()).filter(Boolean);
      const hasLeadingOpen = rawStepsOrig.length > 0 && /^打开.+[（(]\//.test(rawStepsOrig[0]);
      let stepsList = rawStepsOrig.filter(s => !/^打开.+[（(]\//.test(s)).map(s => cleanJargonText(s)).filter(Boolean);
      const title = cleanJargonText(item.title);
      const area = cleanJargonText(item.area || "当前功能区");
      const feature = cleanJargonText(item.feature || pathsMap?.get(item.pathId) || title || "目标功能");
      const bigModule = cleanJargonText(item.page?.title || "") || feature || pathsMap?.get(item.pathId) || item.pathId || "默认模块";
      const testData = (item.testData ?? []).map(cleanJargonText).filter(d => d && d !== "无");
      const combined = title + " " + feature;
      const stripped = combined.replace(/输入框(?:内容)?(?:被|自动)?清空|清空输入框/g, "");
      const isEmptyInput = /空输入|为空时|输入框为空|未输入|仅输入空格|纯空白|纯空格|空值|留空/.test(stripped);
      const isErrorCase = /调用失败|网络异常|异常反馈|失败提示|请求异常|服务不可用|报错/.test(stripped);
      const isBoundary = /边界|上限|下限|最大|最小|超长|字数|超出范围/.test(stripped);
      const isNegative = isEmptyInput || isErrorCase || isBoundary || /不合法|非法|拒绝|禁止|无权限|未登录|取消|被拦下|重复/.test(stripped);

      if (!stepsList.length) {
        stepsList = ["查看「" + area + "」中「" + feature + "」的展示状态与内容"];
      }

      const rawAssertions = (item.assertions ?? []).filter(a => a && cleanJargonText(a.expected));
      let rawExpected = [...new Set(rawAssertions.map(a => cleanJargonText(a.expected)))];
      if (isEmptyInput) {
        const filtered = rawExpected.filter(e => !((e.includes("用户消息显示在聊天区") || e.includes("出现该问题的用户消息")) && !e.includes("不") && !e.includes("无")));
        rawExpected = filtered.length ? filtered : ["不提交空值操作，「" + area + "」保持原有记录与状态不变"];
      }
      const primaryExp = rawExpected.length ? rawExpected.join("；") : ("「" + area + "」按预期响应“" + (title || feature) + "”");

      const byStep = new Map();
      const offset = hasLeadingOpen ? 1 : 0;
      for (const check of rawAssertions) {
        let expText = cleanJargonText(check.expected);
        if (isEmptyInput && (expText.includes("用户消息显示在聊天区") || expText.includes("出现该问题的用户消息")) && !expText.includes("不") && !expText.includes("无")) {
          expText = primaryExp;
        }
        if (Number.isInteger(check.step)) {
          const adj = Math.max(0, Math.min(stepsList.length - 1, check.step - 1 - offset));
          if (!byStep.has(adj)) byStep.set(adj, []);
          const arr = byStep.get(adj);
          if (!arr.includes(expText)) arr.push(expText);
        }
      }

      let expList = [];
      if (rawExpected.length === stepsList.length) {
        expList = [...rawExpected];
      } else {
        let primaryPlaced = byStep.size > 0;
        expList = stepsList.map((op, idx) => {
          if (byStep.has(idx)) return byStep.get(idx).join("；");
          if (idx === stepsList.length - 1 && !primaryPlaced) {
            primaryPlaced = true;
            return primaryExp;
          }
          return deriveStepExpectation(op, primaryExp, idx === stepsList.length - 1);
        });
        if (!expList.join("；").includes(primaryExp)) {
          expList[expList.length - 1] = primaryExp;
        }
      }
      if (expList.length > 1) {
        const finalExp = expList[expList.length - 1];
        for (let idx = 0; idx < expList.length - 1; idx++) {
          const cur = expList[idx];
          if (cur === finalExp || (cur && finalExp.includes(cur) && cur.length >= 6)) {
            expList[idx] = deriveStepExpectation(stepsList[idx], finalExp, false);
          }
        }
      }

      const priority = ["P0", "P1", "P2", "P3"].includes(String(item.priority || "").toUpperCase())
        ? String(item.priority).toUpperCase()
        : ((isNegative || /回车|Enter/.test(title)) ? "P1" : "P0");

      let remark = cleanJargonText(item.remark || "");
      if (!remark) {
        let method = "场景法 + 有效等价类";
        if (isBoundary) method = "边界值分析法";
        else if (isEmptyInput) method = "等价类划分（无效等价类）";
        else if (isErrorCase) method = "场景法（异常分支）";
        else if (/未登录|已登录|权限|组合/.test(combined)) method = "决策表法";
        const subLabel = feature && feature !== bigModule ? ("子功能：" + feature) : ("功能区：" + area);
        remark = "方法：" + method + " ｜ " + subLabel;
      }

      const rawPre = (item.preconditions ?? []).map(cleanJargonText).filter(Boolean);
      const prevNum = String(Math.max(1, number - 1)).padStart(2, "0");
      let preconditions = "";
      if (rawPre.length && !rawPre.every(p => p.includes("测试环境已准备") || p.includes("可正常访问"))) {
        preconditions = rawPre.map(p => p.replace(/^\d+[.、]\s*/, "")).join("；");
      } else if (number === 1) {
        preconditions = "浏览器已打开并进入「" + bigModule + "」页面，页面各区域已完成初始加载。";
      } else {
        preconditions = "接着第 " + prevNum + " 条，停在「" + bigModule + "」页面，「" + area + "」处于正常可交互状态。";
      }

      return {
        bigModule,
        priority,
        remark,
        preconditions,
        data: testData.length ? testData.join("\n") : "无（直接按步骤进行界面交互）",
        stepsList,
        expList,
        stepsText: stepsList.map((s, i) => (i + 1) + ". " + s).join("\n"),
        expectedText: expList.map((e, i) => (i + 1) + ". " + e).join("\n"),
      };
    }

    function CaseDetail({ item, review }) {
      const layer = { ui: "页面", api: "接口", functional: "业务逻辑" }[item.testLayer];
      const displaySteps = filterActionSteps(item.steps);
      const expectedList = [...new Set((item.assertions ?? []).map(a => String(a?.expected ?? "").trim()).filter(Boolean))];
      return h("div", { className: "qa-case-detail", role: "region", "aria-label": item.id + " 用例详情" },
        h("h3", null, item.id + " · " + item.title),
        layer && h("p", null, "测试层 · " + layer),
        item.page && h("p", null, "所属模块 · " + item.page.title + " (" + item.page.route + ")"),
        item.area && h("p", null, item.area + " · " + item.feature),
        item.preconditions.length > 0 && h("p", null, "前置条件 · " + item.preconditions.join("；")),
        item.testData.length > 0 && h("p", null, "测试数据 · " + item.testData.join("；")),
        h("strong", null, "操作步骤"),
        h("ol", { className: "qa-result-steps", "aria-label": "操作步骤" }, displaySteps.map((step, index) =>
          h("li", { key: index }, step))),
        h("strong", null, "预期结果"),
        expectedList.length > 0
          ? h("div", { className: "qa-step-check" }, expectedList.map((exp, idx) =>
            h("div", { key: idx }, exp)))
          : h("p", null, "未填写预期结果"),
        review && h("strong", null, "评审意见"),
        review && h("ul", null, review.checks.map(check => h("li", { key: check.key },
          caseRubric[check.key] + " · " + (check.decision === "passed" ? "通过" : decisions[check.decision])
          + " · " + check.reason))));
    }

    function CaseTable({ cases, reviews, validationOnly }) {
      const [selected, setSelected] = useState("");
      return h("div", { className: "qa-list" },
        h("div", { className: "qa-table-wrap", tabIndex: 0, role: "region", "aria-label": "用例预览表" },
          h("table", { className: "qa-case-table" },
            h("thead", null, h("tr", null, ["用例编号", "测试场景", "预期结果", ...(validationOnly ? [] : ["评审"])].map(label =>
              h("th", { key: label, scope: "col" }, label)))),
            h("tbody", null, cases.map(row => {
              const review = reviews.get(row.id);
              const expected = row.assertions.map(rule => rule.expected).join("；");
              const expanded = selected === row.id;
              return h(Fragment, { key: row.id }, h("tr", { "data-selected": expanded },
                h("td", null, h("button", { type: "button", className: "qa-case-link",
                  "aria-expanded": expanded, onClick: () => setSelected(expanded ? "" : row.id) }, row.id)),
                h("td", null, row.title),
                h("td", null, expected || "待补充断言"),
                !validationOnly && h("td", null, h("span", { className: "qa-outcome", "data-state": review?.decision }, decisions[review?.decision]))),
                expanded && h("tr", null, h("td", { colSpan: validationOnly ? 3 : 4 }, h(CaseDetail, { item: row, review }))));
            })))));
    }

    function excelColName(index) {
      let label = "";
      let n = index;
      while (n > 0) {
        const rem = (n - 1) % 26;
        label = String.fromCharCode(65 + rem) + label;
        n = Math.floor((n - 1) / 26);
      }
      return label;
    }

    function buildLocalExcelSheets(job, plan) {
      const targetPlan = plan || job?.casePlan;
      if (!targetPlan?.cases?.length) return [];
      const defaultHeaders = ["功能模块*", "用例名称*", "用例类型*", "优先级", "前置条件", "测试类型", "步骤描述", "预期结果", "备注"];
      const headers = job?.caseTemplate?.headers?.length ? job.caseTemplate.headers : defaultHeaders;
      const isGiteeTemplate = headers.some(h => h.includes("*") || h.includes("＊") || ["维护人", "最新版本评审结果", "评审结论"].includes(h.trim()));
      const paths = new Map((job?.analysis?.paths ?? []).map(p => [p.id, p.name]));
      const reviews = new Map((targetPlan.reviews ?? []).map(r => [r.caseId, r]));
      const rows = targetPlan.cases.map((item, idx) => {
        const number = idx + 1;
        const rev = reviews.get(item.id);
        const enriched = enrichCaseForGitee(item, paths, number);
        const rawTitle = cleanJargonText(item.title);
        const displayTitle = (isGiteeTemplate && !/^\d+/.test(rawTitle))
          ? (String(number).padStart(2, "0") + " " + rawTitle)
          : rawTitle;
        const caseIdVal = isGiteeTemplate ? "" : item.id;
        const map = {
          "用例编号": caseIdVal, "编号": caseIdVal, "id": caseIdVal, "序号": String(number),
          "页面入口": item.page?.route || "", "页面": item.page?.route || "", "路由": item.page?.route || "",
          "功能区": item.area || "", "区域": item.area || "",
          "功能模块": enriched.bigModule, "模块": enriched.bigModule, "所属模块": enriched.bigModule,
          "功能点": item.feature || paths.get(item.pathId) || "",
          "用例名称": displayTitle, "测试场景": displayTitle, "场景": displayTitle, "标题": displayTitle,
          "测试层": isGiteeTemplate ? "" : ({ ui: "页面", api: "接口", functional: "业务逻辑" }[item.testLayer] || "页面"),
          "测试类型": "",
          "用例类型": (targetPlan.validationOnly || isGiteeTemplate) ? "功能测试" : ({ ui: "页面", api: "接口", functional: "业务逻辑" }[item.testLayer] || "功能测试"),
          "优先级": enriched.priority, "重要级别": enriched.priority, "等级": enriched.priority,
          "验收编号": (item.requirementIds ?? []).join("、"),
          "前置条件": enriched.preconditions,
          "测试数据": enriched.data,
          "步骤描述": enriched.stepsText,
          "操作步骤": enriched.stepsText,
          "步骤": enriched.stepsText,
          "预期结果": enriched.expectedText,
          "期望结果": enriched.expectedText,
          "备注": enriched.remark, "说明": enriched.remark, "注释": enriched.remark,
          "执行状态": "未执行",
          "评审状态": isGiteeTemplate ? "" : (rev ? (decisions[rev.decision] || rev.decision) : "通过评审"),
          "最新版本评审结果": "", "评审结论": "",
          "源码依据": (item.evidence ?? []).map(e => e.path + ":" + e.line).join("\n"),
        };
        return headers.map(hKey => {
          const cleanKey = hKey.trim().replace(/^[\s*＊]+|[\s*＊]+$/g, "");
          return map[hKey.trim()] ?? map[cleanKey] ?? "";
        });
      });
      return [{ name: job?.caseTemplate?.name ? ("按模板导出 · " + job.caseTemplate.name) : "测试用例", headers, rows }];
    }

    function ExcelPreviewPanel({ job, plan, keyword = "" }) {
      const [sheets, setSheets] = useState(() => buildLocalExcelSheets(job, plan));
      const [activeSheet, setActiveSheet] = useState(0);

      useEffect(() => {
        setSheets(buildLocalExcelSheets(job, plan));
        if (!job?.id) return;
        const ctrl = new AbortController();
        fetch(ROUTE + "?job=" + encodeURIComponent(job.id) + "&artifact=xlsx-preview", {
          credentials: "same-origin", signal: ctrl.signal,
        }).then(r => r.ok ? r.json() : null).then(data => {
          if (data?.sheets?.length) {
            setSheets(data.sheets);
            setActiveSheet(0);
          }
        }).catch(() => {});
        return () => ctrl.abort();
      }, [job?.id, plan?.cases?.length]);

      const current = sheets[activeSheet] || sheets[0];
      if (!current) return h("p", { className: "qa-muted" }, "暂无可预览的表格数据。");
      const q = keyword.trim().toLowerCase();
      const filteredRows = q
        ? current.rows.filter(r => r.some(cell => String(cell ?? "").toLowerCase().includes(q)))
        : current.rows;

      return h("div", { className: "qa-sheet-canvas", "data-excel-preview": "" },
        h("div", { className: "qa-excel-wrap", role: "region", "aria-label": "Excel 导出所见即所得预览表", tabIndex: 0 },
          h("table", { className: "qa-excel-grid" },
            h("thead", null,
              h("tr", null,
                h("th", { className: "qa-excel-rownum" }, "#"),
                current.headers.map((_, colIdx) => h("th", { key: colIdx }, excelColName(colIdx + 1)))),
              h("tr", null,
                h("th", { className: "qa-excel-rownum", style: { top: "24px", zIndex: 3 } }, "1"),
                current.headers.map((title, colIdx) => h("th", { key: colIdx, scope: "col" }, title)))),
            h("tbody", null, filteredRows.map((row, rIdx) =>
              h("tr", { key: rIdx },
                h("td", { className: "qa-excel-rownum" }, rIdx + 2),
                row.map((cell, cIdx) => h("td", { key: cIdx }, String(cell ?? "")))))))),
        h("div", { className: "qa-sheet-tabs" },
          h("div", { className: "qa-row" },
            sheets.map((s, idx) => h("button", { key: s.name, type: "button", className: "qa-sheet-tab",
              "aria-pressed": activeSheet === idx, onClick: () => setActiveSheet(idx) },
              " " + s.name + " (" + s.rows.length + " 行)"))),
          h("span", { className: "qa-muted", style: { fontSize: "12px" } },
            "共 " + current.headers.length + " 列 · 当前显示 " + filteredRows.length + " / " + current.rows.length + " 行 · 冻结首行表头 · 框内独立滚动")));
    }

    function InlineTrajectoryReader({ job }) {
      const [tab, setTab] = useState("md");
      const [mdText, setMdText] = useState("正在加载轨迹时间线简报…");
      const [jsonText, setJsonText] = useState("正在加载诊断 JSON…");
      const [copied, setCopied] = useState(false);

      useEffect(() => {
        if (!job?.id) return;
        const ctrl = new AbortController();
        fetch(ROUTE + "?job=" + encodeURIComponent(job.id) + "&artifact=timeline-md", {
          credentials: "same-origin", signal: ctrl.signal,
        }).then(r => r.ok ? r.text() : "暂未生成轨迹时间线。").then(setMdText).catch(() => setMdText("读取轨迹时间线失败。"));
        fetch(ROUTE + "?job=" + encodeURIComponent(job.id) + "&artifact=diagnostics", {
          credentials: "same-origin", signal: ctrl.signal,
        }).then(r => r.ok ? r.text() : "{}").then(setJsonText).catch(() => setJsonText("读取诊断 JSON 失败。"));
        return () => ctrl.abort();
      }, [job?.id]);

      const activeText = tab === "md" ? mdText : jsonText;
      function copyContent() {
        navigator.clipboard?.writeText(activeText).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        }).catch(() => {});
      }

      return h("div", { className: "qa-embed-box", "data-inline-trajectory-reader": "" },
        h("div", { className: "qa-embed-head" },
          h("div", { className: "qa-row" },
            h("div", { className: "qa-subtabs", role: "tablist" },
              h("button", { type: "button", "aria-pressed": tab === "md", onClick: () => setTab("md") }, "中文轨迹时间线 (.md)"),
              h("button", { type: "button", "aria-pressed": tab === "json", onClick: () => setTab("json") }, "完整诊断数据包 (.json)")),
            h("span", { className: "qa-muted", style: { fontSize: "12px" } },
              tab === "md" ? "按时间顺序梳理页面分块、批次耗时与重试原因" : "包含完整模型请求与校验字段的结构化 JSON")),
          h("div", { className: "qa-row" },
            h("button", { type: "button", onClick: copyContent }, copied ? "已复制到剪贴板 ✓" : " 一键复制当前内容"),
            job && h(ArtifactDownload, { key: job.id + "-tl-md", job, artifact: "timeline-md", label: "下载轨迹简报 (.md)",
              pendingLabel: "正在导出…", fallbackName: "测试用例轨迹时间线.md" }),
            job && h(ArtifactDownload, { key: job.id + "-tl-json", job, artifact: "diagnostics", label: "下载诊断 JSON (.json)",
              pendingLabel: "正在导出…", fallbackName: "测试用例诊断日志.json" }))),
        h("div", { style: { flex: 1, minHeight: 0, overflowY: "auto", padding: "14px 18px" } },
          h("pre", { className: "qa-preview-pre" }, activeText)));
    }

    function TrajectoryPreviewModal({ job, onClose }) {
      return h("div", { className: "qa-scope-overlay", role: "dialog", "aria-modal": "true", "aria-label": "轨迹与诊断文件在线预览",
        onClick: e => { if (e.target === e.currentTarget) onClose(); } },
        h("div", { className: "qa-scope-modal", style: { height: "min(700px,88vh)" } },
          h("div", { className: "qa-scope-modal-head" },
            h("strong", { style: { fontSize: "16px" } }, "运行轨迹与诊断报告在线预览"),
            h("button", { type: "button", onClick: onClose }, "关闭 ✕")),
          h("div", { style: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column", padding: "12px" } },
            h(InlineTrajectoryReader, { job }))));
    }

    function ClearHistoryModal({ runs = [], currentJob, busy, onClose, onDeleteRuns, onResetJobToFresh }) {
      const groups = new Map();
      for (const r of runs) {
        const key = r.sourcePath || r.workspaceId || ("title:" + (r.title || "测试项目"));
        if (!groups.has(key)) {
          groups.set(key, {
            key,
            title: r.title || "测试项目",
            sourcePath: r.sourcePath || "",
            workspaceId: r.workspaceId || "",
            runs: [],
          });
        }
        groups.get(key).runs.push(r);
      }
      const projectList = [...groups.values()];
      const [activeProjectKey, setActiveProjectKey] = useState(projectList[0]?.key || "");
      const [selectedIds, setSelectedIds] = useState(() => new Set());
      const activeProject = groups.get(activeProjectKey) || projectList[0];

      function toggleRunId(id) {
        setSelectedIds(prev => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
      }

      function toggleProjectAll(proj) {
        const ids = proj.runs.filter(r => !r.running).map(r => r.id);
        const allChecked = ids.length > 0 && ids.every(id => selectedIds.has(id));
        setSelectedIds(prev => {
          const next = new Set(prev);
          for (const id of ids) {
            if (allChecked) next.delete(id);
            else next.add(id);
          }
          return next;
        });
      }

      async function clearWholeProject(proj) {
        if (!proj) return;
        const ids = proj.runs.filter(r => !r.running).map(r => r.id);
        await onDeleteRuns({
          ids,
          workspaceIds: [proj.workspaceId || ("title:" + proj.title)],
          sourcePaths: proj.sourcePath ? [proj.sourcePath] : [],
        });
      }

      async function clearSelected() {
        const ids = [...selectedIds];
        if (!ids.length) return;
        await onDeleteRuns({ ids });
        setSelectedIds(new Set());
      }

      return h("div", { className: "qa-scope-overlay", role: "dialog", "aria-modal": "true", "aria-label": "按项目选择性清除记录与缓存",
        onClick: e => { if (e.target === e.currentTarget) onClose(); } },
        h("div", { className: "qa-scope-modal", style: { width: "min(920px,95vw)", height: "min(620px,86vh)" } },
          h("div", { className: "qa-scope-modal-head" },
            h("div", null,
              h("strong", { style: { fontSize: "16px" } }, "🗑️ 按项目选择性清除记录与 workflow 缓存（无残留物理清除）"),
              h("p", { className: "qa-muted", style: { fontSize: "12px", marginTop: "2px" } },
                "可按具体项目或勾选单次任务记录彻底删除 workflow、页面清单、分块检查点缓存和已生成用例，让该项目下次运行如同首次导入一样全部重新采集")),
            h("button", { type: "button", onClick: onClose }, "关闭 ✕")),

          !projectList.length
            ? h("div", { style: { flex: 1, display: "grid", placeItems: "center", padding: "24px" } },
              h("p", { className: "qa-muted" }, "当前没有任何历史任务或缓存记录，所有项目均为全新未采集状态。"))
            : h("div", { className: "qa-scope-modal-body", style: { gridTemplateColumns: "270px minmax(0,1fr)" } },
              // 左侧：按被测项目分组列表
              h("aside", { className: "qa-scope-sidebar" },
                h("div", { className: "qa-muted", style: { fontSize: "11.5px", fontWeight: 700, padding: "2px 4px" } },
                  "被测项目列表 (" + projectList.length + " 个项目)"),
                projectList.map(proj => {
                  const projIds = proj.runs.map(r => r.id);
                  const checkedCount = projIds.filter(id => selectedIds.has(id)).length;
                  const isActive = activeProject?.key === proj.key;
                  return h("div", { key: proj.key, className: "qa-scope-page-item", "data-active": isActive,
                    style: { gridTemplateColumns: "minmax(0,1fr) auto", padding: "9px 11px" },
                    onClick: () => setActiveProjectKey(proj.key) },
                    h("div", { style: { minWidth: 0 } },
                      h("strong", { style: { display: "block", fontSize: "13px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                        "📁 " + proj.title),
                      proj.sourcePath && h("span", { className: "qa-muted", style: { display: "block", fontSize: "11px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                        proj.sourcePath)),
                    h("span", { className: "qa-status-badge", "data-state": checkedCount > 0 ? "failed" : "queued" },
                      checkedCount > 0 ? ("已选 " + checkedCount + "/" + proj.runs.length) : (proj.runs.length + " 条记录")));
                })),

              // 右侧：当前选中项目下的所有 workflow 任务记录与彻底清除操作
              activeProject && h("div", { className: "qa-scope-main" },
                h("div", { className: "qa-hflow-subhead", style: { paddingBottom: "8px", borderBottom: "1px solid #e2e8f0" } },
                  h("div", null,
                    h("strong", { style: { fontSize: "14.5px" } }, "项目：" + activeProject.title + "（共 " + activeProject.runs.length + " 条任务记录）"),
                    activeProject.sourcePath && h("code", { style: { fontSize: "11.5px", marginTop: "2px" } }, "源码路径：" + activeProject.sourcePath)),
                  h("div", { className: "qa-row" },
                    h("button", { type: "button", disabled: busy, style: { minHeight: "30px", fontSize: "12px" },
                      onClick: () => toggleProjectAll(activeProject) },
                      activeProject.runs.every(r => selectedIds.has(r.id)) ? "取消全选本项目" : "全选本项目记录"),
                    h("button", { type: "button", disabled: busy,
                      style: { minHeight: "30px", fontSize: "12px", background: "#dc2626", color: "#fff", borderColor: "#dc2626", fontWeight: 650 },
                      onClick: () => void clearWholeProject(activeProject) },
                      "🔥 彻底清空【" + activeProject.title + "】全部记录与缓存"))),

                h("div", { style: { display: "grid", gap: "8px", overflowY: "auto", flex: 1, alignContent: "start" } },
                  activeProject.runs.map(run => {
                    const checked = selectedIds.has(run.id);
                    const isCurrent = currentJob?.id === run.id;
                    const timeStr = run.time ? new Date(run.time).toLocaleString("zh-CN", { hour12: false }) : "";
                    return h("div", { key: run.id, className: "qa-compact-row", "data-checked": checked,
                      style: { padding: "10px 12px" } },
                      h("div", { className: "qa-compact-line" },
                        h("input", { type: "checkbox", checked, disabled: busy || run.running,
                          style: { width: "16px", height: "16px", minHeight: 0, accentColor: "#dc2626" },
                          onChange: () => toggleRunId(run.id) }),
                        h("div", { style: { minWidth: 0 } },
                          h("div", { className: "qa-row", style: { gap: "6px" } },
                            h("strong", { style: { fontSize: "13px" } }, run.title + (run.focus ? (" · " + run.focus) : "")),
                            isCurrent && h("span", { className: "qa-status-badge", "data-state": "running" }, "当前打开"),
                            h("span", { className: "qa-status-badge", "data-state": run.stage === "complete" || run.stage === "cases_complete" ? "complete" : "queued" },
                              run.running ? "运行中" : (casePhaseName(run.stage) || run.stage))),
                          h("div", { className: "qa-muted", style: { fontSize: "11.5px", marginTop: "3px" } },
                            [
                              timeStr ? ("时间：" + timeStr) : null,
                              "已采集页面：" + (run.pageCount ?? 0) + " 页",
                              "已分析页面：" + (run.analyzedPageCount ?? 0) + " 页",
                              "已存用例：" + (run.caseCount ?? 0) + " 条",
                            ].filter(Boolean).join(" · ")),
                          run.outputPath && h("code", { style: { fontSize: "11px", marginTop: "2px", color: "#64748b" } }, "缓存目录：" + run.outputPath)),
                        h("div", { className: "qa-row" },
                          isCurrent && onResetJobToFresh && h("button", { type: "button", disabled: busy || run.running,
                            style: { minHeight: "28px", fontSize: "11.5px", color: "#1d4ed8", borderColor: "#93c5fd" },
                            title: "清空此任务全部 workflow 与缓存文件，并立即从零重新扫描页面目录",
                            onClick: () => void onResetJobToFresh(run.id) }, "清空缓存并重扫"),
                          h("button", { type: "button", disabled: busy || run.running,
                            style: { minHeight: "28px", fontSize: "11.5px", color: "#b91c1c", borderColor: "#fca5a5" },
                            onClick: () => void onDeleteRuns({ ids: [run.id] }) }, "彻底删除此条"))));
                  })))),

          h("div", { className: "qa-scope-modal-foot" },
            h("span", { className: "qa-muted", style: { fontSize: "12px" } },
              "💡 提示：彻底删除会同时销毁 workbench-jobs 索引、workflow.json、cases/* 全部检查点缓存与本地 runs 目录，绝不留任何备份残留。"),
            h("div", { className: "qa-row" },
              h("button", { type: "button", onClick: onClose }, "关闭"),
              selectedIds.size > 0 && h("button", { type: "button", disabled: busy,
                style: { background: "#dc2626", color: "#fff", borderColor: "#dc2626", fontWeight: 650 },
                onClick: () => void clearSelected() },
                "🗑️ 彻底清除已勾选的 " + selectedIds.size + " 条任务记录与缓存")))));
    }

    function ExcelExportModal({ job, plan, onClose, defaultFormat = "csv" }) {
      const pathMap = new Map((job?.analysis?.paths || []).map(p => [p.id, p]));
      const moduleGroups = [];
      const seen = new Map();
      for (const c of plan?.cases || []) {
        const pid = c.pathId || "unknown";
        const p = pathMap.get(pid);
        const modTitle = p?.page?.title || c.page?.title || p?.area || c.area || p?.name || c.feature || "默认功能板块";
        const modRoute = p?.page?.route || c.page?.route || "";
        const modKey = p?.page?.id || c.page?.id || modTitle;
        if (!seen.has(modKey)) {
          const entry = {
            moduleKey: modKey,
            name: modTitle,
            pageRoute: modRoute,
            pathIdSet: new Set(),
            featureSet: new Set(),
            caseCount: 0,
          };
          seen.set(modKey, entry);
          moduleGroups.push(entry);
        }
        const group = seen.get(modKey);
        group.pathIdSet.add(pid);
        const subName = p?.name || c.feature;
        if (subName) group.featureSet.add(subName);
        group.caseCount += 1;
      }

      const [selectedKeys, setSelectedKeys] = useState(() => new Set(moduleGroups.map(m => m.moduleKey)));
      const [customName, setCustomName] = useState("");
      const [moduleNames, setModuleNames] = useState(() => Object.fromEntries(moduleGroups.map(m => [m.moduleKey, m.name])));
      const [format, setFormat] = useState(defaultFormat === "gitee" ? "csv" : defaultFormat);
      const [exporting, setExporting] = useState(false);
      const [exportError, setExportError] = useState("");

      // Gitee persistent configuration & direct push state
      const [giteeCfg, setGiteeCfg] = useState(null);
      const [editingGitee, setEditingGitee] = useState(false);
      const [replacingToken, setReplacingToken] = useState(false);
      const [giteeUrl, setGiteeUrl] = useState("");
      const [giteeToken, setGiteeToken] = useState("");
      const [giteeBusy, setGiteeBusy] = useState(false);
      const [giteeFeedback, setGiteeFeedback] = useState(null);

      useEffect(() => {
        const ctrl = new AbortController();
        fetch(ROUTE + "?giteeConfig=1", { credentials: "same-origin", signal: ctrl.signal })
          .then(r => r.ok ? r.json() : null)
          .then(data => {
            if (data) {
              setGiteeCfg(data);
              setGiteeUrl(data.projectUrl || "");
              if (!data.configured) {
                setEditingGitee(true);
                setReplacingToken(true);
              }
            }
          })
          .catch(() => {});
        return () => ctrl.abort();
      }, []);

      const selectedModules = moduleGroups.filter(m => selectedKeys.has(m.moduleKey));
      const selectedCaseCount = selectedModules.reduce((s, m) => s + m.caseCount, 0);
      const selectedPathIds = [...new Set(selectedModules.flatMap(m => [...m.pathIdSet]))];

      function effectiveModName(mod) {
        return (String(moduleNames[mod.moduleKey] ?? "").trim() || mod.name).replace(/\.(xlsx|csv)$/i, "");
      }

      function defaultFilenameFor(list) {
        if (list.length === 1) return effectiveModName(list[0]);
        if (list.length > 1 && list.length <= 3) return list.map(m => effectiveModName(m)).join("_");
        return (job?.sourceTitle || "测试项目") + "_合并测试用例";
      }

      const autoName = defaultFilenameFor(selectedModules);
      const effectiveName = (customName.trim() || autoName || "测试用例").replace(/\.(xlsx|csv)$/i, "");
      const ext = format === "csv" ? ".csv" : ".xlsx";

      function toggleModuleKey(key) {
        setSelectedKeys(prev => {
          const next = new Set(prev);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
      }

      async function saveOrTestGitee(testConnect = false) {
        setGiteeBusy(true);
        setGiteeFeedback(null);
        setExportError("");
        try {
          const tokenToSend = (!giteeCfg?.hasToken || replacingToken) ? giteeToken.trim() : "";
          const res = await fetch(ROUTE, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: testConnect ? "testGiteeConfig" : "saveGiteeConfig",
              projectUrl: giteeUrl.trim(),
              accessToken: tokenToSend,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.ok === false) {
            throw new Error(data.error || "Gitee 配置校验失败。");
          }
          if (data.config) {
            setGiteeCfg(data.config);
            setGiteeUrl(data.config.projectUrl || giteeUrl.trim());
            setGiteeToken("");
            setReplacingToken(false);
          }
          setEditingGitee(false);
          setGiteeFeedback({
            type: "success",
            text: testConnect
              ? ("✓ 测试通过！已成功连接「" + (data.enterpriseName || data.enterprisePath) + "」· 项目 #" + data.programId + "（读取到 " + (data.moduleCount ?? 0) + " 个功能模块：" + ((data.moduleNames || []).slice(0, 3).join("、") || "可新建") + "）")
              : ("✓ Gitee 配置已永久保存！目标项目 #" + (data.config?.programId || "") + "（" + (data.config?.enterprisePath || "") + "）"),
          });
        } catch (err) {
          setGiteeFeedback({ type: "error", text: err.message || "保存 Gitee 配置失败。" });
        } finally {
          setGiteeBusy(false);
        }
      }

      async function triggerGiteePush(pathIds, moduleNameLabel = "", perModuleMap = null) {
        if (!job?.id || !pathIds.length) return;
        const tokenToSend = (!giteeCfg?.hasToken || replacingToken) ? giteeToken.trim() : "";
        if (!giteeCfg?.configured && (!giteeUrl.trim() || (!tokenToSend && !giteeCfg?.hasToken))) {
          setEditingGitee(true);
          setGiteeFeedback({ type: "error", text: "请先填写并保存 Gitee 项目网址与私人令牌（只需配置一次，永久生效）。" });
          return;
        }
        setGiteeBusy(true);
        setExportError("");
        setGiteeFeedback({ type: "info", text: " 正在向 Gitee 项目直传测试用例，请稍候…" });
        try {
          const res = await fetch(ROUTE, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "pushCasesToGitee",
              jobId: job.id,
              pathIds,
              customModuleName: moduleNameLabel,
              moduleNameMap: perModuleMap,
              projectUrl: giteeUrl.trim(),
              accessToken: tokenToSend,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) {
            throw new Error(data.error || (data.errors?.length ? data.errors[0] : "直传 Gitee 失败。"));
          }
          if (data.config) setGiteeCfg(data.config);
          setReplacingToken(false);
          setEditingGitee(false);
          const modSummary = Array.isArray(data.targetModules) && data.targetModules.length
            ? ("至 Gitee 模块【" + data.targetModules.join("、") + "】")
            : ("至 Gitee 项目 #" + data.programId);
          setGiteeFeedback({
            type: "success",
            text: "🎉 已成功直传 " + data.createdCount + " / " + data.totalCount + " 条测试用例" + modSummary + "！",
            targetUrl: data.targetUrl,
          });
        } catch (err) {
          setGiteeFeedback({ type: "error", text: err.message || "直传 Gitee 失败，请检查令牌权限或直接下载 CSV 导入。" });
        } finally {
          setGiteeBusy(false);
        }
      }

      async function triggerDownload(pathIds, fileStem, targetFormat = format) {
        if (!job?.id || !pathIds.length) return;
        const targetExt = targetFormat === "csv" ? ".csv" : ".xlsx";
        setExporting(true);
        setExportError("");
        try {
          const query = new URLSearchParams({
            job: job.id,
            artifact: targetFormat === "csv" ? "csv" : "xlsx",
            pathIds: pathIds.join(","),
            filename: fileStem,
          });
          const res = await fetch(ROUTE + "?" + query.toString(), { credentials: "same-origin" });
          if (!res.ok) throw new Error(await res.json().then(d => d.error).catch(() => "导出失败。"));
          const attachment = res.headers.get("Content-Disposition") || "";
          const encodedName = attachment.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
          const url = URL.createObjectURL(await res.blob());
          const a = document.createElement("a");
          a.href = url;
          a.download = encodedName ? decodeURIComponent(encodedName) : (fileStem + targetExt);
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (err) {
          setExportError(err.message || "导出失败，请重试。");
        } finally {
          setExporting(false);
        }
      }

      async function triggerBatchSeparateDownload(targetFormat = format) {
        if (!job?.id || !selectedModules.length) return;
        setExporting(true);
        setExportError("");
        try {
          for (const mod of selectedModules) {
            const pIds = [...mod.pathIdSet];
            if (!pIds.length) continue;
            const stem = effectiveModName(mod);
            const targetExt = targetFormat === "csv" ? ".csv" : ".xlsx";
            const query = new URLSearchParams({
              job: job.id,
              artifact: targetFormat === "csv" ? "csv" : "xlsx",
              pathIds: pIds.join(","),
              filename: stem,
            });
            const res = await fetch(ROUTE + "?" + query.toString(), { credentials: "same-origin" });
            if (!res.ok) throw new Error(await res.json().then(d => d.error).catch(() => ("导出「" + stem + "」失败。")));
            const attachment = res.headers.get("Content-Disposition") || "";
            const encodedName = attachment.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
            const url = URL.createObjectURL(await res.blob());
            const a = document.createElement("a");
            a.href = url;
            a.download = encodedName ? decodeURIComponent(encodedName) : (stem + targetExt);
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1500);
            await new Promise(r => setTimeout(r, 250));
          }
        } catch (err) {
          setExportError(err.message || "分板块批量导出失败，请重试。");
        } finally {
          setExporting(false);
        }
      }

      return h("div", { className: "qa-scope-overlay", role: "dialog", "aria-modal": "true", "aria-label": "按大板块导出或直传 Gitee",
        onClick: e => { if (e.target === e.currentTarget) onClose(); } },
        h("div", { className: "qa-scope-modal", style: { width: "min(900px,96vw)", height: "min(680px,90vh)" } },
          h("div", { className: "qa-scope-modal-head" },
            h("div", null,
              h("strong", { style: { fontSize: "16px" } }, " 按功能大板块直传 Gitee / 导出 CSV & Excel"),
              h("p", { className: "qa-muted", style: { fontSize: "12px", marginTop: "2px" } },
                "既可一键直接上传到您的 Gitee 项目用例库（配置一次永久保存，随时可更新），也可下载 CSV / Excel 到本地")),
            h("button", { type: "button", onClick: onClose }, "关闭 ✕")),

          // 顶部 Gitee 永久配置与状态栏
          h("div", { style: { padding: "10px 18px", borderBottom: "1px solid #CBD5E1", background: giteeCfg?.configured ? "#f0fdf4" : "#eff6ff", display: "grid", gap: "8px" } },
            h("div", { className: "qa-row", style: { justifyContent: "space-between" } },
              h("div", { className: "qa-row", style: { gap: "8px" } },
                h("span", { className: "qa-status-badge", "data-state": giteeCfg?.configured ? "complete" : "running" },
                  giteeCfg?.configured ? "✓ Gitee 已永久绑定" : "️ Gitee 直传配置"),
                giteeCfg?.configured
                  ? h("span", { style: { fontSize: "12.5px", fontWeight: 600, color: "#14532d" } },
                    "目标项目：#" + giteeCfg.programId + "（" + giteeCfg.enterprisePath + "） · 令牌：" + giteeCfg.maskedToken)
                  : h("span", { style: { fontSize: "12.5px", color: "#1e3a8a" } },
                    "填写一次 Gitee 项目网址与令牌即永久保存，后续可一键直传用例到您的 Gitee 项目下")),
              h("div", { className: "qa-row", style: { gap: "6px" } },
                giteeCfg?.cleanWebUrl && h("a", {
                  href: giteeCfg.cleanWebUrl, target: "_blank", rel: "noreferrer",
                  style: { fontSize: "12px", fontWeight: 650, color: "#2563eb", textDecoration: "none", padding: "4px 8px" },
                }, "↗ 打开 Gitee 用例页"),
                giteeCfg?.configured && !editingGitee && h("button", {
                  type: "button", disabled: giteeBusy, style: { minHeight: "28px", fontSize: "12px" },
                  onClick: () => void saveOrTestGitee(true),
                }, giteeBusy ? "检测中…" : "🔌 测试连接"),
                h("button", {
                  type: "button", style: { minHeight: "28px", fontSize: "12px" },
                  onClick: () => setEditingGitee(v => !v),
                }, editingGitee ? "收起配置 ▴" : (giteeCfg?.configured ? "️ 更新 / 修改配置 ▾" : "️ 立即配置 Gitee ▾")))),

            (editingGitee || !giteeCfg?.configured) && h("div", {
              style: { display: "grid", gap: "8px", padding: "10px 12px", background: "#ffffff", borderRadius: "10px", border: "1px solid #bfdbfe" },
            },
              h("div", { className: "qa-row", style: { gap: "8px", flexWrap: "wrap" } },
                h("label", { style: { fontSize: "12px", fontWeight: 650, minWidth: "115px" } }, "Gitee 用例页网址："),
                h("input", {
                  type: "url", value: giteeUrl, disabled: giteeBusy,
                  placeholder: "例如：https://gitee.com/your-org/your-project",
                  style: { flex: "1 1 380px", minHeight: "32px", fontSize: "12.5px" },
                  onChange: e => setGiteeUrl(e.target.value),
                })),
              h("div", { className: "qa-row", style: { gap: "8px", flexWrap: "wrap" } },
                h("label", { style: { fontSize: "12px", fontWeight: 650, minWidth: "115px" } }, "企业版专属令牌："),
                (giteeCfg?.hasToken && !replacingToken)
                  ? h("div", { className: "qa-row", style: { flex: "1 1 300px", gap: "8px" } },
                    h("span", {
                      style: { padding: "5px 12px", borderRadius: "8px", background: "#ecfdf5", border: "1px solid #86efac", color: "#15803d", fontSize: "12.5px", fontWeight: 700 },
                    }, " 已永久保存有效令牌：" + giteeCfg.maskedToken + "（直接点测试即可，防浏览器误填）"),
                    h("button", {
                      type: "button", style: { minHeight: "30px", fontSize: "12px" },
                      onClick: () => { setReplacingToken(true); setGiteeToken(""); },
                    }, " 更换新令牌"))
                  : h("div", { className: "qa-row", style: { flex: "1 1 300px", gap: "6px" } },
                    h("input", {
                      type: "text", name: "gitee_ent_mcp_token_custom", autoComplete: "off", spellCheck: false,
                      value: giteeToken, disabled: giteeBusy,
                      placeholder: "粘贴 Gitee 企业版 MCP 专属令牌 (如 7442a3fc...)",
                      style: { flex: "1 1 240px", minHeight: "32px", fontSize: "12.5px", fontFamily: "ui-monospace,Consolas,monospace" },
                      onChange: e => setGiteeToken(e.target.value),
                    }),
                    giteeCfg?.hasToken && h("button", {
                      type: "button", style: { minHeight: "30px", fontSize: "12px" },
                      onClick: () => { setReplacingToken(false); setGiteeToken(""); },
                    }, "使用已存令牌")),
                h("button", {
                  type: "button", disabled: giteeBusy, style: { minHeight: "32px", fontSize: "12px" },
                  onClick: () => void saveOrTestGitee(false),
                }, " 保存配置 (永久保存)"),
                h("button", {
                  type: "button", className: "qa-primary", disabled: giteeBusy, style: { minHeight: "32px", fontSize: "12px" },
                  onClick: () => void saveOrTestGitee(true),
                }, giteeBusy ? "正在连接 Gitee…" : "🔌 测试连接并保存")),
              h("div", { className: "qa-row", style: { justifyContent: "space-between", fontSize: "12px", color: "#475569" } },
                h("span", null, "️ 注意：Gitee 企业版/高校版不能用普通 V5 私人令牌，必须使用【企业版 MCP 专属令牌】："),
                h("a", {
                  href: "https://gitee.com/profile/mcp_gitee_ent_access_tokens",
                  target: "_blank",
                  rel: "noreferrer",
                  style: { fontWeight: 700, color: "#2563eb", textDecoration: "underline" },
                }, " 点此一键打开 Gitee 企业版专属令牌生成页 (mcp_gitee_ent_access_tokens) ↗"))),

            giteeFeedback && h("div", {
              style: {
                padding: "7px 11px", borderRadius: "8px", fontSize: "12.5px", fontWeight: 600,
                background: giteeFeedback.type === "error" ? "#fef2f2" : giteeFeedback.type === "success" ? "#dcfce7" : "#e0f2fe",
                color: giteeFeedback.type === "error" ? "#b91c1c" : giteeFeedback.type === "success" ? "#15803d" : "#0369a1",
                border: "1px solid " + (giteeFeedback.type === "error" ? "#fecaca" : giteeFeedback.type === "success" ? "#86efac" : "#bae6fd"),
                display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px",
              },
            },
              h("span", null, giteeFeedback.text),
              giteeFeedback.targetUrl && h("a", {
                href: giteeFeedback.targetUrl, target: "_blank", rel: "noreferrer",
                style: { color: "#15803d", textDecoration: "underline", whiteSpace: "nowrap" },
              }, "立即去 Gitee 查看已上传用例 ↗"))),

          h("div", { style: { padding: "10px 18px", borderBottom: "1px solid #e2e8f0", background: "#f8fafc", display: "grid", gap: "8px" } },
            h("div", { className: "qa-row", style: { justifyContent: "space-between" } },
              h("span", { style: { fontSize: "13px", fontWeight: 650 } },
                "已勾选 " + selectedModules.length + " / " + moduleGroups.length + " 个功能大板块（共 " + selectedCaseCount + " 条用例）"),
              h("div", { className: "qa-row" },
                h("div", { className: "qa-subtabs", role: "tablist", "aria-label": "导出格式切换" },
                  h("button", { type: "button", "aria-pressed": format === "csv", onClick: () => setFormat("csv") }, " CSV (Gitee 直接导入)"),
                  h("button", { type: "button", "aria-pressed": format === "xlsx", onClick: () => setFormat("xlsx") }, " Excel (.xlsx)")),
                h("button", { type: "button", style: { minHeight: "28px", fontSize: "12px" },
                  onClick: () => setSelectedKeys(new Set(moduleGroups.map(m => m.moduleKey))) }, "全选全部板块"),
                h("button", { type: "button", style: { minHeight: "28px", fontSize: "12px" },
                  onClick: () => setSelectedKeys(new Set()) }, "清空勾选"))),
            h("div", { className: "qa-row" },
              h("label", { style: { fontSize: "12.5px", fontWeight: 600, whiteSpace: "nowrap" } }, "合并导出名 / Gitee 统一模块名："),
              h("input", { type: "text", value: customName, placeholder: "留空则按各板块名称自动命名：" + autoName,
                style: { flex: "1 1 260px", minHeight: "34px", fontSize: "12.5px" },
                onChange: e => setCustomName(e.target.value) }),
              h("span", { className: "qa-muted", style: { fontSize: "12px", whiteSpace: "nowrap", fontWeight: 700 } }, ext),
              customName && h("button", { type: "button", style: { minHeight: "30px", fontSize: "12px" },
                onClick: () => setCustomName("") }, "恢复默认名"))),

          h("div", { style: { flex: 1, minHeight: 0, overflowY: "auto", padding: "12px 18px", display: "grid", gap: "10px", alignContent: "start" } },
            moduleGroups.map(mod => {
              const checked = selectedKeys.has(mod.moduleKey);
              const subList = [...mod.featureSet];
              const rowName = effectiveModName(mod);
              const isCustomized = rowName !== mod.name;
              return h("div", { key: mod.moduleKey, className: "qa-compact-row", "data-checked": checked, style: { padding: "12px 14px", display: "grid", gap: "8px" } },
                h("div", { className: "qa-compact-line" },
                  h("input", { type: "checkbox", checked,
                    style: { width: "16px", height: "16px", minHeight: 0, accentColor: "#2563eb" },
                    onChange: () => toggleModuleKey(mod.moduleKey) }),
                  h("div", { style: { minWidth: 0, display: "grid", gap: "3px" } },
                    h("div", { className: "qa-row", style: { gap: "8px" } },
                      h("strong", { style: { fontSize: "14px", color: "#0f172a" } }, mod.name),
                      mod.pageRoute && h("span", { className: "qa-status-badge", "data-state": "running" }, mod.pageRoute),
                      h("span", { className: "qa-status-badge", "data-state": "complete" }, mod.caseCount + " 条用例")),
                    h("span", { className: "qa-muted", style: { fontSize: "12px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                      "涵盖 " + subList.length + " 项子功能（" + subList.slice(0, 4).join("、") + (subList.length > 4 ? " 等" : "") + "）")),
                  h("div", { className: "qa-row", style: { gap: "6px" } },
                    h("button", {
                      type: "button", disabled: exporting || giteeBusy,
                      style: { minHeight: "32px", fontSize: "12px", whiteSpace: "nowrap", background: "linear-gradient(135deg,#059669,#047857)", color: "#fff", borderColor: "#047857" },
                      onClick: () => void triggerGiteePush([...mod.pathIdSet], rowName),
                    }, " 直传 Gitee【" + rowName + "】"),
                    h("button", { type: "button", className: "qa-primary", disabled: exporting || giteeBusy,
                      style: { minHeight: "32px", fontSize: "12px", whiteSpace: "nowrap" },
                      onClick: () => void triggerDownload([...mod.pathIdSet], rowName, "csv") },
                      " 下载 CSV"),
                    h("button", { type: "button", disabled: exporting || giteeBusy,
                      style: { minHeight: "32px", fontSize: "12px", whiteSpace: "nowrap" },
                      onClick: () => void triggerDownload([...mod.pathIdSet], rowName, "xlsx") },
                      " 下载 Excel"))),
                h("div", { className: "qa-row", style: { paddingLeft: "24px", gap: "8px" } },
                  h("label", { style: { fontSize: "12px", color: "#475569", whiteSpace: "nowrap" } }, "Gitee 目录 / 导出名："),
                  h("input", {
                    type: "text",
                    value: moduleNames[mod.moduleKey] ?? mod.name,
                    placeholder: "默认：" + mod.name,
                    style: { flex: "1 1 220px", minHeight: "28px", padding: "2px 9px", fontSize: "12px" },
                    onChange: e => setModuleNames(curr => ({ ...curr, [mod.moduleKey]: e.target.value })),
                  }),
                  isCustomized && h("button", {
                    type: "button",
                    style: { minHeight: "26px", padding: "2px 8px", fontSize: "11.5px", whiteSpace: "nowrap" },
                    onClick: () => setModuleNames(curr => ({ ...curr, [mod.moduleKey]: mod.name })),
                  }, "恢复默认")));
            })),

          exportError && h("div", { style: { padding: "0 18px 8px" } }, h(ErrorMessage, null, exportError)),

          h("div", { className: "qa-scope-modal-foot" },
            h("span", { className: "qa-muted", style: { fontSize: "12px" } },
              "文件名：", h("strong", { style: { color: "#0f172a" } }, effectiveName + ext)),
            h("div", { className: "qa-row" },
              h("button", { type: "button", onClick: onClose }, "取消"),
              selectedModules.length > 1 && h("button", {
                type: "button",
                disabled: exporting || giteeBusy,
                title: "按当前格式（" + format.toUpperCase() + "）把已勾选的 " + selectedModules.length + " 个板块分别独立下载为 " + selectedModules.length + " 个文件",
                onClick: () => void triggerBatchSeparateDownload(format),
              }, " 分板块逐个下载 (" + selectedModules.length + "个" + ext + ")"),
              h("button", { type: "button", disabled: exporting || giteeBusy || !selectedModules.length,
                onClick: () => void triggerDownload(selectedPathIds, effectiveName, "xlsx") },
                " 合并下载 Excel (.xlsx)"),
              h("button", { type: "button", className: "qa-primary", disabled: exporting || giteeBusy || !selectedModules.length,
                onClick: () => void triggerDownload(selectedPathIds, effectiveName, "csv") },
                " 合并下载 CSV (Gitee 导入)"),
              h("button", {
                type: "button", disabled: exporting || giteeBusy || !selectedModules.length,
                style: { background: "linear-gradient(135deg,#059669,#047857)", color: "#fff", borderColor: "#047857", fontWeight: 700 },
                onClick: () => {
                  const perModMap = Object.fromEntries(selectedModules.map(m => [m.name, effectiveModName(m)]));
                  const globalOverride = customName.trim() ? effectiveName : (selectedModules.length === 1 ? effectiveModName(selectedModules[0]) : "");
                  void triggerGiteePush(selectedPathIds, globalOverride, perModMap);
                },
              }, giteeBusy ? "正在直传 Gitee…" : (" 一键直传已选 (" + selectedCaseCount + " 条) 至 Gitee"))))));
    }

    function TestCaseResults({ plan, preview, job, initialMode }) {
      const [viewMode, setViewMode] = useState(initialMode || (preview ? "excel" : "cases"));
      const [keyword, setKeyword] = useState("");
      const [copied, setCopied] = useState(false);
      const [exportModalFormat, setExportModalFormat] = useState(null);
      const metrics = plan.metrics;
      const reviews = new Map((plan.reviews ?? []).map(item => [item.caseId, item]));
      const covPct = Math.round(1000 * metrics.coveredRequirements / Math.max(1, metrics.totalRequirements)) / 10;

      function copyExcelTsv() {
        const sheets = buildLocalExcelSheets(job, plan);
        const cur = sheets[0];
        if (!cur) return;
        const q = keyword.trim().toLowerCase();
        const rows = q ? cur.rows.filter(r => r.some(c => String(c ?? "").toLowerCase().includes(q))) : cur.rows;
        const tsv = [cur.headers.join("\t"), ...rows.map(r => r.map(c => String(c ?? "").replace(/\r?\n/g, " ")).join("\t"))].join("\n");
        navigator.clipboard?.writeText(tsv).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        }).catch(() => {});
      }

      if (!preview) {
        return h("div", { className: "qa-list" },
          plan.cases.map(item => {
            const review = reviews.get(item.id);
            return h("details", { key: item.id },
              h("summary", null, item.id + " " + item.title + " · ",
                review && h("span", { className: "qa-outcome", "data-state": review.decision }, decisions[review.decision])),
              h(CaseDetail, { item, review }));
          }));
      }

      return h("div", { className: "qa-stage-pane" },
        exportModalFormat && job && h(ExcelExportModal, {
          job, plan, defaultFormat: exportModalFormat, onClose: () => setExportModalFormat(null),
        }),
        // 方案 E（第⑤页）专属顶栏：3 视图切换 + 覆盖率徽标 + 搜索 + 复制 + 自定义导出（全部按钮严禁挤压变形）
        h("div", { className: "qa-kpi-bar", style: { display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px 14px" } },
          h("div", { className: "qa-row", style: { flexWrap: "wrap", gap: "8px" } },
            h("div", { className: "qa-subtabs", role: "tablist", "aria-label": "结果与导出预览切换" },
              h("button", { type: "button", "data-result-view": "excel", "aria-pressed": viewMode === "excel",
                onClick: () => setViewMode("excel") }, " 导出表格预览"),
              h("button", { type: "button", "data-result-view": "cases", "aria-pressed": viewMode === "cases",
                onClick: () => setViewMode("cases") }, "🗂️ 用例详情与评审 (" + plan.cases.length + ")"),
              h("button", { type: "button", "data-result-view": "timeline", "aria-pressed": viewMode === "timeline",
                onClick: () => setViewMode("timeline") }, " 轨迹与诊断 (.md / .json)")),
            h("span", { className: "qa-status-badge", "data-state": "complete" },
              "验收覆盖 " + metrics.coveredRequirements + "/" + metrics.totalRequirements + " (" + covPct + "%) · 已存 " + plan.cases.length + " 条用例"),
            plan.partial && h("span", { className: "qa-status-badge", "data-state": "partial" }, "部分批次已保存")),
          h("div", { className: "qa-row", style: { flexWrap: "wrap", gap: "8px" } },
            viewMode === "excel" && h("input", { type: "search", value: keyword, placeholder: " 搜索单元格内容…",
              style: { minHeight: "34px", width: "170px", flex: "0 1 170px" }, onChange: e => setKeyword(e.target.value) }),
            viewMode === "excel" && h("button", { type: "button", onClick: copyExcelTsv },
              copied ? "已复制表格 ✓" : " 复制表格"),
            job && h(ArtifactDownload, { key: job.id + "-res-md", job, artifact: "timeline-md", label: "下载轨迹 (.md)",
              pendingLabel: "正在导出…", fallbackName: "测试用例轨迹时间线.md" }),
            job && h("button", { type: "button", "data-open-excel-export": "xlsx",
              onClick: () => setExportModalFormat("xlsx") }, " 导出 Excel (.xlsx)"),
            job && h("button", { type: "button", className: "qa-primary", "data-open-csv-export": "csv",
              onClick: () => setExportModalFormat("csv") }, " 导出 CSV (Gitee 导入)"),
            job && h("button", {
              type: "button", "data-open-gitee-push": "gitee",
              style: { background: "linear-gradient(135deg,#059669,#047857)", color: "#fff", borderColor: "#047857", fontWeight: 700, whiteSpace: "nowrap", flex: "none" },
              onClick: () => setExportModalFormat("gitee"),
            }, " 一键直传 Gitee"))),

        // 主画布：一屏定高内嵌容器
        viewMode === "excel" && h(ExcelPreviewPanel, { job, plan, keyword }),
        viewMode === "timeline" && h(InlineTrajectoryReader, { job }),
        viewMode === "cases" && h("div", { className: "qa-embed-box", style: { padding: "14px 18px", overflowY: "auto", gap: "12px" } },
          h(CaseTable, { cases: plan.cases, reviews, validationOnly: plan.validationOnly }),
          h("details", null, h("summary", null, "查看验收要求覆盖明细 (" + metrics.coveredRequirements + "/" + metrics.totalRequirements + ")"),
            h("ul", null, plan.requirements.map(item => h("li", { key: item.id },
              item.id + " · " + item.expected + " · " + (metrics.uncoveredRequirements.includes(item.id) ? "未覆盖" : "已覆盖")))))));
    }

    function ProjectCases({ task, scanFirst, showStatus = true, allowGenerate = true, showResults = true }) {
      const { job, submit, pending } = task;
      const plan = job.casePlan;
      const pageMode = job.testTarget === "ui";
      const maxRequirements = pageMode ? 2000 : 32;
      const approved = new Set(job.review.findings.filter(item => item.decision === "approved").map(item => item.pathId));
      const paths = job.analysis.paths.filter(item => approved.has(item.id) && (!pageMode || item.page && item.area));
      const [criteria, setCriteria] = useState({});
      const confirmedByPath = new Map();
      for (const item of plan?.requirements ?? []) {
        if (!confirmedByPath.has(item.pathId)) confirmedByPath.set(item.pathId, []);
        confirmedByPath.get(item.pathId).push(item);
      }
      const pathCriteria = path => criteria[path.id] ?? [...new Set(
        (confirmedByPath.get(path.id) ?? path.suggestedExpectations ?? [])
          .map(item => String(typeof item === "string" ? item : (item?.expected ?? "")).trim())
          .filter(Boolean))].join("\n");
      const [included, setIncluded] = useState(() => {
        const confirmed = new Set(plan?.requirements.map(item => item.pathId));
        let remaining = maxRequirements;
        return Object.fromEntries(paths.map(path => {
          if (plan) return [path.id, confirmed.has(path.id)];
          const expected = pathCriteria(path);
          const count = expected ? expected.split("\n").filter(Boolean).length : 0;
          if (!count || count > remaining) return [path.id, false];
          remaining -= count;
          return [path.id, true];
        }));
      });
      const pathIdsSignature = paths.map(p => p.id).join(",");
      useEffect(() => {
        setIncluded(curr => {
          const validIds = new Set(paths.map(p => p.id));
          let changed = false;
          const next = {};
          for (const [k, v] of Object.entries(curr)) {
            if (validIds.has(k)) next[k] = v;
            else changed = true;
          }
          for (const path of paths) {
            if (!Object.hasOwn(next, path.id)) {
              next[path.id] = Boolean(pathCriteria(path).trim());
              changed = true;
            }
          }
          return changed ? next : curr;
        });
      }, [pathIdsSignature]);
      const [clarifications, setClarifications] = useState(plan?.clarifications ?? "");
      const engineTouchedRef = useRef(false);
      const [writeEngine, setWriteEngine] = useState(() =>
        paths.some(p => included[p.id] && (p.sourceEngine === "deepseek-harness-agent" || job.pageRuns?.[p.page?.id]?.engine === "deepseek-harness-agent"))
          ? "harness"
          : "normal");
      const [problem, setProblem] = useState("");
      const [pageFilter, setPageFilter] = useState("");
      const [pageSearch, setPageSearch] = useState("");
      const [featureSearch, setFeatureSearch] = useState("");
      const [onlySelected, setOnlySelected] = useState(false);
      const [expandedIds, setExpandedIds] = useState({});
      const busy = pending || job.running;
      const selectedPaths = paths.filter(path => included[path.id]);
      const selectedCount = selectedPaths.length;
      const hasSelectedHarness = selectedPaths.some(p =>
        p.sourceEngine === "deepseek-harness-agent" || job.pageRuns?.[p.page?.id]?.engine === "deepseek-harness-agent");
      useEffect(() => {
        if (!engineTouchedRef.current) {
          setWriteEngine(hasSelectedHarness ? "harness" : "normal");
        }
      }, [hasSelectedHarness]);
      const availablePages = [...new Map(paths.filter(path => path.page).map(path => [path.page.id, path.page])).values()];
      const activePageId = pageFilter && availablePages.some(p => p.id === pageFilter) ? pageFilter : "";
      const fq = featureSearch.trim().toLowerCase();
      const visiblePaths = paths
        .filter(path => !activePageId || path.page?.id === activePageId)
        .filter(path => !onlySelected || included[path.id])
        .filter(path => !fq || [path.name, path.area, pathCriteria(path)].some(v => v?.toLowerCase().includes(fq)));

      function selectAllPaths() {
        let remaining = maxRequirements;
        const next = {};
        for (const path of paths) {
          const cnt = pathCriteria(path).split("\n").filter(l => l.trim()).length;
          if (cnt > 0 && cnt <= remaining) {
            next[path.id] = true;
            remaining -= cnt;
          } else {
            next[path.id] = false;
          }
        }
        setIncluded(next);
        setProblem("");
      }

      function clearAllPaths() {
        setIncluded(Object.fromEntries(paths.map(path => [path.id, false])));
        setProblem("");
      }

      function togglePageAll(pageId, targetState) {
        const pagePaths = paths.filter(p => !pageId || p.page?.id === pageId);
        const allChecked = pagePaths.length > 0 && pagePaths.every(p => included[p.id]);
        const nextVal = targetState !== undefined ? targetState : !allChecked;
        setIncluded(curr => {
          const copy = { ...curr };
          for (const p of pagePaths) copy[p.id] = nextVal && Boolean(pathCriteria(p).trim());
          return copy;
        });
      }

      function invertPage(pageId) {
        const pagePaths = paths.filter(p => !pageId || p.page?.id === pageId);
        setIncluded(curr => {
          const copy = { ...curr };
          for (const p of pagePaths) copy[p.id] = !curr[p.id] && Boolean(pathCriteria(p).trim());
          return copy;
        });
      }

      function generate(event) {
        if (event?.preventDefault) event.preventDefault();
        const selected = paths.filter(path => !scanFirst || included[path.id]);
        if (scanFirst && !selected.length) {
          setProblem("请至少勾选一项要测的功能。");
          return;
        }
        if (scanFirst && selected.some(path => !pathCriteria(path).trim())) {
          setProblem("选中的功能里有缺少验收点的项目。请补充验收点，或取消勾选该功能。");
          return;
        }
        const confirmed = selected.flatMap(path => pathCriteria(path).split("\n").map(line => line.trim())
          .filter(Boolean).map(expected => ({ pathId: path.id, expected })));
        if (confirmed.length > maxRequirements && scanFirst) {
          setProblem("这次最多生成 " + maxRequirements + " 项验收点。请减少勾选项。");
          return;
        }
        if (confirmed.length < 1 || confirmed.length > maxRequirements || confirmed.some(item => item.expected.length > 240)) {
          setProblem("每条验收要求写一行，最多 240 个字符。请检查选中的验收点。");
          return;
        }
        setProblem("");
        void submit({ action: "generateProjectCases", id: job.id, criteria: confirmed, clarifications, force: Boolean(plan), engine: writeEngine });
      }

      const selectedRequirements = paths.filter(path => included[path.id]).reduce((count, path) =>
        count + pathCriteria(path).split("\n").filter(line => line.trim()).length, 0);
      const selectedPagesCount = new Set(paths.filter(p => included[p.id] && p.page?.id).map(p => p.page.id)).size;

      const filteredPages = availablePages.filter(p => {
        const q = pageSearch.trim().toLowerCase();
        return !q || [p.title, p.route].some(v => v?.toLowerCase().includes(q));
      });

      if (!scanFirst) {
        return h("section", { className: "qa-list", "aria-label": "测试用例与评审" },
          showStatus && job.caseStatus && h("div", { role: "status", className: "qa-info" },
            h("strong", null, workflowStages[job.caseStatus.stage]), h("p", null, job.caseStatus.detail)),
          allowGenerate && paths.length > 0 && h("form", { className: "qa-case-form", onSubmit: generate },
            paths.map(path => h("div", { key: path.id },
              h("label", null, path.name + " · 验收要求",
                h("textarea", { rows: 2, disabled: busy, value: pathCriteria(path),
                  onChange: event => setCriteria(current => ({ ...current, [path.id]: event.target.value })) })))),
            h(ErrorMessage, null, problem),
            h("button", { type: "submit", className: "qa-primary", disabled: busy }, "生成并评审测试用例")),
          plan && h(TestCaseResults, { plan, job }));
      }

      // 方案 D（第④页形态 1）：内嵌定高「左页面树 + 右高密度单行折叠功能表」
      return h("form", { className: "qa-embed-box", onSubmit: generate, "aria-label": "高密度功能勾选与验收点工作台" },
        h("div", { className: "qa-embed-head" },
          h("div", { className: "qa-row" },
            h("strong", { style: { fontSize: "14.5px" } }, "勾选测试功能与微调验收点"),
            h("span", { className: "qa-status-badge", "data-state": selectedCount > 0 ? "complete" : "queued",
              role: "status", "data-case-author-count": "" },
              "已选 " + selectedPagesCount + "/" + (availablePages.length || 1) + " 页 · "
              + selectedCount + " / " + paths.length + " 项功能 · " + selectedRequirements + " 条验收点")),
          h("div", { className: "qa-row" },
            h("input", { type: "search", value: featureSearch, placeholder: " 搜索功能名、区域或验收点…",
              style: { minHeight: "32px", width: "210px" }, onChange: e => setFeatureSearch(e.target.value) }),
            h("button", { type: "button", "data-case-select-all": "", disabled: busy, onClick: selectAllPaths },
              "一键全选全部 (" + paths.length + ")"),
            h("button", { type: "button", disabled: busy, onClick: () => invertPage(activePageId) },
              activePageId ? "反选本页" : "反选全部"),
            h("button", { type: "button", "data-case-clear-all": "", disabled: busy || !selectedCount, onClick: clearAllPaths },
              "清空"),
            h("button", { type: "button", "aria-pressed": onlySelected, onClick: () => setOnlySelected(v => !v) },
              onlySelected ? "显示全部" : "仅看已选"))),

        h("div", { className: "qa-embed-body", style: { gridTemplateColumns: availablePages.length > 0 ? "240px minmax(0,1fr)" : "minmax(0,1fr)" } },
          // 左栏：已分析页面树（定高内嵌滚动）
          availablePages.length > 0 && h("aside", { className: "qa-group-rail", "aria-label": "已分析页面目录" },
            h("input", { type: "search", value: pageSearch, placeholder: "筛选页面…",
              style: { minHeight: "30px", fontSize: "12px" }, onChange: e => setPageSearch(e.target.value) }),
            h("button", { type: "button", className: "qa-group-btn", "aria-pressed": activePageId === "",
              onClick: () => setPageFilter("") },
              h("span", null, "全部已分析页面"),
              h("span", { className: "qa-status-badge", "data-state": selectedCount > 0 ? "complete" : "queued" },
                selectedCount + "/" + paths.length)),
            filteredPages.map(p => {
              const pPaths = paths.filter(item => item.page?.id === p.id);
              const pSelected = pPaths.filter(item => included[item.id]).length;
              const allChecked = pPaths.length > 0 && pSelected === pPaths.length;
              const active = activePageId === p.id;
              return h("div", { key: p.id, className: "qa-scope-page-item", "data-active": active ? "true" : "false",
                onClick: () => setPageFilter(p.id) },
                h("input", { type: "checkbox", checked: allChecked, disabled: busy,
                  "aria-label": "全选页面 " + p.title,
                  onClick: e => e.stopPropagation(),
                  onChange: e => togglePageAll(p.id, e.target.checked) }),
                h("div", { style: { minWidth: 0 } },
                  h("div", { className: "qa-row", style: { gap: "4px", minWidth: 0 } },
                    h("strong", { style: { display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, p.title),
                    job.pageRuns?.[p.id]?.engine === "deepseek-harness-agent" && h("span", {
                      title: "由 DeepSeek Harness 深度分析",
                      style: { fontSize: "10px", fontWeight: 700, padding: "1px 6px", borderRadius: "999px", background: "#f3e8ff", color: "#1D4ED8", border: "1px solid #d8b4fe", whiteSpace: "nowrap", flex: "none" },
                    }, " DeepSeek")),
                  h("span", { className: "qa-muted", style: { fontSize: "11px" } }, p.route)),
                h("span", { className: "qa-status-badge", "data-state": pSelected > 0 ? "complete" : "queued" },
                  pSelected + "/" + pPaths.length));
            })),

          // 右栏：高密度单行折叠功能列表（平时单行收起，点编辑才展开输入框）
          h("div", { style: { padding: "12px 16px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "7px" } },
            !paths.length
              ? h("p", { className: "qa-muted" }, "当前没有带源码依据和验收点的功能可生成用例。")
              : visiblePaths.length === 0
                ? h("p", { className: "qa-muted" }, "当前筛选条件下没有匹配的功能。")
                : visiblePaths.map(path => {
                  const isChecked = Boolean(included[path.id]);
                  const isExpanded = Boolean(expandedIds[path.id]);
                  const lines = pathCriteria(path).split("\n").map(l => l.trim()).filter(Boolean);
                  return h("div", { key: path.id, className: "qa-compact-row",
                    "data-checked": isChecked ? "true" : "false", "data-expanded": isExpanded ? "true" : "false" },
                    h("div", { className: "qa-compact-line" },
                      h("label", { className: "qa-path-toggle", style: { cursor: "pointer", fontWeight: 650 } },
                        h("input", { type: "checkbox", "data-case-feature-select": path.id, checked: isChecked, disabled: busy,
                          onChange: event => setIncluded(current => ({ ...current, [path.id]: event.target.checked })) }),
                        path.sourceEngine === "deepseek-harness-agent" && h("span", {
                          style: { fontSize: "10.5px", fontWeight: 700, padding: "1px 6px", borderRadius: "999px", background: "#f3e8ff", color: "#1D4ED8", border: "1px solid #d8b4fe", whiteSpace: "nowrap", flex: "none" },
                        }, " DeepSeek"),
                        path.area && h("span", { className: "qa-status-badge", "data-state": isChecked ? "running" : "queued" }, path.area),
                        h("span", null, path.name)),
                      h("span", { className: "qa-muted", style: { fontSize: "12px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                        lines.length ? ("验收点 (" + lines.length + " 条)：" + lines.join(" ； ")) : "暂未填写验收点"),
                      h("button", { type: "button", style: { minHeight: "26px", padding: "2px 9px", fontSize: "11.5px" },
                        onClick: () => setExpandedIds(curr => ({ ...curr, [path.id]: !curr[path.id] })) },
                        isExpanded ? "收起编辑 ▴" : ("编辑验收点 (" + lines.length + ") ▾"))),
                    isExpanded && h("div", { className: "qa-list", style: { paddingTop: "6px", borderTop: "1px dashed #CBD5E1" } },
                      h("label", { style: { fontSize: "12px", fontWeight: 600 } },
                        path.name + " · 验收要求（每行一条页面可见结果）",
                        h("textarea", { rows: 3, disabled: busy, value: pathCriteria(path),
                          style: { width: "100%", marginTop: "4px", padding: "6px 8px", borderRadius: "6px", border: "1px solid #93c5fd", font: "inherit" },
                          placeholder: "每行填写一个页面上可观察的结果",
                          onChange: event => setCriteria(current => ({ ...current, [path.id]: event.target.value })) }))));
                }))),

        // 吸底操作栏（永远固定在底部，不用往下滑）
        h("div", { className: "qa-embed-foot" },
          h("div", { className: "qa-row", style: { flex: 1 } },
            h("input", { type: "text", value: clarifications, maxLength: 1200, disabled: busy,
              placeholder: "补充测试说明（选填，例如：重点覆盖必填项留空与弹窗关闭状态）",
              style: { flex: "1 1 280px", minHeight: "34px", fontSize: "12.5px" },
              onChange: event => setClarifications(event.target.value) }),
            (problem || (!job.running && job.caseStatus?.stage === "cases_failed" && job.caseStatus?.detail)) &&
              h("span", { className: "qa-error", style: { fontSize: "12.5px", fontWeight: 600 } },
                problem || ("生成失败：" + job.caseStatus.detail))),
          h("div", { className: "qa-row", style: { gap: "10px", flexWrap: "wrap", alignItems: "center" } },
            h("div", {
              className: "qa-row",
              role: "group",
              "aria-label": "用例编写引擎选择",
              style: { gap: "4px", padding: "2px 4px", borderRadius: "8px", background: "#f8fafc", border: "1px solid #e2e8f0", flex: "none" },
            },
              h("span", { style: { fontSize: "11.5px", color: "#64748b", padding: "0 4px" } }, "方式:"),
              h("button", {
                type: "button",
                disabled: busy,
                "aria-pressed": writeEngine === "normal",
                "data-write-engine": "normal",
                title: "并发分批快速生成标准黑盒测试用例",
                style: {
                  minHeight: "26px", padding: "2px 9px", fontSize: "12px", borderRadius: "6px",
                  background: writeEngine === "normal" ? "#eff6ff" : "transparent",
                  color: writeEngine === "normal" ? "#1d4ed8" : "#64748b",
                  border: writeEngine === "normal" ? "1px solid #93c5fd" : "1px solid transparent",
                  fontWeight: writeEngine === "normal" ? 700 : 500,
                },
                onClick: () => { engineTouchedRef.current = true; setWriteEngine("normal"); },
              }, " 普通"),
              h("button", {
                type: "button",
                disabled: busy,
                "aria-pressed": writeEngine === "harness",
                "data-write-engine": "harness",
                title: "由 DeepSeek Harness 智能体结合跨前后端源码深度编写测试用例（勾选了 DeepSeek 分析页时已自动选中）",
                style: {
                  minHeight: "26px", padding: "2px 9px", fontSize: "12px", borderRadius: "6px",
                  background: writeEngine === "harness" ? "#f3e8ff" : "transparent",
                  color: writeEngine === "harness" ? "#1D4ED8" : "#64748b",
                  border: writeEngine === "harness" ? "1px solid #c4b5fd" : "1px solid transparent",
                  fontWeight: writeEngine === "harness" ? 700 : 500,
                },
                onClick: () => { engineTouchedRef.current = true; setWriteEngine("harness"); },
              }, " DeepSeek")),
            h("button", {
              type: "submit",
              className: "qa-primary",
              "data-quick-generate": "",
              disabled: busy || !selectedCount,
              style: writeEngine === "harness"
                ? { background: "linear-gradient(135deg,#2563EB,#5b21b6)", borderColor: "#5b21b6", color: "#fff" }
                : undefined,
            },
              busy
                ? "正在提交生成…"
                : writeEngine === "harness"
                  ? (" DeepSeek 生成用例 (" + selectedRequirements + " 条验收点) →")
                  : ("立即生成用例 (" + selectedRequirements + " 条验收点) →")))));
    }

    function useReviewJob(query) {
      const [session, setSession] = useState(null);
      const [job, setJob] = useState(null);
      const [pending, setPending] = useState(false);
      const [error, setError] = useState("");
      useEffect(() => {
        const controller = new AbortController();
        request(undefined, controller.signal, query).then(data => {
          if (!controller.signal.aborted) {
            setSession(data.session ?? null);
            setJob(current => current ?? data.job);
          }
        }).catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
        return () => controller.abort();
      }, [query]);
      useEffect(() => {
        if (!job?.running) return;
        const controller = new AbortController();
        let timer;
        const poll = async () => {
          try {
            const next = await request(undefined, controller.signal, "?job=" + encodeURIComponent(job.id));
            if (controller.signal.aborted) return;
            setJob(current => current?.id === job.id ? next : current);
            setError("");
            if (!next.running) return;
          } catch (failure) {
            if (controller.signal.aborted) return;
            setError(failure.message);
          }
          timer = setTimeout(poll, 850);
        };
        timer = setTimeout(poll, 850);
        return () => { controller.abort(); clearTimeout(timer); };
      }, [job?.id, job?.running]);

      async function submit(body, send = request) {
        setPending(true);
        setError("");
        try {
          const response = await send(body);
          if (response && ("deleted" in response || "cleared" in response)) {
            setJob(response.job ?? null);
          } else {
            setJob(response);
          }
          return true;
        } catch (failure) {
          setError(failure.message);
          return false;
        }
        finally { setPending(false); }
      }
      const open = id => submit(id, value => request(undefined, undefined, "?job=" + encodeURIComponent(value)));
      return { session, job, setJob, pending, error, submit, open };
    }

    function useCaseRuns(job, refreshTick = 0) {
      const [runs, setRuns] = useState([]);
      useEffect(() => {
        const controller = new AbortController();
        let timer;
        const refresh = async () => {
          try {
            const data = await request(undefined, controller.signal, "?caseAuthoringRuns=1");
            if (!controller.signal.aborted) setRuns(data.runs ?? []);
          } catch { /* Keep the last available list if the connection is interrupted. */ }
          if (!controller.signal.aborted) timer = setTimeout(refresh, 3500);
        };
        void refresh();
        return () => { controller.abort(); clearTimeout(timer); };
      }, [job?.id, job?.running, refreshTick]);
      return runs;
    }

    function useProposals(jobId, token) {
      const [proposals, setProposals] = useState([]);
      useEffect(() => {
        if (!jobId) { setProposals([]); return; }
        const controller = new AbortController();
        let timer;
        const load = async () => {
          try {
            const data = await request(undefined, controller.signal,
              "?proposals=" + encodeURIComponent(jobId));
            if (controller.signal.aborted) return;
            setProposals(data.proposals || []);
          } catch (failure) { if (!controller.signal.aborted) setProposals([]); }
          timer = setTimeout(load, 3000);
        };
        void load();
        const refresh = () => void load();
        window.addEventListener(UPDATED + ":proposals", refresh);
        return () => {
          controller.abort(); clearTimeout(timer);
          window.removeEventListener(UPDATED + ":proposals", refresh);
        };
      }, [jobId, token]);
      return proposals;
    }

    function FullPipeline({ source, target }) {
      const task = useReviewJob("?recent=" + encodeURIComponent(source.id) + "&kind=full");
      const token = task.job?.events?.length || 0;
      const proposals = useProposals(task.job?.id, token);
      const busy = task.pending || task.job?.running;
      return h("section", { className: "qa-workflow qa-list", "aria-label": "一键全流程" },
        h("header", { className: "qa-workflow-header" },
          h("h2", null, "一键全流程"),
          h(ExcelDownload, { job: task.job })),
        h("form", { className: "qa-list qa-execution-form", onSubmit: event => {
          event.preventDefault();
          const baseUrl = event.currentTarget.elements.baseUrl.value.trim();
          const focus = event.currentTarget.elements.focus.value.trim();
          void task.submit({ action: "startFull", workspaceId: source.id, output: target,
            baseUrl, focus, screenshots: "checkpoints", video: true });
        } },
          h("div", { className: "qa-context" },
            h("label", null, "测试站点地址",
              h("input", { name: "baseUrl", type: "url", required: true, pattern: "https?://.+",
                placeholder: "http://localhost:8080", disabled: busy })),
            h("label", null, "关注的功能（可选）",
              h("input", { name: "focus", maxLength: 240, placeholder: "例如：登录与数据大屏", disabled: busy }))),
          h("div", { className: "qa-row" },
            h("button", { type: "submit", className: "qa-primary", disabled: !source || busy },
              busy ? "流程进行中…" : "运行全流程"),
            h("span", { className: "qa-muted" }, "执行时保存关键步骤截图和录屏"))),
        h(ErrorMessage, null, task.error),
        task.job && h(PipelineProgress, { job: task.job }),
        task.job && h("div", { className: "qa-info", role: "status" },
          h("strong", null, task.job.stage === "complete" ? "执行流程已结束" : workflowStages[task.job.stage] || task.job.stage),
          task.job.stage !== "complete" && h("p", null, task.job.detail || "")),
        task.job && h(ResultOverview, { job: { ...task.job, proposals } }),
        task.job && h(ProposalPanel, { job: { ...task.job, proposals }, submit: task.submit }),
        task.job?.analysis && h(ProjectFindings, { job: task.job }),
        task.job?.casePlan && h("section", { className: "qa-list", "aria-label": "用例与评审" },
          h("h2", null, "用例与评审"), h(TestCaseResults, { plan: task.job.casePlan })),
        task.job?.events?.length > 0 && h("details", { className: "qa-history" },
          h("summary", null, "流程记录"),
          h("ol", null, task.job.events.map((event, index) => h("li", { key: index },
            (workflowStages[event.stage] || event.stage) + " · " + event.detail)))));
    }

    function ReviewWorkflow({ source, target, kind }) {
      const scanFirst = kind === "cases";
      const effectiveKind = scanFirst ? "project" : kind;
      const task = useReviewJob("?recent=" + encodeURIComponent(source.id) + "&kind=" + effectiveKind);
      return h(WorkflowControls, { source, target, kind: effectiveKind, scanFirst, task });
    }

    function WorkflowControls({ source, target, kind, task, sessionId, scanFirst }) {
      const isProject = kind === "project";
      const [mode, setMode] = useState("auto");
      const [application, setApplication] = useState(".");
      const [focus, setFocus] = useState("");
      const { job, pending, error, submit } = task;

      const reviews = new Map(job?.plan?.reviews?.map(review => [review.id, review]));
      const busy = pending || job?.running;
      const resumeDiscovery = scanFirst && job?.inventory && ["awaiting_scope", "failed"].includes(job.stage);
      const reviewed = Boolean(job?.analysis && job?.review);
      const authorStep = job?.casePlan ? 2 : reviewed ? 1 : 0;
      const title = scanFirst ? "写测试用例" : isProject ? "项目分析与评审" : "登录用例流程";
      const scanButton = h("button", { type: "button", className: scanFirst && !reviewed ? "qa-primary" : undefined,
        disabled: busy, onClick: () => {
          setApplication(".");
          if (resumeDiscovery) {
            void submit({ action: "analyzeProject", id: job.id, application: ".", focus: "", mode: "auto" });
            return;
          }
          void submit({ action: scanFirst ? "startCaseDiscovery" : "startProject",
            ...(sessionId ? { sessionId } : { workspaceId: source.id, output: target }) });
        } }, scanFirst ? resumeDiscovery ? "继续发现测试范围" : job?.analysis ? "重新扫描项目" : "扫描项目并发现测试范围"
          : job ? "重新扫描项目" : "扫描项目目录");
      const modePicker = h("label", null, "流程模式 ", h("select", { value: mode, disabled: busy,
            onChange: event => setMode(event.target.value) },
            h("option", { value: "auto" }, isProject ? "自动分析并评审" : "自动生成并评审"),
            h("option", { value: "generate" }, "分步运行")));
      return h("section", { className: "qa-workflow qa-list", "aria-label": title },
        scanFirst ? h("header", { className: "qa-author-header" },
          h("div", null, h("h2", null, title),
            h("p", { className: "qa-muted" }, "从源码识别可测路径，确认后生成并评审用例。")),
          job?.casePlan && h(ExcelDownload, { job, label: "下载用例 Excel" }))
        : !sessionId && h("header", { className: "qa-workflow-header" },
          h("h2", null, title), h(ExcelDownload, { job })),
        scanFirst && h("ol", { className: "qa-author-steps", "aria-label": "用例生成进度" },
          ["扫描项目", "确认范围", "预览下载"].map((step, index) => h("li", {
            key: step, "aria-current": index === authorStep ? "step" : undefined,
          }, step))),
        job && (!canExport(job) || busy || job.stage === "failed" || job.stage === "awaiting_scope")
          && h("div", { className: "qa-info", role: "status" },
            h("strong", null, scanFirst && job.running && job.stage === "awaiting_scope"
              ? "正在发现可测范围" : workflowStages[job.stage]),
            h("p", null, scanFirst && job.running && job.stage === "awaiting_scope"
              ? "目录扫描完成，Harness 正在继续分析。" : job.detail)),
        isProject ? h("div", { className: "qa-list" },
          (!scanFirst || !reviewed) && h("div", { className: scanFirst ? "qa-author-empty" : "qa-row" },
            scanFirst && !job && h("p", { className: "qa-muted" }, "Harness 会从当前只读工作区识别业务路径和验收点。"),
            scanButton,
            job?.inventory && h("span", { className: "qa-muted" }, "发现 " + job.inventory.applications.length
            + " 个应用候选，" + job.inventory.fileCount + " 个相关文件"
            + (job.inventory.limited ? " · 已达到扫描上限" : "")
            + (job.inventory.unreadable ? " · 有目录无法访问" : ""))),
          !scanFirst && job?.inventory && ["awaiting_scope", "failed"].includes(job.stage) && h("div", { className: "qa-task-scope" },
            h("label", null, "分析范围 ", h("select", { value: application, disabled: busy,
              onChange: event => setApplication(event.target.value) },
              h("option", { value: "." }, "整个工作区（跨应用）"),
              job.inventory.applications.filter(app => app.path !== ".").map(app => h("option", { key: app.path,
                value: app.path }, app.path + " · " + app.technologies.join(" / "))))),
            h("label", null, "本次关注的功能 ", h("input", { type: "text", value: focus, maxLength: 240,
              placeholder: "例如：追踪订单提交到保存的路径", disabled: busy,
              onChange: event => setFocus(event.target.value) })),
            h("div", { className: "qa-row" }, modePicker,
              h("button", { type: "button", className: "qa-primary", disabled: busy,
                onClick: () => void submit({ action: "analyzeProject", id: job.id, application, focus, mode }) },
              job.stage === "failed" ? "重试分析" : "分析选定范围")))) : h("div", { className: "qa-row" }, modePicker,
          h("button", { type: "button", className: "qa-primary", disabled: pending || job?.running,
            onClick: () => void submit({ action: "startReview", workspaceId: source.id, output: target, mode }) },
          "开始生成登录用例")),
        job?.stage === "awaiting_review" && h("div", { className: "qa-row" },
          h("button", { type: "button", disabled: busy,
            onClick: () => void submit({ action: "reviewDraft", id: job.id }) },
          isProject ? "评审项目分析" : "评审当前用例")),
        h(ErrorMessage, null, error),
        job && h("div", { className: "qa-list" },
          scanFirst && reviewed ? h("div", { className: "qa-author-grid" },
            h(ProjectCases, { key: job.id, task, scanFirst }),
            h("aside", { className: "qa-author-source", "aria-label": "扫描依据" },
              h("h2", null, "扫描依据"),
              h("details", { open: job.review.outcome !== "approved" },
                h("summary", null, "项目分析与源码"),
                h(ProjectFindings, { job })),
              scanButton))
          : isProject && h(Fragment, null,
            h(ProjectFindings, { job }),
            reviewed && h(ProjectCases, { key: job.id, task, scanFirst })),
          job.plan && h("div", null,
            h("div", { className: "qa-result-summary qa-result-title" },
              h("h2", null, "测试用例"),
              h("span", { className: "qa-outcome" }, job.plan.cases.length + " 条用例 · "
                + reviews.size + " 条已评审 · 未执行")),
            job.plan.cases.map(item => {
              const review = reviews.get(item.id);
              return h("details", { key: item.id },
                h("summary", null, item.id + " " + item.title + " · " + (decisions[review?.decision] ?? "待评审")),
                review && h("p", null, review.reason),
                h("ol", null, item.steps.map((step, index) =>
                  h("li", { key: index }, Object.values(step).join(" · ")))),
                h("ul", null, item.evidence.map((ref, index) => h("li", { key: index }, ref))));
            })),
          job.events.length > 0 && h("details", { className: "qa-history", open: job.running === true },
            h("summary", null, "流程记录"),
            h("ol", null, job.events.map((event, index) => h("li", { key: index },
              workflowStages[event.stage] + " · " + event.detail))),
            h("code", null, job.path))));
    }

    async function uploadCaseProject(file, options) {
      const response = await fetch("api/dumate-case-upload", {
        method: "POST",
        headers: { "Content-Type": "application/zip",
          "X-Dumate-Case-Options": encodeURIComponent(JSON.stringify({ name: file.name, ...options })) },
        body: file,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) throw new Error(result?.error || "上传未完成，请检查 ZIP 文件和启动服务。");
      return result;
    }

    const casePhaseNames = {
      discovering: "识别项目目录", awaiting_scope: "目录扫描完成", awaiting_pages: "待选扫描范围", selecting_sources: "选择相关源码",
      analyzing_project: "梳理业务路径", reviewing_project: "核对分析和验收点", complete: "分析评审完成",
      confirm_scope: "确认测试范围", generating_cases: "生成用例", reviewing_cases: "评审用例",
      cases_complete: "用例已保存", cases_partial: "部分用例已保存", cases_failed: "用例批次待处理",
    };
    const casePhaseName = stage => casePhaseNames[stage] || workflowStages[stage] || stage;
    const awaitsScope = job => !job.running && job.authoringMode === "review-scope" && job.stage === "complete" && !job.caseStatus;

    function elapsed(ms) {
      const seconds = Math.max(0, Math.floor(ms / 1000));
      if (!seconds) return "不到 1 秒";
      return seconds >= 60 ? Math.floor(seconds / 60) + " 分 " + (seconds % 60) + " 秒" : seconds + " 秒";
    }

    const overallSteps = {
      scan: "扫描项目",
      analysis: "整理业务路径",
      analysisReview: "核对验收点",
      scope: "确认范围",
      generation: "生成与评审用例",
      complete: "结果已保存",
    };

    function legacyProgress(job) {
      const stage = job.caseStatus?.stage ?? job.stage;
      const failed = ["failed", "cases_failed"].includes(stage) && !job.running;
      const waiting = awaitsScope(job) || stage === "cases_needs_input";
      const phase = ["cases_complete", "cases_partial"].includes(stage) ? "complete" : waiting ? "scope" : job.caseStatus ? "generation"
        : stage === "reviewing_project" ? "analysisReview"
          : ["queued", "discovering", "awaiting_scope"].includes(stage) ? "scan" : "analysis";
      return { phase, state: stage === "cases_partial" ? "partial" : failed ? "failed" : waiting ? "waiting"
        : phase === "complete" ? "complete" : "running" };
    }

    function CaseOverallProgress({ job }) {
      const pageMode = job.testTarget === "ui";
      const pageNames = { analysis: "识别页面功能", generation: "编写与校验用例" };
      const stepName = step => (pageMode ? pageNames[step] : undefined) ?? overallSteps[step];
      const { phase: rawPhase, state, total, completed, current } = job.overallProgress ?? legacyProgress(job);
      const phase = rawPhase === "caseReview" ? "generation" : rawPhase;
      const count = phase === "analysis" || phase === "analysisReview" ? "组" : phase === "generation" ? "批" : "";
      const countText = count && Number.isInteger(total) && total > 0 && Number.isInteger(completed)
        ? "已完成 " + completed + " / " + total + " " + count : "";
      const canConfirm = job.review?.findings.some(item => item.decision === "approved");
      const guidance = pageMode ? {
        confirm: "勾选要测的页面功能，直接生成用例。",
        missing: "暂时没有带验收点的页面功能。可以打开页面功能清单查看各入口的情况。",
        analysisReview: "正在核对页面操作和界面上可观察的结果。",
        analysis: "正在按页面入口和控件识别用户能操作的功能。",
      } : {
        confirm: "请核对业务路径和验收要求，再开始生成用例。",
        missing: "需要补充项目线索。可以查看分析报告，确认缺少的模块或接口。",
        analysisReview: "正在核对整理出的业务路径与验收点是否有源码依据。",
        analysis: "正在根据源码整理可测试的页面、接口和业务规则。",
      };
      const detail = state === "failed" ? job.detail || "已停止在当前阶段。请查看下方的任务轨迹。"
        : state === "waiting" ? guidance[canConfirm ? "confirm" : "missing"]
          : state === "complete" ? pageMode ? "用例已保存，可以预览和下载 Excel。" : "用例与评审结果已保存，可以预览和下载 Excel。"
            : guidance[phase] ?? (phase === "generation" && current > 0 ? "正在处理第 " + current + " 批用例。" : null);
      return h("div", { className: "qa-activity" },
        h("div", { className: "qa-result-title" },
          h("strong", { role: "status" }, state === "failed" ? (stepName(phase) ?? "任务") + "失败"
            : state === "waiting" ? (canConfirm ? "待确认测试范围" : "待补充项目线索")
              : state === "complete" ? pageMode ? "测试用例已生成" : "用例评审完成" : "进行中 · " + (stepName(phase) ?? "准备任务")),
          countText && h("span", { className: "qa-muted" }, countText)),
        detail && h("p", { className: state === "failed" ? "qa-error" : "qa-muted" }, detail));
    }

    const modelCallStatus = {
      running: "等待模型响应", complete: "已返回响应", failed: "请求失败", timeout: "请求超时",
    };

    const traceTime = time => new Date(time).toLocaleTimeString("zh-CN", { hour12: false });
    const traceModule = label => label === "." ? "项目根目录" : label;

    function traceCallStatus(call, jobRunning, now) {
      const waiting = call.status === "running" && jobRunning;
      const start = Date.parse(call.time);
      const end = Date.parse(call.endedAt);
      const status = call.timedOut ? "请求超时" : call.status === "running" && !jobRunning
        ? "请求已停止" : modelCallStatus[call.status] ?? "已记录请求";
      return status + (Number.isFinite(start) && waiting ? " · 已等待 " + elapsed(now - start)
        : Number.isFinite(start) && Number.isFinite(end) ? " · 耗时 " + elapsed(end - start) : "");
    }

    const traceStepDefinitions = [
      { id: "scan", name: "识别目录", stages: ["queued", "discovering", "awaiting_scope", "awaiting_pages"],
        purpose: "找出应用入口和候选源码，建立文件清单。" },
      { id: "source", name: "读取源码", stages: ["selecting_sources"],
        purpose: "从清单中挑选当前任务需要阅读的文件。" },
      { id: "analysis", name: "梳理业务路径", stages: ["analyzing_project"],
        purpose: "根据源码整理可测试的页面、接口和业务规则。" },
      { id: "analysisReview", name: "核对验收点", stages: ["reviewing_project", "validating_project", "complete"],
        purpose: "逐条核对业务路径和验收点是否有源码依据。" },
      { id: "scope", name: "确认验收要求", stages: ["cases_needs_input"],
        purpose: "确认本轮要测的业务路径和验收要求。" },
      { id: "generation", name: "分批编写用例", stages: ["generating_cases"],
        purpose: "按页面分批编写，校验动作、控件依据和预期结果。" },
      { id: "caseReview", name: "分批评审用例", stages: ["reviewing_cases", "validating_cases"],
        purpose: "核对每条用例的覆盖、步骤、预期结果和源码依据。" },
      { id: "complete", name: "保存结果", stages: ["cases_complete", "cases_partial"],
        purpose: "保存用例，供预览和导出 Excel。" },
    ];

    function traceStepSummary(step, job, progress) {
      const pageMode = job.testTarget === "ui";
      const groupCount = job.coverage?.filter(group => group.state !== "deferred").length;
      if (step.id === "scan" && job.inventory) return "发现 " + job.inventory.applications.length
        + " 个应用候选、" + job.inventory.fileCount + " 个相关文件" + (job.inventory.limited ? " · 达到扫描上限" : "");
      if (step.id === "source" && groupCount) return "本轮选取 " + groupCount + (pageMode ? " 个页面组的路由和界面源码。"
        : " 个应用或模块组的源码。");
      if (step.id === "analysis" && job.analysis) return "整理出 " + job.analysis.paths.length
        + (pageMode ? " 项候选页面功能，供下一步核对。" : " 条候选业务路径，供下一步核对。");
      if (step.id === "analysis" && pageMode) return "识别各页面的实际控件和可观察状态。";
      if (step.id === "analysisReview" && job.review) {
        const findings = job.review.findings;
        const approved = findings.filter(item => item.decision === "approved").length;
        return "已核对 " + findings.length + " 条路径，" + approved + " 条通过，" + (findings.length - approved) + " 条待处理。";
      }
      if (step.id === "scope" && progress.phase === "scope") {
        const canConfirm = job.review?.findings.some(item => item.decision === "approved");
        if (pageMode) return canConfirm ? "请在「编写用例」勾选页面功能。" : "暂时没有带验收点的页面功能。";
        return canConfirm ? "请在「编写用例」核对路径和验收要求，再开始生成用例。"
          : "暂时没有通过核对的业务路径，需要补充项目线索。";
      }
      if (step.id === "generation" && job.casePlan) return "已保存 " + job.casePlan.cases.length + " 条"
        + (job.casePlan.partial ? "用例，其余批次待处理。" : "测试用例。");
      if (step.id === "caseReview" && job.casePlan?.validationOnly) return "已校验页面操作、可见预期及验收点覆盖。";
      if (step.id === "caseReview" && job.casePlan?.metrics?.caseCounts) {
        const { approved, needs_changes, needs_clarification } = job.casePlan.metrics.caseCounts;
        return "已评审的用例中 " + approved + " 条通过，" + needs_changes + " 条需修改，" + needs_clarification + " 条待确认。";
      }
      return step.purpose;
    }

    function TraceDetail({ step, job, progress, events, calls, now }) {
      return h("div", { className: "qa-trace-detail", "aria-label": step.name },
            h("p", { className: "qa-muted" }, traceStepSummary(step, job, progress)),
            events.length > 0 && h("ul", { className: "qa-trace-events", "aria-label": "步骤事件" },
              events.map((event, index) => h("li", { key: index },
                event.time && h("time", { className: "qa-muted", dateTime: event.time }, traceTime(event.time)),
                event.label && h("strong", null, traceModule(event.label) + " · "),
                event.kind === "retry" && h("strong", null, "重试 · "),
                event.stage === "awaiting_scope" ? "目录已扫描，已建立候选源码清单。" : event.detail,
                event.features?.length > 0 && h("p", { className: "qa-muted" }, "本批功能 · " + event.features.join("、")),
                event.sources?.length > 0 && h("details", null,
                  h("summary", null, "本次读取的 " + event.sources.length + " 个源码文件"),
                  h("ul", null, event.sources.map((source, index) => h("li", { key: index }, source.path))))))),
            calls.length > 0 && h("ul", { className: "qa-trace-calls", "aria-label": "模型调用" },
              calls.map((call, index) => {
                const title = (call.stage === "reviewing_cases" ? "核对用例" : call.stage === "generating_cases" ? "编写用例" : "分析页面")
                  + (call.label ? " · " + traceModule(call.label) : "")
                  + (call.attempt > 1 ? " · 第 " + call.attempt + " 次" : "");
                return h("li", { key: call.time + ":" + index },
                  h("div", null, h("strong", null, title),
                    h("span", { className: "qa-muted" }, traceCallStatus(call, job.running, now))));
              })),
            step.id === "analysis" && h(ProjectCoverage, { groups: job.coverage, pages: job.testTarget === "ui" }));
    }

    function CaseTrajectory({ job, events, part }) {
      const [now, setNow] = useState(Date.now);
      const [viewedStep, setViewedStep] = useState("");
      const calls = job.modelActivity ?? [];
      const waiting = job.running && calls.some(call => call.status === "running");
      useEffect(() => {
        if (!waiting) return;
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
      }, [waiting]);
      const progress = job.overallProgress ?? legacyProgress(job);
      const caseStage = job.caseStatus?.stage;
      const latestCaseStage = caseStage === "cases_failed"
        ? events.findLast(event => ["generating_cases", "reviewing_cases", "validating_cases"].includes(event.stage))?.stage : caseStage;
      const steps = traceStepDefinitions.filter(step => ["scope", "generation", "caseReview", "complete"].includes(step.id) === (part === "cases"))
        .map(step => {
        if (job.testTarget !== "ui") return step;
        if (step.id === "analysis") return { ...step, name: "识别页面功能" };
        if (step.id === "caseReview" && (!job.casePlan || job.casePlan.validationOnly)) {
          return { ...step, name: "分批校验用例", purpose: "核对所选验收点、页面动作、可见预期和源码引用。" };
        }
        return step;
      });
      const currentStage = part === "cases" ? latestCaseStage ?? "generating_cases" : job.stage;
      const actualIndex = steps.findIndex(step => step.stages.includes(currentStage));
      const latestIndex = steps.findIndex(step => step.stages.includes(events.findLast(event =>
        steps.some(step => step.stages.includes(event.stage)))?.stage));
      const current = actualIndex >= 0 ? actualIndex : Math.max(0, latestIndex);
      const failed = part === "cases" ? caseStage === "cases_failed" : job.stage === "failed";
      const inProgress = job.running && (part === "cases") === Boolean(job.caseStatus);
      const open = steps.find(step => step.id === viewedStep) ?? steps[current];
      return h("section", { className: "qa-thread qa-list", "aria-label": "任务轨迹" },
        h("h2", null, "任务轨迹"),
        h("ol", { className: "qa-trace-nav", "aria-label": "任务步骤" }, steps.map((step, index) => {
          const status = index < current ? "complete" : index > current ? "pending" : failed ? "failed"
            : inProgress ? "running" : part === "cases" && caseStage === "cases_partial" ? "partial"
              : caseStage === "cases_needs_input" && part === "cases" ? "waiting" : "complete";
          return h("li", { key: step.id },
            h("button", { type: "button", "aria-pressed": open.id === step.id, "aria-current": current === index ? "step" : undefined,
              onClick: () => setViewedStep(step.id) }, h("strong", null, step.name),
              h("span", { className: "qa-step-state", "data-state": status }, stepStates[status])));
        })),
        h(TraceDetail, { step: open, job, progress, now,
          events: events.filter(event => (event.kind === "scope-confirmed" ? open.id === "scope" : open.stages.includes(event.stage))
            || (open === steps[current] && event.stage === (part === "cases" ? "cases_failed" : "failed"))),
          calls: calls.filter(call => open.stages.includes(call.stage)) }));
    }

    function ProjectCoverage({ groups, pages }) {
      if (!groups?.length) return null;
      return h("details", null,
        h("summary", null, pages ? "页面覆盖" : "应用与模块覆盖"),
        h("ul", { className: "qa-coverage-list" }, groups.map(group => h("li", { key: group.name },
          h("strong", null, group.name === "." ? "项目根目录" : group.name),
          h("p", { className: "qa-muted" }, (group.state === "deferred" ? "待另行分析 · "
            : group.state === "selected" ? "分析中 · " : group.state === "needs_input" ? "待补充证据 · " : "")
            + group.fileCount + " 个候选文件，已读取 " + group.readFiles + " 个，"
            + group.paths + (pages ? " 项功能，" : " 条业务路径，") + group.approved + (pages ? " 项有验收点" : " 条通过评审")),
          group.deferred?.length > 0 && h("p", { className: "qa-muted" },
            "本轮未读取的模块 · " + group.deferred.slice(0, 12).join("、")
            + (group.deferred.length > 12 ? " 等 " + group.deferred.length + " 个" : ""))))));
    }

    function PageCoverage({ job }) {
      if (!job.pages?.length) return null;
      const eligible = new Set(job.review?.findings.filter(item => item.decision === "approved").map(item => item.pathId));
      const counts = new Map();
      for (const path of job.analysis?.paths ?? []) {
        if (path.page && eligible.has(path.id)) counts.set(path.page.id, (counts.get(path.page.id) ?? 0) + 1);
      }
      return h("details", null, h("summary", null, "页面功能清单 · " + job.pages.length + " 个入口，" + counts.size + " 个有可测功能"),
        h("ul", { className: "qa-coverage-list" }, job.pages.map(page => h("li", { key: page.id },
          h("strong", null, page.title), h("span", { className: "qa-muted" }, " · " + page.route),
          h("p", { className: "qa-muted" }, counts.get(page.id) ? counts.get(page.id) + " 项功能通过核对"
            : job.running ? "待完成分析和核对" : page.hasControls ? "已找到入口，暂无证据充分的功能"
              : "已找到入口，暂未识别可操作控件")))));
    }

    function buildBatchCards(job, events) {
      const explicit = job.caseBatches?.batches ?? [];
      if (explicit.length > 0) return explicit;
      const total = job.caseStatus?.batches?.total ?? 0;
      if (!total) return [];
      const completed = job.caseStatus?.batches?.completed ?? 0;
      const current = job.caseStatus?.batches?.current ?? 0;
      const caseEvents = events.filter(e => ["generating_cases", "validating_cases", "cases_failed"].includes(e.stage));
      const list = [];
      for (let idx = 1; idx <= total; idx++) {
        const match = caseEvents.filter(e => e.batches?.current === idx || (e.label && e.label.includes("第 " + idx + "/" + total + " 批")));
        const last = match.at(-1);
        const isDone = idx <= completed;
        const isFailed = !isDone && idx === current && job.caseStatus?.stage === "cases_failed";
        const isRunning = !isDone && idx === current && job.running;
        const label = match.find(e => e.label)?.label || ("第 " + idx + "/" + total + " 批");
        const features = match.find(e => e.features?.length)?.features || [];
        const failedDetail = isFailed ? (job.caseStatus?.detail || last?.detail || "本批未通过校验") : "";
        const retryEvents = match.filter(e => e.kind === "retry");
        const issues = isFailed ? [
          ...retryEvents.map((e, i) => ({ code: "validation_retry", field: "steps", message: e.detail, attempt: i + 1 })),
          { code: "validation_failed", field: "steps.evidence", message: failedDetail, attempt: retryEvents.length + 1 },
        ] : [];
        list.push({
          index: idx, label, features,
          status: isDone ? "complete" : isFailed ? "failed" : isRunning ? "writing" : "queued",
          criteriaCount: idx === 1 ? (job.casePlan?.metrics?.coveredRequirements ?? 0) : undefined,
          caseCount: isDone ? (idx === 1 && completed === 1 ? (job.casePlan?.cases?.length ?? 0) : 0) : 0,
          failedPhase: isFailed ? "validating_cases" : undefined,
          detail: isFailed ? failedDetail : (!isDone && !isRunning ? "等待补写（点击「重试未完成批次」可独立续跑）" : ""),
          issues,
        });
      }
      return list;
    }

    const issueHumanMap = {
      unsupported_control: "操作步骤引用了页面源码中未核对到的控件",
      missing_visible_outcome: "验收要求缺少绑定到具体步骤的页面可见结果",
      invalid_steps: "页面操作步骤数量或结构不符合黑盒规范",
      invalid_action: "使用了不允许的页面动作（第一步应为打开页面）",
      invalid_open_route: "第一步打开的路由与当前页面真实入口不一致",
      invalid_control_label: "控件名称包含内部代码标识或为空，需写界面可见名称",
      invalid_action_value: "输入或选择动作缺少具体的测试示例值",
      internal_operation: "步骤或预期中出现了后端接口/数据库等非界面黑盒操作",
      request_timeout: "模型响应等待超时",
      model_error: "模型服务调用异常或输出被截断",
      validation_retry: "第 1 次生成未通过程序校验，已触发自动复核",
      validation_failed: "第 2 次自动复核后仍存在未通过校验的字段",
    };

    function humanIssueHeadline(issue) {
      if (!issue) return "校验未通过";
      const mapped = issueHumanMap[issue.code];
      if (mapped) return mapped + (issue.message && !mapped.includes(issue.message) ? "：" + issue.message : "");
      return issue.message || "结构或源码依据未通过程序校验";
    }

    function DiagnosticIssues({ issues }) {
      if (!issues?.length) return null;
      const uniqueMessages = [...new Set(issues.map(issue => humanIssueHeadline(issue)).filter(Boolean))].slice(0, 3);
      return h("ul", { className: "qa-diagnostic-issues", "aria-label": "诊断明细" }, uniqueMessages.map((msg, index) =>
        h("li", { key: index }, h("strong", null, msg))));
    }

    function AttemptComparison({ issues = [], detail, failedPhase, canRetry, hasResults, busy, onRetry, onEditScope, onSkipToResults }) {
      const attempt1 = issues.filter(i => (i.attempt || 1) === 1);
      const attempt2 = issues.filter(i => (i.attempt || 1) >= 2);
      const fallbackIssues = !attempt1.length && !attempt2.length && detail
        ? [{ attempt: 1, code: failedPhase || "validation_failed", message: detail }] : [];
      const list1 = attempt1.length ? attempt1 : fallbackIssues;

      return h("div", { className: "qa-list", "data-batch-diagnostics": "" },
        h("div", { className: "qa-attempt-grid" },
          h("div", { className: "qa-attempt-card", "data-attempt": "1" },
            h("div", { className: "qa-hflow-node-top" },
              h("strong", null, "第 1 次尝试 · 初次编写与校验"),
              h("span", { className: "qa-status-badge", "data-state": "partial" }, attempt2.length ? "触发自动复核" : "未通过")),
            list1.length > 0
              ? h("ul", { className: "qa-diagnostic-issues" }, list1.map((iss, idx) => h("li", { key: idx, "data-workbench-issue": iss.code || "" },
                h("strong", null, humanIssueHeadline(iss)))))
              : h("p", { className: "qa-muted", style: { fontSize: "12px" } }, "初次生成发现字段偏差，已带错误原因进入第 2 次复核。")),
          attempt2.length > 0 && h("div", { className: "qa-attempt-card", "data-attempt": "2" },
            h("div", { className: "qa-hflow-node-top" },
              h("strong", null, "第 2 次尝试 · 带反馈自动复核"),
              h("span", { className: "qa-status-badge", "data-state": "failed" }, "复核未通过")),
            h("ul", { className: "qa-diagnostic-issues" }, attempt2.map((iss, idx) => h("li", { key: idx, "data-workbench-issue": iss.code || "" },
              h("strong", null, humanIssueHeadline(iss))))))),
        h("div", { className: "qa-fail-actions", role: "group", "aria-label": "失败批次处置操作" },
          h("div", null,
            h("strong", { style: { fontSize: "13px" } }, "你可以这样处置本批次："),
            h("p", { className: "qa-muted", style: { fontSize: "12px" } }, "随时可点重试；若当前并发已满（如 6 路全忙），将自动进入排队队列等待空闲子智能体执行。")),
          h("div", { className: "qa-row" },
            canRetry && onRetry && h("button", { type: "button", className: "qa-primary", "data-case-retry": "",
              onClick: () => void onRetry() }, "重试本批用例"),
            onEditScope && h("button", { type: "button", "data-edit-batch-scope": "",
              onClick: onEditScope }, "返回重选功能"),
            hasResults && onSkipToResults && h("button", { type: "button", "data-skip-to-results": "",
              onClick: onSkipToResults }, "跳过本批，先导出已保存用例 →"))));
    }

    function HorizontalTrajectory({ job, events, busy, hasResults, error, onRetryPage, onRetryBatches, onView, scopePanel }) {
      const [now, setNow] = useState(Date.now);
      const [batchFilter, setBatchFilter] = useState("all");
      const [optimisticQueued, setOptimisticQueued] = useState({});
      const calls = job.modelActivity ?? [];
      const waiting = job.running && calls.some(call => call.status === "running");
      useEffect(() => {
        if (!waiting) return;
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
      }, [waiting]);

      const rawBatchCards = buildBatchCards(job, events);
      const batchCards = rawBatchCards.map(card => {
        if (["writing", "validating", "running", "complete"].includes(card.status)) return card;
        if (optimisticQueued[card.index] || (optimisticQueued.__all__ && card.status === "failed")) {
          return {
            ...card,
            status: "queued",
            issues: [],
            detail: "已加入排队队列，等待空闲子智能体自动执行…",
          };
        }
        return card;
      });

      function triggerRetry(batchIndex) {
        if (Number.isInteger(batchIndex) && batchIndex >= 1) {
          setOptimisticQueued(prev => ({ ...prev, [batchIndex]: Date.now() }));
        } else {
          setOptimisticQueued(prev => ({ ...prev, __all__: Date.now() }));
        }
        void onRetryBatches(batchIndex);
      }

      useEffect(() => {
        if (!job.running) {
          setOptimisticQueued({});
          return;
        }
        setOptimisticQueued(prev => {
          let changed = false;
          const next = { ...prev };
          for (const card of rawBatchCards) {
            if (["writing", "validating", "running", "complete"].includes(card.status) && next[card.index]) {
              delete next[card.index];
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      }, [job.running, rawBatchCards]);
      const doneBatches = batchCards.filter(b => b.status === "complete").length;
      const failedBatches = batchCards.filter(b => b.status === "failed").length;
      const runningBatches = batchCards.filter(b => ["writing", "validating", "running"].includes(b.status)).length;
      const savedCases = job.casePlan?.cases?.length ?? 0;
      const totalCriteria = batchCards.reduce((sum, b) => sum + (b.criteriaCount ?? 0), 0)
        || (job.casePlan?.metrics?.totalRequirements ?? 0);
      const doneCriteria = batchCards.filter(b => b.status === "complete").reduce((sum, b) => sum + (b.criteriaCount ?? 0), 0)
        || (job.casePlan?.metrics?.coveredRequirements ?? 0);
      const failedCriteria = batchCards.filter(b => b.status === "failed").reduce((sum, b) => sum + (b.criteriaCount ?? 0), 0);
      const processedCriteria = doneCriteria + failedCriteria;
      const progressPct = totalCriteria > 0
        ? Math.min(100, Math.round((doneCriteria / totalCriteria) * 1000) / 10)
        : (batchCards.length > 0 ? Math.min(100, Math.round((doneBatches / batchCards.length) * 1000) / 10) : 0);
      const isCaseGenerating = Boolean(job.running && job.caseStatus);
      const runningBatchObj = batchCards.find(b => ["writing", "validating", "running"].includes(b.status));
      const allDone = batchCards.length > 0 && doneBatches === batchCards.length && !isCaseGenerating;

      const [authorSubMode, setAuthorSubMode] = useState(() => (isCaseGenerating ? "batches" : "select"));
      useEffect(() => {
        if ((batchCards.length > 0 || isCaseGenerating) && job.running && Boolean(job.caseStatus)) {
          setAuthorSubMode("batches");
        }
      }, [batchCards.length, isCaseGenerating, job.running, Boolean(job.caseStatus)]);

      const [selectedBatchIdx, setSelectedBatchIdx] = useState(() =>
        batchCards.find(b => ["writing", "validating", "running"].includes(b.status))?.index
        || batchCards.find(b => b.status === "failed")?.index
        || batchCards[0]?.index || 1);

      const visibleBatches = batchCards.filter(b => {
        if (batchFilter === "failed") return b.status === "failed";
        if (batchFilter === "running") return ["writing", "validating", "running"].includes(b.status);
        if (batchFilter === "complete") return b.status === "complete";
        return true;
      });
      const activeBatch = batchCards.find(b => b.index === selectedBatchIdx) || visibleBatches[0] || batchCards[0];

      const b = activeBatch;
      const bStatus = b?.status || "queued";
      const fp = b?.failedPhase || "";
      const hasRetryAttempt = (b?.issues ?? []).some(i => (i.attempt || 1) >= 2);
      const cardSemanticState = bStatus === "complete" ? "complete"
        : bStatus === "failed" ? "failed"
          : ["writing", "validating", "running"].includes(bStatus) ? (hasRetryAttempt ? "retry" : "running")
            : "queued";
      const writeSt = bStatus === "writing" ? "running"
        : bStatus === "failed" && (fp === "writing" || fp === "generating_cases") ? "failed"
          : ["validating", "complete"].includes(bStatus) || fp.includes("validat") ? "complete" : "pending";
      const valSt = bStatus === "validating" ? "running"
        : bStatus === "failed" && fp.includes("validat") ? "failed"
          : bStatus === "complete" ? "complete" : "pending";
      const saveSt = bStatus === "complete" ? "complete" : "pending";

      const filteredEvents = events.filter(e => ["generating_cases", "validating_cases", "reviewing_cases", "cases_failed", "cases_complete", "cases_partial"].includes(e.stage));
      const filteredCalls = calls.filter(c => ["generating_cases", "reviewing_cases"].includes(c.stage));
      const effectiveSubMode = (!batchCards.length && !isCaseGenerating) ? "select" : authorSubMode;

      return h("section", { className: "qa-stage-pane", "aria-label": "选功能与分批生成工作台", "data-case-panel": "trace" },
        // 方案 D（第④页）顶部切换栏
        h("div", { className: "qa-kpi-bar", style: { gridTemplateColumns: "1fr auto" } },
          h("div", { className: "qa-row" },
            h("div", { className: "qa-subtabs", role: "tablist", "aria-label": "选功能与批次切换" },
              h("button", { type: "button", "aria-pressed": effectiveSubMode === "select",
                onClick: () => setAuthorSubMode("select") },
                "① 选择要测的功能 (" + (job.analysis?.paths?.length ?? 0) + " 项)"),
              h("button", { type: "button", "aria-pressed": effectiveSubMode === "batches",
                disabled: !batchCards.length && !isCaseGenerating, onClick: () => setAuthorSubMode("batches") },
                "② 生成进度与失败重试 (" + doneBatches + "/" + (batchCards.length || 0) + " 批)")),
            (batchCards.length > 0 || isCaseGenerating) && h("span", { className: "qa-status-badge",
              "data-state": failedBatches > 0 ? "partial" : (allDone ? "complete" : "running") },
              "进度 " + progressPct + "% · 已完成 " + doneCriteria + "/" + (totalCriteria || 0) + " 条验收点 · 已存 " + savedCases + " 条用例")),
          h("div", { className: "qa-row" },
            effectiveSubMode === "batches" && h("button", { type: "button", onClick: () => setAuthorSubMode("select") },
              "← 返回重选功能"),
            !allDone && (failedBatches > 0 || (job.caseBatches?.retryable && doneBatches < batchCards.length)) && h("button", { type: "button", className: "qa-primary", "data-case-retry": "",
              onClick: () => { setAuthorSubMode("batches"); triggerRetry(); } }, "重试全部未完成批次"),
            hasResults && h("button", { type: "button", className: "qa-primary", onClick: () => onView("results") },
              "下一步：预览与导出 (" + savedCases + "条) →"))),
        error && h(ErrorMessage, null, error),

        // 实时条数级总进度条（0% -> 100%，无论正在生成还是部分完成都常驻醒目展示）
        (isCaseGenerating || batchCards.length > 0) && h("div", {
          className: "qa-live-banner",
          role: "progressbar",
          "aria-valuenow": Math.round(progressPct),
          "aria-valuemin": 0,
          "aria-valuemax": 100,
          "data-case-progress-bar": "",
          style: { flex: "none", padding: "10px 16px", gap: "7px" },
        },
          h("div", { className: "qa-live-top" },
            h("div", { className: "qa-live-title" },
              isCaseGenerating && h("span", { className: "qa-live-dot", "aria-hidden": true }),
              h("span", null,
                allDone
                  ? ("✅ 全部用例生成完成（100%）· 共生成保存 " + savedCases + " 条测试用例")
                  : isCaseGenerating
                    ? ("正在按条生成测试用例：" + (runningBatchObj?.label || job.caseStatus?.detail || "准备中…"))
                    : ("用例生成进度：" + doneCriteria + " / " + totalCriteria + " 条已完成" + (failedCriteria ? ("（" + failedCriteria + " 条待重试）") : "")))),
            h("div", { className: "qa-row", style: { gap: "12px", fontSize: "12.5px", fontVariantNumeric: "tabular-nums" } },
              h("span", { className: "qa-muted" },
                "已完成验收点：", h("strong", { style: { color: "#0f172a" } }, doneCriteria + " / " + (totalCriteria || "…") + " 条")),
              h("span", { className: "qa-muted" },
                "批次进度：", h("strong", { style: { color: "#0f172a" } }, doneBatches + " / " + (batchCards.length || "…") + " 批")),
              h("span", { className: "qa-muted" },
                "已落盘用例：", h("strong", { style: { color: "#15803d" } }, savedCases + " 条")),
              h("strong", { style: { fontSize: "15px", color: allDone ? "#15803d" : "#245fce", minWidth: "48px", textAlign: "right" } },
                progressPct.toFixed(progressPct === 100 || progressPct === 0 ? 0 : 1) + "%"))),
          h("div", { className: "qa-live-bar", style: { height: "9px", background: "#e2e8f0" } },
            h("div", {
              className: "qa-live-fill",
              "data-done": allDone ? "true" : "false",
              style: {
                width: (isCaseGenerating && progressPct < 2 ? 2 : progressPct) + "%",
                background: allDone ? "#16a34a" : failedBatches > 0 && !isCaseGenerating ? "#d97706" : "linear-gradient(90deg,#2563eb,#3b82f6)",
              },
            }))),

        // 形态 1：高密度单行折叠功能勾选表（定高内嵌滚动）
        effectiveSubMode === "select" && scopePanel,

        // 启动等待占位（刚点提交，后台正在拆分首批）
        effectiveSubMode === "batches" && !batchCards.length && isCaseGenerating && h("div", {
          className: "qa-embed-box", style: { alignItems: "center", justifyContent: "center", padding: "32px", gap: "10px" },
        },
          h("strong", { style: { fontSize: "15px" } }, "正在初始化用例生成任务并拆分批次…"),
          h("p", { className: "qa-muted", style: { fontSize: "13px" } }, job.caseStatus?.detail || "即将开始按批编写测试用例，上方进度条会实时推进至 100%。")),

        // 形态 2：左 5 色批次队列 + 右侧第 1/2 次尝试人话对比与处置台（定高内嵌滚动）
        effectiveSubMode === "batches" && batchCards.length > 0 && h("div", { className: "qa-split-board" },
          // 左栏：5 色批次导航列
          h("aside", { className: "qa-board-left", "aria-label": "用例批次导航列表" },
            h("div", { className: "qa-hflow-node-top" },
              h("strong", { style: { fontSize: "13px" } }, "生成批次队列 (" + batchCards.length + ")"),
              h("span", { className: "qa-muted", style: { fontSize: "11px" } }, "5 色状态")),
            h("div", { className: "qa-master-filters", role: "tablist", "aria-label": "按状态筛选批次" },
              [["all", "全部(" + batchCards.length + ")"],
               ["failed", "失败(" + failedBatches + ")"],
               ["running", "运行(" + runningBatches + ")"],
               ["complete", "已存(" + doneBatches + ")"]].map(([key, label]) =>
                h("button", { key, type: "button", "aria-pressed": batchFilter === key,
                  onClick: () => setBatchFilter(key) }, label))),
            h("ul", { className: "qa-board-left-scroll", style: { listStyle: "none", margin: 0, padding: 0 }, "aria-label": "用例批次列表" },
              visibleBatches.length === 0
                ? h("li", { className: "qa-muted", style: { fontSize: "12px", padding: "8px 4px" } }, "该筛选下暂无批次。")
                : visibleBatches.map(item => {
                  const itemRetry = (item.issues ?? []).some(i => (i.attempt || 1) >= 2);
                  const semState = item.status === "complete" ? "complete"
                    : item.status === "failed" ? "failed"
                      : ["writing", "validating", "running"].includes(item.status) ? (itemRetry ? "retry" : "running")
                        : "queued";
                  const badgeText = item.status === "complete" ? "已保存"
                    : item.status === "failed" ? "失败"
                      : item.status === "writing" ? (itemRetry ? "自动重试中" : "编写中")
                        : item.status === "validating" ? "校验中"
                          : item.status === "running" ? "运行中" : "排队中";
                  return h("li", { key: item.index, "data-case-batch": item.index, "data-state": item.status },
                    h("button", { type: "button", className: "qa-status-card", "data-state": semState,
                      "aria-pressed": b?.index === item.index, onClick: () => setSelectedBatchIdx(item.index) },
                      h("div", { className: "qa-hflow-node-top" },
                        h("strong", null, item.label || ("第 " + item.index + " 批")),
                        h("span", { className: "qa-status-badge", "data-state": semState }, badgeText)),
                      h("span", { className: "qa-muted" },
                        item.status === "complete" ? ("已保存 " + (item.caseCount || 0) + " 条用例 · 验收 " + (item.criteriaCount || 0) + " 项")
                          : item.status === "failed" ? "未通过校验 · 点击查看原因与处置"
                            : (item.features?.length ? ("功能：" + item.features.slice(0, 2).join("、")) : "等待按序处理"))));
                }))),

          // 右栏：当前选中批次详情看板
          b && h("div", { className: "qa-board-right", "data-subflow-for": "authoring" },
            h("div", { className: "qa-hflow-subhead", style: { flex: "none" } },
              h("div", null,
                h("div", { className: "qa-row" },
                  h("h3", { style: { margin: 0, fontSize: "16px" } }, (b.label || ("第 " + b.index + " 批")) + " · 批次诊断与成果看板"),
                  h("span", { className: "qa-status-badge", "data-state": cardSemanticState },
                    batchStates[b.status] || (b.status === "running" ? "运行中" : "排队中"))),
                h("p", { className: "qa-muted", style: { fontSize: "12px", marginTop: "3px" } },
                  b.features?.length ? ("本批关联功能：" + b.features.join("、")) : "按本批关联功能与同页全部控件编写黑盒用例。")),
              h("div", { className: "qa-row" },
                !["writing", "validating", "running"].includes(b.status) && h("button", { type: "button", className: "qa-primary",
                  onClick: () => triggerRetry(b.index) }, b.status === "queued" ? " 已在排队中（点击再次确认）" : "单独重试本批"),
                h("button", { type: "button", onClick: () => setAuthorSubMode("select") }, "返回重选功能"))),

            h("ol", { className: "qa-mini-steps", "aria-label": "内部子流程" }, [
              ["1. 输入验收要求", "complete", b.criteriaCount ? ("（" + b.criteriaCount + " 条）") : ""],
              ["2. 后台模型编写", writeSt, writeSt === "running" ? "（进行中）" : ""],
              ["3. 程序黑盒校验", valSt, valSt === "failed" ? "（未通过）" : ""],
              ["4. 批次落盘保存", saveSt, saveSt === "complete" ? ("（" + (b.caseCount || 0) + " 条）") : ""],
            ].map(([title, st, extra], idx) => h("li", { key: idx, className: "qa-mini-step", "data-state": st },
              (st === "complete" ? "✓ " : st === "failed" ? "✕ " : st === "running" ? "● " : "○ ") + title + extra))),

            h("div", { className: "qa-board-scroll" },
              b.status === "failed"
                ? h(AttemptComparison, {
                  issues: b.issues, detail: b.detail, failedPhase: b.failedPhase,
                  canRetry: true, hasResults, busy,
                  onRetry: () => triggerRetry(b.index),
                  onEditScope: () => setAuthorSubMode("select"),
                  onSkipToResults: () => onView("results"),
                })
                : b.status === "complete"
                  ? h("div", { className: "qa-list" },
                    h("div", { className: "qa-info" },
                      h("strong", { style: { color: "#15803d" } }, "✓ 本批次已通过全部程序校验并安全落盘（共保存 " + (b.caseCount || 0) + " 条用例）"),
                      h("p", { className: "qa-muted", style: { fontSize: "12px" } },
                        "即使其他批次需要重试，本批已生成的用例也会原样保留。点击右上角「下一步：预览与导出 Excel」可查看完整表格。")),
                    (job.casePlan?.cases ?? []).length > 0 && h("div", { className: "qa-feature-grid" },
                      (job.casePlan.cases.filter(c => !b.features?.length || b.features.includes(c.feature)).slice(0, 6)).map(c =>
                        h("div", { key: c.id, className: "qa-feat-card" },
                          h("div", { className: "qa-hflow-node-top" },
                            h("strong", { style: { fontSize: "12.5px" } }, c.id + " · " + c.title),
                            h("span", { className: "qa-status-badge", "data-state": "complete" }, c.page?.route || "UI")),
                          h("span", { className: "qa-muted", style: { fontSize: "11.5px" } },
                            "步骤 " + (c.steps?.length || 0) + " 步 · 预期：" + (c.assertions?.[0]?.expected || ""))))))
                  : h("div", { className: "qa-info" },
                    h("strong", null, ["writing", "validating", "running"].includes(b.status) ? "正在并发编写并校验本批用例…" : "本批次正在排队等待空闲并发槽位"),
                    h("p", { className: "qa-muted", style: { fontSize: "12px" } }, b.detail || "系统正多路并发编写并校验用例，每完成一批进度条实时更新。"))),

            (filteredEvents.length > 0 || filteredCalls.length > 0) && h("details", { className: "qa-bottom-drawer" },
              h("summary", null, "▸ 底层批次事件与模型耗时记录（" + filteredEvents.length + " 条事件 · " + filteredCalls.length + " 次请求） — 点击展开 ▾"),
              filteredCalls.length > 0 && h("ul", { className: "qa-trace-calls", style: { marginTop: "6px" }, "aria-label": "模型调用" },
                filteredCalls.map((call, index) => {
                  const title = (call.stage === "reviewing_cases" ? "核对用例" : "编写用例")
                    + (call.label ? " · " + traceModule(call.label) : "")
                    + (call.attempt > 1 ? " · 第 " + call.attempt + " 次尝试" : " · 第 1 次尝试");
                  return h("li", { key: call.time + ":" + index },
                    h("div", null, h("strong", null, title),
                      h("span", { className: "qa-muted" }, traceCallStatus(call, job.running, now))));
                }))))));
    }

    const caseSteps = [
      ["project", "项目配置"],
      ["pick", "选择页面"],
      ["analysis", "页面分析"],
      ["author", "选功能与生成"],
      ["results", "预览与导出"],
    ];
    const stepStates = { pending: "排队中", queued: "排队中", running: "运行中", waiting: "待确认", complete: "已完成",
      failed: "失败", partial: "部分完成", attention: "待处理", saved: "已保存", retry: "自动重试中", needs_input: "待补充线索" };
    const pageStates = { queued: "排队中", pending: "排队中", running: "分析中", complete: "已完成", failed: "失败",
      partial: "部分完成", needs_input: "待补充线索" };
    const canAnalyzePages = (job, busy) => !busy && ["awaiting_pages", "complete", "failed"].includes(job.stage);
    const pageGroup = page => !page.group || page.group === "." ? "项目根目录" : page.group;
    const pageRunState = run => {
      if (!run) return "queued";
      if (run.status === "running" || run.status === "queued") return run.status;
      if ((run.featureCount ?? 0) > 0) return "complete";
      return run.status;
    };

    function authoringFlow(job, canAuthor, hasResults, starting) {
      if (!job) return { step: "project", state: starting ? "running" : "waiting" };
      if (job.caseStatus) {
        const stage = job.caseStatus.stage;
        if (stage === "cases_complete") return { step: "results", state: "complete" };
        if (stage === "cases_partial" || (!job.running && stage === "cases_failed" && hasResults)) {
          return { step: "author", state: "partial" };
        }
        return { step: "author", state: job.running ? "running" : stage === "cases_failed" ? "failed" : "waiting" };
      }
      if (!job.pageSelection) return canAuthor && !job.running
        ? { step: "author", state: "waiting" }
        : { step: "analysis", state: job.running ? "running" : job.stage === "failed" ? "failed" : hasResults ? "complete" : "attention" };

      const runs = Object.values(job.pageRuns ?? {});
      const pages = job.pages ?? [];
      if (!runs.length && (job.running || job.stage !== "awaiting_pages" && !pages.length)) {
        return { step: "project", state: job.stage === "failed" && !job.running ? "failed" : "running" };
      }
      if (!runs.length) return { step: "pick", state: "waiting" };
      if (job.running) return { step: "analysis", state: "running" };
      if (canAuthor && job.review.findings.some(item => item.decision === "approved")) {
        return { step: "analysis", state: "complete" };
      }
      return { step: "analysis", state: runs.every(run => run.status === "failed") ? "failed" : "attention" };
    }

    function CaseSteps({ flow, viewed, available, job, hasResults, onView }) {
      const statusId = useId();
      const current = caseSteps.findIndex(([id]) => id === flow.step);
      const unresolved = Object.values(job?.pageRuns ?? {}).some(run => ["failed", "needs_input", "partial"].includes(pageRunState(run)));
      return h("nav", { "aria-label": "用例任务阶段" },
        h("ol", { className: "qa-pill-stepper" }, caseSteps.map(([id, label], index) => {
          const state = index === current ? flow.state : id === "analysis" && unresolved && index < current ? "attention"
            : index < current ? "complete" : id === "results" && hasResults ? "saved" : "pending";
          const isDone = state === "complete" || state === "saved";
          return h("li", { key: id },
            index > 0 && h("span", { className: "qa-pill-arrow", "aria-hidden": true }, "›"),
            h("button", { type: "button", "data-case-step": id, "data-state": state, disabled: !available[id],
              "aria-label": label, "aria-describedby": statusId + "-" + id,
              "aria-current": index === current ? "step" : undefined, "aria-pressed": viewed === id,
              onClick: () => onView(id) },
              h("span", { className: "qa-pill-num", "aria-hidden": true }, isDone && viewed !== id ? "✓" : (index + 1)),
              h("span", null, label),
              h("span", { id: statusId + "-" + id, hidden: true }, stepStates[state])));
        })));
    }

    function PageScope({ job, selected, setSelected, busy, onAnalyze, onGoAnalysis, onRescanPages, onClearAnalysis, deepRunning }) {
      const [group, setGroup] = useState("");
      const [search, setSearch] = useState("");
      const [deepIds, setDeepIds] = useState([]);
      const pages = job.pages ?? [];
      const runs = job.pageRuns ?? {};
      const available = canAnalyzePages(job, busy);
      const groups = new Map();
      const keyword = search.trim().toLowerCase();
      const visiblePages = [];
      for (const page of pages) {
        const label = pageGroup(page);
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push(page.id);
        if (group && label !== group) continue;
        if (keyword && ![page.title, page.route, page.component, label].some(value => value?.toLowerCase().includes(keyword))) continue;
        visiblePages.push(page);
      }
      const selectedIds = new Set(selected);
      const deepSet = new Set(deepIds);
      const choices = pages.filter(page => selectedIds.has(page.id));
      const deepChoices = choices.filter(page => deepSet.has(page.id));
      const fastChoices = choices.filter(page => !deepSet.has(page.id));
      const activeGroupIds = group ? (groups.get(group) ?? []) : pages.map(p => p.id);
      const allGroupSelected = activeGroupIds.length > 0 && activeGroupIds.every(id => selectedIds.has(id));

      function toggleDeepMode(pageId) {
        setDeepIds(curr => {
          const has = curr.includes(pageId);
          if (!has && !selectedIds.has(pageId)) {
            setSelected(sel => sel.includes(pageId) ? sel : [...sel, pageId]);
          }
          return has ? curr.filter(id => id !== pageId) : [...curr, pageId];
        });
      }

      return h("form", { className: "qa-embed-box", onSubmit: event => {
        event.preventDefault();
        if (available && choices.length) {
          void onAnalyze(choices.map(page => page.id), {
            deepPageIds: deepChoices.map(page => page.id),
          });
        }
      } },
        // 方案 B（第②页）固定顶栏
        h("div", { className: "qa-embed-head" },
          h("div", { className: "qa-row" },
            h("h2", { style: { fontSize: "16px", margin: 0 } }, "第 ② 步：勾选本轮要分析的前端页面"),
            h("span", { className: "qa-status-badge", "data-state": choices.length ? "running" : "queued",
              role: "status", "data-page-count": "" },
              "共识别 " + pages.length + " 个页面入口 · 已勾选 " + choices.length + " 页")),
          pages.length > 0 && h("div", { className: "qa-row" },
            h("input", { type: "search", "data-page-search": "", value: search,
              style: { minHeight: "32px", width: "220px" },
              placeholder: " 搜索页面名称、路由或组件…", onChange: event => setSearch(event.target.value) }),
            group && h("button", { type: "button", "data-page-group-toggle": group, disabled: !available, onClick: () =>
              setSelected(curr => allGroupSelected ? curr.filter(id => !activeGroupIds.includes(id)) : [...new Set([...curr, ...activeGroupIds])]) },
              (allGroupSelected ? "取消本组" : "全选本组") + " (" + activeGroupIds.length + ")"),
            h("button", { type: "button", disabled: !available, onClick: () => setSelected(() => pages.map(p => p.id)) },
              "全选全部 (" + pages.length + ")"),
            h("button", { type: "button", disabled: !available || !choices.length, onClick: () => setSelected(() => []) },
              "清空"),
            onRescanPages && h("button", { type: "button", disabled: !available, onClick: () => void onRescanPages() },
              " 重新扫描全部页面"),
            onClearAnalysis && Object.keys(runs).length > 0 && h("button", { type: "button", disabled: !available,
              style: { color: "#b91c1c", borderColor: "#fca5a5" },
              onClick: () => void onClearAnalysis() },
              "🗑️ 清除已分析缓存"))),

        // 内嵌分栏主体：左模块分组栏 + 右 3 列网格页面卡片（框内独立滚动）
        h("div", { className: "qa-embed-body" },
          h("aside", { className: "qa-group-rail", "aria-label": "应用与模块分组" },
            h("div", { className: "qa-muted", style: { fontSize: "11px", fontWeight: 700, padding: "2px 6px" } }, "应用 / 模块分组"),
            h("button", { type: "button", className: "qa-group-btn", "aria-pressed": group === "",
              onClick: () => setGroup("") },
              h("span", null, "全部模块"),
              h("span", { className: "qa-status-badge", "data-state": choices.length ? "running" : "queued" },
                choices.length + "/" + pages.length)),
            [...groups.entries()].map(([label, gIds]) => {
              const gSel = gIds.filter(id => selectedIds.has(id)).length;
              return h("button", { key: label, type: "button", className: "qa-group-btn", "aria-pressed": group === label,
                onClick: () => setGroup(label) },
                h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, label),
                h("span", { className: "qa-status-badge", "data-state": gSel > 0 ? "running" : "queued" },
                  gSel + "/" + gIds.length));
            })),

          h("div", { className: "qa-page-card-grid" },
            !pages.length
              ? h("p", { className: "qa-muted" }, "未识别到可选页面，请检查项目是否包含前端路由或页面入口。")
              : !visiblePages.length
                ? h("p", { className: "qa-muted", role: "status" }, "没有符合筛选条件的页面。")
                : visiblePages.map(page => {
                  const run = runs[page.id];
                  const state = run && pageRunState(run);
                  const checked = selectedIds.has(page.id);
                  const isDeep = deepSet.has(page.id);
                  const analyzedByDeepSeek = run?.engine === "deepseek-harness-agent";
                  const badgeState = state || (checked ? "running" : "queued");
                  const badgeText = state === "complete" ? ("已分析 " + (run.featureCount ?? 0) + " 项")
                    : state ? pageStates[state] : (checked ? "本轮待分析" : "未选");
                  return h("label", {
                    key: page.id,
                    className: "qa-page-card",
                    style: (isDeep || analyzedByDeepSeek) ? { borderColor: "#8b5cf6", background: isDeep ? "#faf5ff" : "#fdfaff" } : undefined,
                  },
                    h("div", { className: "qa-hflow-node-top", style: { alignItems: "center" } },
                      h("div", { className: "qa-row", style: { gap: "7px", fontWeight: 700, fontSize: "13.5px", minWidth: 0, flex: 1 } },
                        h("input", { type: "checkbox", "data-page-select": "", value: page.id, checked,
                          disabled: !available, onChange: () => setSelected(current =>
                            checked ? current.filter(id => id !== page.id) : [...current, page.id]) }),
                        h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, page.title)),
                      h("div", { className: "qa-row", style: { gap: "4px", flex: "none" } },
                        analyzedByDeepSeek && h("span", {
                          style: { fontSize: "10.5px", fontWeight: 700, padding: "1px 6px", borderRadius: "999px", background: "#f3e8ff", color: "#1D4ED8", border: "1px solid #d8b4fe", whiteSpace: "nowrap" },
                        }, " DeepSeek"),
                        h("span", { className: "qa-status-badge", "data-state": badgeState, style: { flex: "none" } }, badgeText))),
                    h("div", { className: "qa-row", style: { justifyContent: "space-between", fontSize: "12px", color: "#475569", gap: "6px" } },
                      h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, "入口：" + page.route),
                      h("button", {
                        type: "button",
                        disabled: !available,
                        "data-page-deep-toggle": page.id,
                        title: isDeep
                          ? "当前：DeepSeek Harness 深度探索模式（自主跨前后端检索源码，适合复杂业务页）；点击切换回极速切片"
                          : "当前：并发极速切片模式（适合登录/注册等常规页）；点击切换为 DeepSeek Harness 深度探索",
                        style: {
                          height: "23px", minHeight: "23px", padding: "0 8px", fontSize: "11px", borderRadius: "999px",
                          fontWeight: 700, whiteSpace: "nowrap", flex: "none",
                          border: isDeep ? "1.5px solid #2563EB" : "1px solid #CBD5E1",
                          background: isDeep ? "#2563EB" : "#f8fafc",
                          color: isDeep ? "#fff" : "#475569",
                        },
                        onClick: e => {
                          e.preventDefault();
                          e.stopPropagation();
                          toggleDeepMode(page.id);
                        },
                      }, isDeep ? " Harness 深度" : " 极速模式")));
                }))),

        // 吸底操作栏（永远固定在底部，支持普通页极速 + 复杂页 Harness 深度并行启动）
        h("div", { className: "qa-embed-foot" },
          h("div", { className: "qa-row", style: { flex: 1, overflow: "hidden", gap: "6px" } },
            h("strong", { style: { fontSize: "12.5px", whiteSpace: "nowrap" } }, "已勾选 " + choices.length + " 页"),
            deepChoices.length > 0 && h("span", {
              className: "qa-status-badge",
              style: { background: "#f3e8ff", color: "#1D4ED8", border: "1px solid #d8b4fe", fontWeight: 700 },
            }, " 极速 " + fastChoices.length + " 页 +  Harness 深度 " + deepChoices.length + " 页（并行）"),
            deepRunning && h("span", { className: "qa-status-badge", "data-state": "running" }, " Harness 深度探索运行中…"),
            choices.slice(0, 4).map(page => h("span", { key: page.id, "data-page-selected": page.id,
              className: "qa-status-badge", "data-state": "running", style: { gap: "4px" } },
              (deepSet.has(page.id) ? " " : "") + page.title,
              h("button", { type: "button", disabled: !available,
                style: { border: 0, background: "none", padding: "0 2px", minHeight: "16px", color: "inherit", fontWeight: 700 },
                "aria-label": "取消选择：" + page.title + " " + (page.route ?? ""),
                onClick: () => setSelected(current => current.filter(id => id !== page.id)) }, "×"))),
            choices.length > 4 && h("span", { className: "qa-muted", style: { fontSize: "12px" } }, "等 " + choices.length + " 页")),
          h("div", { className: "qa-row" },
            Object.keys(runs).length > 0 && onGoAnalysis && h("button", { type: "button", onClick: onGoAnalysis },
              "查看已分析页面 (" + Object.keys(runs).length + ") →"),
            h("button", { type: "submit", "data-page-submit": "", className: "qa-primary", disabled: !available || !choices.length },
              deepChoices.length > 0 && fastChoices.length > 0
                ? ("并行启动：极速(" + fastChoices.length + ") + Harness深度(" + deepChoices.length + ") →")
                : deepChoices.length > 0
                  ? (" 启动 Harness 深度探索 (" + deepChoices.length + " 页) →")
                  : ("提交并开始分析这 " + choices.length + " 个页面 →")))));
    }

    function PageRuns({ job, events = [], busy, canAuthor, onScope, onAuthor, onRetry, onClearAnalysis }) {
      const [now, setNow] = useState(Date.now);
      const [pageStateFilter, setPageStateFilter] = useState("all");
      const available = canAnalyzePages(job, busy);
      const pages = new Map((job.pages ?? []).map(page => [page.id, page]));
      const runs = Object.entries(job.pageRuns ?? {});
      const complete = runs.filter(([, run]) => pageRunState(run) === "complete").length;
      const partial = runs.filter(([, run]) => pageRunState(run) === "partial").length;
      const failed = runs.filter(([, run]) => pageRunState(run) === "failed").length;
      const runningCount = runs.filter(([, run]) => pageRunState(run) === "running").length;
      const queuedCount = runs.filter(([, run]) => pageRunState(run) === "queued").length;
      const totalFeatures = runs.reduce((sum, [, run]) => sum + (run.featureCount ?? 0), 0);
      const calls = (job.modelActivity ?? []).filter(c => c.stage === "analyzing_project");
      const activeCalls = job.running ? calls.filter(c => c.status === "running") : [];

      useEffect(() => {
        if (!job.running) return;
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
      }, [job.running]);

      const defaultId = runs.find(([, r]) => pageRunState(r) === "running")?.[0]
        || runs.find(([, r]) => ["failed", "partial"].includes(pageRunState(r)))?.[0]
        || runs[0]?.[0] || "";
      const [selectedId, setSelectedId] = useState(defaultId);
      const visibleRuns = runs.filter(([, r]) => {
        const st = pageRunState(r);
        if (pageStateFilter === "failed") return ["failed", "partial", "needs_input"].includes(st);
        if (pageStateFilter === "running") return st === "running";
        if (pageStateFilter === "complete") return st === "complete";
        return true;
      });
      const activeEntry = runs.find(([id]) => id === selectedId) || visibleRuns[0] || runs.find(([id]) => id === defaultId) || runs[0];
      const activeId = activeEntry?.[0];
      const activeRun = activeEntry?.[1];
      const activePage = activeId ? pages.get(activeId) : null;
      const activeTitle = activePage?.title || activeRun?.title || activeId || "";
      const activeRoute = activePage?.route || activeRun?.route || "";
      const activeState = activeRun ? pageRunState(activeRun) : "queued";

      const matchCall = (title, route) => calls.findLast(c => c.label && (c.label.includes(title) || (route && c.label.includes(route))));
      const activeCall = activeRun ? matchCall(activeTitle, activeRoute) : null;
      const activeWait = activeCall?.status === "running" && job.running && Number.isFinite(Date.parse(activeCall.time))
        ? elapsed(now - Date.parse(activeCall.time)) : "";
      const callDuration = activeCall?.endedAt && activeCall?.time
        ? elapsed(Date.parse(activeCall.endedAt) - Date.parse(activeCall.time)) : "";

      const pageBlocks = activeRun?.blocks ?? [];
      const activeRetryable = ["failed", "needs_input", "partial"].includes(activeState);
      const readSt = activeState === "queued" ? "pending" : "complete";
      const modelSt = activeState === "queued" ? "pending"
        : activeState === "running" ? "running"
          : activeState === "failed" && !activeRun?.featureCount ? "failed" : "complete";
      const verifySt = activeState === "complete" ? "complete"
        : activeState === "running" ? (pageBlocks.some(b => b.detail?.includes("复核")) ? "running" : "pending")
          : ["failed", "partial", "needs_input"].includes(activeState) ? activeState : "pending";
      const saveSt = activeState === "complete" ? "complete" : (activeRun?.featureCount > 0 ? "partial" : "pending");
      const pageIssues = [...(activeRun?.issues ?? []), ...pageBlocks.flatMap(b => b.issues ?? [])];
      const recentEvents = events.filter(e => ["discovering", "awaiting_pages", "analyzing_project", "complete", "failed"].includes(e.stage)).slice(-8).reverse();
      const pageFeatures = (job.analysis?.paths ?? []).filter(p => p.page?.id === activeId);

      return h("section", { className: "qa-stage-pane", "aria-label": "页面分析进度" },
        // 方案 C（第③页）顶部 4 格统计仪表盘 + 下一步主按钮
        h("div", { className: "qa-kpi-bar", role: "status" },
          h("div", { className: "qa-kpi-cell" },
            h("span", null, "页面分析总进度"),
            h("strong", { style: { color: complete === runs.length && runs.length > 0 ? "#15803d" : "#1d4ed8" } },
              job.running
                ? ("进行中 " + runningCount + " 页 · 已完成 " + complete + " / " + runs.length + " 页")
                : (complete + " / " + runs.length + " 页已完成"))),
          h("div", { className: "qa-kpi-cell" },
            h("span", null, "已识别可测功能总数"),
            h("strong", { style: { color: "#245fce" } }, totalFeatures + " 项页面功能")),
          h("div", { className: "qa-kpi-cell" },
            h("span", null, "状态分布"),
            h("strong", null, complete + " 成功 · " + (partial + failed) + " 异常" + (queuedCount ? " · " + queuedCount + " 排队" : ""))),
          h("div", { className: "qa-kpi-cell", style: { borderRight: 0 } },
            h("span", null, "分析模式"),
            h("strong", null, "多智能体并发提取")),
          h("div", { className: "qa-row" },
            onClearAnalysis && h("button", { type: "button", disabled: busy,
              style: { color: "#b91c1c", borderColor: "#fca5a5" },
              onClick: () => void onClearAnalysis() }, "🗑️ 清除分析缓存并重做"),
            h("button", { type: "button", onClick: onScope }, "← 补选其他页面"),
            canAuthor && !busy && h("button", { type: "button", className: "qa-primary", onClick: onAuthor },
              "下一步：去勾选功能并生成用例 (" + totalFeatures + "项) →"))),

        // 下方定高左右主从看板（左栏 5 色队列 + 右栏功能成果看板）
        h("div", { className: "qa-split-board" },
          h("aside", { className: "qa-board-left", "aria-label": "已提交页面列表" },
            h("div", { className: "qa-hflow-node-top" },
              h("strong", { style: { fontSize: "13px" } }, "已分析页面队列 (" + runs.length + ")"),
              h("span", { className: "qa-muted", style: { fontSize: "11px" } }, "状态筛选")),
            h("div", { className: "qa-master-filters", role: "tablist" },
              [["all", "全部(" + runs.length + ")"],
               ["failed", "待重试(" + (failed + partial) + ")"],
               ["running", "分析中(" + runningCount + ")"],
               ["complete", "已完成(" + complete + ")"]].map(([key, label]) =>
                h("button", { key, type: "button", "aria-pressed": pageStateFilter === key,
                  onClick: () => setPageStateFilter(key) }, label))),
            h("ul", { className: "qa-board-left-scroll", style: { listStyle: "none", margin: 0, padding: 0 }, "aria-label": "已提交页面列表" },
              visibleRuns.map(([id, run]) => {
                const page = pages.get(id);
                const title = page?.title || run.title || id;
                const route = page?.route || run.route || "";
                const st = pageRunState(run);
                const c = matchCall(title, route);
                const wait = st === "running" && c?.status === "running" && job.running && Number.isFinite(Date.parse(c.time))
                  ? elapsed(now - Date.parse(c.time)) : "";
                return h("li", { key: id, "data-page-run": id, "data-state": st },
                  h("button", { type: "button", className: "qa-status-card", "data-state": st, "aria-pressed": activeId === id,
                    onClick: () => setSelectedId(id) },
                    h("div", { className: "qa-hflow-node-top" },
                      h("span", { className: "qa-row", style: { gap: "5px", minWidth: 0 } },
                        h("strong", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, title),
                        run.engine === "deepseek-harness-agent" && h("span", {
                          style: { fontSize: "10.5px", fontWeight: 700, padding: "1px 6px", borderRadius: "999px", background: "#f3e8ff", color: "#1D4ED8", border: "1px solid #d8b4fe", whiteSpace: "nowrap", flex: "none" },
                        }, " DeepSeek")),
                      h("span", { className: "qa-status-badge", "data-state": st }, wait ? ("分析中 " + wait) : (pageStates[st] || "排队中"))),
                    h("span", { className: "qa-muted" },
                      (st === "running" && run.detail) ? run.detail : (route + " · 已提取 " + (run.featureCount ?? 0) + " 项功能"))));
              })),
            h("div", { className: "qa-muted", style: { fontSize: "11px", padding: "8px", borderRadius: "8px", background: "#f8fafc", border: "1px dashed #CBD5E1" } },
              "🟢 已完成 ｜ 🔵 分析中 ｜ 🔴 待重试 ｜ ⚪ 排队中")),

          // 右栏：当前选中页面分析成果看板
          activeRun && h("section", { className: "qa-board-right" },
            h("div", { className: "qa-hflow-subhead", style: { flex: "none" } },
              h("div", null,
                h("div", { className: "qa-row" },
                  h("h3", { style: { margin: 0, fontSize: "16px" } }, activeTitle + " (" + activeRoute + ") · 功能清单"),
                  activeRun.engine === "deepseek-harness-agent" && h("span", {
                    style: { fontSize: "11.5px", fontWeight: 700, padding: "2px 9px", borderRadius: "999px", background: "#f3e8ff", color: "#1D4ED8", border: "1px solid #d8b4fe", whiteSpace: "nowrap" },
                  }, " DeepSeek 深度分析"),
                  h("span", { className: "qa-status-badge", "data-state": activeState },
                    activeState === "complete" ? ("✓ 已识别 " + (activeRun.featureCount ?? 0) + " 项可测功能") : (pageStates[activeState] || "排队中"))),
                h("p", { className: "qa-muted", style: { fontSize: "12px", marginTop: "3px" } },
                  activeState === "complete"
                    ? ("已从页面提取 " + (activeRun.featureCount ?? 0) + " 项用户可操作功能，点击右上角「下一步」即可勾选并生成用例。")
                    : (activeRun.detail || "展示本页已识别的功能模块与默认验收要求。"))),
              h("button", { type: "button", className: activeRetryable ? "qa-primary" : undefined, "data-page-retry": activeId, value: activeId,
                disabled: activeState === "running", "aria-label": "重新分析此页：" + activeTitle, onClick: () => void onRetry([activeId]) },
                activeState === "queued" ? "排队等待中（点击优先重试）" : "重新分析此页")),

            // 紧凑横向 4 步进度条
            h("ol", { className: "qa-mini-steps", "aria-label": activeTitle + "分析步骤" }, [
              ["1. 读取页面结构", readSt, ""],
              ["2. 智能提取功能", modelSt, activeWait ? (" (" + activeWait + ")") : (callDuration ? (" (" + callDuration + ")") : "")],
              ["3. 过滤静态无效项", activeState === "complete" ? "complete" : verifySt, ""],
              ["4. 保存 " + (activeRun.featureCount ?? 0) + " 项可测功能", activeState === "complete" ? "complete" : saveSt, ""],
            ].map(([title, st, extra], idx) => h("li", { key: idx, className: "qa-mini-step", "data-state": st },
              (st === "complete" ? "✓ " : st === "failed" ? "✕ " : st === "running" ? "● " : "○ ") + title + extra))),

            // 主体滚动区：简洁均匀展示识别出的功能卡片（不打印代码路径与底层报错码）
            h("div", { className: "qa-board-scroll" },
              activeState === "failed" && pageFeatures.length === 0 && h("div", { className: "qa-hflow-diag" },
                h("strong", null, activeTitle + " · 未能提取到可测功能"),
                h("p", { className: "qa-muted", style: { fontSize: "12.5px" } },
                  "本次模型返回格式不完整，请点击右上角「重新分析此页」即可重新提取。")),

              pageFeatures.length > 0
                ? h("div", { className: "qa-feature-grid" }, pageFeatures.map(feat => {
                  const expList = (feat.suggestedExpectations ?? [])
                    .map(e => String(typeof e === "string" ? e : (e?.expected ?? "")).trim())
                    .filter(Boolean);
                  return h("div", { key: feat.id, className: "qa-feat-card" },
                    h("div", { style: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px" } },
                      h("strong", { style: { fontSize: "13.5px", color: "#0f172a", lineHeight: 1.35, flex: 1, minWidth: 0 } }, feat.name),
                      feat.area && h("span", { className: "qa-status-badge", "data-state": "running", style: { flex: "none", whiteSpace: "nowrap" } }, feat.area)),
                    expList.length > 0 && h("div", {
                      style: {
                        fontSize: "12px", color: "#475569", lineHeight: 1.5,
                        display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden",
                      },
                    }, "验收点：" + expList.slice(0, 2).join("；")),
                    h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", fontSize: "11.5px", color: "#059669", fontWeight: 600, paddingTop: "4px", borderTop: "1px dashed #e2e8f0" } },
                      h("span", null, "✓ 含 " + (expList.length || 1) + " 条验收点"),
                      feat.sourceEngine === "deepseek-harness-agent" && h("span", {
                        style: { fontSize: "10.5px", fontWeight: 700, padding: "0 6px", borderRadius: "999px", background: "#f3e8ff", color: "#1D4ED8", border: "1px solid #d8b4fe" },
                      }, " DeepSeek")));
                }))
                : activeState === "running"
                  ? h("div", { className: "qa-info" },
                    h("strong", null, "正在后台提取「" + activeTitle + "」的可测功能…"),
                    h("p", { className: "qa-muted", style: { fontSize: "12px" } }, "多个子智能体正并发分析页面，请稍候。"))
                  : h("p", { className: "qa-muted" }, "当前页面暂未识别到可操作的功能模块。")))));
    }

    const batchStates = { queued: "排队中", pending: "排队中", running: "运行中", writing: "编写中", validating: "校验中", complete: "已保存", failed: "失败" };

    function CaseBatch({ batch }) {
      const { status, failedPhase } = batch;
      const writing = status === "writing" ? "running" : status === "failed" && failedPhase === "writing" ? "failed"
        : status === "validating" || status === "complete" || failedPhase === "validating" ? "complete" : "pending";
      const validation = status === "validating" ? "running" : status === "failed" && failedPhase === "validating" ? "failed"
        : status === "complete" ? "complete" : "pending";
      const saved = status === "complete" ? "complete" : "pending";
      const features = Array.isArray(batch.features) ? batch.features : [];
      const stages = [
        ["input", "所选验收要求", "complete", (batch.criteriaCount ?? 0) + " 条"],
        ["writing", "模型编写", writing, status === "failed" && !failedPhase ? "见批次诊断" : stepStates[writing]],
        ["validation", "程序校验", validation, stepStates[validation]],
        ["saved", "用例保存", saved, saved === "complete" ? (batch.caseCount ?? 0) + " 条已保存" : "待保存"],
      ];
      return h("li", { "data-case-batch": batch.index, "data-state": status },
        h("div", { className: "qa-run-heading" }, h("h3", null, batch.label || "批次 " + batch.index),
          h("span", { className: "qa-page-state", "data-state": status }, batchStates[status])),
        h("ol", { className: "qa-batch-stages", "aria-label": "批次处理步骤" }, stages.map(([id, title, state, detail]) =>
          h("li", { key: id, "data-case-batch-stage": id, "data-state": state }, h("strong", null, title),
            h("span", { className: "qa-step-state", "data-state": state }, detail)))),
        features.length > 0 && h("details", { className: "qa-batch-features" },
          h("summary", null, "输入 · " + features.length + " 项功能"), h("ul", null, features.map((feature, index) =>
            h("li", { key: index }, typeof feature === "string" ? feature : feature.label ?? feature.name ?? feature.id)))),
        batch.detail && h("p", { className: status === "failed" ? "qa-error" : "qa-muted" }, batch.detail),
        h(DiagnosticIssues, { issues: batch.issues }));
    }

    function CaseBatchProgress({ job, busy, onRetry, onResults }) {
      const batches = job.caseBatches?.batches ?? [];
      const retryable = job.caseBatches?.retryable;
      if (!batches.length && !retryable) return null;
      const saved = batches.filter(batch => batch.status === "complete").length;
      const failed = batches.filter(batch => batch.status === "failed").length;
      const count = job.casePlan?.cases?.length ?? 0;
      return h("section", { className: "qa-list", "aria-label": "用例批次进度", "data-case-batches": "" },
        h("div", { className: "qa-result-title" }, h("h3", null, "用例批次"),
          h("div", { className: "qa-row" },
            count > 0 && h("button", { type: "button", onClick: onResults }, "查看已保存用例"),
            retryable && h("button", { type: "button", className: "qa-primary", "data-case-retry": "", disabled: busy,
              onClick: () => void onRetry() }, "重试未完成批次"))),
        h("p", { className: "qa-muted", role: "status" },
          (batches.length ? "已保存 " + saved + " / " + batches.length + " 批 · " : "") + count + " 条已保存用例"
          + (failed ? " · " + failed + " 批待处理" : "")),
        batches.length > 0 && h("ul", { className: "qa-run-list" }, batches.map(batch => h(CaseBatch, { key: batch.index, batch }))));
    }

    function openInBrowserDirectoryPicker(initialPath = "") {
      return new Promise(resolve => {
        const overlay = document.createElement("div");
        overlay.setAttribute("data-dumate-qaw", "true");
        overlay.className = "qa-case-page";
        overlay.style.cssText = "position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:18px;background:rgba(15,23,42,.52);backdrop-filter:blur(2px);";

        const modal = document.createElement("div");
        modal.style.cssText = "display:flex;flex-direction:column;width:min(720px,95vw);height:min(560px,86vh);background:#fff;border:1px solid #dce3ee;border-radius:14px;box-shadow:0 20px 48px rgba(0,0,0,.28);overflow:hidden;color:#1c2636;font-size:13.5px;";
        overlay.appendChild(modal);

        let currentPath = initialPath || "";
        let parentPath = null;

        function cleanup(result) {
          overlay.remove();
          resolve(result);
        }

        overlay.addEventListener("click", e => {
          if (e.target === overlay) cleanup(null);
        });

        modal.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid #e2e8f0;background:#f8fafc;">
            <div>
              <strong style="font-size:15.5px;"> 选择本地项目或保存目录</strong>
              <div style="font-size:12px;color:#64748b;margin-top:2px;">可直接粘贴完整路径，或在下方点击盘符与文件夹逐级浏览</div>
            </div>
            <button type="button" data-dir-close style="min-height:30px;padding:4px 10px;border:1px solid #CBD5E1;border-radius:7px;background:#fff;cursor:pointer;">关闭 ✕</button>
          </div>
          <div style="padding:12px 18px;border-bottom:1px solid #e2e8f0;display:grid;gap:8px;background:#fff;">
            <div style="display:flex;gap:8px;align-items:center;">
              <input type="text" data-dir-input placeholder="直接输入或粘贴本地目录路径，例如 D:\\projects\\my-web-app" style="flex:1;min-height:36px;padding:6px 10px;border:1px solid #93c5fd;border-radius:8px;font:inherit;" />
              <button type="button" data-dir-go style="min-height:36px;padding:6px 12px;border:1px solid #CBD5E1;border-radius:8px;background:#f8fafc;cursor:pointer;font-weight:600;">跳转浏览</button>
              <button type="button" data-dir-up style="min-height:36px;padding:6px 12px;border:1px solid #CBD5E1;border-radius:8px;background:#fff;cursor:pointer;font-weight:600;">↑ 上一级</button>
            </div>
            <div data-dir-drives style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:12px;"></div>
          </div>
          <div data-dir-list style="flex:1;min-height:0;overflow-y:auto;padding:10px 18px;display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px;align-content:start;background:#fbfcfe;"></div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 18px;border-top:1px solid #e2e8f0;background:#f8fafc;">
            <div style="min-width:0;flex:1;font-size:12px;color:#475569;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
              当前选定：<b data-dir-current style="color:#0f172a;">正在读取…</b>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" data-dir-cancel style="min-height:36px;padding:6px 14px;border:1px solid #CBD5E1;border-radius:8px;background:#fff;cursor:pointer;">取消</button>
              <button type="button" data-dir-confirm style="min-height:36px;padding:6px 18px;border:1px solid #245fce;border-radius:8px;background:#245fce;color:#fff;font-weight:650;cursor:pointer;">✓ 确认选择此目录</button>
            </div>
          </div>
        `;

        const inputEl = modal.querySelector("[data-dir-input]");
        const drivesEl = modal.querySelector("[data-dir-drives]");
        const listEl = modal.querySelector("[data-dir-list]");
        const curEl = modal.querySelector("[data-dir-current]");
        const upBtn = modal.querySelector("[data-dir-up]");

        async function loadDir(targetPath = "") {
          listEl.innerHTML = `<div style="color:#64748b;padding:12px;">正在读取目录…</div>`;
          try {
            const res = await fetch(ROUTE + "?browseDir=" + encodeURIComponent(targetPath), { credentials: "same-origin" });
            const data = await res.json();
            currentPath = data.current || targetPath;
            parentPath = data.parent || null;
            inputEl.value = currentPath;
            curEl.textContent = currentPath;
            upBtn.disabled = !parentPath;

            drivesEl.innerHTML = `<span style="color:#64748b;font-weight:600;">磁盘驱动器：</span>`;
            for (const d of data.drives || []) {
              const btn = document.createElement("button");
              btn.type = "button";
              const active = currentPath.toUpperCase().startsWith(d.toUpperCase());
              btn.style.cssText = `min-height:26px;padding:2px 10px;border-radius:6px;border:1px solid ${active ? "#245fce" : "#CBD5E1"};background:${active ? "#245fce" : "#fff"};color:${active ? "#fff" : "#1e293b"};font-weight:600;cursor:pointer;font-size:12px;`;
              btn.textContent = "💽 " + d;
              btn.addEventListener("click", () => void loadDir(d));
              drivesEl.appendChild(btn);
            }

            listEl.innerHTML = "";
            if (!data.folders?.length) {
              listEl.innerHTML = `<div style="grid-column:1/-1;color:#64748b;padding:16px;text-align:center;">该目录下没有子文件夹，可直接点击右下角「✓ 确认选择此目录」</div>`;
            } else {
              for (const folder of data.folders) {
                const item = document.createElement("button");
                item.type = "button";
                item.style.cssText = "display:flex;align-items:center;gap:8px;padding:8px 11px;border:1px solid #e2e8f0;border-radius:8px;background:#fff;text-align:left;cursor:pointer;font:inherit;font-size:12.5px;overflow:hidden;";
                item.innerHTML = `<span style="font-size:16px;flex:none;">📁</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;"></span>`;
                item.querySelector("span:last-child").textContent = folder.name;
                item.title = folder.path;
                item.addEventListener("click", () => void loadDir(folder.path));
                listEl.appendChild(item);
              }
            }
          } catch {
            listEl.innerHTML = `<div style="grid-column:1/-1;color:#b91c1c;padding:12px;">无法读取该路径，请检查路径是否存在。</div>`;
          }
        }

        modal.querySelector("[data-dir-close]").addEventListener("click", () => cleanup(null));
        modal.querySelector("[data-dir-cancel]").addEventListener("click", () => cleanup(null));
        modal.querySelector("[data-dir-go]").addEventListener("click", () => void loadDir(inputEl.value.trim()));
        upBtn.addEventListener("click", () => { if (parentPath) void loadDir(parentPath); });
        inputEl.addEventListener("keydown", e => {
          if (e.key === "Enter") {
            e.preventDefault();
            void loadDir(inputEl.value.trim());
          }
        });
        modal.querySelector("[data-dir-confirm]").addEventListener("click", () => {
          const val = inputEl.value.trim() || currentPath;
          cleanup(val || null);
        });

        document.body.appendChild(overlay);
        void loadDir(initialPath);
      });
    }

    function ProjectSource({ data, source, archive, busy, chooseLocal, chooseArchive, useWorkspace, clearArchive, onAddDirectPath }) {
      const fileInput = useRef(null);
      const inputId = useId();
      const [manualPath, setManualPath] = useState("");
      function choice(kind, label, description, glyph, selected, action) {
        const descriptionId = inputId + "-" + kind;
        return h("button", { type: "button", className: "qa-source-choice", "aria-label": label,
          "aria-describedby": descriptionId, "aria-pressed": selected, disabled: busy, onClick: action },
          h("span", { className: "qa-source-glyph", "data-kind": kind, "aria-hidden": true }, glyph),
          h("span", null, h("strong", null, label), h("small", { id: descriptionId, className: "qa-muted" }, description)),
          h("span", { className: "qa-source-indicator", "aria-hidden": true }, selected ? "已选" : "›"));
      }
      return h("fieldset", { className: "qa-project-source" },
        h("legend", null, "项目来源"),
        h("div", { className: "qa-source-grid" },
          choice("local", "选择本地项目", "点击弹出文件夹浏览器 · 只读扫描", null, Boolean(source && !archive), chooseLocal),
          choice("zip", "上传项目 ZIP", "选择压缩包 · 最大 1 GiB", "↑", Boolean(archive), () => fileInput.current?.click())),
        h("input", { type: "file", accept: ".zip,application/zip", ref: fileInput, hidden: true,
          onChange: event => {
            const file = event.currentTarget.files[0];
            event.currentTarget.value = "";
            if (file) chooseArchive(file);
          } }),
        (archive || source) && h("div", { className: "qa-source-selected" },
          h("div", { className: "qa-row", style: { gap: "8px", flexWrap: "nowrap", overflow: "hidden" } },
            h("strong", { style: { whiteSpace: "nowrap", fontSize: "12.5px" } }, archive ? ("已选压缩包：" + archive.name) : ("当前所选项目：" + source.title)),
            !archive && h("code", { style: { display: "inline", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, source.path)),
          archive ? h("button", { type: "button", disabled: busy, onClick: clearArchive }, "移除 ZIP")
            : h("div", { className: "qa-row", style: { justifyContent: "flex-end", flexWrap: "nowrap" } },
              h("button", { type: "button", disabled: busy, style: { flex: "none", whiteSpace: "nowrap" }, onClick: chooseLocal }, " 浏览更换目录…"),
              data.workspaces.length > 1 && h(Fragment, null,
                h("label", { htmlFor: inputId, className: "qa-muted", style: { whiteSpace: "nowrap", fontSize: "12px" } }, "或切换已添加："),
                h("select", { id: inputId, value: source.id, disabled: busy, style: { flex: "1 1 180px", maxWidth: "320px" },
                  onChange: event => useWorkspace(event.target.value) },
                  data.workspaces.map(item => h("option", { key: item.id, value: item.id }, item.title + " (" + item.path + ")")))))),
        onAddDirectPath && h("div", { className: "qa-row", style: { marginTop: "2px" } },
          h("input", { type: "text", value: manualPath, disabled: busy,
            placeholder: "或者直接在此粘贴新系统的本地文件夹路径（如 D:\\projects\\my-web-app）…",
            style: { flex: "1 1 280px", minHeight: "32px", fontSize: "12px" },
            onChange: e => setManualPath(e.target.value) }),
          h("button", { type: "button", disabled: busy || !manualPath.trim(), style: { minHeight: "32px", fontSize: "12px" }, onClick: () => {
            const p = manualPath.trim();
            if (p) {
              setManualPath("");
              onAddDirectPath(p);
            }
          } }, "直接加载此路径")));
    }

    const MODEL_PRESETS = [
      { label: "龙猫 LongCat", name: "龙猫 LongCat-Flash", baseUrl: "https://api.longcat.chat/openai/v1", model: "LongCat-Flash-Chat" },
      { label: "DeepSeek", name: "DeepSeek-Chat", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
      { label: "OpenAI", name: "OpenAI GPT-4o", baseUrl: "https://api.openai.com/v1", model: "gpt-4o" },
      { label: "Kimi", name: "Kimi Moonshot", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-32k" },
      { label: "通义千问 Qwen", name: "通义千问 Qwen-Plus", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
      { label: "本地 Ollama", name: "本地 Ollama", baseUrl: "http://127.0.0.1:11434/v1", model: "qwen2.5:14b" },
    ];

    function formatTokenNumber(value) {
      const n = Number(value || 0);
      return Number.isFinite(n) ? Math.max(0, Math.floor(n)).toLocaleString("zh-CN") : "0";
    }

    function formatTokenUsage(usage) {
      const prompt = Number(usage?.promptTokens || 0);
      const completion = Number(usage?.completionTokens || 0);
      const total = Number(usage?.totalTokens || 0);
      const count = Number(usage?.requestCount || 0);
      if (count <= 0 && total <= 0) {
        return "累计消耗：0 Tokens（尚无调用记录）";
      }
      return "累计消耗：" + formatTokenNumber(total) + " Tokens（输入 "
        + formatTokenNumber(prompt) + " / 输出 " + formatTokenNumber(completion)
        + " · " + formatTokenNumber(count) + " 次调用）";
    }

    function announceModels(data) {
      window.dispatchEvent(new CustomEvent(MODELS_UPDATED, { detail: data }));
    }

    function useCustomModels() {
      const [modelState, setModelState] = useState({
        activeModelId: "",
        activeModel: null,
        models: [],
        defaultUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, requestCount: 0, lastUsedAt: null },
      });
      const [loading, setLoading] = useState(true);
      const [error, setError] = useState("");

      const refresh = async (signal) => {
        try {
          const data = await request(undefined, signal, "?customModels=1");
          if (signal?.aborted) return;
          setModelState(data);
          setError("");
          return data;
        } catch (failure) {
          if (signal?.aborted) return;
          setError(failure.message);
          return null;
        } finally {
          if (!signal?.aborted) setLoading(false);
        }
      };

      useEffect(() => {
        const controller = new AbortController();
        const onUpdate = event => {
          if (event.detail && typeof event.detail === "object") {
            setModelState(event.detail);
            setError("");
            setLoading(false);
          } else {
            void refresh();
          }
        };
        window.addEventListener(MODELS_UPDATED, onUpdate);
        void refresh(controller.signal);
        return () => {
          controller.abort();
          window.removeEventListener(MODELS_UPDATED, onUpdate);
        };
      }, []);

      return { modelState, loading, error, refresh };
    }

    function CustomModelHub({ compact = false }) {
      const { modelState, loading, error: loadError, refresh } = useCustomModels();
      const [showForm, setShowForm] = useState(false);
      const [editingId, setEditingId] = useState("");
      const [editingHasKey, setEditingHasKey] = useState(false);
      const [editingKeyMasked, setEditingKeyMasked] = useState("");
      const [name, setName] = useState("");
      const [baseUrl, setBaseUrl] = useState("");
      const [apiKey, setApiKey] = useState("");
      const [clearApiKey, setClearApiKey] = useState(false);
      const [showKey, setShowKey] = useState(false);
      const [modelId, setModelId] = useState("");
      const [activateOnSave, setActivateOnSave] = useState(true);
      const [saving, setSaving] = useState(false);
      const [formError, setFormError] = useState("");
      const [notice, setNotice] = useState("");
      const [formTest, setFormTest] = useState(null);
      const [testingForm, setTestingForm] = useState(false);
      const [cardTests, setCardTests] = useState({});
      const [testingId, setTestingId] = useState("");
      const [busyId, setBusyId] = useState("");
      const [confirmDeleteId, setConfirmDeleteId] = useState("");

      const activeModel = modelState.activeModel;
      const models = modelState.models || [];
      const defaultUsage = modelState.defaultUsage;

      function openCreateForm(preset = null) {
        setEditingId("");
        setEditingHasKey(false);
        setEditingKeyMasked("");
        setName(preset ? preset.name : "");
        setBaseUrl(preset ? preset.baseUrl : "");
        setApiKey("");
        setClearApiKey(false);
        setShowKey(false);
        setModelId(preset ? preset.model : "");
        setActivateOnSave(true);
        setFormError("");
        setFormTest(null);
        setShowForm(true);
      }

      function openEditForm(item) {
        setEditingId(item.id);
        setEditingHasKey(Boolean(item.hasApiKey));
        setEditingKeyMasked(item.apiKeyMasked || "");
        setName(item.name);
        setBaseUrl(item.baseUrl);
        setApiKey("");
        setClearApiKey(false);
        setShowKey(false);
        setModelId(item.model);
        setActivateOnSave(Boolean(item.active));
        setFormError("");
        setFormTest(null);
        setShowForm(true);
      }

      async function handleSave(event) {
        event.preventDefault();
        setSaving(true);
        setFormError("");
        setNotice("");
        try {
          const payload = {
            action: "saveCustomModel",
            id: editingId || undefined,
            name: name.trim(),
            baseUrl: baseUrl.trim(),
            model: modelId.trim(),
            apiKey: apiKey.trim(),
            clearApiKey: editingId ? clearApiKey : false,
            active: activateOnSave,
          };
          const updated = await request(payload);
          announceModels(updated);
          setShowForm(false);
          setEditingId("");
          setFormTest(null);
          setNotice("模型配置已保存" + (activateOnSave ? "并设为当前启用模型。" : "。"));
        } catch (failure) {
          setFormError(failure.message);
        } finally {
          setSaving(false);
        }
      }

      async function handleTestForm() {
        setTestingForm(true);
        setFormError("");
        setFormTest(null);
        try {
          const result = await request({
            action: "testModelConnection",
            id: editingId || undefined,
            baseUrl: baseUrl.trim(),
            apiKey: apiKey.trim(),
            clearApiKey: editingId ? clearApiKey : false,
            model: modelId.trim(),
          });
          setFormTest(result);
        } catch (failure) {
          setFormTest({ ok: false, latencyMs: 0, error: failure.message });
        } finally {
          setTestingForm(false);
        }
      }

      async function handleTestCard(item) {
        setTestingId(item.id);
        try {
          const result = await request({ action: "testModelConnection", id: item.id });
          setCardTests(prev => ({ ...prev, [item.id]: result }));
        } catch (failure) {
          setCardTests(prev => ({ ...prev, [item.id]: { ok: false, latencyMs: 0, error: failure.message } }));
        } finally {
          setTestingId("");
        }
      }

      async function handleToggleActive(id) {
        setBusyId(id || "__default__");
        setNotice("");
        try {
          const updated = await request({ action: "setActiveCustomModel", id });
          announceModels(updated);
          setNotice(id ? "已切换当前启用模型。" : "已切换回系统默认模型（Harness 内置设置）。");
        } catch (failure) {
          setFormError(failure.message);
        } finally {
          setBusyId("");
        }
      }

      async function handleDelete(id) {
        setBusyId(id);
        setNotice("");
        try {
          const updated = await request({ action: "deleteCustomModel", id });
          announceModels(updated);
          setConfirmDeleteId("");
          setCardTests(prev => {
            const next = { ...prev };
            delete next[id];
            return next;
          });
          if (editingId === id) setShowForm(false);
          setNotice("已删除该模型配置及其累计 Token 统计。");
        } catch (failure) {
          setFormError(failure.message);
        } finally {
          setBusyId("");
        }
      }

      return h("div", { className: "qa-model-hub", "data-dumate-model-hub": "" },
        h("div", { className: "qa-model-banner" },
          h("div", { style: { display: "grid", gap: "2px", minWidth: 0 } },
            h("strong", { style: { fontSize: "13.5px" } },
              activeModel
                ? ("🟢 当前模型：" + activeModel.name + "（" + activeModel.model + "）")
                : "️ 当前模型：系统默认（Harness 内置设置）"),
            h("span", { className: "qa-muted", style: { fontSize: "12px" } },
              activeModel
                ? formatTokenUsage(activeModel.usage)
                : ("支持任意 OpenAI 兼容接口（龙猫 LongCat、DeepSeek、OpenAI、Kimi、Qwen、本地 Ollama 等）"
                  + ((defaultUsage?.requestCount > 0 || defaultUsage?.totalTokens > 0)
                    ? (" · 系统默认" + formatTokenUsage(defaultUsage)) : "")))),
          h("div", { className: "qa-row" },
            activeModel && h("button", {
              type: "button",
              disabled: Boolean(busyId),
              style: { minHeight: "30px", fontSize: "12px" },
              onClick: () => void handleToggleActive(""),
            }, "切回系统默认"),
            h("button", {
              type: "button",
              disabled: loading,
              style: { minHeight: "30px", fontSize: "12px" },
              onClick: () => void refresh(),
            }, "刷新用量"),
            h("button", {
              type: "button",
              className: "qa-primary",
              style: { minHeight: "30px", fontSize: "12px" },
              onClick: () => openCreateForm(),
            }, "+ 新增自定义模型"))),

        notice && h("p", { role: "status", style: { margin: 0, fontSize: "12.5px", color: "#047857" } }, notice),
        h(ErrorMessage, null, loadError || (!showForm ? formError : "")),

        showForm && h("form", { className: "qa-model-form", onSubmit: handleSave },
          h("div", { className: "qa-row", style: { justifyContent: "space-between" } },
            h("strong", { style: { fontSize: "13.5px" } }, editingId ? "编辑自定义模型配置" : "新增自定义模型配置（OpenAI 兼容）"),
            !editingId && h("div", { className: "qa-model-presets" },
              MODEL_PRESETS.map(preset => h("button", {
                key: preset.label,
                type: "button",
                className: "qa-model-preset-btn",
                onClick: () => {
                  setName(preset.name);
                  setBaseUrl(preset.baseUrl);
                  setModelId(preset.model);
                  setFormTest(null);
                },
              }, preset.label)))),
          h("div", { className: "qa-model-form-grid" },
            h("div", { className: "qa-model-field" },
              h("label", null, "自定义显示名称 *"),
              h("input", {
                type: "text",
                required: true,
                maxLength: 80,
                value: name,
                placeholder: "例如：龙猫 LongCat-Flash / DeepSeek-Chat",
                onChange: e => setName(e.target.value),
              })),
            h("div", { className: "qa-model-field" },
              h("label", null, "模型 ID（Model ID）*"),
              h("input", {
                type: "text",
                required: true,
                maxLength: 120,
                value: modelId,
                placeholder: "例如：LongCat-Flash-Chat / deepseek-chat",
                onChange: e => setModelId(e.target.value),
              }))),
          h("div", { className: "qa-model-field" },
            h("label", null, "API 地址（Base URL）*"),
            h("input", {
              type: "url",
              required: true,
              maxLength: 500,
              value: baseUrl,
              placeholder: "例如：https://api.longcat.chat/openai/v1（自动补全 /chat/completions）",
              onChange: e => setBaseUrl(e.target.value),
            })),
          h("div", { className: "qa-model-field" },
            h("div", { className: "qa-row", style: { justifyContent: "space-between" } },
              h("label", null, "API Key（本地 Ollama 可留空）"),
              h("div", { className: "qa-row", style: { gap: "8px" } },
                editingId && editingHasKey && h("label", { style: { display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "11.5px", fontWeight: 400 } },
                  h("input", {
                    type: "checkbox",
                    checked: clearApiKey,
                    style: { width: "auto", minHeight: "auto" },
                    onChange: e => setClearApiKey(e.target.checked),
                  }), "清空已保存密钥"),
                h("button", {
                  type: "button",
                  style: { minHeight: "24px", padding: "1px 8px", fontSize: "11.5px" },
                  onClick: () => setShowKey(v => !v),
                }, showKey ? "隐藏" : "显示"))),
            h("input", {
              type: showKey ? "text" : "password",
              maxLength: 500,
              autoComplete: "off",
              disabled: clearApiKey,
              value: apiKey,
              placeholder: editingId && editingHasKey
                ? ("已保存密钥（" + editingKeyMasked + "），留空则保持不变")
                : "sk-...（安全保存在本地 runtime/harness-home/dumate-models.json）",
              onChange: e => setApiKey(e.target.value),
            })),
          h("label", { style: { display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12.5px", cursor: "pointer" } },
            h("input", {
              type: "checkbox",
              checked: activateOnSave,
              style: { width: "auto", minHeight: "auto" },
              onChange: e => setActivateOnSave(e.target.checked),
            }),
            "保存后立即设为当前启用模型（用例生成优先使用该模型）"),
          formTest && h("div", { className: "qa-model-diag", "data-ok": String(Boolean(formTest.ok)) },
            formTest.ok
              ? ("✅ 连接成功 · " + formTest.latencyMs + " ms · 模型 " + (formTest.model || modelId) + (formTest.reply ? (" · 回复：" + formTest.reply) : ""))
              : ("❌ 连接失败" + (formTest.latencyMs ? (" · " + formTest.latencyMs + " ms") : "") + " · " + (formTest.error || "未知错误"))),
          h(ErrorMessage, null, formError),
          h("div", { className: "qa-row", style: { justifyContent: "flex-end" } },
            h("button", {
              type: "button",
              disabled: saving || testingForm || !baseUrl.trim() || !modelId.trim(),
              onClick: () => void handleTestForm(),
            }, testingForm ? "测试连接中…" : "🔌 测试连接"),
            h("button", {
              type: "button",
              disabled: saving,
              onClick: () => { setShowForm(false); setFormError(""); setFormTest(null); },
            }, "取消"),
            h("button", {
              type: "submit",
              className: "qa-primary",
              disabled: saving || !name.trim() || !baseUrl.trim() || !modelId.trim(),
            }, saving ? "保存中…" : "保存配置"))),

        loading && models.length === 0
          ? h("p", { className: "qa-muted", style: { margin: 0, fontSize: "12.5px" } }, "正在加载自定义模型配置…")
          : models.length === 0
            ? h("div", { className: "qa-info", style: { display: "grid", gap: "6px" } },
              h("strong", { style: { fontSize: "13px" } }, "尚未添加自定义模型"),
              h("p", { className: "qa-muted", style: { margin: 0, fontSize: "12px" } },
                "点击上方「+ 新增自定义模型」即可接入 龙猫 LongCat、DeepSeek、OpenAI、Kimi、通义千问或本地 Ollama 等任意 OpenAI 兼容接口，并实时测试连接与永久追踪累计 Token 消耗。"))
            : h("div", { className: "qa-model-cards" },
              models.map(item => {
                const diag = cardTests[item.id];
                const isTesting = testingId === item.id;
                const isBusy = busyId === item.id;
                const confirmingDelete = confirmDeleteId === item.id;
                return h("article", {
                  key: item.id,
                  className: "qa-model-card",
                  "data-active": String(Boolean(item.active)),
                },
                  h("div", { className: "qa-model-card-head" },
                    h("div", { style: { display: "grid", gap: "4px", minWidth: 0, flex: "1 1 240px" } },
                      h("div", { className: "qa-row", style: { gap: "8px" } },
                        h("strong", { style: { fontSize: "14px" } }, item.name),
                        item.active && h("span", {
                          className: "qa-status-badge",
                          "data-state": "complete",
                        }, "当前启用")),
                      h("div", { className: "qa-model-meta" },
                        h("span", null, "模型 ID：", h("code", null, item.model)),
                        h("span", null, "API：", h("code", null, item.baseUrl)),
                        h("span", null, "Key：", h("code", null, item.hasApiKey ? item.apiKeyMasked : "无（免鉴权）")))),
                    h("div", { className: "qa-row", style: { gap: "6px" } },
                      h("button", {
                        type: "button",
                        className: item.active ? undefined : "qa-primary",
                        disabled: isBusy,
                        style: { minHeight: "28px", padding: "2px 10px", fontSize: "12px" },
                        onClick: () => void handleToggleActive(item.active ? "" : item.id),
                      }, item.active ? "停用（切回默认）" : "设为当前模型"),
                      h("button", {
                        type: "button",
                        disabled: isTesting || isBusy,
                        style: { minHeight: "28px", padding: "2px 10px", fontSize: "12px" },
                        onClick: () => void handleTestCard(item),
                      }, isTesting ? "测试中…" : "🔌 测试连接"),
                      h("button", {
                        type: "button",
                        disabled: isBusy,
                        style: { minHeight: "28px", padding: "2px 10px", fontSize: "12px" },
                        onClick: () => openEditForm(item),
                      }, "编辑"),
                      !confirmingDelete && h("button", {
                        type: "button",
                        disabled: isBusy,
                        style: { minHeight: "28px", padding: "2px 10px", fontSize: "12px", color: "#b91c1c", borderColor: "#fca5a5" },
                        onClick: () => setConfirmDeleteId(item.id),
                      }, "删除"))),

                  h("div", { className: "qa-model-usage" },
                    h("strong", { style: { fontWeight: 600, color: "#1e3a8a" } }, " " + formatTokenUsage(item.usage)),
                    h("span", { className: "qa-muted", style: { fontSize: "11.5px" } },
                      item.usage?.lastUsedAt
                        ? ("最近调用：" + new Date(item.usage.lastUsedAt).toLocaleString("zh-CN"))
                        : "永久累计 · 仅删除此卡片时清空")),

                  diag && h("div", { className: "qa-model-diag", "data-ok": String(Boolean(diag.ok)) },
                    diag.ok
                      ? ("✅ 连接成功 · " + diag.latencyMs + " ms · 模型 " + (diag.model || item.model) + (diag.reply ? (" · 回复：" + diag.reply) : ""))
                      : ("❌ 连接失败" + (diag.latencyMs ? (" · " + diag.latencyMs + " ms") : "") + " · " + (diag.error || "未知错误"))),

                  confirmingDelete && h("div", {
                    className: "qa-row",
                    style: { justifyContent: "space-between", padding: "8px 10px", borderRadius: "8px", background: "#fef2f2", border: "1px solid #fecaca" },
                  },
                    h("span", { style: { fontSize: "12px", color: "#991b1b" } },
                      "确认删除「" + item.name + "」？该模型的配置与永久累计 Token 记录将一并删除且无法恢复。"),
                    h("div", { className: "qa-row", style: { gap: "6px" } },
                      h("button", {
                        type: "button",
                        disabled: isBusy,
                        style: { minHeight: "26px", fontSize: "12px" },
                        onClick: () => setConfirmDeleteId(""),
                      }, "取消"),
                      h("button", {
                        type: "button",
                        disabled: isBusy,
                        style: { minHeight: "26px", fontSize: "12px", background: "#dc2626", color: "#fff", borderColor: "#dc2626" },
                        onClick: () => void handleDelete(item.id),
                      }, isBusy ? "删除中…" : "确认删除"))));
              })));
    }

    function HarnessModelToolsCard() {
      const [pool, setPool] = useState(null);
      const [loading, setLoading] = useState(true);
      const [loadError, setLoadError] = useState("");
      const [testingId, setTestingId] = useState("");
      const [testResults, setTestResults] = useState({});
      const [savingBusy, setSavingBusy] = useState(false);
      const [notice, setNotice] = useState("");
      const [showAddForm, setShowAddForm] = useState(false);
      const [editingId, setEditingId] = useState("");
      const [formName, setFormName] = useState("");
      const [formBaseUrl, setFormBaseUrl] = useState("");
      const [formApiKey, setFormApiKey] = useState("");
      const [formModel, setFormModel] = useState("");
      const [formTokenLimit, setFormTokenLimit] = useState("");
      const [formQuotaReset, setFormQuotaReset] = useState("none");
      const [formTesting, setFormTesting] = useState(false);
      const [formTestMsg, setFormTestMsg] = useState(null);
      const [renamingDefault, setRenamingDefault] = useState(false);
      const [defaultAlias, setDefaultAlias] = useState("");
      const [quotaEditingId, setQuotaEditingId] = useState("");
      const [quotaInputVal, setQuotaInputVal] = useState("");
      const [quotaInputReset, setQuotaInputReset] = useState("none");

      async function reload(forceBalance = false) {
        setLoading(true);
        setLoadError("");
        try {
          const query = forceBalance ? "?harnessModels=1&refreshBalance=1" : "?harnessModels=1";
          const data = await request(undefined, undefined, query);
          setPool(data);
        } catch (err) {
          setLoadError(err?.message || "读取模型面板失败。");
        } finally {
          setLoading(false);
        }
      }

      useEffect(() => { void reload(); }, []);

      async function runCardTest(card) {
        setTestingId(card.id);
        setTestResults(prev => ({ ...prev, [card.id]: { pending: true } }));
        try {
          const res = await request({
            action: "testModelAccount",
            id: card.id,
            provider: card.provider,
            model: card.model,
          });
          setTestResults(prev => ({ ...prev, [card.id]: res }));
          void reload();
        } catch (err) {
          setTestResults(prev => ({ ...prev, [card.id]: { ok: false, error: err?.message || "连接测试失败" } }));
        } finally {
          setTestingId("");
        }
      }

      async function toggleCard(card, nextEnabled) {
        setSavingBusy(true);
        setNotice("");
        try {
          const data = await request({ action: "toggleModelAccount", id: card.id, enabled: nextEnabled });
          setPool(data);
        } catch (err) {
          setLoadError(err?.message || "切换模型启用状态失败。");
        } finally {
          setSavingBusy(false);
        }
      }

      async function applySmart(payload, msg) {
        setSavingBusy(true);
        setNotice("");
        setLoadError("");
        try {
          const data = await request({ action: "smartConfigurePool", ...payload });
          setPool(data);
          if (msg) setNotice(msg);
        } catch (err) {
          setLoadError(err?.message || "更新调度配置失败。");
        } finally {
          setSavingBusy(false);
        }
      }

      function openAddForm(card = null) {
        setFormTestMsg(null);
        setLoadError("");
        if (card) {
          setEditingId(card.id);
          setFormName(card.name || "");
          setFormBaseUrl(card.baseUrl || "");
          setFormApiKey("");
          setFormModel(card.model || "");
          setFormTokenLimit(card.tokenLimit > 0 ? String(card.tokenLimit) : "");
          setFormQuotaReset(card.quotaReset || "none");
        } else {
          setEditingId("");
          setFormName("");
          setFormBaseUrl("");
          setFormApiKey("");
          setFormModel("");
          setFormTokenLimit("");
          setFormQuotaReset("none");
        }
        setShowAddForm(true);
      }

      async function saveInlineQuota(card) {
        const parsedLimit = Math.max(0, Math.floor(Number(String(quotaInputVal || "").replace(/[,，\s]/g, "")) || 0));
        setSavingBusy(true);
        setLoadError("");
        try {
          let data;
          if (card.kind === "harness") {
            data = await request({
              action: "smartConfigurePool",
              harnessTokenLimit: parsedLimit,
              harnessQuotaReset: quotaInputReset,
            });
          } else {
            data = await request({
              action: "saveModelAccount",
              id: card.id,
              name: card.name,
              baseUrl: card.baseUrl,
              model: card.model,
              enabled: card.enabled,
              tokenLimit: parsedLimit,
              quotaReset: quotaInputReset,
            });
          }
          setPool(data);
          setQuotaEditingId("");
          setNotice(parsedLimit > 0
            ? ("已为「" + card.name + "」设置 Token 额度上限：" + parsedLimit.toLocaleString("zh-CN"))
            : ("已清除「" + card.name + "」的 Token 额度上限。"));
        } catch (err) {
          setLoadError(err?.message || "保存 Token 额度失败。");
        } finally {
          setSavingBusy(false);
        }
      }

      async function testDraftForm() {
        setFormTesting(true);
        setFormTestMsg(null);
        try {
          const res = await request({
            action: "testModelConnection",
            id: editingId || undefined,
            baseUrl: formBaseUrl.trim(),
            apiKey: formApiKey.trim(),
            model: formModel.trim(),
          });
          setFormTestMsg(res);
        } catch (err) {
          setFormTestMsg({ ok: false, error: err?.message || "连接测试失败" });
        } finally {
          setFormTesting(false);
        }
      }

      async function submitAccountForm(e) {
        e.preventDefault();
        setSavingBusy(true);
        setLoadError("");
        try {
          const data = await request({
            action: "saveModelAccount",
            id: editingId || undefined,
            name: formName.trim(),
            baseUrl: formBaseUrl.trim(),
            apiKey: formApiKey.trim() || undefined,
            model: formModel.trim(),
            tokenLimit: Math.max(0, Math.floor(Number(String(formTokenLimit || "").replace(/[,，\s]/g, "")) || 0)),
            quotaReset: formQuotaReset,
            enabled: true,
          });
          setPool(data);
          setShowAddForm(false);
          setEditingId("");
          setNotice(editingId ? "模型账号已更新并自动加入并发池。" : "新模型账号已添加并自动加入并发池。");
        } catch (err) {
          setLoadError(err?.message || "保存模型账号失败。");
        } finally {
          setSavingBusy(false);
        }
      }

      async function deleteCard(card) {
        if (!window.confirm("确认删除模型「" + card.name + "」？该模型的累计 Token 统计也会一并移除。")) return;
        setSavingBusy(true);
        setLoadError("");
        try {
          const data = await request({ action: "deleteModelAccount", id: card.id });
          setPool(data);
          setNotice("已删除模型「" + card.name + "」。");
        } catch (err) {
          setLoadError(err?.message || "删除模型失败。");
        } finally {
          setSavingBusy(false);
        }
      }

      const cards = pool?.cards || [];
      const concurrency = pool?.concurrency || 6;
      const crossReview = pool?.crossReview !== false;
      const enabledCount = pool?.enabledCount ?? cards.filter(c => c.enabled).length;
      const grandTotal = cards.reduce((sum, c) => sum + (c.usage?.totalTokens || 0), 0);

      return h("section", {
        "data-dumate-qaw": true,
        "data-dumate-harness-models-footer": "",
        className: "qa-mp-wrap",
      },
        h("style", null, styles),

        // 顶部标题栏
        h("div", { className: "qa-mp-header" },
          h("div", null,
            h("h3", { className: "qa-mp-title" }, "多模型并发池与交叉复核链路"),
            h("p", { className: "qa-mp-sub" },
              "统一管理所有模型账号；页面分析与用例生成自动多路并发，自检复核与评审自动切换不同模型交叉把关。")),
          h("div", { className: "qa-row", style: { gap: "8px" } },
            h("button", {
              type: "button",
              className: "qa-primary",
              style: { minHeight: "34px", fontSize: "13px", padding: "4px 14px", borderRadius: "8px" },
              onClick: () => openAddForm(null),
            }, "+ 添加模型账号"),
            h("button", {
              type: "button",
              disabled: loading,
              title: "刷新全部模型的官方余额、剩余 Token 与累计用量",
              style: { minHeight: "34px", fontSize: "12.5px", padding: "4px 12px", borderRadius: "8px" },
              onClick: () => void reload(true),
            }, loading ? "刷新中…" : "↻ 刷新"))),

        loadError && h(ErrorMessage, null, loadError),
        notice && h("div", {
          style: {
            padding: "9px 14px", borderRadius: "9px", fontSize: "12.5px",
            background: "#f0fdf4", border: "1px solid #bbf7d0", color: "#15803d",
          },
        }, "✓ " + notice),

        // 三栏整齐控制仪表条（并发数 | 交叉复核链路 | 一键分配与总计）
        h("div", { className: "qa-mp-toolbar" },
          // 栏 1：并发子智能体数
          h("div", { className: "qa-mp-tool-cell" },
            h("span", { className: "qa-mp-tool-label" }, "1. 子智能体并发总数（页面分析 + 用例生成）"),
            h("div", { className: "qa-row", style: { gap: "8px" } },
              h("select", {
                value: concurrency,
                disabled: savingBusy,
                "aria-label": "并发子智能体总数",
                style: { minHeight: "32px", fontSize: "13px", flex: 1, borderRadius: "8px" },
                onChange: e => void applySmart({ concurrency: Number(e.target.value) }, "已调整为 " + e.target.value + " 个子智能体并发。"),
              }, [1, 2, 3, 4, 6, 8, 10, 12].map(n =>
                h("option", { key: n, value: n }, n + " 个子智能体并发" + (n === 6 ? "（推荐）" : "")))),
              cards.length > 1 && h("button", {
                type: "button",
                disabled: savingBusy,
                style: { minHeight: "32px", fontSize: "12px", padding: "3px 10px", borderRadius: "8px", whiteSpace: "nowrap" },
                onClick: () => void applySmart({ mode: "all", concurrency }, "已一键启用全部 " + cards.length + " 个模型，智能均分驱动 " + concurrency + " 个子智能体。"),
              }, " 全启均分"))),

          // 栏 2：交叉复核 / 评审链路开关
          h("div", { className: "qa-mp-tool-cell" },
            h("span", { className: "qa-mp-tool-label" }, "2. 交叉自检与评审链路（多模型互审）"),
            h("div", { className: "qa-row", style: { justifyContent: "space-between", gap: "8px" } },
              h("label", {
                className: "qa-mp-switch",
                "data-on": String(crossReview),
              },
                h("input", {
                  type: "checkbox",
                  checked: crossReview,
                  disabled: savingBusy,
                  onChange: e => void applySmart({ crossReview: e.target.checked },
                    e.target.checked ? "已开启交叉自检与评审链路：复核/评审将自动切换为另一个模型执行。" : "已关闭交叉复核链路。"),
                }),
                crossReview ? "已开启交叉互审" : "已关闭交叉互审"),
              h("span", { style: { fontSize: "11.5px", color: enabledCount >= 2 ? "#15803d" : "#64748b" } },
                enabledCount >= 2 ? "✓ 双/多模型已就绪" : "启用 ≥2 个模型生效"))),

          // 栏 3：全池累计 Token 与当前状态
          h("div", { className: "qa-mp-tool-cell" },
            h("span", { className: "qa-mp-tool-label" }, "3. 全模型永久累计消耗"),
            h("div", { className: "qa-row", style: { justifyContent: "space-between", alignItems: "baseline" } },
              h("strong", { style: { fontSize: "18px", color: "#0f172a", fontVariantNumeric: "tabular-nums" } },
                grandTotal.toLocaleString("zh-CN")),
              h("span", { className: "qa-muted", style: { fontSize: "12px" } },
                "Tokens · 已启用 " + enabledCount + "/" + cards.length + " 个模型")))),

        // 实时链路状态提示条
        h("div", { className: "qa-mp-pipeline" },
          h("span", null, " " + (pool?.poolSummary || "正在读取模型调度状态…")),
          crossReview && enabledCount >= 2 && h("span", { style: { fontWeight: 600 } },
            "链路：模型 A 并行编写 ──▶ 校验未通过或评审阶段 ──▶ 自动切换模型 B 交叉自检与复核")),

        // 新增 / 编辑模型账号表单
        showAddForm && h("form", {
          onSubmit: submitAccountForm,
          className: "qa-mp-form",
        },
          h("div", { className: "qa-row", style: { justifyContent: "space-between" } },
            h("strong", { style: { fontSize: "14px", color: "#0f172a" } }, editingId ? "编辑模型账号" : "添加新模型账号（兼容 OpenAI 格式接口）"),
            h("button", { type: "button", style: { minHeight: "28px", fontSize: "12px" }, onClick: () => setShowAddForm(false) }, "取消")),
          h("div", { className: "qa-mp-form-grid" },
            h("label", { style: { display: "grid", gap: "5px", fontSize: "12.5px", fontWeight: 500 } },
              "显示名称",
              h("input", {
                type: "text", required: true, value: formName, placeholder: "例如：龙猫 2 号",
                style: { minHeight: "34px", borderRadius: "8px", border: "1px solid #CBD5E1", padding: "5px 11px", font: "inherit" },
                onChange: e => setFormName(e.target.value),
              })),
            h("label", { style: { display: "grid", gap: "5px", fontSize: "12.5px", fontWeight: 500 } },
              "模型 ID",
              h("input", {
                type: "text", required: true, value: formModel, placeholder: "例如：LongCat-2.5",
                style: { minHeight: "34px", borderRadius: "8px", border: "1px solid #CBD5E1", padding: "5px 11px", font: "inherit" },
                onChange: e => setFormModel(e.target.value),
              })),
            h("label", { style: { display: "grid", gap: "5px", fontSize: "12.5px", fontWeight: 500 } },
              "API Base URL",
              h("input", {
                type: "url", required: true, value: formBaseUrl, placeholder: "例如：https://api.longcat.chat/openai/v1",
                style: { minHeight: "34px", borderRadius: "8px", border: "1px solid #CBD5E1", padding: "5px 11px", font: "inherit" },
                onChange: e => setFormBaseUrl(e.target.value),
              })),
            h("label", { style: { display: "grid", gap: "5px", fontSize: "12.5px", fontWeight: 500 } },
              editingId ? "API Key（留空保持不变）" : "API Key",
              h("input", {
                type: "password", value: formApiKey, placeholder: editingId ? "不修改请留空" : "sk-...",
                style: { minHeight: "34px", borderRadius: "8px", border: "1px solid #CBD5E1", padding: "5px 11px", font: "inherit" },
                onChange: e => setFormApiKey(e.target.value),
              })),
            h("label", { style: { display: "grid", gap: "5px", fontSize: "12.5px", fontWeight: 500 } },
              "Token 额度上限（选填，留空不限）",
              h("input", {
                type: "number", min: 0, step: 10000, value: formTokenLimit, placeholder: "例如：5000000（500万 Tokens）",
                style: { minHeight: "34px", borderRadius: "8px", border: "1px solid #CBD5E1", padding: "5px 11px", font: "inherit" },
                onChange: e => setFormTokenLimit(e.target.value),
              })),
            h("label", { style: { display: "grid", gap: "5px", fontSize: "12.5px", fontWeight: 500 } },
              "额度统计周期",
              h("select", {
                value: formQuotaReset,
                style: { minHeight: "34px", borderRadius: "8px", border: "1px solid #CBD5E1", padding: "5px 11px", font: "inherit" },
                onChange: e => setFormQuotaReset(e.target.value),
              },
                h("option", { value: "none" }, "永久累计扣减"),
                h("option", { value: "daily" }, "每日自动重置"),
                h("option", { value: "monthly" }, "每月自动重置")))),
          formTestMsg && h("div", {
            style: { fontSize: "12.5px", color: formTestMsg.ok ? "#15803d" : "#b91c1c" },
          }, formTestMsg.ok
            ? ("✓ 测试连接成功（" + formTestMsg.latencyMs + " ms）· 回复：" + (formTestMsg.reply || "OK"))
            : ("✕ 测试连接失败：" + (formTestMsg.error || "未知错误"))),
          h("div", { className: "qa-row", style: { justifyContent: "flex-end", gap: "8px" } },
            h("button", {
              type: "button",
              disabled: formTesting || !formBaseUrl.trim() || !formModel.trim(),
              style: { minHeight: "32px", fontSize: "12.5px", borderRadius: "8px" },
              onClick: () => void testDraftForm(),
            }, formTesting ? "测试中…" : "🔌 测试连接"),
            h("button", {
              type: "submit",
              className: "qa-primary",
              disabled: savingBusy,
              style: { minHeight: "32px", fontSize: "12.5px", padding: "4px 16px", borderRadius: "8px" },
            }, savingBusy ? "保存中…" : "保存并加入并发池"))),

        // 整齐均匀的模型卡片网格
        cards.length === 0
          ? h("p", { className: "qa-muted", style: { fontSize: "13px", textAlign: "center", padding: "18px 0" } },
            "尚未检测到已配置模型，请点击右上角「+ 添加模型账号」或在上方配置主模型后刷新。")
          : h("div", { className: "qa-mp-grid" },
            cards.map(card => {
              const res = testResults[card.id];
              const isTesting = testingId === card.id;
              const u = card.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0, requestCount: 0 };
              return h("article", {
                key: card.id,
                className: "qa-mp-card",
                "data-model-card": card.id,
                "data-enabled": String(Boolean(card.enabled)),
              },
                // 1. 卡片头部：绿点 + 名称 + 参与并发开关
                h("div", { className: "qa-mp-card-head" },
                  h("div", { className: "qa-mp-card-name-wrap" },
                    h("span", { className: "qa-mp-dot", "aria-hidden": true }),
                    card.kind === "harness" && renamingDefault
                      ? h("div", { className: "qa-row", style: { gap: "6px" } },
                        h("input", {
                          type: "text", value: defaultAlias, placeholder: "如：龙猫",
                          style: { width: "130px", minHeight: "28px", borderRadius: "6px", border: "1px solid #93c5fd", padding: "2px 8px", fontSize: "13px" },
                          onChange: e => setDefaultAlias(e.target.value),
                        }),
                        h("button", {
                          type: "button", className: "qa-primary", style: { minHeight: "28px", fontSize: "12px", padding: "2px 8px" },
                          onClick: async () => {
                            await applySmart({ harnessDefaultLabel: defaultAlias.trim() }, "主模型显示名称已更新。");
                            setRenamingDefault(false);
                          },
                        }, "保存"),
                        h("button", {
                          type: "button", style: { minHeight: "28px", fontSize: "12px", padding: "2px 8px" },
                          onClick: () => setRenamingDefault(false),
                        }, "取消"))
                      : h("div", { className: "qa-row", style: { gap: "6px", minWidth: 0 } },
                        h("span", { className: "qa-mp-card-name", title: card.name }, card.name),
                        card.kind === "harness" && h("button", {
                          type: "button", title: "重命名显示名称（如改为 龙猫）",
                          style: { minHeight: "22px", padding: "0 6px", fontSize: "11px", borderRadius: "6px" },
                          onClick: () => { setDefaultAlias(card.name); setRenamingDefault(true); },
                        }, ""))),
                  h("label", {
                    className: "qa-mp-switch",
                    "data-on": String(Boolean(card.enabled)),
                  },
                    h("input", {
                      type: "checkbox",
                      checked: Boolean(card.enabled),
                      disabled: savingBusy,
                      onChange: e => void toggleCard(card, e.target.checked),
                    }),
                    card.enabled ? "已启用" : "未启用")),

                // 2. 元信息胶囊（模型 ID + 脱敏 Key）
                h("div", { className: "qa-mp-meta" },
                  h("span", { className: "qa-mp-pill" }, card.model),
                  card.apiKeyMasked && h("span", { className: "qa-mp-pill" }, card.apiKeyMasked),
                  card.kind === "harness" && h("span", { className: "qa-mp-pill" }, "主配置")),

                // 3. 三栏对齐 Token 消耗条
                h("div", { className: "qa-mp-stats" },
                  h("div", { className: "qa-mp-stat" },
                    h("span", { className: "qa-mp-stat-k" }, "累计总 Token"),
                    h("span", { className: "qa-mp-stat-v" }, (u.totalTokens || 0).toLocaleString("zh-CN"))),
                  h("div", { className: "qa-mp-stat" },
                    h("span", { className: "qa-mp-stat-k" }, "输入 / 输出"),
                    h("span", { className: "qa-mp-stat-v", style: { fontSize: "12px", fontWeight: 600 } },
                      (u.promptTokens || 0).toLocaleString("zh-CN") + " / " + (u.completionTokens || 0).toLocaleString("zh-CN"))),
                  h("div", { className: "qa-mp-stat" },
                    h("span", { className: "qa-mp-stat-k" }, "调用次数"),
                    h("span", { className: "qa-mp-stat-v" }, (u.requestCount || 0) + " 次"))),

                // 3.5 余额与剩余 Token 展示条（所有模型统一展示，由顶部「↻ 刷新」一键更新）
                (() => {
                  const q = card.quota || {};
                  const bal = q.balance || {};
                  const hasBal = Boolean(bal.supported && bal.display);
                  const hasLimit = Number(q.tokenLimit) > 0;
                  const resetLabel = q.quotaReset === "daily" ? "今日" : q.quotaReset === "monthly" ? "本月" : "总";
                  const pct = hasLimit ? Math.max(0, Math.min(100, Number(q.remainingPct ?? 0))) : null;
                  const barColor = q.status === "low" ? "#dc2626" : q.status === "warn" ? "#d97706" : "#16a34a";
                  const isEditingQuota = quotaEditingId === card.id;
                  return h("div", {
                    style: {
                      padding: "7px 10px", borderRadius: "8px", background: "#f8fafc",
                      border: "1px solid #e2e8f0", display: "grid", gap: "6px", fontSize: "12px",
                    },
                  },
                    h("div", { className: "qa-row", style: { justifyContent: "space-between", gap: "6px", flexWrap: "wrap" } },
                      h("div", { className: "qa-row", style: { gap: "8px", flexWrap: "wrap" } },
                        hasBal && h("span", {
                          style: { fontWeight: 700, color: "#15803d", background: "#dcfce7", padding: "1px 7px", borderRadius: "999px", border: "1px solid #86efac" },
                        }, "💰 余额 " + bal.display + (bal.source ? (" · " + bal.source) : "")),
                        hasLimit
                          ? h("span", { style: { fontWeight: 600, color: q.status === "low" ? "#b91c1c" : q.status === "warn" ? "#b45309" : "#0f172a" } },
                            "🔋 " + resetLabel + "剩余 " + (q.remainingTokens ?? 0).toLocaleString("zh-CN") + " / " + q.tokenLimit.toLocaleString("zh-CN") + " Tokens (" + pct + "%)")
                          : !hasBal && h("span", { className: "qa-muted" },
                            "🔋 剩余额度：未设上限（累计已用 " + (u.totalTokens || 0).toLocaleString("zh-CN") + " Tokens）"),
                        q.rateLimitRemainingTokens !== null && q.rateLimitRemainingTokens !== undefined && h("span", {
                          className: "qa-muted", style: { fontSize: "11px" },
                        }, "窗口剩 " + q.rateLimitRemainingTokens.toLocaleString("zh-CN"))),
                      !isEditingQuota && h("button", {
                        type: "button",
                        disabled: savingBusy,
                        style: { minHeight: "22px", padding: "0 7px", fontSize: "11px", borderRadius: "6px", color: "#475569" },
                        onClick: () => {
                          setQuotaEditingId(card.id);
                          setQuotaInputVal(card.tokenLimit > 0 ? String(card.tokenLimit) : "");
                          setQuotaInputReset(card.quotaReset || "none");
                        },
                      }, hasLimit ? "改额度" : "设额度")),
                    hasLimit && h("div", {
                      style: { height: "5px", borderRadius: "999px", background: "#e2e8f0", overflow: "hidden" },
                    },
                      h("div", {
                        style: { width: pct + "%", height: "100%", background: barColor, transition: "width .25s ease" },
                      })),
                    isEditingQuota && h("div", { className: "qa-row", style: { gap: "6px", flexWrap: "wrap", paddingTop: "2px" } },
                      h("input", {
                        type: "number", min: 0, step: 10000, value: quotaInputVal,
                        placeholder: "Token 上限（0=不限）",
                        style: { flex: "1 1 120px", minHeight: "26px", fontSize: "12px", padding: "2px 8px", borderRadius: "6px", border: "1px solid #93c5fd" },
                        onChange: e => setQuotaInputVal(e.target.value),
                      }),
                      h("select", {
                        value: quotaInputReset,
                        style: { minHeight: "26px", fontSize: "11.5px", padding: "2px 6px", borderRadius: "6px", border: "1px solid #CBD5E1" },
                        onChange: e => setQuotaInputReset(e.target.value),
                      },
                        h("option", { value: "none" }, "累计"),
                        h("option", { value: "daily" }, "每日"),
                        h("option", { value: "monthly" }, "每月")),
                      h("button", {
                        type: "button", className: "qa-primary", disabled: savingBusy,
                        style: { minHeight: "26px", fontSize: "11.5px", padding: "2px 9px", borderRadius: "6px" },
                        onClick: () => void saveInlineQuota(card),
                      }, "保存"),
                      h("button", {
                        type: "button", disabled: savingBusy,
                        style: { minHeight: "26px", fontSize: "11.5px", padding: "2px 8px", borderRadius: "6px" },
                        onClick: () => setQuotaEditingId(""),
                      }, "取消")));
                })(),

                // 4. 测试结果反馈（有结果才显示）
                res && !res.pending && h("div", {
                  style: {
                    fontSize: "12px", padding: "6px 10px", borderRadius: "7px",
                    background: res.ok ? "#f0fdf4" : "#fef2f2",
                    color: res.ok ? "#15803d" : "#b91c1c",
                    border: "1px solid " + (res.ok ? "#bbf7d0" : "#fecaca"),
                  },
                }, res.ok
                  ? ("✓ 连通正常 · " + res.latencyMs + " ms · 回复：" + (res.reply || "OK"))
                  : ("✕ 连接失败（" + (res.latencyMs || 0) + " ms）：" + (res.error || "未知错误"))),

                // 5. 底部对齐操作栏
                h("div", { className: "qa-mp-card-foot" },
                  h("div", { className: "qa-row", style: { gap: "6px" } },
                    h("button", {
                      type: "button",
                      disabled: Boolean(testingId),
                      style: { minHeight: "30px", fontSize: "12px", padding: "3px 10px", borderRadius: "7px" },
                      onClick: () => void runCardTest(card),
                    }, isTesting ? "测试中…" : "🔌 测试连接"),
                    cards.length > 1 && h("button", {
                      type: "button",
                      disabled: savingBusy,
                      style: { minHeight: "30px", fontSize: "12px", padding: "3px 10px", borderRadius: "7px" },
                      onClick: () => void applySmart({ mode: "single", targetId: card.id, concurrency }, "已切换为由「" + card.name + "」独自驱动全部 " + concurrency + " 个子智能体。"),
                    }, "独跑 " + concurrency + " 路")),
                  card.kind === "custom" && h("div", { className: "qa-row", style: { gap: "6px" } },
                    h("button", {
                      type: "button",
                      disabled: savingBusy,
                      style: { minHeight: "30px", fontSize: "12px", padding: "3px 10px", borderRadius: "7px" },
                      onClick: () => openAddForm(card),
                    }, "编辑"),
                    h("button", {
                      type: "button",
                      disabled: savingBusy,
                      style: { minHeight: "30px", fontSize: "12px", padding: "3px 10px", borderRadius: "7px", color: "#b91c1c", borderColor: "#fca5a5" },
                      onClick: () => void deleteCard(card),
                    }, "删除"))));
            })));
    }

    function CustomModelModal({ onClose }) {
      const dialogRef = useRef(null);
      useEffect(() => {
        dialogRef.current?.showModal();
      }, []);
      return h("dialog", {
        ref: dialogRef,
        className: "qa-clear-dialog",
        "aria-label": "自定义模型与 Token 统计",
        style: { width: "min(860px, 94vw)", maxHeight: "88vh" },
        onCancel: event => { event.preventDefault(); onClose(); },
      },
        h("div", { className: "qa-clear-head" },
          h("div", null,
            h("h2", { style: { margin: 0, fontSize: "16px" } }, "🤖 自定义模型配置与 Token 消耗统计"),
            h("p", { className: "qa-muted", style: { margin: "2px 0 0", fontSize: "12px" } },
              "支持配置任意 OpenAI 兼容接口（龙猫 LongCat、DeepSeek、OpenAI、Kimi、Qwen、Ollama 等），Token 消耗永久累计保存。")),
          h("button", { type: "button", onClick: onClose }, "关闭")),
        h("div", { style: { padding: "14px 18px", overflowY: "auto", flex: 1, minHeight: 0 } },
          h(CustomModelHub, null)));
    }

    function CaseAuthoring({ pickDirectory, embedded = false }) {
      const [data, loadError] = useWorkbench();
      const task = useReviewJob("?caseAuthoring=1");
      const { job, setJob, pending, error, submit, open } = task;
      const [runsTick, setRunsTick] = useState(0);
      const runs = useCaseRuns(job, runsTick);
      const [workspaceId, setWorkspace] = useState("");
      const [output, setOutput] = useState("");
      const [focus, setFocus] = useState("");
      const [archive, setArchive] = useState(null);
      const [template, setTemplate] = useState(null);
      const [readingTemplate, setReadingTemplate] = useState(false);
      const [templateProblem, setTemplateProblem] = useState("");
      const [picking, setPicking] = useState(false);
      const [problem, setProblem] = useState("");
      const [newTask, setNewTask] = useState(false);
      const [view, setView] = useState("");
      const [selectionByJob, setSelectionByJob] = useState({});
      const [previewTraceOpen, setPreviewTraceOpen] = useState(false);
      const [scopeModalOpen, setScopeModalOpen] = useState(false);
      const [clearModalOpen, setClearModalOpen] = useState(false);
      const [modelModalOpen, setModelModalOpen] = useState(false);
      const { modelState, refresh: refreshModels } = useCustomModels();
      const prevRunningRef = useRef(false);
      useEffect(() => {
        const isRunning = Boolean(job?.running);
        if (prevRunningRef.current && !isRunning) {
          void refreshModels();
        }
        prevRunningRef.current = isRunning;
      }, [job?.running]);
      const transcript = useRef(null);
      const setupTitle = useRef(null);
      const templateInput = useRef(null);
      const source = data?.workspaces.find(item => item.id === (workspaceId || data.defaults.workspaceId));
      const target = output.trim() || data?.defaults.output;
      const events = job?.events ?? [];
      const caseEvents = job?.caseStatus?.events ?? (job?.caseStatus ? [job.caseStatus] : []);
      const timeline = [...events, ...caseEvents];
      const terminal = job?.caseStatus || job;
      if (!job?.running && terminal && ["failed", "cases_failed"].includes(terminal.stage)
          && timeline.at(-1)?.detail !== terminal.detail) {
        timeline.push({ stage: terminal.stage, detail: terminal.detail, time: terminal.time });
      }
      const formBusy = picking || readingTemplate || pending;
      const busy = formBusy || job?.running;
      const showSetup = !job || newTask;
      const canAuthor = Boolean(job?.analysis && job?.review);
      const hasResults = Boolean(job?.casePlan?.cases?.length);
      const hasPageRuns = Boolean(Object.keys(job?.pageRuns ?? {}).length);
      const canScope = job?.pageSelection ? Boolean(job.pages?.length || job.stage === "awaiting_pages") : Boolean(job);
      const flow = authoringFlow(showSetup ? null : job, canAuthor, hasResults, pending);
      const available = {
        project: true,
        pick: !showSetup && canScope,
        analysis: !showSetup && (hasPageRuns || !job?.pageSelection),
        author: !showSetup && (canAuthor || Boolean(job?.caseStatus)),
        results: !showSetup && hasResults,
      };
      const normalizedView = view === "scope" ? (hasPageRuns ? "analysis" : "pick") : view;
      const activeView = available[normalizedView] ? normalizedView : flow.step;
      const retryIndex = job?.pageSelection && job.stage === "failed" && !job.pages?.length;

      useEffect(() => {
        transcript.current?.scrollTo(0, 0);
      }, [activeView, job?.id]);

      useEffect(() => {
        if (newTask) setupTitle.current?.focus();
      }, [newTask]);

      function newRun() {
        setPicking(false);
        setReadingTemplate(false);
        setWorkspace("");
        setOutput("");
        setFocus("");
        setArchive(null);
        setTemplate(null);
        setTemplateProblem("");
        setProblem("");
        setView("project");
        setNewTask(true);
      }

      async function openRun(id) {
        if (id === job?.id || await open(id)) {
          setView("");
          setNewTask(false);
        }
      }

      async function pick(action) {
        setPicking(true);
        setProblem("");
        try { await action(); }
        catch (failure) { setProblem(failure.message); }
        finally { setPicking(false); }
      }

      function selectArchive(file) {
        if (!/\.zip$/i.test(file.name) || file.size === 0 || file.size > 1024 ** 3) {
          setProblem("请选择非空的 ZIP 文件，最大 1 GiB。");
          return;
        }
        setArchive(file);
        setProblem("");
      }

      async function chooseTemplate(event) {
        const file = event.currentTarget.files[0];
        event.currentTarget.value = "";
        if (!file) return;
        setTemplateProblem("");
        if (!/\.(xlsx|csv)$/i.test(file.name) || !file.size || file.size > 2 * 1024 ** 2) {
          setTemplateProblem("请选择非空的 Excel（.xlsx）或 CSV 模板，最大 2 MiB。");
          return;
        }
        setReadingTemplate(true);
        try {
          const response = await fetch("api/dumate-case-template", { method: "POST",
            headers: { "X-Dumate-Template-Name": encodeURIComponent(file.name) }, body: file });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "读取模板失败。");
          setTemplate(data);
        } catch (failure) {
          setTemplateProblem(failure.message);
        } finally {
          setReadingTemplate(false);
        }
      }

      async function start(event) {
        event.preventDefault();
        if (formBusy || !target || (!archive && !source)) return;
        setProblem("");
        const options = { focus: focus.trim(), output: target, authoringMode: "review-scope", testTarget: "ui",
          caseTemplate: template ? { name: template.name, headers: template.headers } : undefined };
        const started = archive
          ? await submit(options, values => uploadCaseProject(archive, values))
          : await submit({ action: "startCaseAuthoring", workspaceId: source.id, ...options });
        if (started) { setView(""); setNewTask(false); }
      }

      async function generateCases(payload) {
        if (await submit(payload)) setView("");
      }

      async function retryCaseBatches(batchIndex) {
        const payload = { action: "retryCaseBatches", id: job.id };
        if (Number.isInteger(batchIndex) && batchIndex >= 1) payload.batchIndex = batchIndex;
        await generateCases(payload);
      }

      function updateSelected(update) {
        setSelectionByJob(current => ({ ...current, [job.id]: update(current[job.id] ?? []) }));
      }

      async function analyzePages(pageIds, options = {}) {
        const force = Boolean(options?.force);
        const deepSet = new Set(Array.isArray(options?.deepPageIds) ? options.deepPageIds : []);
        const normalIds = pageIds.filter(id => !deepSet.has(id));
        const deepIds = pageIds.filter(id => deepSet.has(id));
        setProblem("");

        if (normalIds.length > 0) {
          const ok = await submit({ action: "analyzePages", id: job.id, pageIds: normalIds, force });
          if (ok) updateSelected(current => current.filter(id => !normalIds.includes(id)));
        }
        if (deepIds.length > 0) {
          try {
            const res = await request({ action: "runHarnessDeepPages", id: job.id, pageIds: deepIds });
            if (res?.job) setJob(res.job);
            updateSelected(current => current.filter(id => !deepIds.includes(id)));
            setRunsTick(t => t + 1);
          } catch (err) {
            setProblem("DeepSeek Harness 深度页面分析启动失败：" + (err?.message || "未知错误"));
            return;
          }
        }
        setView("analysis");
      }

      async function rescan() {
        if (await submit({ action: "rebuildPageAuthoring", id: job.id })) setView("");
      }

      async function clearCurrentJobAnalysis(targetId = job?.id) {
        if (!targetId) return;
        if (await submit({ action: "clearJobAnalysis", id: targetId, rescan: true })) {
          setSelectionByJob(curr => ({ ...curr, [targetId]: [] }));
          setRunsTick(t => t + 1);
          setView("pick");
        }
      }

      async function deleteCurrentJob() {
        if (!job?.id) return;
        if (await submit({ action: "deleteSelectedCaseRuns", ids: [job.id] })) {
          setRunsTick(t => t + 1);
          setView("project");
        }
      }

      async function deleteSelectedRuns(payload) {
        if (await submit({ action: "deleteSelectedCaseRuns", ...payload })) {
          setRunsTick(t => t + 1);
        }
      }

      return h("div", { "data-dumate-qaw": true, className: "qa-page qa-case-page" },
        h("style", null, styles),
        // 全新一体化单行统一紧凑导航顶栏（左品牌 + 中 5 步胶囊流 + 右任务切换、按项目清除记录与新建）
        h("header", { className: "qa-topbar", style: embedded ? { padding: "6px 14px", background: "#f8fafc" } : undefined },
          !embedded && h("div", { className: "qa-brand" },
            h("div", { className: "qa-brand-logo", "aria-hidden": true }, "DU"),
            h("div", { className: "qa-case-title" },
              h("h1", null, "写测试用例 · DUMate"),
              h("p", { className: "qa-muted" }, showSetup ? "新建测试任务 · 源码只读" : ("当前：" + (job.sourceTitle || "测试项目") + " · 只读")))),
          h(CaseSteps, { flow, viewed: activeView, available, job: showSetup ? null : job, hasResults: !showSetup && hasResults, onView: setView }),
          h("div", { className: "qa-topbar-actions" },
            runs.length > 0 && h("select", { value: showSetup ? "" : job.id, disabled: pending,
              "aria-label": "最近任务",
              onChange: event => { if (event.target.value) void openRun(event.target.value); } },
              h("option", { value: "", disabled: true }, "切换历史任务…"),
              job && !runs.some(run => run.id === job.id) && h("option", { value: job.id }, job.sourceTitle || "当前项目"),
              runs.map(run => h("option", { key: run.id, value: run.id },
                run.title + (run.focus ? " · " + run.focus : "") + " · " + (run.running ? "运行中"
                  : run.stage === "complete" ? "已完成" : casePhaseName(run.stage))))),
            (runs.length > 0 || job) && h("button", { type: "button",
              disabled: busy, "data-open-clear-modal": "",
              title: "按项目或任务选择性彻底清除 workflow 与所有采集/分析缓存（无任何残留与备份）",
              style: { minHeight: "30px", padding: "3px 10px", fontSize: "12px", color: "#b91c1c", borderColor: "#fca5a5" },
              onClick: () => { setRunsTick(t => t + 1); setClearModalOpen(true); } }, "🗑️ 按项目清除记录"),
            h("button", { type: "button", className: showSetup ? undefined : "qa-primary",
              "data-new-case-task": "", onClick: newRun }, "+ 新建任务"))),

        !showSetup && previewTraceOpen && h(TrajectoryPreviewModal, { job, onClose: () => setPreviewTraceOpen(false) }),
        clearModalOpen && h(ClearHistoryModal, {
          runs,
          currentJob: job,
          busy,
          onClose: () => setClearModalOpen(false),
          onDeleteRuns: deleteSelectedRuns,
          onResetJobToFresh: async id => {
            await clearCurrentJobAnalysis(id);
            setClearModalOpen(false);
          },
        }),

        // 一屏定高主舞台（外层绝不产生整页长滚动条）
        h("section", { className: "qa-stage-canvas", ref: transcript, tabIndex: 0,
          "aria-label": caseSteps.find(([id]) => id === activeView)?.[1] },

          // 第 ① 页（方案 A）：项目配置页 —— 全宽拉长偏低紧凑卡片（左右不留空、上下不遮挡）
          activeView === "project" && h("div", { className: "qa-wizard-wrap", "data-case-panel": "project" },
            showSetup && data && h("form", { className: "qa-wizard-card", onSubmit: start },
              h("div", { className: "qa-wizard-head" },
                h("div", { className: "qa-row", style: { gap: "12px" } },
                  h("h2", { ref: setupTitle, tabIndex: -1, style: { fontSize: "16px", margin: 0 } }, "第 ① 步：配置被测项目与导出模板"),
                  h("span", { className: "qa-muted", style: { fontSize: "12px" } },
                    "选择本地项目目录或上传 ZIP 包 · 自动只读扫描前端路由与页面组件")),
                newTask && job && h("button", { type: "button", disabled: pending, style: { minHeight: "30px", fontSize: "12px" }, onClick: () => setNewTask(false) }, "返回刚才的任务")),
              h("div", { className: "qa-wizard-body" },
                h(ProjectSource, { data, source, archive, busy: formBusy, chooseArchive: selectArchive,
                  useWorkspace: id => { setWorkspace(id); setArchive(null); setProblem(""); },
                  clearArchive: () => { setArchive(null); setProblem(""); },
                  onAddDirectPath: directPath => void pick(async () => {
                    const result = await request({ action: "addWorkspace", path: directPath });
                    announce(result);
                    if (result.workspaceId) { setWorkspace(result.workspaceId); setArchive(null); }
                  }),
                  chooseLocal: () => void pick(async () => {
                    const id = await addWorkspace(pickDirectory);
                    if (id) { setWorkspace(id); setArchive(null); }
                  }) }),
                h("div", { className: "qa-wizard-grid" },
                  h("section", { className: "qa-wizard-box", "aria-label": "用例模板" },
                    h("div", { className: "qa-hflow-node-top" },
                      h("strong", { style: { fontSize: "13px" } }, " 用例导出模板（选填）"),
                      h("div", { className: "qa-row" },
                        template && h("button", { type: "button", disabled: formBusy, style: { minHeight: "26px", fontSize: "12px" }, onClick: () => {
                          setTemplate(null);
                          setTemplateProblem("");
                        } }, "移除"),
                        h("button", { type: "button", disabled: formBusy, style: { minHeight: "26px", fontSize: "12px" }, onClick: () => templateInput.current?.click() },
                          readingTemplate ? "读取中…" : template ? "更换模板" : "上传 .xlsx / .csv 模板"))),
                    h("input", { type: "file", accept: ".xlsx,.csv", hidden: true, ref: templateInput, onChange: chooseTemplate }),
                    h("p", { className: "qa-muted", style: { fontSize: "12px" } },
                      template ? ("已加载模板：" + template.name + "（共 " + template.headers.length + " 列）")
                        : "未上传时使用系统标准 10 列模板（用例编号、页面入口、功能区、功能模块、用例名称、前置条件、测试数据、步骤描述、预期结果、执行状态）。"),
                    h("div", { className: "qa-col-pills" },
                      (template?.headers ?? ["用例编号", "页面入口", "功能区", "功能模块", "用例名称", "前置条件", "测试数据", "步骤描述", "预期结果", "执行状态"])
                        .map(col => h("span", { key: col, className: "qa-col-pill" }, col))),
                    h(ErrorMessage, null, templateProblem)),
                  h("section", { className: "qa-wizard-box", "aria-label": "测试目标与保存目录" },
                    h("div", { className: "qa-row", style: { justifyContent: "space-between" } },
                      h("strong", { style: { fontSize: "13px" } }, " 测试目标与结果保存目录"),
                      h("span", { className: "qa-muted", style: { fontSize: "11.5px" } }, "选填测试重点 · 自动保存 Excel 与轨迹")),
                    h("input", { type: "text", value: focus, maxLength: 240, disabled: formBusy,
                      style: { width: "100%", minHeight: "32px", borderRadius: "7px", border: "1px solid #CBD5E1", padding: "4px 10px", font: "inherit", fontSize: "12.5px" },
                      placeholder: "测试重点（选填）：如验证订单审核通过、驳回和必填项提示",
                      onChange: event => setFocus(event.target.value) }),
                    h(OutputField, { title: "结果保存目录", output, placeholder: data.defaults.output,
                      update: setOutput, disabled: formBusy, pick: () => void pick(async () => {
                        const path = await pickDirectory();
                        if (path) setOutput(path);
                      }) }))),
                h(ErrorMessage, null, problem || error)),
              h("div", { className: "qa-compose-footer" },
                h("span", { className: "qa-muted", style: { fontSize: "12px" } }, " 严格只读承诺：不会修改被测项目任何一行源码"),
                h("button", { type: "submit", className: "qa-primary", "data-case-index": "", disabled: formBusy || !target || (!archive && !source) },
                  pending ? (archive ? "正在上传项目…" : "正在提交任务…") : "开始扫描并识别页面入口 →"),
                h("span", { "aria-hidden": true }))),

            !showSetup && h("div", { className: "qa-wizard-card" },
              h("div", { className: "qa-wizard-head" },
                h("div", null,
                  h("h2", { style: { fontSize: "19px", margin: 0 } }, "第 ① 步：当前任务项目配置"),
                  h("p", { className: "qa-muted", style: { fontSize: "12.5px", marginTop: "3px" } }, "项目已完成挂载与扫描配置")),
                h("div", { className: "qa-row" },
                  (hasPageRuns || canAuthor || hasResults) && h("button", { type: "button", disabled: busy,
                    style: { color: "#b91c1c", borderColor: "#fca5a5" },
                    onClick: () => void clearCurrentJobAnalysis() }, "🗑️ 清除本任务已分析缓存"),
                  h("button", { type: "button", disabled: busy,
                    style: { color: "#991b1b", borderColor: "#fecaca" },
                    onClick: () => void deleteCurrentJob() }, "✕ 彻底删除此任务"),
                  h("button", { type: "button", disabled: formBusy, onClick: newRun }, "+ 切换或新建其他项目任务"))),
              h("div", { className: "qa-wizard-body" },
                h("dl", { className: "qa-case-facts" }, [
                  ["被测项目", job.sourceTitle || "当前项目"],
                  ["用例模板", job.caseTemplate?.name || "系统标准 10 列模板"],
                  ["已识别页面入口", (job.pages?.length ?? 0) + " 个前端页面"],
                  ["结果保存目录", job.path],
                  ...(job.focus ? [["测试目标", job.focus]] : []),
                ].map(([label, value]) => h("div", { key: label }, h("dt", null, label), h("dd", null, value)))),
                job.pageSelection && flow.step === "project" && h("div", { className: "qa-info", role: "status" },
                  h("strong", null, retryIndex ? "目录识别失败" : "正在识别项目目录…"), h("p", null, job.detail),
                  retryIndex && h("div", null, h("button", { type: "button", disabled: busy,
                    onClick: () => void submit({ action: "retryPageIndex", id: job.id }) }, "重试识别目录")))),
              h("div", { className: "qa-compose-footer" },
                h("span", { className: "qa-muted", style: { fontSize: "12.5px" } }, " 源码只读保护已启用"),
                h("div", { className: "qa-row" },
                  canScope && h("button", { type: "button", className: "qa-primary", onClick: () => setView("pick") },
                    "前往第 ② 步：选择要分析的页面 (" + (job.pages?.length ?? 0) + " 页) →")),
                h("span", { "aria-hidden": true }))),
            loadError && h(ErrorMessage, null, loadError)),

          // 第 ② 页（方案 B）：选择页面 —— 内嵌定高盒 + 左分组 + 右 3 列卡片网格 + 吸底栏
          available.pick && h("div", { className: "qa-stage-pane", hidden: activeView !== "pick", "data-case-panel": "pick" },
            h(PageScope, {
              key: job.id, job, selected: selectionByJob[job.id] ?? [], setSelected: updateSelected,
              busy,
              onGoAnalysis: hasPageRuns ? () => setView("analysis") : undefined,
              onRescanPages: () => submit({ action: "retryPageIndex", id: job.id }),
              onClearAnalysis: clearCurrentJobAnalysis,
              onAnalyze: (ids, opts = {}) => {
                const deepSet = new Set(opts?.deepPageIds || []);
                const normalIds = ids.filter(id => !deepSet.has(id));
                const allAlreadyDone = normalIds.length > 0 && normalIds.every(id => pageRunState(job.pageRuns?.[id]) === "complete");
                setView("analysis");
                return analyzePages(ids, { force: allAlreadyDone, deepPageIds: opts?.deepPageIds || [] });
              },
            })),

          // 第 ③ 页（方案 C）：页面分析监控 —— 普通极速页与 DeepSeek Harness 深度页统一进入左侧页面队列
          available.analysis && h("div", { className: "qa-stage-pane", hidden: activeView !== "analysis", "data-case-panel": "analysis" },
            job.pageSelection
              ? h(PageRuns, {
                job, events: timeline, busy,
                canAuthor: canAuthor && job.review.findings.some(item => item.decision === "approved"),
                onScope: () => setView("pick"),
                onAuthor: () => setView("author"),
                onRetry: ids => analyzePages(ids, {
                  force: true,
                  deepPageIds: ids.filter(id => job.pageRuns?.[id]?.engine === "deepseek-harness-agent"),
                }),
                onClearAnalysis: clearCurrentJobAnalysis,
              })
              : h("div", { className: "qa-embed-box", style: { padding: "18px", overflowY: "auto" } },
                h("h2", null, "项目源码分析"),
                h(CaseOverallProgress, { job }),
                h(PageCoverage, { job }),
                h("div", null, h("button", { type: "button", disabled: busy, onClick: () => void rescan() }, "重新识别可选页面")))),

          // 第 ④ 页（方案 D）：选功能与生成 —— 高密度单行折叠表 + 5 色批次与失败双卡人话处置台
          available.author && h("div", { className: "qa-stage-pane", hidden: activeView !== "author", "data-case-panel": "author" },
            h(HorizontalTrajectory, {
              key: job.id, job, events: timeline, busy, hasResults, error,
              onRetryPage: ids => analyzePages(ids, { force: true }), onRetryBatches: retryCaseBatches, onView: setView,
              scopePanel: canAuthor
                ? h(ProjectCases, { key: job.id, task: { ...task, submit: generateCases }, scanFirst: true,
                  showStatus: false, showResults: false })
                : null,
            })),

          // 第 ⑤ 页（方案 E）：预览与导出 —— 全屏类 Excel 冻结表头画布 + 轨迹简报在线阅读器
          activeView === "results" && hasResults && h("div", { className: "qa-stage-pane", "data-case-panel": "results" },
            h(TestCaseResults, { plan: job.casePlan, preview: true, job })),

          error && h(ErrorMessage, null, error)));
    }

    const autoReviewStyles = [
      // 自动评审专用样式（严格一屏锁死 + 内部独立滑轮 + 沿用 #f0f6ff / #2563eb / #047857 体系）
      ".qa-ar-page {height:100%!important;max-height:100%!important;overflow:hidden!important;display:flex!important;flex-direction:column!important;}",
      ".qa-ar-page .qa-stage-canvas {flex:1!important;min-height:0!important;overflow:hidden!important;display:flex!important;flex-direction:column!important;}",
      ".qa-ar-page .qa-stage-pane {flex:1!important;min-height:0!important;overflow:hidden!important;display:flex!important;flex-direction:column!important;}",
      ".qa-ar-page .qa-wizard-wrap {flex:1!important;min-height:0!important;overflow:hidden!important;display:flex!important;flex-direction:column!important;}",
      ".qa-ar-page .qa-wizard-body, .qa-ar-page .qa-board-left-scroll, .qa-ar-page .qa-board-scroll, .qa-ar-page .qa-ar-case-scroll, .qa-ar-page .qa-group-rail {overscroll-behavior:contain;}",
      ".qa-ar-page .qa-ar-case-scroll > * {flex:0 0 auto;}",
      ".qa-ar-report-mod-card {flex:0 0 auto;border:1.5px solid #dbeafe;border-radius:11px;padding:11px 13px;background:#fff;display:grid;gap:7px;cursor:pointer;text-align:left;transition:all .14s;}",
      ".qa-ar-report-mod-card:hover {border-color:#60a5fa;background:#f8fbff;}",
      ".qa-ar-report-mod-card[aria-pressed=true] {border-color:#2563eb;background:#eff6ff;box-shadow:0 2px 10px rgba(37,99,235,.12);}",
      ".qa-ar-report-mod-card[data-fail=true] {border-left:4px solid #ef4444;}",
      ".qa-ar-report-mod-card[data-fail=false] {border-left:4px solid #10b981;}",
      ".qa-ar-mini-bar {height:6px;border-radius:999px;background:#e2e8f0;overflow:hidden;}",
      ".qa-ar-mini-fill {height:100%;border-radius:999px;transition:width .25s;}",
      ".qa-ar-brand-logo {background:linear-gradient(135deg,#2563eb 0%,#047857 100%)!important;}",
      ".qa-ar-source-cards {display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px;max-height:190px;overflow-y:auto;padding:2px;}",
      ".qa-ar-source-card {display:grid;gap:5px;padding:10px 12px;border:1.5px solid #CBD5E1;border-radius:10px;background:#ffffff;text-align:start;cursor:pointer;transition:border-color .14s,background-color .14s,box-shadow .14s;color:#0f172a!important;}",
      ".qa-ar-source-card:hover {border-color:#60a5fa;background:#f0f7ff;box-shadow:0 2px 8px rgba(37,99,235,.1);}",
      ".qa-ar-source-card[data-selected=true] {border-color:#2563eb;background:linear-gradient(135deg,#eff6ff 0%,#f0fdf4 100%);box-shadow:0 2px 10px rgba(37,99,235,.14);}",
      ".qa-ar-dropzone {display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:13px 16px;border:1.5px dashed #93c5fd;border-radius:11px;background:#f8fbff;}",
      ".qa-ar-creds-details {border:1px solid #dbeafe;border-radius:11px;background:#f8fbff;padding:10px 14px;}",
      ".qa-ar-creds-details summary {cursor:pointer;font-weight:650;font-size:13px;color:#1e3a8a;user-select:none;}",
      ".qa-ar-creds-grid {display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin-top:12px;}",
      ".qa-ar-creds-field {display:grid;gap:4px;min-width:0;}",
      ".qa-ar-creds-field label {font-size:12px;font-weight:600;color:#334155;}",
      ".qa-ar-mod-row {display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:6px;padding:2px 4px;border-radius:8px;}",
      ".qa-ar-mod-row:hover {background:rgba(37,99,235,.04);}",
      ".qa-ar-mod-count {flex:none;font-size:11px;font-weight:700;padding:1px 7px;border-radius:999px;background:rgba(15,23,42,.08);font-variant-numeric:tabular-nums;}",
      "[data-dumate-qaw] .qa-group-btn[aria-pressed=true] .qa-ar-mod-count {background:rgba(255,255,255,.22);color:#fff;}",
      ".qa-ar-case-scroll {padding:12px 15px;overflow-y:auto;display:flex;flex-direction:column;gap:9px;min-height:0;}",
      ".qa-ar-case-card {border:1.5px solid #dbeafe;border-radius:10px;background:#ffffff;padding:10px 13px;display:grid;gap:8px;transition:border-color .14s,box-shadow .14s,background-color .14s;}",
      ".qa-ar-case-card[data-checked=true] {border-color:#2563eb;background:#f8fbff;box-shadow:0 2px 8px rgba(37,99,235,.08);}",
      ".qa-ar-case-head {display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;}",
      ".qa-ar-case-meta {display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0;}",
      ".qa-ar-id-pill {font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11.5px;font-weight:700;padding:1px 7px;border-radius:6px;background:#EFF6FF;color:#1e40af;border:1px solid #BFDBFE;}",
      ".qa-ar-mod-pill {font-size:11px;font-weight:600;padding:1px 7px;border-radius:999px;background:#f1f5f9;color:#475569;border:1px solid #e2e8f0;}",
      ".qa-ar-drawer {border-top:1px solid #e2e8f0;padding-top:10px;display:grid;gap:10px;}",
      ".qa-ar-review-box {padding:10px 12px;border-radius:9px;border:1px solid #bfdbfe;background:#f0f6ff;display:grid;gap:5px;font-size:12.5px;}",
      ".qa-ar-review-box[data-state=complete] {border-color:#a7f3d0;background:#ecfdf5;color:#065f46;}",
      ".qa-ar-review-box[data-state=attention] {border-color:#fcd34d;background:#fffbeb;color:#92400e;}",
      ".qa-ar-code-pre {margin:0;padding:12px 14px;border-radius:9px;background:#0f172a;color:#e2e8f0;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.55;overflow:auto;max-height:320px;white-space:pre;tab-size:4;}",
      ".qa-ar-exec-bar {flex:none;display:flex;align-items:center;justify-content:space-between;gap:10px 16px;flex-wrap:wrap;padding:11px 16px;background:#ffffff;border:1px solid #bfdbfe;border-radius:12px;box-shadow:0 2px 8px rgba(37,99,235,.04);}",
      ".qa-ar-toggle {display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;border:1px solid #CBD5E1;background:#f8fafc;font-size:12px;font-weight:600;color:#334155;cursor:pointer;user-select:none;white-space:nowrap;}",
      ".qa-ar-toggle[data-on=true] {border-color:#93c5fd;background:#eff6ff;color:#1d4ed8;}",
      ".qa-ar-err-box {padding:10px 13px;border-radius:9px;border:1px solid #fca5a5;background:#fef2f2;color:#991b1b;display:grid;gap:5px;font-size:12.5px;}",
      ".qa-ar-err-box pre {margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;max-height:160px;overflow:auto;}",
      ".qa-ar-section-card {border:1px solid #dbeafe;border-radius:11px;background:#ffffff;padding:13px 15px;display:grid;gap:10px;}",
      ".qa-ar-thumb-grid {display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;}",
      ".qa-ar-thumb {display:grid;gap:6px;padding:6px;border:1px solid #CBD5E1;border-radius:9px;background:#f8fafc;cursor:pointer;text-align:start;transition:border-color .14s,transform .12s,box-shadow .14s;}",
      ".qa-ar-thumb:hover {border-color:#2563eb;transform:translateY(-1px);box-shadow:0 4px 12px rgba(37,99,235,.14);}",
      ".qa-ar-thumb img {width:100%;height:110px;object-fit:cover;border-radius:6px;border:1px solid #e2e8f0;background:#fff;display:block;}",
      ".qa-ar-thumb span {font-size:11.5px;color:#334155;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
      ".qa-ar-timeline {list-style:none;margin:0;padding:0;display:grid;gap:7px;}",
      ".qa-ar-timeline-item {display:grid;gap:4px;padding:9px 11px;border:1px solid #e2e8f0;border-left:3.5px solid #94a3b8;border-radius:8px;background:#f8fafc;font-size:12.5px;}",
      ".qa-ar-timeline-item[data-state=complete] {border-left-color:#047857;background:#f0fdf4;}",
      ".qa-ar-timeline-item[data-state=failed] {border-left-color:#dc2626;background:#fef2f2;}",
      ".qa-ar-lightbox-overlay {position:fixed;inset:0;z-index:1200;background:rgba(15,23,42,.78);backdrop-filter:blur(3px);display:grid;place-items:center;padding:20px;}",
      ".qa-ar-lightbox-box {max-width:94vw;max-height:92vh;background:#ffffff;border-radius:14px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 24px 60px rgba(0,0,0,.45);border:1px solid #bfdbfe;}",
      ".qa-ar-lightbox-head {display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 16px;border-bottom:1px solid #dbeafe;background:#f0f6ff;}",
      ".qa-ar-lightbox-imgwrap {flex:1;min-height:0;overflow:auto;background:#0f172a;display:grid;place-items:center;padding:12px;}",
      ".qa-ar-lightbox-imgwrap img {max-width:88vw;max-height:76vh;object-fit:contain;border-radius:6px;box-shadow:0 8px 28px rgba(0,0,0,.4);}",
      ".qa-ar-kpi-grid {display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;flex:none;}",
      ".qa-ar-kpi-card {padding:13px 15px;border-radius:12px;border:1px solid #dbeafe;border-top:3.5px solid #2563eb;background:#ffffff;display:grid;gap:4px;box-shadow:0 2px 8px rgba(37,99,235,.04);}",
      ".qa-ar-kpi-card span {font-size:12px;color:#475569;font-weight:600;white-space:nowrap;}",
      ".qa-ar-kpi-card strong {font-size:24px;line-height:1.15;font-variant-numeric:tabular-nums;color:#0f172a;}",
      ".qa-ar-kpi-card[data-tone=passed] {border-top-color:#047857;}",
      ".qa-ar-kpi-card[data-tone=passed] strong {color:#047857;}",
      ".qa-ar-kpi-card[data-tone=failed] {border-top-color:#dc2626;}",
      ".qa-ar-kpi-card[data-tone=failed] strong {color:#dc2626;}",
      ".qa-ar-kpi-card[data-tone=skipped] {border-top-color:#d97706;}",
      ".qa-ar-kpi-card[data-tone=skipped] strong {color:#b45309;}",
      ".qa-ar-kpi-card[data-tone=rate] {border-top-color:#2563EB;}",
      ".qa-ar-kpi-card[data-tone=duration] {border-top-color:#0284c7;}",
      ".qa-ar-mod-fail td {background:#fff8f8;}",
      ".qa-ar-mod-pass td {background:#f7fef9;}",
      ".qa-ar-issue-list {list-style:none;margin:0;padding:0;display:grid;gap:6px;}",
      ".qa-ar-issue-item {display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:6px 9px;border-radius:8px;background:#fef2f2;border:1px solid #fecaca;font-size:12px;}",
      "[data-dumate-qaw] a.qa-export.qa-primary {background:linear-gradient(135deg,#2563eb 0%,#2563EB 100%);color:#ffffff;border-color:#2563eb;box-shadow:0 2px 8px rgba(37,99,235,.24);}",
      "[data-dumate-qaw] a.qa-export.qa-primary:hover {background:linear-gradient(135deg,#1d4ed8 0%,#1D4ED8 100%);color:#ffffff;}",
      ".qa-ar-media-badge {display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:999px;font-size:11px;font-weight:600;background:#EFF6FF;color:#1d4ed8;border:1px solid #BFDBFE;}",
      ".qa-ar-page .qa-topbar {flex-wrap:wrap;gap:8px 12px;}",
      ".qa-ar-page .qa-topbar nav {flex:1 1 540px;min-width:0;overflow-x:auto;}",
      ".qa-ar-page .qa-kpi-bar {display:flex!important;flex-wrap:wrap;align-items:center;gap:8px 16px;padding:9px 14px;}",
      ".qa-ar-page .qa-kpi-bar .qa-kpi-cell {flex:1 1 130px;min-width:120px;border-right:1px solid #e2e8f0;padding-right:12px;}",
      ".qa-ar-page .qa-topbar-actions {display:flex;align-items:center;gap:6px;flex:0 0 auto;flex-wrap:nowrap;}",
      ".qa-ar-page .qa-topbar-actions select {height:32px;min-height:32px;line-height:24px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;width:175px;padding:3px 8px;font-size:12px;flex:none;}",
      ".qa-ar-page .qa-topbar-actions button {height:32px;min-height:32px;padding:0 11px;font-size:12px;white-space:nowrap;flex:none;display:inline-flex;align-items:center;justify-content:center;gap:4px;}",
      ".qa-ar-page .qa-kpi-bar button,.qa-ar-page .qa-embed-foot button,.qa-ar-page .qa-compose-footer button,.qa-ar-page .qa-ar-exec-bar button,.qa-ar-page .qa-ar-exec-bar a.qa-export {height:34px;min-height:34px;padding:0 13px;font-size:12.5px;white-space:nowrap;flex:none;display:inline-flex;align-items:center;justify-content:center;gap:5px;}",
      ".qa-ar-page .qa-embed-head button,.qa-ar-page .qa-master-filters button,.qa-ar-page .qa-live-banner button,.qa-ar-page .qa-ar-section-card button:not(.qa-ar-thumb),.qa-ar-page .qa-ar-section-card a.qa-export {white-space:nowrap;flex:none;display:inline-flex;align-items:center;justify-content:center;gap:4px;}",
      ".qa-ar-page .qa-embed-head button {height:32px;min-height:32px;padding:0 11px;font-size:12px;}",
      ".qa-ar-amber-tip {border:1px solid #fcd34d;border-radius:10px;background:#fffbeb;color:#92400e;padding:8px 13px;font-size:12.5px;}",
      ".qa-ar-amber-tip summary {cursor:pointer;font-weight:600;color:#92400e;user-select:none;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}",
      ".qa-ar-clear-list {display:grid;gap:8px;overflow-y:auto;flex:1;align-content:start;padding:14px 18px;}",
      ".qa-ar-clear-item {display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:12px;padding:11px 14px;border:1.5px solid #e2e8f0;border-radius:10px;background:#ffffff;cursor:pointer;transition:border-color .14s,background-color .14s;}",
      ".qa-ar-clear-item:hover {border-color:#93c5fd;background:#f8fbff;}",
      ".qa-ar-clear-item[data-checked=true] {border-color:#dc2626;background:#fef2f2;}",
      "@media(max-width:1180px){.qa-ar-page .qa-topbar {flex-wrap:wrap;}}",
      "@media(max-width:960px){.qa-ar-exec-bar {flex-direction:column;align-items:stretch;}}",
    ].join("\n");

    const arSteps = [
      ["setup", "导入与配置"],
      ["code", "写代码与自检"],
      ["execute", "选择并执行"],
      ["evidence", "证据与回放"],
      ["report", "评审总报告"],
    ];

    function arMediaUrl(runId, relPath, download = false) {
      if (!runId || !relPath) return "";
      return ROUTE + "?autoReviewMedia=" + encodeURIComponent(runId)
        + "&file=" + encodeURIComponent(relPath)
        + (download ? "&download=1" : "");
    }

    function arReadFileAsBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("读取用例文件失败。"));
        reader.onload = () => {
          const result = String(reader.result || "");
          const comma = result.indexOf(",");
          resolve(comma >= 0 ? result.slice(comma + 1) : result);
        };
        reader.readAsDataURL(file);
      });
    }

    function arFormatDuration(seconds) {
      if (seconds === null || seconds === undefined || Number.isNaN(Number(seconds))) return "—";
      const val = Math.max(0, Number(seconds));
      if (val >= 60) {
        const mins = Math.floor(val / 60);
        const rem = (val - mins * 60).toFixed(1);
        return mins + "分" + rem + "秒";
      }
      return val.toFixed(val >= 10 ? 1 : 2) + "s";
    }

    function arFormatTime(iso) {
      if (!iso) return "";
      try {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return String(iso);
        return d.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
      } catch {
        return String(iso);
      }
    }

    function arReviewBadge(script) {
      if (!script) return { label: "未生成", state: "pending" };
      if (script.reviewStatus === "passed") return { label: "✓ 自检通过", state: "complete" };
      if (script.reviewStatus === "repaired") return { label: " 自检修正通过", state: "complete" };
      if (script.reviewStatus === "needs_manual") return { label: " 建议人工复核", state: "attention" };
      return { label: script.reviewStatus || "已生成", state: "complete" };
    }

    function arExecBadge(status) {
      if (status === "passed") return { label: "✓ 通过", state: "complete" };
      if (status === "failed" || status === "error") return { label: "✕ 失败", state: "failed" };
      if (status === "running") return { label: "● 运行中", state: "running" };
      if (status === "queued") return { label: "排队中", state: "queued" };
      if (status === "skipped") return { label: "已跳过", state: "attention" };
      return { label: "未运行", state: "pending" };
    }

    function arCollectCaseShots(caseItem) {
      if (!caseItem) return [];
      const seen = new Set();
      const shots = [];
      if (caseItem.failure_screenshot) {
        seen.add(caseItem.failure_screenshot);
        shots.push({ file: caseItem.failure_screenshot, label: "失败现场截图", kind: "failure" });
      }
      (caseItem.steps_log || []).forEach((st, idx) => {
        if (st?.screenshot && !seen.has(st.screenshot)) {
          seen.add(st.screenshot);
          shots.push({
            file: st.screenshot,
            label: "步骤 #" + (idx + 1) + " · " + (st.label || st.op || "操作截图"),
            kind: st.status === "failed" || st.status === "error" ? "failure" : "step",
          });
        }
      });
      return shots;
    }

    function IndeterminateCheckbox({ checked, indeterminate, disabled, title, ariaLabel, onChange }) {
      const ref = useRef(null);
      useEffect(() => {
        if (ref.current) ref.current.indeterminate = Boolean(indeterminate);
      }, [indeterminate]);
      return h("input", {
        ref,
        type: "checkbox",
        checked: Boolean(checked),
        disabled: Boolean(disabled),
        title,
        "aria-label": ariaLabel || title,
        onClick: e => e.stopPropagation(),
        onChange: e => {
          e.stopPropagation();
          onChange(e.target.checked);
        },
      });
    }

    function AutoReviewLightbox({ runId, items, index, onChangeIndex, onClose }) {
      const item = items[index];
      useEffect(() => {
        const onKey = e => {
          if (e.key === "Escape") onClose();
          else if (e.key === "ArrowLeft" && index > 0) onChangeIndex(index - 1);
          else if (e.key === "ArrowRight" && index < items.length - 1) onChangeIndex(index + 1);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
      }, [index, items.length, onChangeIndex, onClose]);
      if (!item) return null;
      const src = arMediaUrl(runId, item.file);
      const dl = arMediaUrl(runId, item.file, true);
      return h("div", {
        className: "qa-ar-lightbox-overlay",
        role: "dialog",
        "aria-modal": "true",
        "aria-label": "截图预览",
        onClick: onClose,
      },
        h("div", { className: "qa-ar-lightbox-box", onClick: e => e.stopPropagation() },
          h("div", { className: "qa-ar-lightbox-head" },
            h("div", { className: "qa-row", style: { gap: "8px" } },
              h("strong", { style: { fontSize: "13.5px", color: "#0f172a" } }, item.label || "截图预览"),
              items.length > 1 && h("span", { className: "qa-muted", style: { fontSize: "12px" } },
                "(" + (index + 1) + " / " + items.length + ")")),
            h("div", { className: "qa-row", style: { gap: "6px" } },
              items.length > 1 && h("button", {
                type: "button", disabled: index <= 0,
                style: { minHeight: "28px", fontSize: "12px", padding: "2px 9px" },
                onClick: () => onChangeIndex(index - 1),
              }, "← 上一张"),
              items.length > 1 && h("button", {
                type: "button", disabled: index >= items.length - 1,
                style: { minHeight: "28px", fontSize: "12px", padding: "2px 9px" },
                onClick: () => onChangeIndex(index + 1),
              }, "下一张 →"),
              h("a", {
                className: "qa-export", href: dl, download: "",
                style: { minHeight: "28px", fontSize: "12px", padding: "0 10px" },
              }, " 下载原图"),
              h("button", {
                type: "button",
                style: { minHeight: "28px", fontSize: "12px", padding: "2px 10px" },
                onClick: onClose,
              }, "关闭"))),
          h("div", { className: "qa-ar-lightbox-imgwrap" },
            h("img", { src, alt: item.label || "截图" }))));
    }

    function AutoReviewStepper({ activeStep, available, stepStateMap, onSelect }) {
      const statusId = useId();
      return h("nav", { "aria-label": "自动评审阶段" },
        h("ol", { className: "qa-pill-stepper" },
          arSteps.map(([id, label], idx) => {
            const state = stepStateMap[id] || "pending";
            const isDone = state === "complete" || state === "saved";
            return h("li", { key: id },
              idx > 0 && h("span", { className: "qa-pill-arrow", "aria-hidden": true }, "›"),
              h("button", {
                type: "button",
                "data-case-step": id,
                "data-state": state,
                disabled: !available[id],
                "aria-label": (idx + 1) + ". " + label,
                "aria-describedby": statusId + "-" + id,
                "aria-current": activeStep === id ? "step" : undefined,
                "aria-pressed": activeStep === id,
                onClick: () => onSelect(id),
              },
                h("span", { className: "qa-pill-num", "aria-hidden": true },
                  isDone && activeStep !== id ? "✓" : (idx + 1)),
                h("span", null, label),
                h("span", { id: statusId + "-" + id, hidden: true }, stepStates[state] || state)));
          })));
    }

    function AutoReviewClearModal({ runs, activeRunId, busy, onClose, onDeleteProjects }) {
      const projectMap = new Map();
      for (const r of runs || []) {
        const key = r.sourceTitle || r.title || "未命名项目";
        if (!projectMap.has(key)) {
          projectMap.set(key, {
            sourceTitle: key,
            runs: [],
            totalCases: 0,
            hasRunning: false,
            hasActive: false,
            latestAt: "",
          });
        }
        const entry = projectMap.get(key);
        entry.runs.push(r);
        entry.totalCases += Number(r.caseCount || 0);
        if (r.running) entry.hasRunning = true;
        if (r.id === activeRunId) entry.hasActive = true;
        const ts = r.updatedAt || r.createdAt || "";
        if (ts && (!entry.latestAt || ts > entry.latestAt)) entry.latestAt = ts;
      }
      const projects = Array.from(projectMap.values());
      const [selectedTitles, setSelectedTitles] = useState(() => new Set());
      const [confirmAll, setConfirmAll] = useState(false);

      const selectableTitles = projects.filter(p => !p.hasRunning).map(p => p.sourceTitle);
      const anyRunning = projects.some(p => p.hasRunning);
      const selectedRunCount = projects
        .filter(p => selectedTitles.has(p.sourceTitle))
        .reduce((sum, p) => sum + p.runs.length, 0);

      function toggleProject(title) {
        setSelectedTitles(prev => {
          const next = new Set(prev);
          if (next.has(title)) next.delete(title);
          else next.add(title);
          return next;
        });
      }

      return h("div", {
        className: "qa-scope-overlay",
        role: "dialog",
        "aria-modal": "true",
        "aria-label": "按项目清除评审记录",
        onClick: e => { if (e.target === e.currentTarget && !busy) onClose(); },
      },
        h("div", { className: "qa-scope-modal", style: { width: "min(760px, 95vw)", height: "min(580px, 86vh)" } },
          h("div", { className: "qa-scope-modal-head" },
            h("div", null,
              h("strong", { style: { fontSize: "16px" } }, "🗑️ 按项目清除评审记录（彻底删除）"),
              h("p", { className: "qa-muted", style: { fontSize: "12px", marginTop: "2px" } },
                "按项目批量清理自动评审历史记录、生成脚本、截图、录屏与 HTML 报告文件")),
            h("button", { type: "button", disabled: busy, style: { height: "32px", minHeight: "32px", whiteSpace: "nowrap", flex: "none" }, onClick: onClose }, "关闭 ✕")),

          projects.length === 0
            ? h("div", { style: { flex: 1, display: "grid", placeItems: "center", padding: "24px" } },
              h("p", { className: "qa-muted" }, "当前没有任何已保存的自动评审记录。"))
            : h(Fragment, null,
              h("div", {
                className: "qa-row",
                style: { justifyContent: "space-between", padding: "10px 18px", borderBottom: "1px solid #e2e8f0", background: "#f8fafc", flex: "none" },
              },
                h("span", { style: { fontSize: "12.5px", fontWeight: 600, color: "#334155" } },
                  "共 " + projects.length + " 个项目 · " + runs.length + " 条评审记录（已选 " + selectedTitles.size + " 个项目）"),
                h("div", { className: "qa-row", style: { gap: "6px" } },
                  h("button", {
                    type: "button", disabled: busy || selectableTitles.length === 0,
                    style: { height: "30px", minHeight: "30px", padding: "0 10px", fontSize: "12px", whiteSpace: "nowrap", flex: "none" },
                    onClick: () => setSelectedTitles(new Set(selectableTitles)),
                  }, "全选"),
                  h("button", {
                    type: "button", disabled: busy || selectedTitles.size === 0,
                    style: { height: "30px", minHeight: "30px", padding: "0 10px", fontSize: "12px", whiteSpace: "nowrap", flex: "none" },
                    onClick: () => setSelectedTitles(new Set()),
                  }, "清空"))),
              h("div", { className: "qa-ar-clear-list" },
                projects.map(proj => {
                  const checked = selectedTitles.has(proj.sourceTitle);
                  return h("label", {
                    key: proj.sourceTitle,
                    className: "qa-ar-clear-item",
                    "data-checked": String(checked),
                  },
                    h("input", {
                      type: "checkbox",
                      checked,
                      disabled: busy || proj.hasRunning,
                      style: { width: "16px", height: "16px", minHeight: 0, accentColor: "#dc2626" },
                      onChange: () => toggleProject(proj.sourceTitle),
                    }),
                    h("div", { style: { minWidth: 0, display: "grid", gap: "3px" } },
                      h("div", { className: "qa-row", style: { gap: "6px", flexWrap: "wrap" } },
                        h("strong", { style: { fontSize: "13.5px", color: "#0f172a" } }, "📁 " + proj.sourceTitle),
                        proj.hasActive && h("span", { className: "qa-status-badge", "data-state": "running" }, "当前打开"),
                        proj.hasRunning && h("span", { className: "qa-status-badge", "data-state": "attention" }, "运行中 · 不可删")),
                      h("span", { className: "qa-muted", style: { fontSize: "12px" } },
                        proj.runs.length + " 次评审记录 · 共 " + proj.totalCases + " 条用例"
                        + (proj.latestAt ? (" · 最近更新 " + arFormatTime(proj.latestAt)) : ""))),
                    h("span", { className: "qa-status-badge", "data-state": checked ? "failed" : "queued" },
                      proj.runs.length + " 条"));
                }))),

          h("div", { className: "qa-scope-modal-foot" },
            h("div", { className: "qa-row", style: { gap: "6px" } },
              confirmAll
                ? h(Fragment, null,
                  h("button", {
                    type: "button", disabled: busy || anyRunning,
                    style: { height: "32px", minHeight: "32px", padding: "0 12px", fontSize: "12px", background: "#b91c1c", color: "#fff", borderColor: "#b91c1c", fontWeight: 650, whiteSpace: "nowrap", flex: "none" },
                    onClick: () => void onDeleteProjects({ clearAll: true }),
                  }, busy ? "正在清空…" : "确认清空全部评审"),
                  h("button", {
                    type: "button", disabled: busy,
                    style: { height: "32px", minHeight: "32px", padding: "0 10px", fontSize: "12px", whiteSpace: "nowrap", flex: "none" },
                    onClick: () => setConfirmAll(false),
                  }, "取消"))
                : h("button", {
                  type: "button", disabled: busy || runs.length === 0 || anyRunning,
                  style: { height: "32px", minHeight: "32px", padding: "0 12px", fontSize: "12px", color: "#b91c1c", borderColor: "#fca5a5", whiteSpace: "nowrap", flex: "none" },
                  onClick: () => setConfirmAll(true),
                }, "清空全部评审")),
            h("div", { className: "qa-row", style: { gap: "8px" } },
              h("button", {
                type: "button", disabled: busy,
                style: { height: "34px", minHeight: "34px", padding: "0 13px", fontSize: "12.5px", whiteSpace: "nowrap", flex: "none" },
                onClick: onClose,
              }, "关闭"),
              h("button", {
                type: "button",
                disabled: busy || selectedTitles.size === 0,
                style: {
                  height: "34px", minHeight: "34px", padding: "0 14px", fontSize: "12.5px",
                  background: selectedTitles.size > 0 ? "#dc2626" : "#f1f5f9",
                  color: selectedTitles.size > 0 ? "#fff" : "#94a3b8",
                  borderColor: selectedTitles.size > 0 ? "#dc2626" : "#CBD5E1",
                  fontWeight: 650, whiteSpace: "nowrap", flex: "none",
                },
                onClick: () => void onDeleteProjects({ sourceTitles: Array.from(selectedTitles) }),
              }, busy
                ? "正在删除…"
                : ("🗑️ 彻底删除所选项目的全部评审记录" + (selectedRunCount > 0 ? (" (" + selectedRunCount + "条)") : "")))))));
    }

    function AutoReviewWorkbench({ pickDirectory, embedded = false }) {
      const [runs, setRuns] = useState([]);
      const [sourceJobs, setSourceJobs] = useState([]);
      const [activeId, setActiveId] = useState("");
      const [creatingNew, setCreatingNew] = useState(false);
      const [activeStep, setActiveStep] = useState("setup");
      const [detail, setDetail] = useState(null);
      const [listLoading, setListLoading] = useState(true);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState("");
      const [notice, setNotice] = useState("");
      const [listTick, setListTick] = useState(0);
      const [clearModalOpen, setClearModalOpen] = useState(false);

      // Step 1 — 新建评审表单状态
      const [sourceType, setSourceType] = useState("job");
      const [sourceJobId, setSourceJobId] = useState("");
      const [uploadFileName, setUploadFileName] = useState("");
      const [uploadFileSize, setUploadFileSize] = useState(0);
      const [uploadFileBase64, setUploadFileBase64] = useState("");
      const [newTitle, setNewTitle] = useState("");
      const [newBaseUrl, setNewBaseUrl] = useState("");
      const [newSourcePath, setNewSourcePath] = useState("");
      const [newLoginPath, setNewLoginPath] = useState("/login");
      const [newAdminUser, setNewAdminUser] = useState("");
      const [newAdminPass, setNewAdminPass] = useState("");
      const [newNormalUser, setNewNormalUser] = useState("");
      const [newNormalPass, setNewNormalPass] = useState("");
      const fileInputRef = useRef(null);

      // Step 1 — 已有任务内联配置编辑
      const [editBaseUrl, setEditBaseUrl] = useState("");
      const [editSourcePath, setEditSourcePath] = useState("");
      const [editLoginPath, setEditLoginPath] = useState("/login");
      const [editAdminUser, setEditAdminUser] = useState("");
      const [editAdminPass, setEditAdminPass] = useState("");
      const [editNormalUser, setEditNormalUser] = useState("");
      const [editNormalPass, setEditNormalPass] = useState("");

      // Step 2 — 写代码与自检状态
      const [codeModule, setCodeModule] = useState("");
      const [codeSearch, setCodeSearch] = useState("");
      const [selectedCodeIds, setSelectedCodeIds] = useState([]);
      const [expandedCodeIds, setExpandedCodeIds] = useState({});
      const [copiedCodeId, setCopiedCodeId] = useState("");
      const [editingScriptId, setEditingScriptId] = useState("");
      const [editScriptRole, setEditScriptRole] = useState("admin");
      const [editScriptSteps, setEditScriptSteps] = useState("");
      const [editScriptNote, setEditScriptNote] = useState("");
      const [savingScript, setSavingScript] = useState(false);
      const [diagnosingCaseId, setDiagnosingCaseId] = useState("");
      const [diagnosingBatch, setDiagnosingBatch] = useState(false);

      // Step 3 — 执行状态 & 按需页内实时观看
      const [execBaseUrl, setExecBaseUrl] = useState("");
      const [execRecordVideo, setExecRecordVideo] = useState(true);
      const [execScreenshots, setExecScreenshots] = useState(true);
      const [liveWatchOpen, setLiveWatchOpen] = useState(false);
      const [liveWatchCaseId, setLiveWatchCaseId] = useState("");
      const [liveWatchData, setLiveWatchData] = useState(null);
      const [execModule, setExecModule] = useState("");
      const [execSearch, setExecSearch] = useState("");
      const [selectedExecIds, setSelectedExecIds] = useState([]);
      const execAutoInitRef = useRef("");

      // Step 4 & Step 5 — 证据中心、视频弹窗与总报告筛选状态
      const [evidenceModule, setEvidenceModule] = useState("all");
      const [evidenceFilter, setEvidenceFilter] = useState("all");
      const [evidenceSearch, setEvidenceSearch] = useState("");
      const [selectedEvidenceId, setSelectedEvidenceId] = useState("");
      const [lightbox, setLightbox] = useState(null); // { items, index }
      const [videoModal, setVideoModal] = useState(null); // { title, videoUrl, dlUrl, posterUrl }

      // 按需实时观看轮询：仅弹窗打开时每 450ms 拉取一帧并续期心跳；关闭立即停抓（0 后台开销）
      useEffect(() => {
        if (!liveWatchOpen || !activeId) return;
        let cancelled = false;
        let timer = 0;
        const poll = async () => {
          if (cancelled) return;
          try {
            const q = ROUTE + "?autoReviewLiveFrame=" + encodeURIComponent(activeId)
              + (liveWatchCaseId ? ("&caseId=" + encodeURIComponent(liveWatchCaseId)) : "");
            const res = await fetch(q, { cache: "no-store" });
            if (res.ok && !cancelled) {
              const data = await res.json();
              if (!cancelled && data && data.ok) setLiveWatchData(data);
            }
          } catch {}
          if (!cancelled) timer = window.setTimeout(poll, 450);
        };
        void poll();
        return () => {
          cancelled = true;
          if (timer) window.clearTimeout(timer);
          fetch(ROUTE, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "setAutoReviewLiveWatch", id: activeId, enabled: false }),
          }).catch(() => {});
        };
      }, [liveWatchOpen, activeId, liveWatchCaseId]);
      const [reportModule, setReportModule] = useState("all");
      const [reportOutcomeFilter, setReportOutcomeFilter] = useState("failed");
      const [testingTarget, setTestingTarget] = useState(false);
      const [targetTestResult, setTargetTestResult] = useState(null);

      const activeRun = !creatingNew ? (detail?.run || null) : null;
      const casesData = !creatingNew ? (detail?.casesData || null) : null;
      const scriptsData = !creatingNew ? (detail?.scriptsData || null) : null;
      const genStatus = !creatingNew ? (detail?.genStatus || null) : null;
      const execStatus = !creatingNew ? (detail?.execStatus || null) : null;
      const diagStatus = !creatingNew ? (detail?.diagStatus || null) : null;
      const results = !creatingNew ? (detail?.results || null) : null;
      const executionLog = !creatingNew ? (detail?.executionLog || "") : "";

      const allCases = casesData?.cases || [];
      const allModules = casesData?.modules || [];
      const scriptsMap = scriptsData?.scripts || {};
      const generatedIds = allCases.filter(c => Boolean(scriptsMap[c.id])).map(c => c.id);
      const resultCases = results?.cases || [];
      const resultCaseById = {};
      for (const rc of resultCases) resultCaseById[rc.case_id] = rc;

      const isRunning = activeRun?.running === "generating" || activeRun?.running === "executing";
      const isDiagRunning = Boolean(diagStatus?.running);
      const prevRunningRef = useRef(false);
      const [liveNow, setLiveNow] = useState(() => Date.now());
      const [stopping, setStopping] = useState(false);

      useEffect(() => {
        if (!isRunning) return;
        setLiveNow(Date.now());
        const timer = window.setInterval(() => setLiveNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
      }, [isRunning]);

      function fmtLiveElapsed(isoStr) {
        if (!isoStr) return "";
        const ms = liveNow - Date.parse(isoStr);
        if (!Number.isFinite(ms) || ms < 0) return "0s";
        const sec = Math.floor(ms / 1000);
        if (sec < 60) return sec + "s";
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
      }

      async function handleStopRun() {
        if (!activeId || stopping) return;
        setStopping(true);
        setError("");
        try {
          await request({ action: "stopAutoReview", id: activeId });
          const loaded = await fetchDetail(activeId);
          if (loaded) setDetail(loaded);
          setListTick(t => t + 1);
        } catch (err) {
          setError(err?.message || "停止任务失败。");
        } finally {
          setStopping(false);
        }
      }

      async function handleTestTarget({ baseUrl, loginPath, adminUser, adminPass, runId = "" }) {
        const url = String(baseUrl || "").trim();
        if (!url) {
          setTargetTestResult({ ok: false, message: "请先填写目标项目网址（以 http:// 或 https:// 开头）。" });
          return;
        }
        setTestingTarget(true);
        setTargetTestResult(null);
        try {
          const res = await request({
            action: "testAutoReviewTarget",
            id: runId || undefined,
            baseUrl: url,
            loginPath: loginPath || "/login",
            adminUser: adminUser || "",
            adminPass: adminPass || "",
          });
          setTargetTestResult(res);
        } catch (err) {
          setTargetTestResult({ ok: false, message: err?.message || "连接测试失败，请检查网址与网络。" });
        } finally {
          setTestingTarget(false);
        }
      }

      function openCaseVideoModal(rc) {
        if (!rc?.video || !activeId) return;
        const shots = arCollectCaseShots(rc);
        const posterShot = shots.find(s => s.kind !== "failure") || shots[0];
        setVideoModal({
          title: rc.case_id + " · " + rc.title,
          videoUrl: arMediaUrl(activeId, rc.video),
          dlUrl: arMediaUrl(activeId, rc.video, true),
          posterUrl: posterShot ? arMediaUrl(activeId, posterShot.file) : "",
        });
      }

      function openCaseShotsLightbox(rc) {
        const shots = arCollectCaseShots(rc);
        if (!shots.length) return;
        setLightbox({ items: shots, index: 0 });
      }

      // 1. 拉取历史评审列表 & 可导入的「写测试用例」任务
      useEffect(() => {
        const controller = new AbortController();
        setListLoading(true);
        request(undefined, controller.signal, "?autoReview=1")
          .then(data => {
            if (controller.signal.aborted) return;
            const nextRuns = Array.isArray(data?.runs) ? data.runs : [];
            const nextJobs = Array.isArray(data?.sourceJobs) ? data.sourceJobs : [];
            setRuns(nextRuns);
            setSourceJobs(nextJobs);
            if (!activeId && !creatingNew) {
              if (nextRuns.length > 0) {
                setActiveId(nextRuns[0].id);
              } else {
                setCreatingNew(true);
                setActiveStep("setup");
              }
            }
            if (nextJobs.length > 0 && !sourceJobId) {
              setSourceJobId(nextJobs[0].id);
              if (!newSourcePath && nextJobs[0].sourcePath) setNewSourcePath(nextJobs[0].sourcePath);
            } else if (nextJobs.length === 0 && sourceType === "job" && !uploadFileBase64) {
              setSourceType("file");
            }
          })
          .catch(err => {
            if (!controller.signal.aborted) setError(err.message);
          })
          .finally(() => {
            if (!controller.signal.aborted) setListLoading(false);
          });
        return () => controller.abort();
      }, [listTick]);

      // 2. 拉取当前选中的评审任务详情
      const fetchDetail = async (id, signal) => {
        if (!id) return null;
        const data = await request(undefined, signal, "?autoReviewId=" + encodeURIComponent(id));
        return data;
      };

      useEffect(() => {
        if (!activeId || creatingNew) return;
        const controller = new AbortController();
        setError("");
        fetchDetail(activeId, controller.signal)
          .then(data => {
            if (controller.signal.aborted || !data) return;
            setDetail(data);
            const r = data.run || {};
            setEditBaseUrl(r.baseUrl || "");
            setEditSourcePath(r.sourcePath || "");
            setEditLoginPath(r.loginPath || "/login");
            setEditAdminUser("");
            setEditAdminPass("");
            setEditNormalUser("");
            setEditNormalPass("");
            setExecBaseUrl(r.baseUrl || "");
          })
          .catch(err => {
            if (!controller.signal.aborted) setError(err.message);
          });
        return () => controller.abort();
      }, [activeId, creatingNew]);

      // 3. 当 running 为 "generating" / "executing" 或 Harness 正在深度排查时自动轮询，切页不丢状态
      useEffect(() => {
        if (!activeId || creatingNew || (!isRunning && !isDiagRunning)) return;
        let cancelled = false;
        let inFlight = false;
        const tick = async () => {
          if (cancelled || inFlight) return;
          inFlight = true;
          try {
            const data = await fetchDetail(activeId);
            if (!cancelled && data) setDetail(data);
          } catch {
            // 忽略偶发轮询抖动，下个周期重试
          } finally {
            inFlight = false;
          }
        };
        const timer = setInterval(() => { void tick(); }, 1800);
        return () => {
          cancelled = true;
          clearInterval(timer);
        };
      }, [activeId, creatingNew, isRunning, isDiagRunning]);

      // 运行结束时自动刷新顶部历史列表统计
      useEffect(() => {
        if (prevRunningRef.current && !isRunning) {
          setListTick(t => t + 1);
        }
        prevRunningRef.current = isRunning;
      }, [isRunning]);

      // 智能增量自动勾选第 ③ 步：只选中「未执行 + 上次失败」的用例，自动跳过已通过用例，绝不反复重跑已测完的用例
      useEffect(() => {
        if (!activeId || creatingNew || generatedIds.length === 0) return;
        const initKey = activeId + ":" + generatedIds.length + ":" + resultCases.filter(r => r.outcome === "passed").length;
        if (execAutoInitRef.current !== initKey) {
          execAutoInitRef.current = initKey;
          const pendingOrFailed = generatedIds.filter(id => resultCaseById[id]?.outcome !== "passed");
          setSelectedExecIds(pendingOrFailed);
        }
      }, [activeId, creatingNew, generatedIds.length, resultCases.length]);

      // 自动选中第 ④ 步证据用例（优先首个失败用例）
      useEffect(() => {
        if (creatingNew || resultCases.length === 0) return;
        if (!selectedEvidenceId || !resultCases.some(c => c.case_id === selectedEvidenceId)) {
          const firstFail = resultCases.find(c => c.outcome === "failed" || c.outcome === "error");
          setSelectedEvidenceId((firstFail || resultCases[0]).case_id);
        }
      }, [creatingNew, activeId, resultCases.length]);

      // 计算步骤可用性与状态
      const failedResultCount = resultCases.filter(c => c.outcome === "failed" || c.outcome === "error").length;
      const available = {
        setup: true,
        code: !creatingNew && Boolean(activeRun) && allCases.length > 0,
        execute: !creatingNew && Boolean(activeRun) && generatedIds.length > 0,
        evidence: !creatingNew && Boolean(activeRun) && (resultCases.length > 0 || Boolean(executionLog) || Object.keys(execStatus?.cases || {}).length > 0),
        report: !creatingNew && Boolean(activeRun) && resultCases.length > 0,
      };
      const viewedStep = available[activeStep] ? activeStep : "setup";
      const stepStateMap = {
        setup: !creatingNew && activeRun ? "complete" : "pending",
        code: activeRun?.running === "generating" ? "running"
          : generatedIds.length > 0 && generatedIds.length >= allCases.length ? "complete"
          : generatedIds.length > 0 ? "partial" : "pending",
        execute: activeRun?.running === "executing" ? "running"
          : resultCases.length > 0 && failedResultCount > 0 ? "failed"
          : resultCases.length > 0 ? "complete" : "pending",
        evidence: resultCases.length > 0 ? "saved" : "pending",
        report: resultCases.length > 0 && failedResultCount > 0 ? "attention"
          : resultCases.length > 0 ? "complete" : "pending",
      };

      function resetForRunSwitch(nextId) {
        setActiveId(nextId);
        setCreatingNew(false);
        setClearModalOpen(false);
        setError("");
        setNotice("");
        setTargetTestResult(null);
        setEvidenceModule("all");
        setReportModule("all");
        setCodeModule("");
        setCodeSearch("");
        setSelectedCodeIds([]);
        setExpandedCodeIds({});
        setExecModule("");
        setExecSearch("");
        setSelectedExecIds([]);
        setEvidenceFilter("all");
        setEvidenceSearch("");
        setSelectedEvidenceId("");
        execAutoInitRef.current = "";
      }

      function startNewReview() {
        setCreatingNew(true);
        setActiveStep("setup");
        setClearModalOpen(false);
        setError("");
        setNotice("");
        setNewTitle("");
        setNewBaseUrl("");
        setUploadFileName("");
        setUploadFileSize(0);
        setUploadFileBase64("");
        setNewAdminUser("");
        setNewAdminPass("");
        setNewNormalUser("");
        setNewNormalPass("");
        setNewLoginPath("/login");
        if (sourceJobs.length > 0) {
          setSourceType("job");
          setSourceJobId(sourceJobs[0].id);
          setNewSourcePath(sourceJobs[0].sourcePath || "");
        } else {
          setSourceType("file");
          setNewSourcePath("");
        }
      }

      function selectSourceJob(jobId) {
        setSourceJobId(jobId);
        const found = sourceJobs.find(j => j.id === jobId);
        if (found) {
          if (found.sourcePath) setNewSourcePath(found.sourcePath);
          if (!newTitle.trim() && found.sourceTitle) setNewTitle(found.sourceTitle + " · 自动评审");
        }
      }

      async function handleFileSelect(event) {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!file) return;
        setError("");
        if (!/\.(csv|xlsx)$/i.test(file.name)) {
          setError("请上传 .csv 或 .xlsx 格式的测试用例文件。");
          return;
        }
        if (!file.size || file.size > 10 * 1024 * 1024) {
          setError("测试用例文件需为非空且不超过 10 MB。");
          return;
        }
        try {
          const b64 = await arReadFileAsBase64(file);
          setUploadFileName(file.name);
          setUploadFileSize(file.size);
          setUploadFileBase64(b64);
          if (!newTitle.trim()) {
            setNewTitle(file.name.replace(/\.(csv|xlsx)$/i, "") + " · 自动评审");
          }
        } catch (err) {
          setError(err.message);
        }
      }

      async function handleCreateReview(event) {
        event.preventDefault();
        setError("");
        setNotice("");
        if (sourceType === "job" && !sourceJobId) {
          setError("请先选择一个「写测试用例」项目，或切换为上传 CSV / Excel 用例文件。");
          return;
        }
        if (sourceType === "file" && !uploadFileBase64) {
          setError("请先选择并上传 .csv 或 .xlsx 测试用例文件。");
          return;
        }
        if (!newBaseUrl.trim()) {
          setError("请填写目标项目网址（如 http://127.0.0.1:5175）。");
          return;
        }
        setBusy(true);
        try {
          const payload = {
            action: "createAutoReview",
            title: newTitle.trim() || undefined,
            sourceType,
            sourceJobId: sourceType === "job" ? sourceJobId : undefined,
            fileName: sourceType === "file" ? uploadFileName : undefined,
            fileContentBase64: sourceType === "file" ? uploadFileBase64 : undefined,
            sourcePath: newSourcePath.trim() || undefined,
            baseUrl: newBaseUrl.trim(),
            loginPath: newLoginPath.trim() || "/login",
            adminUser: newAdminUser.trim() || undefined,
            adminPass: newAdminPass || undefined,
            normalUser: newNormalUser.trim() || undefined,
            normalPass: newNormalPass || undefined,
          };
          const res = await request(payload);
          if (res?.id) {
            resetForRunSwitch(res.id);
            const loaded = await fetchDetail(res.id);
            if (loaded) {
              setDetail(loaded);
              setEditBaseUrl(loaded.run?.baseUrl || newBaseUrl.trim());
              setEditSourcePath(loaded.run?.sourcePath || newSourcePath.trim());
              setEditLoginPath(loaded.run?.loginPath || "/login");
              setExecBaseUrl(loaded.run?.baseUrl || newBaseUrl.trim());
            }
            setActiveStep("code");
            setListTick(t => t + 1);
            setNotice("用例解析完成，请勾选需要编写脚本并自检的板块或用例。");
          }
        } catch (err) {
          setError(err.message);
        } finally {
          setBusy(false);
        }
      }

      async function handleUpdateConfig(event) {
        event.preventDefault();
        if (!activeId) return;
        setBusy(true);
        setError("");
        setNotice("");
        try {
          const payload = {
            action: "updateAutoReviewConfig",
            id: activeId,
            baseUrl: editBaseUrl.trim(),
            sourcePath: editSourcePath.trim(),
            loginPath: editLoginPath.trim() || "/login",
          };
          if (editAdminUser.trim()) payload.adminUser = editAdminUser.trim();
          if (editAdminPass) payload.adminPass = editAdminPass;
          if (editNormalUser.trim()) payload.normalUser = editNormalUser.trim();
          if (editNormalPass) payload.normalPass = editNormalPass;
          await request(payload);
          const loaded = await fetchDetail(activeId);
          if (loaded) {
            setDetail(loaded);
            setExecBaseUrl(loaded.run?.baseUrl || editBaseUrl.trim());
          }
          setEditAdminUser("");
          setEditAdminPass("");
          setEditNormalUser("");
          setEditNormalPass("");
          setListTick(t => t + 1);
          setNotice("评审环境配置已保存更新。");
        } catch (err) {
          setError(err.message);
        } finally {
          setBusy(false);
        }
      }

      async function handleDeleteByProjects({ sourceTitles, clearAll } = {}) {
        setBusy(true);
        setError("");
        setNotice("");
        try {
          const payload = clearAll
            ? { action: "deleteAutoReviews", clearAll: true }
            : { action: "deleteAutoReviews", sourceTitles: Array.isArray(sourceTitles) ? sourceTitles : [] };
          await request(payload);
          const titleSet = new Set(Array.isArray(sourceTitles) ? sourceTitles : []);
          const remaining = clearAll
            ? []
            : runs.filter(r => !titleSet.has(r.sourceTitle || r.title || "未命名项目"));
          const activeWasDeleted = Boolean(activeId) && (clearAll || !remaining.some(r => r.id === activeId));
          setClearModalOpen(false);
          setListTick(t => t + 1);
          if (activeWasDeleted) {
            setDetail(null);
            if (remaining.length > 0) {
              resetForRunSwitch(remaining[0].id);
              setActiveStep("setup");
            } else {
              setActiveId("");
              startNewReview();
            }
          }
          setNotice(clearAll ? "已彻底清空全部自动评审记录。" : "已彻底删除所选项目的全部评审记录。");
        } catch (err) {
          setError(err?.message || "删除评审记录失败。");
        } finally {
          setBusy(false);
        }
      }

      async function handleGenerateCode(overrideIds) {
        const idsToRun = Array.isArray(overrideIds) && overrideIds.length > 0 ? overrideIds : selectedCodeIds;
        if (!activeId || idsToRun.length === 0) return;
        setBusy(true);
        setError("");
        setNotice("");
        try {
          await request({
            action: "generateAutoReviewCode",
            id: activeId,
            caseIds: idsToRun,
          });
          const loaded = await fetchDetail(activeId);
          if (loaded) setDetail(loaded);
          setListTick(t => t + 1);
        } catch (err) {
          setError(err.message);
        } finally {
          setBusy(false);
        }
      }

      function openScriptEditor(c, sc) {
        setEditingScriptId(c.id);
        setEditScriptRole(sc?.loginRole || "admin");
        setEditScriptSteps(JSON.stringify(Array.isArray(sc?.steps) ? sc.steps : [], null, 2));
        setEditScriptNote(sc?.reviewStatus === "needs_manual" ? "人工复核确认通过" : (sc?.reviewSummary || "人工复核确认通过"));
      }

      async function handleSaveScriptEdit(caseId, reviewStatus = "passed") {
        if (!activeId || !caseId || savingScript) return;
        let parsedSteps;
        try {
          parsedSteps = JSON.parse(editScriptSteps || "[]");
          if (!Array.isArray(parsedSteps) || parsedSteps.length === 0) {
            setError("执行步骤必须是非空 JSON 数组（例如 [{\"op\":\"goto\",...}]）。");
            return;
          }
        } catch (err) {
          setError("执行步骤 JSON 格式有误：" + (err?.message || "请检查括号与引号"));
          return;
        }
        setSavingScript(true);
        setError("");
        setNotice("");
        try {
          await request({
            action: "updateAutoReviewScript",
            id: activeId,
            caseId,
            loginRole: editScriptRole,
            steps: parsedSteps,
            reviewStatus,
            reviewSummary: editScriptNote.trim() || "人工复核确认通过",
          });
          const loaded = await fetchDetail(activeId);
          if (loaded) setDetail(loaded);
          setEditingScriptId("");
          setNotice("已保存 " + caseId + " 的人工调整并标记为复核通过。");
        } catch (err) {
          setError(err?.message || "保存人工调整失败。");
        } finally {
          setSavingScript(false);
        }
      }

      async function handleDiagnoseCase(caseId, kind = "review_failure", autoApplyFix = false) {
        if (!activeId || !caseId || diagnosingCaseId || isDiagRunning) return;
        setDiagnosingCaseId(caseId);
        setError("");
        setNotice("");
        try {
          const res = await request({
            action: "diagnoseAutoReviewCase",
            id: activeId,
            caseId,
            kind,
            autoApplyFix,
          });
          const loaded = await fetchDetail(activeId);
          if (loaded) setDetail(loaded);
          if (res?.alreadyRunning) {
            setNotice("🤖 DeepSeek Harness 正在排查中，无需重复点击，进度将实时更新。");
          } else {
            setNotice("🤖 已启动 DeepSeek Harness 深度排查（" + caseId + "），切换页面不中断，完成后自动展示结论。");
          }
        } catch (err) {
          setError("Harness 深度排查失败：" + (err?.message || "未知错误"));
        } finally {
          setDiagnosingCaseId("");
        }
      }

      async function handleDiagnoseBatch(mode = "failed") {
        if (!activeId || diagnosingBatch || isDiagRunning) return;
        setDiagnosingBatch(true);
        setError("");
        setNotice("");
        try {
          const res = await request({
            action: "diagnoseAutoReviewFailedBatch",
            id: activeId,
            mode,
            autoApplyFix: mode === "needs_manual",
          });
          const loaded = await fetchDetail(activeId);
          if (loaded) setDetail(loaded);
          if (res?.alreadyRunning) {
            setNotice("🤖 DeepSeek Harness 批量排查已在运行中，请耐心等待当前进度完成。");
          } else if (res?.started) {
            setNotice("🤖 已启动 DeepSeek Harness 批量深度排查（共 " + (res?.count || 0) + " 条），完成后结论自动展示在各用例下方。");
          } else {
            setNotice("当前没有需要排查的失败或待复核用例。");
          }
        } catch (err) {
          setError("Harness 批量深度排查失败：" + (err?.message || "未知错误"));
        } finally {
          setDiagnosingBatch(false);
        }
      }

      async function handleApplyHarnessFix(caseId, diag, rerunNow = false) {
        if (!activeId || !caseId || !diag?.repairedScript?.steps?.length) return;
        setSavingScript(true);
        setError("");
        setNotice("");
        try {
          await request({
            action: "updateAutoReviewScript",
            id: activeId,
            caseId,
            loginRole: diag.repairedScript.loginRole || "admin",
            steps: diag.repairedScript.steps,
            reviewStatus: "passed",
            reviewSummary: "已应用 DeepSeek Harness 修复方案：" + (diag.summary || ""),
          });
          if (rerunNow && execBaseUrl.trim()) {
            await request({
              action: "executeAutoReview",
              id: activeId,
              caseIds: [caseId],
              baseUrl: execBaseUrl.trim(),
              headed: false,
              recordVideo: execRecordVideo,
              screenshots: execScreenshots,
            });
            setActiveStep("execute");
            setNotice(" 已修复 " + caseId + " 并自动开始真机重跑验证！");
          } else {
            setNotice(" 已将 Harness 修复方案应用到 " + caseId + "。");
          }
          const loaded = await fetchDetail(activeId);
          if (loaded) setDetail(loaded);
        } catch (err) {
          setError("应用修复方案失败：" + (err?.message || "未知错误"));
        } finally {
          setSavingScript(false);
        }
      }

      function renderHarnessDiagnosisCard(caseId, diag) {
        if (!diag) return null;
        const isBug = diag.verdict === "product_bug";
        const isEnv = diag.verdict === "env_issue";
        const friendlyTag = isBug ? " 系统本身有 Bug" : (isEnv ? "🔐 环境或账号问题" : " 测试脚本需修正");
        const nextHint = isBug
          ? "建议：将下方源码位置发给开发修复"
          : (isEnv ? "建议：点第 ① 步检查目标网址或登录账号" : "建议：点击右侧「 一键修复并重跑」自动解决");
        return h("div", {
          style: {
            border: "1.5px solid " + (isBug ? "#fca5a5" : (isEnv ? "#fcd34d" : "#c4b5fd")),
            background: isBug ? "#fff5f5" : (isEnv ? "#fffbeb" : "#EFF6FF"),
            borderRadius: "10px",
            padding: "10px 12px",
            display: "grid",
            gap: "6px",
            fontSize: "12.5px",
          },
        },
          h("div", { className: "qa-row", style: { justifyContent: "space-between", flexWrap: "wrap", gap: "6px" } },
            h("div", { className: "qa-row", style: { gap: "6px", flexWrap: "wrap" } },
              h("strong", { style: { color: "#4c1d95" } }, "🤖 DeepSeek Harness 诊断"),
              h("span", {
                className: "qa-status-badge",
                "data-state": isBug ? "failed" : "running",
              }, friendlyTag),
              h("span", { className: "qa-muted", style: { fontSize: "11.5px" } }, nextHint)),
            diag.repairedScript
              ? h("button", {
                type: "button",
                className: "qa-primary",
                disabled: savingScript || isRunning,
                style: { height: "28px", minHeight: "28px", padding: "0 12px", fontSize: "12px", background: "#1D4ED8", borderColor: "#1D4ED8" },
                onClick: () => void handleApplyHarnessFix(caseId, diag, Boolean(execBaseUrl.trim())),
              }, savingScript ? "修复中…" : " 一键修复并重跑")
              : (isEnv && h("button", {
                type: "button",
                style: { height: "26px", minHeight: "26px", padding: "0 10px", fontSize: "11.5px" },
                onClick: () => setActiveStep("setup"),
              }, "去第 ① 步检查账号 →"))),
          h("div", { style: { fontWeight: 600, color: "#0f172a" } }, diag.summary),
          diag.fixSuggestion && h("div", { style: { color: "#1e40af", lineHeight: 1.45 } }, "处理建议：" + diag.fixSuggestion),
          Array.isArray(diag.evidence) && diag.evidence.length > 0 && h("div", { style: { fontSize: "11.5px", color: "#475569" } },
            "定位源码：" + diag.evidence.slice(0, 2).map(ev => (ev.file || "") + (ev.line ? (":" + ev.line) : "")).filter(Boolean).join("、")));
      }

      async function handleExecuteReview() {
        if (!activeId || selectedExecIds.length === 0) return;
        if (!execBaseUrl.trim()) {
          setError("请先填写目标项目网址后再启动浏览器执行。");
          return;
        }
        setBusy(true);
        setError("");
        setNotice("");
        try {
          await request({
            action: "executeAutoReview",
            id: activeId,
            caseIds: selectedExecIds,
            baseUrl: execBaseUrl.trim(),
            headed: false,
            recordVideo: execRecordVideo,
            screenshots: execScreenshots,
          });
          const loaded = await fetchDetail(activeId);
          if (loaded) setDetail(loaded);
          setListTick(t => t + 1);
        } catch (err) {
          setError(err.message);
        } finally {
          setBusy(false);
        }
      }

      function toggleIds(currentList, idsToToggle, checked) {
        const set = new Set(currentList);
        for (const id of idsToToggle) {
          if (checked) set.add(id);
          else set.delete(id);
        }
        return Array.from(set);
      }

      async function copyCode(caseId, code) {
        try {
          await navigator.clipboard.writeText(code || "");
          setCopiedCodeId(caseId);
          setTimeout(() => setCopiedCodeId(curr => curr === caseId ? "" : curr), 1800);
        } catch {
          setError("无法自动写入剪贴板，请手动选中代码复制。");
        }
      }

      function jumpToEvidence(caseId) {
        const target = resultCases.find(c => c.case_id === caseId);
        setEvidenceModule(target ? (target.module || "默认板块") : "all");
        setEvidenceFilter("all");
        setEvidenceSearch("");
        setSelectedEvidenceId(caseId);
        setActiveStep("evidence");
      }

      // ================= Step 2 衍生数据 =================
      const codeSelectedSet = new Set(selectedCodeIds);
      const passedReviewCount = generatedIds.filter(id => scriptsMap[id]?.reviewStatus === "passed").length;
      const repairedReviewCount = generatedIds.filter(id => scriptsMap[id]?.reviewStatus === "repaired").length;
      const manualReviewCount = generatedIds.filter(id => scriptsMap[id]?.reviewStatus === "needs_manual").length;
      const codeKeyword = codeSearch.trim().toLowerCase();
      const visibleCodeCases = allCases.filter(c => {
        if (codeModule && c.module !== codeModule) return false;
        if (codeKeyword && ![c.id, c.title, c.module, c.route, c.precondition].some(v => String(v || "").toLowerCase().includes(codeKeyword))) return false;
        return true;
      });

      // ================= Step 3 衍生数据 =================
      const execSelectedSet = new Set(selectedExecIds);
      const generatedCases = allCases.filter(c => Boolean(scriptsMap[c.id]));
      const execModules = allModules
        .map(m => ({
          ...m,
          genIds: (m.caseIds || []).filter(id => Boolean(scriptsMap[id])),
        }))
        .filter(m => m.genIds.length > 0);
      const execKeyword = execSearch.trim().toLowerCase();
      const visibleExecCases = generatedCases.filter(c => {
        if (execModule && c.module !== execModule) return false;
        if (execKeyword && ![c.id, c.title, c.module, c.route].some(v => String(v || "").toLowerCase().includes(execKeyword))) return false;
        return true;
      });

      function getCaseExecInfo(caseId) {
        const live = execStatus?.cases?.[caseId];
        const res = resultCaseById[caseId];
        if (activeRun?.running === "executing" && live) {
          return { status: live.status, duration: live.duration, error: live.error };
        }
        if (res) {
          return { status: res.outcome, duration: res.duration, error: res.error };
        }
        if (live) {
          return { status: live.status, duration: live.duration, error: live.error };
        }
        return { status: "pending", duration: null, error: "" };
      }

      const failedExecCaseIds = generatedCases
        .filter(c => {
          const st = getCaseExecInfo(c.id).status;
          return st === "failed" || st === "error";
        })
        .map(c => c.id);

      // ================= Step 4 衍生数据 =================
      const evModuleScopedCases = evidenceModule === "all"
        ? resultCases
        : resultCases.filter(c => (c.module || "默认板块") === evidenceModule);
      const evPassedCases = evModuleScopedCases.filter(c => c.outcome === "passed");
      const evFailedCases = evModuleScopedCases.filter(c => c.outcome === "failed" || c.outcome === "error");
      const evKeyword = evidenceSearch.trim().toLowerCase();
      const filteredEvidenceCases = evModuleScopedCases.filter(c => {
        if (evidenceFilter === "failed" && c.outcome !== "failed" && c.outcome !== "error") return false;
        if (evidenceFilter === "passed" && c.outcome !== "passed") return false;
        if (evKeyword && ![c.case_id, c.title, c.module, c.error].some(v => String(v || "").toLowerCase().includes(evKeyword))) return false;
        return true;
      });
      const currentEvidenceCase = filteredEvidenceCases.find(c => c.case_id === selectedEvidenceId)
        || (evidenceModule === "all" ? resultCases.find(c => c.case_id === selectedEvidenceId) : null)
        || filteredEvidenceCases[0]
        || null;
      const currentEvidenceShots = arCollectCaseShots(currentEvidenceCase);
      const currentVideoUrl = currentEvidenceCase?.video ? arMediaUrl(activeId, currentEvidenceCase.video) : "";
      const currentVideoDlUrl = currentEvidenceCase?.video ? arMediaUrl(activeId, currentEvidenceCase.video, true) : "";

      // ================= Step 5 衍生数据 =================
      const reportSummary = results?.summary || {};
      const rTotal = Number(reportSummary.total ?? resultCases.length);
      const rPassed = Number(reportSummary.passed ?? evPassedCases.length);
      const rFailed = Number(reportSummary.failed ?? evFailedCases.length);
      const rSkipped = Number(reportSummary.skipped ?? Math.max(0, rTotal - rPassed - rFailed));
      const rPassRate = reportSummary.pass_rate !== undefined && reportSummary.pass_rate !== null
        ? Number(reportSummary.pass_rate)
        : (rTotal > 0 ? Math.round((rPassed / rTotal) * 1000) / 10 : 0);
      const rDuration = reportSummary.duration ?? 0;

      const reportModulesMap = new Map();
      for (const rc of resultCases) {
        const mod = rc.module || "默认板块";
        if (!reportModulesMap.has(mod)) {
          reportModulesMap.set(mod, { module: mod, total: 0, passed: 0, failed: 0, skipped: 0, failedCases: [], passedCases: [] });
        }
        const b = reportModulesMap.get(mod);
        b.total += 1;
        if (rc.outcome === "passed") {
          b.passed += 1;
          b.passedCases.push(rc);
        } else if (rc.outcome === "failed" || rc.outcome === "error") {
          b.failed += 1;
          b.failedCases.push(rc);
        } else {
          b.skipped += 1;
        }
      }
      const reportModules = Array.from(reportModulesMap.values()).sort((a, b) => {
        if (b.failed !== a.failed) return b.failed - a.failed;
        return a.module.localeCompare(b.module, "zh-CN");
      });

      const genPercent = genStatus?.total > 0 ? Math.min(100, Math.round((Number(genStatus.completed || 0) / genStatus.total) * 100)) : 0;
      const execPercent = execStatus?.total > 0 ? Math.min(100, Math.round((Number(execStatus.completed || 0) / execStatus.total) * 100)) : 0;
      const currentExecCaseObj = execStatus?.currentCaseId ? allCases.find(c => c.id === execStatus.currentCaseId) : null;

      return h("div", { "data-dumate-qaw": true, className: "qa-page qa-case-page qa-ar-page" },
        h("style", null, styles + "\n" + autoReviewStyles),

        // 1. 顶栏（与写测试用例完全统一风格）
        h("header", { className: "qa-topbar", style: embedded ? { padding: "6px 14px", background: "#f8fafc" } : undefined },
          !embedded && h("div", { className: "qa-brand" },
            h("div", { className: "qa-brand-logo qa-ar-brand-logo", "aria-hidden": true }, "评审"),
            h("div", { className: "qa-case-title" },
              h("h1", null, "自动评审 · DUMate"),
              h("p", { className: "qa-muted", title: activeRun?.title || "新建自动评审任务" },
                creatingNew || !activeRun
                  ? "新建评审任务 · 双模型自检 + 真机执行"
                  : ("当前：" + (activeRun.title || activeRun.sourceTitle || activeRun.id))))),
          h(AutoReviewStepper, {
            activeStep: viewedStep,
            available,
            stepStateMap,
            onSelect: id => { setError(""); setNotice(""); setActiveStep(id); },
          }),
          h("div", { className: "qa-topbar-actions" },
            runs.length > 0 && h("select", {
              value: creatingNew ? "" : activeId,
              disabled: busy,
              "aria-label": "历史自动评审任务",
              onChange: e => {
                if (e.target.value) resetForRunSwitch(e.target.value);
              },
            },
              h("option", { value: "", disabled: true }, "切换历史评审…"),
              runs.map(r => h("option", { key: r.id, value: r.id },
                (r.title || r.sourceTitle || r.id)
                + " (" + (r.caseCount || 0) + "条"
                + (r.running ? " · 运行中"
                  : (r.executedCount > 0 ? (" · 通过率 " + (r.passRate ?? 0) + "%")
                    : r.generatedCount > 0 ? (" · 已写 " + r.generatedCount) : ""))
                + ")"))),
            h("button", {
              type: "button",
              disabled: runs.length === 0 || isRunning || busy,
              "data-open-clear-modal": "",
              title: "按项目批量清除自动评审历史记录、脚本、截图、录屏与报告文件",
              style: { color: "#b91c1c", borderColor: "#fca5a5" },
              onClick: () => { setListTick(t => t + 1); setClearModalOpen(true); },
            }, "🗑️ 按项目清除"),
            h("button", {
              type: "button",
              className: creatingNew ? undefined : "qa-primary",
              "data-new-case-task": "",
              disabled: busy,
              onClick: startNewReview,
            }, "+ 新建评审"))),

        // 按项目清除评审记录弹窗
        clearModalOpen && h(AutoReviewClearModal, {
          runs,
          activeRunId: creatingNew ? "" : activeId,
          busy,
          onClose: () => setClearModalOpen(false),
          onDeleteProjects: handleDeleteByProjects,
        }),

        // 截图全屏 Lightbox
        lightbox && activeId && h(AutoReviewLightbox, {
          runId: activeId,
          items: lightbox.items,
          index: lightbox.index,
          onChangeIndex: nextIdx => setLightbox(curr => curr ? { ...curr, index: nextIdx } : null),
          onClose: () => setLightbox(null),
        }),

        //  居中视频回放弹窗（随时一键弹窗看高清回放，无需切页）
        videoModal && h("div", {
          className: "qa-ar-lightbox-overlay",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": "视频回放弹窗",
          onClick: () => setVideoModal(null),
        },
          h("div", {
            className: "qa-ar-lightbox-box",
            style: { width: "min(960px, 94vw)" },
            onClick: e => e.stopPropagation(),
          },
            h("div", { className: "qa-ar-lightbox-head" },
              h("strong", { style: { fontSize: "14px", color: "#0f172a" } }, " " + videoModal.title),
              h("div", { className: "qa-row", style: { gap: "8px" } },
                videoModal.dlUrl && h("a", {
                  className: "qa-export", href: videoModal.dlUrl, download: "",
                  style: { minHeight: "28px", fontSize: "12px", padding: "0 10px" },
                }, " 下载录屏 (.webm)"),
                h("button", {
                  type: "button",
                  style: { minHeight: "28px", fontSize: "12px", padding: "2px 12px" },
                  onClick: () => setVideoModal(null),
                }, "关闭"))),
            h("div", { style: { padding: "14px", background: "#0b1220", display: "grid", placeItems: "center" } },
              h("video", {
                key: videoModal.videoUrl,
                controls: true,
                autoPlay: true,
                poster: videoModal.posterUrl || undefined,
                style: { width: "100%", aspectRatio: "16 / 9", maxHeight: "76vh", display: "block", objectFit: "contain", borderRadius: "8px", background: "#000" },
                src: videoModal.videoUrl,
              })))),

        // 📺 按需实时执行画面弹窗（随时点开看当前运行画面，随时关闭不中断后台并发执行）
        liveWatchOpen && activeId && h("div", {
          className: "qa-ar-lightbox-overlay",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": "实时执行画面",
          onClick: () => setLiveWatchOpen(false),
        },
          h("div", {
            className: "qa-ar-lightbox-box",
            style: { width: "min(1040px, 94vw)" },
            onClick: e => e.stopPropagation(),
          },
            h("div", { className: "qa-ar-lightbox-head" },
              h("div", { className: "qa-row", style: { gap: "8px", flexWrap: "wrap", minWidth: 0 } },
                liveWatchData?.running && h("span", { className: "qa-live-dot", "aria-hidden": true }),
                h("strong", { style: { fontSize: "14px", color: "#0f172a" } },
                  "📺 实时执行画面"
                  + (liveWatchData?.meta?.caseId ? (" · " + liveWatchData.meta.caseId + " " + (liveWatchData.meta.title || "")) : "")),
                liveWatchData?.meta?.stepLabel && h("span", {
                  className: "qa-ar-mod-pill",
                  style: { background: "#eff6ff", color: "#1d4ed8", borderColor: "#bfdbfe" },
                }, liveWatchData.meta.stepLabel)),
              h("button", {
                type: "button",
                style: { minHeight: "28px", fontSize: "12px", padding: "2px 12px", whiteSpace: "nowrap" },
                onClick: () => setLiveWatchOpen(false),
              }, "✕ 关闭（后台继续跑）")),
            Array.isArray(liveWatchData?.meta?.activeCases) && liveWatchData.meta.activeCases.length > 0 && h("div", {
              className: "qa-row",
              style: { gap: "6px", flexWrap: "wrap", padding: "8px 16px", background: "#f8fafc", borderBottom: "1px solid #e2e8f0" },
            },
              h("span", { style: { fontSize: "12px", color: "#475569", fontWeight: 600 } }, "切换正在并发的用例："),
              h("button", {
                type: "button",
                className: liveWatchCaseId === "" ? "qa-primary" : "",
                style: { minHeight: "24px", padding: "1px 9px", fontSize: "11.5px" },
                onClick: () => setLiveWatchCaseId(""),
              }, " 自动跟随"),
              liveWatchData.meta.activeCases.map(ac => h("button", {
                key: ac.caseId,
                type: "button",
                className: liveWatchCaseId === ac.caseId ? "qa-primary" : "",
                style: { minHeight: "24px", padding: "1px 9px", fontSize: "11.5px", fontFamily: "ui-monospace,SFMono-Regular,Consolas,monospace" },
                title: ac.title || ac.caseId,
                onClick: () => setLiveWatchCaseId(ac.caseId),
              }, "● " + ac.caseId))),
            h("div", {
              style: {
                padding: "12px",
                background: "#0b1220",
                display: "grid",
                placeItems: "center",
                minHeight: "min(560px, 64vh)",
              },
            },
              liveWatchData?.imageDataUrl
                ? h("img", {
                    src: liveWatchData.imageDataUrl,
                    alt: "实时执行画面",
                    style: { width: "100%", maxHeight: "70vh", objectFit: "contain", borderRadius: "8px", background: "#000" },
                  })
                : h("div", { style: { color: "#CBD5E1", fontSize: "13.5px", textAlign: "center", padding: "32px" } },
                    liveWatchData?.running === false
                      ? "本轮后台并发执行已结束，可关闭本窗口到「第 ④ 步 证据与回放」查看完整高清录屏。"
                      : " 正在连接后台并发浏览器实时画面，马上出图…")))),

        // 主舞台
        h("section", { className: "qa-stage-canvas", "aria-label": arSteps.find(([id]) => id === viewedStep)?.[1] || "自动评审" },

          // 全局提示条 + DeepSeek Harness 持久化实时排查进度条（切页/刷新绝不丢失状态）
          diagStatus && (diagStatus.running || diagStatus.detail) && h("div", {
            role: "status",
            style: {
              flex: "none", marginBottom: "8px", padding: "8px 14px", borderRadius: "10px",
              display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap",
              border: diagStatus.stage === "failed" ? "1.5px solid #fca5a5" : (diagStatus.running ? "1.5px solid #8b5cf6" : "1.5px solid #86efac"),
              background: diagStatus.stage === "failed" ? "#fef2f2" : (diagStatus.running ? "#EFF6FF" : "#f0fdf4"),
              color: diagStatus.stage === "failed" ? "#991b1b" : (diagStatus.running ? "#4c1d95" : "#15803d"),
              fontSize: "12.5px", fontWeight: 600,
            },
          },
            h("div", { className: "qa-row", style: { gap: "8px" } },
              diagStatus.running && h("span", { className: "qa-live-dot", style: { background: "#2563EB" }, "aria-hidden": true }),
              h("span", null, diagStatus.detail || "🤖 DeepSeek Harness 正在深度排查…")),
            diagStatus.running
              ? h("span", { style: { fontSize: "11.5px", opacity: 0.85 } },
                "已完成 " + (diagStatus.completed || 0) + "/" + (diagStatus.total || 1) + " · 切换步骤不中断")
              : (diagStatus.stage === "complete" && viewedStep !== "report" && viewedStep !== "evidence" && h("button", {
                type: "button",
                style: { height: "26px", minHeight: "26px", padding: "0 10px", fontSize: "11.5px" },
                onClick: () => setActiveStep(resultCases.length > 0 ? "report" : "code"),
              }, "查看 Harness 诊断结论 →"))),
          (error || notice) && h("div", { style: { flex: "none", marginBottom: "8px", display: "grid", gap: "4px" } },
            error && h("div", { className: "qa-ar-err-box", role: "alert" }, h("strong", null, "✕ " + error)),
            notice && !error && h("div", {
              role: "status",
              style: { padding: "8px 12px", borderRadius: "9px", border: "1px solid #a7f3d0", background: "#ecfdf5", color: "#047857", fontSize: "12.5px", fontWeight: 600 },
            }, "✓ " + notice)),

          // ==================== STEP 1: 导入与配置 ====================
          viewedStep === "setup" && h("div", { className: "qa-wizard-wrap" },
            (creatingNew || !activeRun)
              ? h("form", { className: "qa-wizard-card", onSubmit: handleCreateReview },
                h("div", { className: "qa-wizard-head" },
                  h("div", { className: "qa-row", style: { gap: "12px" } },
                    h("h2", { style: { fontSize: "16px", margin: 0 } }, "第 ① 步：导入测试用例与配置运行环境"),
                    h("span", { className: "qa-muted", style: { fontSize: "12px" } },
                      "一键导入「写测试用例」成果或上传 CSV/Excel · 配置目标站点与只读源码目录")),
                  activeId && runs.length > 0 && h("button", {
                    type: "button", disabled: busy,
                    style: { minHeight: "30px", fontSize: "12px" },
                    onClick: () => { setCreatingNew(false); setError(""); setNotice(""); },
                  }, "返回当前评审任务")),
                h("div", { className: "qa-wizard-body" },
                  // 用例来源切换
                  h("fieldset", { className: "qa-project-source" },
                    h("legend", null, "1. 选择测试用例来源"),
                    h("div", { className: "qa-source-grid" },
                      h("button", {
                        type: "button", className: "qa-source-choice",
                        "aria-pressed": sourceType === "job",
                        disabled: busy,
                        onClick: () => { setSourceType("job"); setError(""); },
                      },
                        h("span", { className: "qa-source-glyph", "data-kind": "local", "aria-hidden": true }),
                        h("span", null,
                          h("strong", null, "从写测试用例一键导入"),
                          h("small", null, "直接读取工作台已生成的用例与只读源码路径")),
                        h("span", { className: "qa-source-indicator" },
                          sourceJobs.length > 0 ? (sourceJobs.length + " 个项目") : "暂无任务")),
                      h("button", {
                        type: "button", className: "qa-source-choice",
                        "aria-pressed": sourceType === "file",
                        disabled: busy,
                        onClick: () => { setSourceType("file"); setError(""); },
                      },
                        h("span", { className: "qa-source-glyph", "aria-hidden": true }, ""),
                        h("span", null,
                          h("strong", null, "上传 CSV / Excel 用例文件"),
                          h("small", null, "支持 Gitee / DUMate 导出的 .csv 或 .xlsx 用例表")),
                        h("span", { className: "qa-source-indicator" },
                          uploadFileName ? "已选文件" : ".csv / .xlsx")))),

                  // 来源详情选择区
                  sourceType === "job"
                    ? (sourceJobs.length === 0
                      ? h("div", { className: "qa-info" },
                        h("strong", null, listLoading ? "正在读取已完成的「写测试用例」任务…" : "暂未发现已生成用例的「写测试用例」任务"),
                        h("p", { className: "qa-muted", style: { fontSize: "12.5px" } },
                          "你可以先去左侧「写测试用例」生成用例，或直接切换右侧「上传 CSV / Excel 用例文件」。"),
                        !listLoading && h("div", null,
                          h("button", { type: "button", onClick: () => setSourceType("file") }, "改为上传 CSV / Excel 文件 →")))
                      : h("div", { style: { display: "grid", gap: "8px" } },
                        h("div", { className: "qa-row", style: { justifyContent: "space-between" } },
                          h("span", { style: { fontSize: "12.5px", fontWeight: 600, color: "#334155" } }, "选择要导入的用例项目（选中自动带入只读源码目录）："),
                          h("select", {
                            value: sourceJobId, disabled: busy,
                            style: { width: "min(320px, 100%)", minHeight: "32px", fontSize: "12.5px" },
                            onChange: e => selectSourceJob(e.target.value),
                          },
                            sourceJobs.map(j => h("option", { key: j.id, value: j.id },
                              (j.sourceTitle || j.id) + " · " + (j.caseCount || 0) + " 条用例")))),
                        h("div", { className: "qa-ar-source-cards" },
                          sourceJobs.map(j => h("button", {
                            key: j.id, type: "button",
                            className: "qa-ar-source-card",
                            "data-selected": String(sourceJobId === j.id),
                            onClick: () => selectSourceJob(j.id),
                          },
                            h("div", { className: "qa-hflow-node-top" },
                              h("strong", { style: { fontSize: "13px" } }, j.sourceTitle || j.id),
                              h("span", { className: "qa-status-badge", "data-state": "complete" }, (j.caseCount || 0) + " 条用例")),
                            j.modules?.length > 0 && h("div", { className: "qa-col-pills" },
                              j.modules.slice(0, 4).map(m => h("span", { key: m, className: "qa-col-pill" }, m)),
                              j.modules.length > 4 && h("span", { className: "qa-col-pill" }, "+" + (j.modules.length - 4))),
                            h("span", { className: "qa-muted", style: { fontSize: "11px" } },
                              (j.sourcePath || "未记录源码目录") + (j.updatedAt ? (" · " + arFormatTime(j.updatedAt)) : "")))))))
                    : h("div", { className: "qa-ar-dropzone" },
                      h("div", { style: { display: "grid", gap: "3px" } },
                        h("strong", { style: { fontSize: "13.5px", color: "#0f172a" } },
                          uploadFileName ? ("已选择文件：" + uploadFileName) : "请选择本地 CSV 或 Excel (.xlsx) 测试用例文件"),
                        h("span", { className: "qa-muted", style: { fontSize: "12px" } },
                          uploadFileName
                            ? ("大小：" + Math.max(1, Math.round(uploadFileSize / 1024)) + " KB · 提交后将自动解析板块、步骤与预期结果")
                            : "支持标准用例列（用例编号、功能模块、用例名称、前置条件、步骤描述、预期结果等）")),
                      h("div", { className: "qa-row", style: { gap: "8px" } },
                        uploadFileName && h("button", {
                          type: "button", disabled: busy,
                          onClick: () => { setUploadFileName(""); setUploadFileSize(0); setUploadFileBase64(""); },
                        }, "移除文件"),
                        h("button", {
                          type: "button", className: "qa-primary", disabled: busy,
                          style: { minHeight: "34px", fontSize: "12.5px" },
                          onClick: () => fileInputRef.current?.click(),
                        }, uploadFileName ? "更换文件" : "选择 CSV / Excel 文件…")),
                      h("input", {
                        ref: fileInputRef, type: "file", accept: ".csv,.xlsx", hidden: true,
                        onChange: handleFileSelect,
                      })),

                  // 2. 两列配置框：目标 URL + 只读项目目录
                  h("div", { className: "qa-wizard-grid" },
                    h("section", { className: "qa-wizard-box", "aria-label": "目标站点配置" },
                      h("div", { className: "qa-hflow-node-top" },
                        h("strong", { style: { fontSize: "13px" } }, "🌐 目标项目网址 *"),
                        h("span", { className: "qa-muted", style: { fontSize: "11.5px" } }, "真机浏览器实际访问地址")),
                      h("div", { className: "qa-row", style: { gap: "8px" } },
                        h("input", {
                          type: "url", required: true, value: newBaseUrl, disabled: busy, spellCheck: false,
                          placeholder: "http://127.0.0.1:5175 或公网 https://...",
                          style: { flex: 1, minWidth: 0 },
                          onChange: e => { setNewBaseUrl(e.target.value); setTargetTestResult(null); },
                        }),
                        h("button", {
                          type: "button",
                          disabled: busy || testingTarget || !newBaseUrl.trim(),
                          style: { height: "34px", minHeight: "34px", padding: "0 12px", fontSize: "12px", whiteSpace: "nowrap", flex: "none" },
                          onClick: () => void handleTestTarget({
                            baseUrl: newBaseUrl,
                            loginPath: newLoginPath,
                            adminUser: newAdminUser,
                            adminPass: newAdminPass,
                          }),
                        }, testingTarget ? "测试中…" : "🔌 测试网址与账号")),
                      targetTestResult && h("div", {
                        role: "status",
                        style: {
                          padding: "7px 10px", borderRadius: "8px", fontSize: "12px", fontWeight: 600,
                          border: targetTestResult.ok ? "1px solid #86efac" : "1px solid #fca5a5",
                          background: targetTestResult.ok ? "#f0fdf4" : "#fef2f2",
                          color: targetTestResult.ok ? "#15803d" : "#b91c1c",
                        },
                      }, (targetTestResult.ok ? "✓ " : "✕ ") + targetTestResult.message),
                      h("p", { className: "qa-muted", style: { fontSize: "11.5px", margin: 0 } },
                        "支持本地或公网地址（自动解析站点根域名，填带 /login 或参数也可正常识别）"),
                      h("div", { className: "qa-field" },
                        h("label", null, "评审任务名称"),
                        h("input", {
                          type: "text", value: newTitle, disabled: busy, maxLength: 120,
                          placeholder: "选填，留空自动按项目/文件名命名",
                          onChange: e => setNewTitle(e.target.value),
                        }))),
                    h("section", { className: "qa-wizard-box", "aria-label": "被测源码目录配置" },
                      h("div", { className: "qa-hflow-node-top" },
                        h("strong", { style: { fontSize: "13px" } }, " 被测项目目录（只读，用于扫描真实选择器）"),
                        h("span", { className: "qa-muted", style: { fontSize: "11.5px" } }, "选填 · 显著提升定位准确度")),
                      h("div", { className: "qa-row" },
                        h("input", {
                          type: "text", value: newSourcePath, disabled: busy, spellCheck: false,
                          placeholder: "例如 E:\\projects\\my-web-app（只读扫描，绝不修改源码）",
                          onChange: e => setNewSourcePath(e.target.value),
                        }),
                        h("button", {
                          type: "button", disabled: busy,
                          onClick: async () => {
                            try {
                              const picked = await pickDirectory();
                              if (picked) setNewSourcePath(picked);
                            } catch (err) { setError(err.message); }
                          },
                        }, "选择目录…")),
                      h("p", { className: "qa-muted", style: { fontSize: "11.5px" } },
                        "导入「写测试用例」任务时会自动回填此目录；上传 CSV 时可选填。"))),

                  // 3. 后台并发执行与证据采集配置
                  h("section", { className: "qa-wizard-box", "aria-label": "执行模式配置" },
                    h("div", { className: "qa-hflow-node-top" },
                      h("strong", { style: { fontSize: "13px" } }, "️ 后台并发执行与证据采集"),
                      h("span", {
                        className: "qa-status-badge",
                        "data-state": "running",
                        style: { fontSize: "11.5px", padding: "3px 10px" },
                      }, " 后台多路并发 · 执行中可随时点开实时画面")),
                    h("div", { className: "qa-row", style: { gap: "10px", flexWrap: "wrap" } },
                      h("label", { className: "qa-ar-toggle", "data-on": String(execRecordVideo) },
                        h("input", { type: "checkbox", checked: execRecordVideo, disabled: busy, onChange: e => setExecRecordVideo(e.target.checked) }),
                        " 高清真人节奏录屏"),
                      h("label", { className: "qa-ar-toggle", "data-on": String(execScreenshots) },
                        h("input", { type: "checkbox", checked: execScreenshots, disabled: busy, onChange: e => setExecScreenshots(e.target.checked) }),
                        "️ 保留全步骤高清截图"))),

                  // 4. 折叠式自动前置登录配置
                  h("details", { className: "qa-ar-creds-details" },
                    h("summary", null, "🔐 自动前置登录账号（选填 · 仅内存运行期使用，报告自动脱敏）"),
                    h("div", { className: "qa-ar-creds-grid" },
                      h("div", { className: "qa-ar-creds-field" },
                        h("label", null, "登录页路径"),
                        h("input", {
                          type: "text", value: newLoginPath, disabled: busy, spellCheck: false,
                          placeholder: "/login", autoComplete: "off",
                          onChange: e => setNewLoginPath(e.target.value),
                        })),
                      h("div", { className: "qa-ar-creds-field" },
                        h("label", null, "管理员账号"),
                        h("input", {
                          type: "text", value: newAdminUser, disabled: busy, autoComplete: "off",
                          placeholder: "选填，如 admin",
                          onChange: e => setNewAdminUser(e.target.value),
                        })),
                      h("div", { className: "qa-ar-creds-field" },
                        h("label", null, "管理员密码"),
                        h("input", {
                          type: "password", value: newAdminPass, disabled: busy, autoComplete: "new-password",
                          placeholder: "选填 · 日志与报告自动脱敏",
                          onChange: e => setNewAdminPass(e.target.value),
                        })),
                      h("div", { className: "qa-ar-creds-field" },
                        h("label", null, "普通用户账号"),
                        h("input", {
                          type: "text", value: newNormalUser, disabled: busy, autoComplete: "off",
                          placeholder: "选填，如 user01",
                          onChange: e => setNewNormalUser(e.target.value),
                        })),
                      h("div", { className: "qa-ar-creds-field" },
                        h("label", null, "普通用户密码"),
                        h("input", {
                          type: "password", value: newNormalPass, disabled: busy, autoComplete: "new-password",
                          placeholder: "选填 · 日志与报告自动脱敏",
                          onChange: e => setNewNormalPass(e.target.value),
                        }))))),
                h("div", { className: "qa-compose-footer" },
                  h("span", { style: { fontSize: "12px" } }, " 源码严格只读 · 凭据仅运行期使用并自动脱敏"),
                  h("button", {
                    type: "submit", className: "qa-primary",
                    disabled: busy || !newBaseUrl.trim() || (sourceType === "job" ? !sourceJobId : !uploadFileBase64),
                  }, busy ? "正在解析用例…" : "创建评审任务并解析用例 →"),
                  h("span", { "aria-hidden": true })))

              // 已有任务第 ① 步：配置总览 + 内联编辑更新
              : h("form", { className: "qa-wizard-card", onSubmit: handleUpdateConfig },
                h("div", { className: "qa-wizard-head" },
                  h("div", null,
                    h("h2", { style: { fontSize: "17px", margin: 0 } }, "第 ① 步：当前评审任务配置"),
                    h("p", { className: "qa-muted", style: { fontSize: "12px", marginTop: "3px" } },
                      "已导入 " + allCases.length + " 条用例（" + allModules.length + " 个板块）· 可随时更新目标网址或前置登录账号")),
                  h("div", { className: "qa-row" },
                    h("button", { type: "button", disabled: busy, onClick: startNewReview }, "+ 新建评审任务"))),
                h("div", { className: "qa-wizard-body" },
                  h("dl", { className: "qa-case-facts" }, [
                    ["评审任务", activeRun.title || activeRun.id],
                    ["用例来源", activeRun.sourceTitle || "已导入测试用例"],
                    ["解析规模", allCases.length + " 条用例 · " + allModules.length + " 个功能板块"],
                    ["前置登录凭据", (activeRun.hasAdminCreds ? "管理员已配置" : "未配管理员") + " / " + (activeRun.hasNormalCreds ? "普通用户已配置" : "未配普通用户")],
                    ["创建时间", arFormatTime(activeRun.createdAt)],
                  ].map(([k, v]) => h("div", { key: k }, h("dt", null, k), h("dd", null, v)))),
                  h("div", { className: "qa-wizard-grid" },
                    h("section", { className: "qa-wizard-box" },
                      h("div", { className: "qa-hflow-node-top" },
                        h("strong", { style: { fontSize: "13px" } }, "🌐 目标项目网址"),
                        h("span", { className: "qa-muted", style: { fontSize: "11.5px" } }, "真机浏览器实际访问地址")),
                      h("div", { className: "qa-row", style: { gap: "8px" } },
                        h("input", {
                          type: "url", value: editBaseUrl, disabled: busy || isRunning, spellCheck: false,
                          placeholder: "http://127.0.0.1:5175 或公网 https://...",
                          style: { flex: 1, minWidth: 0 },
                          onChange: e => { setEditBaseUrl(e.target.value); setTargetTestResult(null); },
                        }),
                        h("button", {
                          type: "button",
                          disabled: busy || isRunning || testingTarget || !(editBaseUrl || activeRun?.baseUrl || "").trim(),
                          style: { height: "34px", minHeight: "34px", padding: "0 12px", fontSize: "12px", whiteSpace: "nowrap", flex: "none" },
                          onClick: () => void handleTestTarget({
                            runId: activeId,
                            baseUrl: editBaseUrl || activeRun?.baseUrl || "",
                            loginPath: editLoginPath || activeRun?.loginPath || "/login",
                            adminUser: editAdminUser,
                            adminPass: editAdminPass,
                          }),
                        }, testingTarget ? "测试中…" : "🔌 测试网址与账号")),
                      targetTestResult && h("div", {
                        role: "status",
                        style: {
                          padding: "7px 10px", borderRadius: "8px", fontSize: "12px", fontWeight: 600,
                          border: targetTestResult.ok ? "1px solid #86efac" : "1px solid #fca5a5",
                          background: targetTestResult.ok ? "#f0fdf4" : "#fef2f2",
                          color: targetTestResult.ok ? "#15803d" : "#b91c1c",
                        },
                      }, (targetTestResult.ok ? "✓ " : "✕ ") + targetTestResult.message),
                      h("p", { className: "qa-muted", style: { fontSize: "11.5px", margin: 0 } },
                        "建议先在此处测试目标网址与登录账号连通性，保存后后续步骤直接复用")),
                    h("section", { className: "qa-wizard-box" },
                      h("strong", { style: { fontSize: "13px" } }, " 被测项目目录（只读）"),
                      h("div", { className: "qa-row" },
                        h("input", {
                          type: "text", value: editSourcePath, disabled: busy || isRunning, spellCheck: false,
                          placeholder: "只读源码目录（选填）",
                          onChange: e => setEditSourcePath(e.target.value),
                        }),
                        h("button", {
                          type: "button", disabled: busy || isRunning,
                          onClick: async () => {
                            try {
                              const picked = await pickDirectory();
                              if (picked) setEditSourcePath(picked);
                            } catch (err) { setError(err.message); }
                          },
                        }, "选择目录…")))),
                  h("section", { className: "qa-wizard-box", "aria-label": "执行模式配置" },
                    h("div", { className: "qa-hflow-node-top" },
                      h("strong", { style: { fontSize: "13px" } }, "️ 后台并发执行与证据采集"),
                      h("span", {
                        className: "qa-status-badge",
                        "data-state": "running",
                        style: { fontSize: "11.5px", padding: "3px 10px" },
                      }, " 后台多路并发 · 执行中可随时点开实时画面")),
                    h("div", { className: "qa-row", style: { gap: "10px", flexWrap: "wrap" } },
                      h("label", { className: "qa-ar-toggle", "data-on": String(execRecordVideo) },
                        h("input", { type: "checkbox", checked: execRecordVideo, disabled: isRunning, onChange: e => setExecRecordVideo(e.target.checked) }),
                        " 高清真人节奏录屏"),
                      h("label", { className: "qa-ar-toggle", "data-on": String(execScreenshots) },
                        h("input", { type: "checkbox", checked: execScreenshots, disabled: isRunning, onChange: e => setExecScreenshots(e.target.checked) }),
                        "️ 保留全步骤高清截图"))),
                  h("details", { className: "qa-ar-creds-details" },
                    h("summary", null,
                      "🔐 前置登录账号配置（"
                      + (activeRun.hasAdminCreds || activeRun.hasNormalCreds ? "已配置 · 留空则保持当前配置不变" : "未配置 · 若被测页面需要登录请展开填写")
                      + " · 仅运行期使用并自动脱敏）"),
                    h("div", { className: "qa-ar-creds-grid" },
                      h("div", { className: "qa-ar-creds-field" },
                        h("label", null, "登录页路径"),
                        h("input", {
                          type: "text", value: editLoginPath, disabled: busy || isRunning, autoComplete: "off",
                          placeholder: "/login", onChange: e => setEditLoginPath(e.target.value),
                        })),
                      h("div", { className: "qa-ar-creds-field" },
                        h("label", null, "管理员账号"),
                        h("input", {
                          type: "text", value: editAdminUser, disabled: busy || isRunning, autoComplete: "off",
                          placeholder: activeRun.hasAdminCreds ? "已配置（留空不变）" : "输入管理员账号",
                          onChange: e => setEditAdminUser(e.target.value),
                        })),
                      h("div", { className: "qa-ar-creds-field" },
                        h("label", null, "管理员密码"),
                        h("input", {
                          type: "password", value: editAdminPass, disabled: busy || isRunning, autoComplete: "new-password",
                          placeholder: activeRun.hasAdminCreds ? "已配置（留空不变）" : "输入管理员密码",
                          onChange: e => setEditAdminPass(e.target.value),
                        })),
                      h("div", { className: "qa-ar-creds-field" },
                        h("label", null, "普通用户账号"),
                        h("input", {
                          type: "text", value: editNormalUser, disabled: busy || isRunning, autoComplete: "off",
                          placeholder: activeRun.hasNormalCreds ? "已配置（留空不变）" : "输入普通用户账号",
                          onChange: e => setEditNormalUser(e.target.value),
                        })),
                      h("div", { className: "qa-ar-creds-field" },
                        h("label", null, "普通用户密码"),
                        h("input", {
                          type: "password", value: editNormalPass, disabled: busy || isRunning, autoComplete: "new-password",
                          placeholder: activeRun.hasNormalCreds ? "已配置（留空不变）" : "输入普通用户密码",
                          onChange: e => setEditNormalPass(e.target.value),
                        })))),
                  h("div", { className: "qa-row", style: { justifyContent: "flex-end" } },
                    h("button", { type: "submit", disabled: busy || isRunning }, busy ? "保存中…" : " 保存更新配置"))),
                h("div", { className: "qa-compose-footer" },
                  h("span", { style: { fontSize: "12px" } }, "已解析 " + allCases.length + " 条用例 · " + allModules.length + " 个板块"),
                  h("button", {
                    type: "button", className: "qa-primary",
                    disabled: allCases.length === 0,
                    onClick: () => setActiveStep("code"),
                  }, "前往第 ② 步：选板块写代码与自检 →"),
                  h("span", { "aria-hidden": true })))),

          // ==================== STEP 2: 写代码与双模型独立自检 ====================
          viewedStep === "code" && h("div", { className: "qa-stage-pane" },
            // 顶部 KPI 条
            h("div", { className: "qa-kpi-bar" },
              h("div", { className: "qa-kpi-cell" },
                h("span", null, "已导入用例"),
                h("strong", null, allCases.length + " 条（" + allModules.length + " 板块）")),
              h("div", { className: "qa-kpi-cell" },
                h("span", null, "已生成并自检"),
                h("strong", { style: { color: "#2563eb" } }, generatedIds.length + " / " + allCases.length + " 条")),
              h("div", { className: "qa-kpi-cell" },
                h("span", null, "自检通过 / 修正通过"),
                h("strong", { style: { color: "#047857" } }, "✓ " + passedReviewCount + " ·  " + repairedReviewCount)),
              h("div", { className: "qa-kpi-cell", style: { borderRight: 0 } },
                h("span", null, "建议人工复核"),
                h("strong", { style: { color: manualReviewCount > 0 ? "#b45309" : "#475569" } }, manualReviewCount + " 条")),
              generatedIds.length > 0 && h("button", {
                type: "button", className: "qa-primary",
                style: { minHeight: "36px", fontSize: "13px", whiteSpace: "nowrap" },
                onClick: () => setActiveStep("execute"),
              }, "前往第 ③ 步：选择并真机执行 →")),

            // 生成中实时进度条（含实时耗时计时、每批子阶段与一键停止防卡死）
            (activeRun?.running === "generating" || (genStatus?.stage === "failed")) && h("div", { className: "qa-live-banner", role: "status" },
              h("div", { className: "qa-live-top" },
                h("span", { className: "qa-live-title" },
                  activeRun?.running === "generating" && h("span", { className: "qa-live-dot", "aria-hidden": true }),
                  activeRun?.running === "generating"
                    ? ("多线程并发编写与独立自检中"
                      + (genStatus?.startedAt ? (" · 已耗时 " + fmtLiveElapsed(genStatus.startedAt)) : ""))
                    : ("上次脚本生成异常：" + (genStatus?.detail || "请检查模型配置后重试"))),
                h("div", { className: "qa-row", style: { gap: "8px" } },
                  h("span", { style: { fontSize: "12px", fontWeight: 700, color: "#1d4ed8", fontVariantNumeric: "tabular-nums" } },
                    (genStatus?.completed || 0) + " / " + (genStatus?.total || 0) + " (" + genPercent + "%)"),
                  activeRun?.running === "generating" && h("button", {
                    type: "button", disabled: stopping,
                    style: { minHeight: "26px", padding: "2px 10px", fontSize: "12px", color: "#b91c1c", borderColor: "#fca5a5", background: "#fff" },
                    onClick: () => void handleStopRun(),
                  }, stopping ? "正在停止…" : " 立即停止"))),
              h("div", { className: "qa-live-bar" },
                h("div", { className: "qa-live-fill", style: { width: Math.max(4, genPercent) + "%" } })),
              h("div", { className: "qa-row", style: { justifyContent: "space-between", fontSize: "12px", color: "#475569", flexWrap: "wrap", gap: "6px" } },
                h("span", null, genStatus?.detail || "正在分析真实源码选择器并生成 Playwright 测试脚本…"),
                activeRun?.running === "generating" && Array.isArray(genStatus?.activeBatches) && genStatus.activeBatches.length > 0 && h("div", { className: "qa-row", style: { gap: "6px", flexWrap: "wrap" } },
                  genStatus.activeBatches.map(b => h("span", {
                    key: b.batchId,
                    className: "qa-status-badge",
                    "data-state": "running",
                    style: { fontSize: "11px", fontVariantNumeric: "tabular-nums" },
                  }, b.module + " · " + b.phase + " " + fmtLiveElapsed(b.phaseStartedAt)))))),

            // 主左右分栏盒
            h("div", { className: "qa-embed-box" },
              h("div", { className: "qa-embed-head" },
                h("div", { className: "qa-row", style: { flex: "1 1 260px" } },
                  h("input", {
                    type: "search", value: codeSearch,
                    placeholder: "搜索用例编号、标题、板块或路由…",
                    style: { width: "min(320px, 100%)", minHeight: "32px", fontSize: "12.5px" },
                    onChange: e => setCodeSearch(e.target.value),
                  }),
                  h("span", { className: "qa-muted", style: { fontSize: "12px" } },
                    "当前显示 " + visibleCodeCases.length + " 条")),
                h("div", { className: "qa-row", style: { gap: "6px" } },
                  h("button", {
                    type: "button", disabled: isRunning,
                    style: { minHeight: "30px", fontSize: "12px", padding: "3px 10px" },
                    onClick: () => setSelectedCodeIds(allCases.map(c => c.id)),
                  }, "全选全部 (" + allCases.length + ")"),
                  h("button", {
                    type: "button", disabled: isRunning,
                    style: { minHeight: "30px", fontSize: "12px", padding: "3px 10px" },
                    onClick: () => setSelectedCodeIds(allCases.filter(c => !scriptsMap[c.id]).map(c => c.id)),
                  }, "仅选未生成 (" + (allCases.length - generatedIds.length) + ")"),
                  (() => {
                    const manualIds = allCases.filter(c => scriptsMap[c.id]?.reviewStatus === "needs_manual").map(c => c.id);
                    return manualIds.length > 0 && h("button", {
                      type: "button", disabled: isRunning,
                      style: { minHeight: "30px", fontSize: "12px", padding: "3px 10px", color: "#b45309", borderColor: "#fcd34d", background: "#fffbeb" },
                      onClick: () => setSelectedCodeIds(manualIds),
                    }, "仅选待复核 (" + manualIds.length + ")");
                  })(),
                  h("button", {
                    type: "button", disabled: isRunning || selectedCodeIds.length === 0,
                    style: { minHeight: "30px", fontSize: "12px", padding: "3px 10px" },
                    onClick: () => setSelectedCodeIds([]),
                  }, "清空"))),

              h("div", { className: "qa-embed-body" },
                // 左板块列表
                h("aside", { className: "qa-group-rail", "aria-label": "功能板块筛选" },
                  h("button", {
                    type: "button", className: "qa-group-btn",
                    "aria-pressed": codeModule === "",
                    onClick: () => setCodeModule(""),
                  },
                    h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, "全部板块"),
                    h("span", { className: "qa-ar-mod-count" }, generatedIds.length + "/" + allCases.length)),
                  allModules.map(mod => {
                    const modIds = mod.caseIds || [];
                    const modGen = modIds.filter(id => Boolean(scriptsMap[id])).length;
                    const modSel = modIds.filter(id => codeSelectedSet.has(id)).length;
                    const allChecked = modIds.length > 0 && modSel === modIds.length;
                    const someChecked = modSel > 0 && modSel < modIds.length;
                    return h("div", { key: mod.name, className: "qa-ar-mod-row" },
                      h(IndeterminateCheckbox, {
                        checked: allChecked,
                        indeterminate: someChecked,
                        disabled: isRunning || modIds.length === 0,
                        title: "全选本板块：" + mod.name,
                        onChange: checked => setSelectedCodeIds(curr => toggleIds(curr, modIds, checked)),
                      }),
                      h("button", {
                        type: "button", className: "qa-group-btn",
                        "aria-pressed": codeModule === mod.name,
                        title: mod.name + (mod.route ? (" (" + mod.route + ")") : ""),
                        onClick: () => setCodeModule(mod.name),
                      },
                        h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, mod.name),
                        h("span", { className: "qa-ar-mod-count" }, modGen + "/" + modIds.length)));
                  })),

                // 右用例卡片列表
                h("div", { className: "qa-ar-case-scroll" },
                  visibleCodeCases.length === 0
                    ? h("div", { className: "qa-info" }, h("p", { className: "qa-muted" }, "当前筛选条件下没有匹配的测试用例。"))
                    : visibleCodeCases.map(c => {
                      const sc = scriptsMap[c.id];
                      const badge = arReviewBadge(sc);
                      const checked = codeSelectedSet.has(c.id);
                      const expanded = Boolean(expandedCodeIds[c.id]);
                      return h("article", {
                        key: c.id,
                        className: "qa-ar-case-card",
                        "data-checked": String(checked),
                      },
                        h("div", { className: "qa-ar-case-head" },
                          h("input", {
                            type: "checkbox",
                            checked,
                            disabled: isRunning,
                            "aria-label": "勾选 " + c.id + " " + c.title,
                            onChange: e => setSelectedCodeIds(curr => toggleIds(curr, [c.id], e.target.checked)),
                          }),
                          h("div", { className: "qa-ar-case-meta" },
                            h("span", { className: "qa-ar-id-pill" }, c.id),
                            h("span", { className: "qa-ar-mod-pill" }, c.module || "默认板块"),
                            c.priority && h("span", { className: "qa-ar-mod-pill" }, c.priority),
                            h("strong", { style: { fontSize: "13.5px", color: "#0f172a" } }, c.title)),
                          h("div", { className: "qa-row", style: { gap: "6px" } },
                            h("span", { className: "qa-status-badge", "data-state": badge.state }, badge.label),
                            h("button", {
                              type: "button",
                              style: { minHeight: "26px", padding: "2px 9px", fontSize: "11.5px" },
                              onClick: () => setExpandedCodeIds(curr => ({ ...curr, [c.id]: !curr[c.id] })),
                            }, expanded ? "收起 ▴" : (sc ? "查看自检与代码 ▾" : "查看用例详情 ▾")))),
                        expanded && h("div", { className: "qa-ar-drawer" },
                          h("div", { style: { display: "grid", gap: "4px", fontSize: "12.5px", color: "#334155" } },
                            c.route && h("div", null, h("strong", null, "入口路由："), c.route),
                            c.precondition && h("div", null, h("strong", null, "前置条件："), c.precondition),
                            c.steps && h("div", null, h("strong", null, "操作步骤："),
                              Array.isArray(c.steps) ? c.steps.join(" → ") : String(c.steps)),
                            c.expected && h("div", null, h("strong", null, "预期结果："),
                              Array.isArray(c.expected) ? c.expected.join("；") : String(c.expected))),
                          sc && h(Fragment, null,
                            h("div", { className: "qa-ar-review-box", "data-state": badge.state },
                              h("div", { className: "qa-row", style: { justifyContent: "space-between", flexWrap: "wrap", gap: "6px" } },
                                h("strong", null, "独立自检评审意见 · " + badge.label),
                                h("div", { className: "qa-row", style: { gap: "6px", flexWrap: "wrap" } },
                                  sc.loginRole && h("span", { className: "qa-ar-mod-pill" }, "登录角色：" + sc.loginRole),
                                  sc.repaired && h("span", { className: "qa-ar-mod-pill" }, "已自动修复"),
                                  sc.reviewStatus === "needs_manual" && h("button", {
                                    type: "button",
                                    className: "qa-primary",
                                    disabled: busy || isRunning || isDiagRunning || diagnosingCaseId === c.id,
                                    style: { height: "26px", minHeight: "26px", padding: "0 10px", fontSize: "11.5px", background: "#1D4ED8", borderColor: "#1D4ED8" },
                                    onClick: () => void handleDiagnoseCase(c.id, "needs_manual", true),
                                  }, (isDiagRunning && diagStatus?.currentCaseId === c.id) ? "🤖 修复中…" : "🤖 一键智能修复"),
                                  h("button", {
                                    type: "button",
                                    disabled: busy || isRunning,
                                    style: { height: "26px", minHeight: "26px", padding: "0 9px", fontSize: "11.5px" },
                                    onClick: () => void handleGenerateCode([c.id]),
                                  }, " 重新生成"),
                                  h("button", {
                                    type: "button",
                                    disabled: busy || isRunning,
                                    style: { height: "26px", minHeight: "26px", padding: "0 9px", fontSize: "11.5px", color: "#475569" },
                                    onClick: () => editingScriptId === c.id ? setEditingScriptId("") : openScriptEditor(c, sc),
                                  }, editingScriptId === c.id ? "收起编辑" : "高级编辑"))),
                              sc.reviewSummary && h("p", { style: { margin: 0 } }, sc.reviewSummary),
                              sc.manualReason && h("p", { style: { margin: 0, fontWeight: 600 } }, "人工复核说明：" + sc.manualReason),
                              Array.isArray(sc.reviewIssues) && sc.reviewIssues.length > 0 && h("ul", { style: { margin: "2px 0 0", paddingInlineStart: "18px" } },
                                sc.reviewIssues.map((iss, i) => h("li", { key: i }, typeof iss === "string" ? iss : JSON.stringify(iss))))),
                            renderHarnessDiagnosisCard(c.id, sc.harnessDiagnosis),

                            // 人工复核与步骤调整面板
                            editingScriptId === c.id && h("div", {
                              style: {
                                border: "1.5px solid #93c5fd", background: "#f8fbff", borderRadius: "10px",
                                padding: "12px", display: "grid", gap: "8px",
                              },
                            },
                              h("div", { className: "qa-row", style: { justifyContent: "space-between", flexWrap: "wrap", gap: "8px" } },
                                h("strong", { style: { fontSize: "12.5px", color: "#1e3a8a" } }, " 人工复核与脚本调整（" + c.id + "）"),
                                h("div", { className: "qa-row", style: { gap: "6px" } },
                                  h("label", { style: { fontSize: "12px", color: "#334155" } }, "登录角色："),
                                  h("select", {
                                    value: editScriptRole,
                                    style: { height: "28px", minHeight: "28px", fontSize: "12px", borderRadius: "6px" },
                                    onChange: e => setEditScriptRole(e.target.value),
                                  },
                                    h("option", { value: "admin" }, "管理员 (admin)"),
                                    h("option", { value: "user" }, "普通用户 (user)"),
                                    h("option", { value: "none" }, "无需登录 (none)")))),
                              h("div", { style: { display: "grid", gap: "4px" } },
                                h("label", { style: { fontSize: "12px", fontWeight: 600, color: "#334155" } }, "执行步骤配置（JSON 数组，可直接微调选择器/文本/断言）"),
                                h("textarea", {
                                  value: editScriptSteps,
                                  rows: 7,
                                  spellCheck: false,
                                  style: {
                                    width: "100%", fontFamily: "ui-monospace,SFMono-Regular,Consolas,monospace",
                                    fontSize: "12px", padding: "8px", borderRadius: "8px", border: "1px solid #CBD5E1",
                                    background: "#fff", color: "#0f172a", resize: "vertical",
                                  },
                                  onChange: e => setEditScriptSteps(e.target.value),
                                })),
                              h("div", { className: "qa-row", style: { gap: "8px", flexWrap: "wrap" } },
                                h("input", {
                                  type: "text",
                                  value: editScriptNote,
                                  placeholder: "复核结论备注（例如：已确认登录角色与断言无误）",
                                  style: { flex: "1 1 220px", height: "32px", minHeight: "32px", fontSize: "12px" },
                                  onChange: e => setEditScriptNote(e.target.value),
                                }),
                                h("button", {
                                  type: "button",
                                  className: "qa-primary",
                                  disabled: savingScript,
                                  style: { height: "32px", minHeight: "32px", padding: "0 14px", fontSize: "12px", whiteSpace: "nowrap" },
                                  onClick: () => void handleSaveScriptEdit(c.id, "passed"),
                                }, savingScript ? "保存中…" : "✓ 保存并标记复核通过"))),
                            sc.pythonCode && h("div", { style: { display: "grid", gap: "6px" } },
                              h("div", { className: "qa-row", style: { justifyContent: "space-between" } },
                                h("strong", { style: { fontSize: "12.5px", color: "#334155" } }, "🐍 生成的 Python Playwright 测试代码"),
                                h("button", {
                                  type: "button",
                                  style: { minHeight: "26px", padding: "2px 9px", fontSize: "11.5px" },
                                  onClick: () => void copyCode(c.id, sc.pythonCode),
                                }, copiedCodeId === c.id ? "✓ 已复制" : "复制代码")),
                              h("pre", { className: "qa-ar-code-pre" }, sc.pythonCode)))));
                    }))),

              // 吸底操作栏
              h("div", { className: "qa-embed-foot" },
                h("div", { className: "qa-row", style: { gap: "10px" } },
                  h("strong", { style: { fontSize: "13px", color: "#1e3a8a" } }, "已勾选 " + selectedCodeIds.length + " 条用例"),
                  h("span", { className: "qa-muted", style: { fontSize: "12px" } },
                    "流程：编写智能体生成代码 → 独立自检智能体审查断言与定位 → 自动修复落盘")),
                h("button", {
                  type: "button", className: "qa-primary",
                  disabled: selectedCodeIds.length === 0 || busy || isRunning,
                  onClick: () => void handleGenerateCode(),
                }, activeRun?.running === "generating"
                  ? "正在编写并独立自检…"
                  : (" 编写代码并启动独立自检 (" + selectedCodeIds.length + " 条)"))))),

          // ==================== STEP 3: 选择并真机浏览器执行 ====================
          viewedStep === "execute" && h("div", { className: "qa-stage-pane" },
            // 精简 1 行只读配置摘要条（网址、执行模式、前置登录统一在第 ① 步配置并复用）
            h("div", { className: "qa-ar-exec-bar", style: { padding: "8px 14px", justifyContent: "space-between", gap: "10px" } },
              h("div", { className: "qa-row", style: { gap: "10px", flexWrap: "wrap", fontSize: "12.5px" } },
                h("span", { style: { fontWeight: 600, color: "#1e3a8a" } },
                  "🌐 " + (execBaseUrl || activeRun?.baseUrl || "未配置目标网址")),
                h("span", { className: "qa-status-badge", "data-state": "running" },
                  " 后台并发极速"),
                execRecordVideo && h("span", { className: "qa-ar-mod-pill" }, " 高清录屏"),
                execScreenshots && h("span", { className: "qa-ar-mod-pill" }, "️ 全步骤截图"),
                h("span", { className: "qa-status-badge", "data-state": activeRun?.hasAdminCreds ? "complete" : "pending" },
                  activeRun?.hasAdminCreds ? "🔐 前置登录已就绪" : "🔐 未配登录账号")),
              h("div", { className: "qa-row", style: { gap: "8px", flex: "none" } },
                activeRun?.running === "executing" && h("button", {
                  type: "button",
                  className: "qa-primary",
                  style: { height: "28px", minHeight: "28px", padding: "0 12px", fontSize: "12px", whiteSpace: "nowrap", flex: "none" },
                  onClick: () => { setLiveWatchCaseId(""); setLiveWatchOpen(true); },
                }, "📺 实时观看执行画面"),
                h("button", {
                  type: "button",
                  disabled: isRunning,
                  style: { height: "28px", minHeight: "28px", padding: "0 10px", fontSize: "12px", whiteSpace: "nowrap", flex: "none" },
                  onClick: () => setActiveStep("setup"),
                }, " 去第 ① 步修改配置"))),

            // 执行进度条（含实时耗时计时、并发用例展示、按需实时观看与一键停止）
            (activeRun?.running === "executing" || (execStatus && execStatus.total > 0)) && h("div", { className: "qa-live-banner", role: "status" },
              h("div", { className: "qa-live-top" },
                h("span", { className: "qa-live-title" },
                  activeRun?.running === "executing" && h("span", { className: "qa-live-dot", "aria-hidden": true }),
                  "已执行 " + (execStatus?.completed || 0) + "/" + (execStatus?.total || 0)
                  + " · 通过 " + (execStatus?.passed || 0)
                  + " · 失败 " + (execStatus?.failed || 0)
                  + (activeRun?.running === "executing" && execStatus?.startedAt ? (" · 已耗时 " + fmtLiveElapsed(execStatus.startedAt)) : "")),
                h("div", { className: "qa-row", style: { gap: "8px" } },
                  h("span", { style: { fontSize: "12px", fontWeight: 700, color: "#1d4ed8", fontVariantNumeric: "tabular-nums" } },
                    execPercent + "%"),
                  activeRun?.running === "executing" && h("button", {
                    type: "button",
                    className: "qa-primary",
                    style: { minHeight: "26px", padding: "2px 11px", fontSize: "12px" },
                    onClick: () => { setLiveWatchCaseId(""); setLiveWatchOpen(true); },
                  }, "📺 实时观看"),
                  activeRun?.running === "executing" && h("button", {
                    type: "button", disabled: stopping,
                    style: { minHeight: "26px", padding: "2px 10px", fontSize: "12px", color: "#b91c1c", borderColor: "#fca5a5", background: "#fff" },
                    onClick: () => void handleStopRun(),
                  }, stopping ? "正在停止…" : " 立即停止"))),
              h("div", { className: "qa-live-bar" },
                h("div", {
                  className: "qa-live-fill",
                  "data-done": String(!isRunning && execPercent >= 100 && !(execStatus?.failed > 0)),
                  style: { width: Math.max(activeRun?.running === "executing" ? 3 : 0, execPercent) + "%" },
                })),
              h("div", { className: "qa-row", style: { justifyContent: "space-between", fontSize: "12px", color: "#475569", flexWrap: "wrap", gap: "6px" } },
                h("div", { className: "qa-row", style: { gap: "6px", flexWrap: "wrap" } },
                  h("span", null,
                    activeRun?.running === "executing" && Array.isArray(execStatus?.activeCases) && execStatus.activeCases.length > 1
                      ? (" 并发执行中（" + execStatus.activeCases.length + " 路，点击任意标签实时观看）：")
                      : activeRun?.running === "executing" && currentExecCaseObj
                        ? ("正在执行：" + currentExecCaseObj.id + " · " + currentExecCaseObj.title)
                        : (execStatus?.detail || (activeRun?.running === "executing" ? "正在启动 Chromium 后台并发执行…" : "本轮浏览器执行已结束"))),
                  activeRun?.running === "executing" && Array.isArray(execStatus?.activeCases) && execStatus.activeCases.length > 0 && execStatus.activeCases.map((item, idx) => {
                    const cid = typeof item === "string" ? item : (item?.caseId || item?.case_id || item?.id || String(item));
                    return h("button", {
                      key: cid + "-" + idx,
                      type: "button",
                      className: "qa-status-badge",
                      "data-state": "running",
                      title: "点击实时观看 " + cid,
                      style: { fontSize: "11px", fontFamily: "ui-monospace,SFMono-Regular,Consolas,monospace", cursor: "pointer", padding: "1px 8px" },
                      onClick: () => { setLiveWatchCaseId(cid); setLiveWatchOpen(true); },
                    }, "📺 " + cid);
                  })),
                execStatus?.updatedAt && h("span", null, "更新：" + arFormatTime(execStatus.updatedAt)))),

            // 左右分栏：可执行板块 & 可选执行用例
            h("div", { className: "qa-embed-box" },
              h("div", { className: "qa-embed-head" },
                h("div", { className: "qa-row", style: { flex: "1 1 260px" } },
                  h("input", {
                    type: "search", value: execSearch,
                    placeholder: "搜索可执行用例编号、标题或板块…",
                    style: { width: "min(320px, 100%)", minHeight: "32px", fontSize: "12.5px" },
                    onChange: e => setExecSearch(e.target.value),
                  }),
                  h("span", { className: "qa-muted", style: { fontSize: "12px" } },
                    "可执行 " + generatedCases.length + " 条 · 当前显示 " + visibleExecCases.length + " 条")),
                (resultCases.length > 0 || executionLog) && h("button", {
                  type: "button",
                  style: { minHeight: "30px", fontSize: "12px", padding: "3px 11px" },
                  onClick: () => setActiveStep("evidence"),
                }, "查看已采集证据 →")),

              h("div", { className: "qa-embed-body" },
                // 左板块列表（仅含已生成脚本的板块）
                h("aside", { className: "qa-group-rail", "aria-label": "可执行板块" },
                  h("button", {
                    type: "button", className: "qa-group-btn",
                    "aria-pressed": execModule === "",
                    onClick: () => setExecModule(""),
                  },
                    h("span", null, "全部可执行板块"),
                    h("span", { className: "qa-ar-mod-count" }, generatedCases.length)),
                  execModules.map(mod => {
                    const modSel = mod.genIds.filter(id => execSelectedSet.has(id)).length;
                    const modPass = mod.genIds.filter(id => getCaseExecInfo(id).status === "passed").length;
                    const allChecked = mod.genIds.length > 0 && modSel === mod.genIds.length;
                    const someChecked = modSel > 0 && modSel < mod.genIds.length;
                    return h("div", { key: mod.name, className: "qa-ar-mod-row" },
                      h(IndeterminateCheckbox, {
                        checked: allChecked,
                        indeterminate: someChecked,
                        disabled: isRunning,
                        title: "全选本板块可执行用例：" + mod.name,
                        onChange: checked => setSelectedExecIds(curr => toggleIds(curr, mod.genIds, checked)),
                      }),
                      h("button", {
                        type: "button", className: "qa-group-btn",
                        "aria-pressed": execModule === mod.name,
                        title: mod.name,
                        onClick: () => setExecModule(mod.name),
                      },
                        h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, mod.name),
                        h("span", { className: "qa-ar-mod-count" }, modPass + "/" + mod.genIds.length)));
                  })),

                // 右可执行用例列表
                h("div", { className: "qa-ar-case-scroll" },
                  visibleExecCases.length === 0
                    ? h("div", { className: "qa-info" }, h("p", { className: "qa-muted" }, "暂无可执行用例，请先在第 ② 步生成脚本。"))
                    : visibleExecCases.map(c => {
                      const sc = scriptsMap[c.id];
                      const rv = arReviewBadge(sc);
                      const ex = getCaseExecInfo(c.id);
                      const exBadge = arExecBadge(ex.status);
                      const checked = execSelectedSet.has(c.id);
                      return h("article", {
                        key: c.id,
                        className: "qa-ar-case-card",
                        "data-checked": String(checked),
                      },
                        h("div", { className: "qa-ar-case-head" },
                          h("input", {
                            type: "checkbox",
                            checked,
                            disabled: isRunning,
                            "aria-label": "选择执行 " + c.id + " " + c.title,
                            onChange: e => setSelectedExecIds(curr => toggleIds(curr, [c.id], e.target.checked)),
                          }),
                          h("div", { className: "qa-ar-case-meta" },
                            h("span", { className: "qa-ar-id-pill" }, c.id),
                            h("span", { className: "qa-ar-mod-pill" }, c.module || "默认板块"),
                            h("strong", { style: { fontSize: "13.5px", color: "#0f172a" } }, c.title)),
                          h("div", { className: "qa-row", style: { gap: "6px" } },
                            h("span", { className: "qa-status-badge", "data-state": rv.state }, rv.label),
                            h("span", { className: "qa-status-badge", "data-state": exBadge.state },
                              exBadge.label + (ex.duration ? (" · " + arFormatDuration(ex.duration)) : "")),
                            resultCaseById[c.id] && h("button", {
                              type: "button",
                              style: { minHeight: "25px", padding: "1px 8px", fontSize: "11.5px" },
                              onClick: () => jumpToEvidence(c.id),
                            }, "看证据 →"))),
                        ex.error && (ex.status === "failed" || ex.status === "error") && h("div", {
                          style: { fontSize: "12px", color: "#b91c1c", background: "#fef2f2", padding: "6px 9px", borderRadius: "7px", border: "1px solid #fecaca" },
                        }, "✕ " + String(ex.error).slice(0, 220)));
                    }))),

              // 吸底控制栏（默认增量模式：自动跳过已通过用例，仅跑新增与失败项）
              (() => {
                const incrementalIds = generatedIds.filter(id => getCaseExecInfo(id).status !== "passed");
                const passedSkippedCount = Math.max(0, generatedIds.length - incrementalIds.length);
                return h("div", { className: "qa-embed-foot" },
                  h("div", { className: "qa-row", style: { gap: "6px", flexWrap: "wrap" } },
                    h("button", {
                      type: "button", disabled: isRunning || incrementalIds.length === 0,
                      style: { minHeight: "30px", fontSize: "12px", padding: "3px 10px", color: "#1d4ed8", borderColor: "#93c5fd", background: "#eff6ff", fontWeight: 600 },
                      title: "智能增量选择：仅勾选尚未执行或上次失败的用例，自动跳过已通过项",
                      onClick: () => setSelectedExecIds(incrementalIds),
                    }, " 仅选未通过/未跑 (" + incrementalIds.length + ")"),
                    h("button", {
                      type: "button", disabled: isRunning || failedExecCaseIds.length === 0,
                      style: { minHeight: "30px", fontSize: "12px", padding: "3px 10px" },
                      onClick: () => setSelectedExecIds(failedExecCaseIds),
                    }, "仅选失败重跑 (" + failedExecCaseIds.length + ")"),
                    h("button", {
                      type: "button", disabled: isRunning,
                      style: { minHeight: "30px", fontSize: "12px", padding: "3px 10px" },
                      onClick: () => setSelectedExecIds(generatedIds),
                    }, "全选重跑 (" + generatedIds.length + ")"),
                    h("button", {
                      type: "button", disabled: isRunning || selectedExecIds.length === 0,
                      style: { minHeight: "30px", fontSize: "12px", padding: "3px 10px" },
                      onClick: () => setSelectedExecIds([]),
                    }, "清空"),
                    passedSkippedCount > 0 && h("span", { className: "qa-muted", style: { fontSize: "11.5px" } },
                      "✓ 已自动保留 " + passedSkippedCount + " 条已通过用例的历史结果与视频")),
                  h("div", { className: "qa-row", style: { gap: "8px" } },
                    h("button", {
                      type: "button", className: "qa-primary",
                      disabled: selectedExecIds.length === 0 || busy || isRunning || !execBaseUrl.trim(),
                      onClick: () => void handleExecuteReview(),
                    }, activeRun?.running === "executing"
                      ? "正在真机执行中…"
                      : (selectedExecIds.length === 0 && passedSkippedCount > 0
                        ? "✓ 全部用例均已通过"
                        : ("▶ 启动真机浏览器执行 (" + selectedExecIds.length + " 条)"))),
                    (resultCases.length > 0 || executionLog) && h("button", {
                      type: "button",
                      style: { height: "34px", minHeight: "34px", fontSize: "12.5px", borderColor: "#10b981", color: "#047857", background: "#ecfdf5", whiteSpace: "nowrap", flex: "none" },
                      onClick: () => setActiveStep("evidence"),
                    }, "前往第 ④ 步：查看日志、截图与回放 →")));
              })())),

          // ==================== STEP 4: 证据中心（日志 + 截图 + 视频回放） ====================
          viewedStep === "evidence" && h("div", { className: "qa-stage-pane" },
            h("div", { className: "qa-split-board", style: { gridTemplateColumns: "310px minmax(0,1fr)" } },
              // 左栏：清晰的功能模块下拉框 + 状态筛选 + 搜索 + 内部滚动用例列表（一目了然，300+ 条用例轻松切换）
              h("aside", { className: "qa-board-left", "aria-label": "执行结果用例列表" },
                reportModules.length > 0 && h("div", {
                  style: { display: "grid", gap: "4px", flex: "none" },
                },
                  h("label", {
                    style: { fontSize: "11.5px", fontWeight: 700, color: "#334155" },
                  }, " 切换功能模块（共 " + reportModules.length + " 个板块）"),
                  h("select", {
                    value: evidenceModule,
                    "aria-label": "选择功能模块",
                    style: {
                      width: "100%", height: "34px", minHeight: "34px", fontSize: "12.5px", fontWeight: 600,
                      borderRadius: "8px", border: "1.5px solid #CBD5E1", background: "#f8fafc", color: "#0f172a",
                      padding: "0 10px",
                    },
                    onChange: e => {
                      setEvidenceModule(e.target.value);
                      setEvidenceFilter("all");
                    },
                  },
                    h("option", { value: "all" },
                      "全部模块（共 " + resultCases.length + " 条 · 通过 " + rPassed + (rFailed > 0 ? (" / 失败 " + rFailed) : " · 全部通过") + "）"),
                    reportModules.map(mod =>
                      h("option", { key: mod.module, value: mod.module },
                        mod.module + "（共 " + mod.total + " 条 · 通过 " + mod.passed
                        + (mod.failed > 0 ? (" / 失败 " + mod.failed) : " · 全部通过") + "）")))),
                h("div", { className: "qa-master-filters" },
                  h("button", {
                    type: "button", "aria-pressed": evidenceFilter === "all",
                    onClick: () => setEvidenceFilter("all"),
                  }, "全部 (" + evModuleScopedCases.length + ")"),
                  h("button", {
                    type: "button", "aria-pressed": evidenceFilter === "failed",
                    onClick: () => setEvidenceFilter("failed"),
                  }, "失败 (" + evFailedCases.length + ")"),
                  h("button", {
                    type: "button", "aria-pressed": evidenceFilter === "passed",
                    onClick: () => setEvidenceFilter("passed"),
                  }, "通过 (" + evPassedCases.length + ")")),
                h("input", {
                  type: "search", value: evidenceSearch,
                  placeholder: "搜索编号、标题、报错…",
                  style: { width: "100%", minHeight: "32px", fontSize: "12px" },
                  onChange: e => setEvidenceSearch(e.target.value),
                }),
                h("div", { className: "qa-board-left-scroll" },
                  filteredEvidenceCases.length === 0
                    ? h("p", { className: "qa-muted", style: { fontSize: "12.5px", padding: "12px 4px" } }, "暂无匹配的执行记录。")
                    : filteredEvidenceCases.map(rc => {
                      const exb = arExecBadge(rc.outcome);
                      const shotCount = arCollectCaseShots(rc).length;
                      const isSel = currentEvidenceCase?.case_id === rc.case_id;
                      return h("button", {
                        key: rc.case_id,
                        type: "button",
                        className: "qa-status-card",
                        "data-state": exb.state,
                        "aria-pressed": isSel,
                        style: { flex: "0 0 auto", padding: "10px 12px", gap: "6px", textAlign: "left" },
                        onClick: () => setSelectedEvidenceId(rc.case_id),
                      },
                        h("div", { className: "qa-hflow-node-top" },
                          h("strong", { style: { fontSize: "12px", fontFamily: "ui-monospace,Consolas,monospace" } }, rc.case_id),
                          h("span", { className: "qa-status-badge", "data-state": exb.state }, exb.label)),
                        h("div", {
                          style: {
                            fontSize: "12.5px", fontWeight: 600, color: "#0f172a", lineHeight: 1.4,
                            display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden",
                          },
                        }, rc.title),
                        h("div", { className: "qa-row", style: { justifyContent: "space-between", gap: "4px", fontSize: "11px", color: "#64748b" } },
                          h("span", null, (rc.module || "默认") + " · " + arFormatDuration(rc.duration)),
                          h("span", { className: "qa-row", style: { gap: "4px" } },
                            rc.video && h("span", { className: "qa-ar-media-badge" }, " 回放"),
                            shotCount > 0 && h("span", { className: "qa-ar-media-badge" }, "️ " + shotCount))));
                    })),
                resultCases.length > 0 && h("button", {
                  type: "button", className: "qa-primary",
                  style: { width: "100%", minHeight: "34px", fontSize: "12.5px" },
                  onClick: () => setActiveStep("report"),
                }, "前往第 ⑤ 步：评审总报告看板 →")),

              // 右详情面板
              h("div", { className: "qa-board-right" },
                !currentEvidenceCase
                  ? h("div", { className: "qa-board-scroll" },
                    h("div", { className: "qa-info" },
                      h("strong", null, "等待真机执行结果"),
                      h("p", { className: "qa-muted" }, "请选择左侧已执行用例，或返回第 ③ 步启动真机执行。")),
                    executionLog && h("details", { open: true, className: "qa-ar-section-card" },
                      h("summary", { style: { cursor: "pointer", fontWeight: 700, fontSize: "13px" } }, " 原始执行日志 (execution.log)"),
                      h("pre", { className: "qa-ar-code-pre" }, executionLog)))
                  : h("div", { className: "qa-board-scroll" },
                    // 头部信息卡
                    h("section", { className: "qa-ar-section-card" },
                      h("div", { className: "qa-hflow-subhead" },
                        h("div", { style: { display: "grid", gap: "5px" } },
                          h("div", { className: "qa-row", style: { gap: "6px" } },
                            h("span", { className: "qa-ar-id-pill" }, currentEvidenceCase.case_id),
                            h("span", { className: "qa-ar-mod-pill" }, currentEvidenceCase.module || "默认板块"),
                            currentEvidenceCase.priority && h("span", { className: "qa-ar-mod-pill" }, currentEvidenceCase.priority),
                            h("span", { className: "qa-status-badge", "data-state": arExecBadge(currentEvidenceCase.outcome).state },
                              arExecBadge(currentEvidenceCase.outcome).label),
                            h("span", { className: "qa-muted", style: { fontSize: "12px" } },
                              "耗时：" + arFormatDuration(currentEvidenceCase.duration))),
                          h("h3", { style: { fontSize: "16px", margin: 0, color: "#0f172a" } }, currentEvidenceCase.title)),
                        h("button", {
                          type: "button",
                          style: { minHeight: "30px", fontSize: "12px" },
                          onClick: () => setActiveStep("report"),
                        }, "查看总报告 →")),
                      currentEvidenceCase.precondition && h("p", { className: "qa-muted", style: { fontSize: "12.5px" } },
                        "前置条件：" + currentEvidenceCase.precondition),
                      (currentEvidenceCase.review_status || currentEvidenceCase.review_summary) && h("div", {
                        className: "qa-ar-review-box",
                        "data-state": arReviewBadge({ reviewStatus: currentEvidenceCase.review_status }).state,
                      },
                        h("strong", null, "代码自检结论：" + arReviewBadge({ reviewStatus: currentEvidenceCase.review_status }).label),
                        currentEvidenceCase.review_summary && h("p", { style: { margin: 0 } }, currentEvidenceCase.review_summary)),
                      currentEvidenceCase.error && h("div", { className: "qa-ar-err-box" },
                        h("div", { className: "qa-row", style: { justifyContent: "space-between", gap: "8px", flexWrap: "wrap" } },
                          h("strong", null, "✕ 失败报错详情"),
                          h("button", {
                            type: "button",
                            disabled: isRunning || diagnosingCaseId === currentEvidenceCase.case_id,
                            style: { height: "26px", minHeight: "26px", padding: "0 10px", fontSize: "11.5px", color: "#1D4ED8", borderColor: "#c4b5fd", background: "#EFF6FF", fontWeight: 700 },
                            onClick: () => void handleDiagnoseCase(currentEvidenceCase.case_id, "review_failure", false),
                          }, diagnosingCaseId === currentEvidenceCase.case_id ? "🤖 Harness 排查中…" : "🤖 交给 Harness 深度排查根因")),
                        h("pre", null, currentEvidenceCase.error)),
                      renderHarnessDiagnosisCard(
                        currentEvidenceCase.case_id,
                        currentEvidenceCase.harnessDiagnosis || scriptsMap[currentEvidenceCase.case_id]?.harnessDiagnosis,
                      )),

                    //  视频回放区（带首帧封面图消除白屏 + 一键弹窗全屏观看）
                    h("section", { className: "qa-ar-section-card" },
                      h("div", { className: "qa-row", style: { justifyContent: "space-between", gap: "8px" } },
                        h("strong", { style: { fontSize: "14px", color: "#0f172a" } }, " 视频回放区"),
                        h("div", { className: "qa-row", style: { gap: "6px" } },
                          currentVideoUrl && h("button", {
                            type: "button", className: "qa-primary",
                            style: { height: "28px", minHeight: "28px", fontSize: "12px", padding: "0 10px", whiteSpace: "nowrap" },
                            onClick: () => openCaseVideoModal(currentEvidenceCase),
                          }, " 弹窗放大看回放"),
                          currentEvidenceShots.length > 0 && h("button", {
                            type: "button",
                            style: { height: "28px", minHeight: "28px", fontSize: "12px", padding: "0 10px", whiteSpace: "nowrap" },
                            onClick: () => openCaseShotsLightbox(currentEvidenceCase),
                          }, "️ 弹窗看截图 (" + currentEvidenceShots.length + ")"),
                          currentVideoDlUrl && h("a", {
                            className: "qa-export", href: currentVideoDlUrl, download: "",
                            style: { minHeight: "28px", fontSize: "12px", padding: "0 10px" },
                          }, " 下载录屏"))),
                      currentVideoUrl
                        ? h("video", {
                          key: currentVideoUrl,
                          controls: true,
                          preload: "metadata",
                          poster: currentEvidenceShots[0] ? arMediaUrl(activeId, currentEvidenceShots[0].file) : undefined,
                          style: { width: "100%", aspectRatio: "16 / 9", height: "auto", maxHeight: "540px", display: "block", objectFit: "contain", borderRadius: "10px", background: "#0b1220" },
                          src: currentVideoUrl,
                        })
                        : h("p", { className: "qa-muted", style: { fontSize: "12.5px" } },
                          "本条用例未生成录屏文件（可能未开启录屏选项或被跳过）。")),

                    // ️ 截图画廊
                    h("section", { className: "qa-ar-section-card" },
                      h("div", { className: "qa-row", style: { justifyContent: "space-between" } },
                        h("strong", { style: { fontSize: "14px", color: "#0f172a" } },
                          "️ 截图画廊 (" + currentEvidenceShots.length + " 张)"),
                        h("span", { className: "qa-muted", style: { fontSize: "12px" } }, "点击任意缩略图放大查看原图")),
                      currentEvidenceShots.length === 0
                        ? h("p", { className: "qa-muted", style: { fontSize: "12.5px" } }, "本条用例暂无保存的截图。")
                        : h("div", { className: "qa-ar-thumb-grid" },
                          currentEvidenceShots.map((shot, idx) => h("button", {
                            key: shot.file,
                            type: "button",
                            className: "qa-ar-thumb",
                            onClick: () => setLightbox({ items: currentEvidenceShots, index: idx }),
                          },
                            h("img", { src: arMediaUrl(activeId, shot.file), alt: shot.label, loading: "lazy" }),
                            h("span", {
                              title: shot.label,
                              style: { color: shot.kind === "failure" ? "#b91c1c" : "#334155" },
                            }, (shot.kind === "failure" ? " " : "") + shot.label))))),

                    //  测试日志（结构化步骤时间线 + 原始 execution.log）
                    h("section", { className: "qa-ar-section-card" },
                      h("strong", { style: { fontSize: "14px", color: "#0f172a" } },
                        " 测试日志与步骤时间线 (" + (currentEvidenceCase.steps_log?.length || 0) + " 步)"),
                      (currentEvidenceCase.steps_log?.length || 0) === 0
                        ? h("p", { className: "qa-muted", style: { fontSize: "12.5px" } }, "暂无分步操作日志。")
                        : h("ol", { className: "qa-ar-timeline" },
                          currentEvidenceCase.steps_log.map((st, idx) => {
                            const stb = arExecBadge(st.status || "passed");
                            const shotIdx = st.screenshot ? currentEvidenceShots.findIndex(s => s.file === st.screenshot) : -1;
                            return h("li", { key: idx, className: "qa-ar-timeline-item", "data-state": stb.state },
                              h("div", { className: "qa-row", style: { justifyContent: "space-between", gap: "8px" } },
                                h("div", { className: "qa-row", style: { gap: "6px" } },
                                  h("span", { className: "qa-status-badge", "data-state": stb.state }, stb.label),
                                  h("strong", null, "步骤 #" + (idx + 1) + " · " + (st.label || st.op || "操作"))),
                                h("div", { className: "qa-row", style: { gap: "8px", fontSize: "11.5px", color: "#64748b" } },
                                  h("span", null, arFormatDuration(st.duration)),
                                  shotIdx >= 0 && h("button", {
                                    type: "button",
                                    style: { minHeight: "24px", padding: "1px 8px", fontSize: "11.5px" },
                                    onClick: () => setLightbox({ items: currentEvidenceShots, index: shotIdx }),
                                  }, "️ 看本步截图"))),
                              st.url && h("div", { style: { fontSize: "11.5px", color: "#475569", overflowWrap: "anywhere" } }, "URL: " + st.url),
                              st.error && h("div", { style: { fontSize: "12px", color: "#b91c1c", whiteSpace: "pre-wrap" } }, st.error));
                          })),
                      h("details", { style: { marginTop: "4px" } },
                        h("summary", { style: { cursor: "pointer", fontWeight: 650, fontSize: "12.5px", color: "#1e3a8a" } },
                          "▸ 查看完整原始执行日志 (execution.log) ▾"),
                        h("div", { style: { display: "grid", gap: "8px", marginTop: "8px" } },
                          h("div", { className: "qa-row", style: { justifyContent: "flex-end" } },
                            h("a", {
                              className: "qa-export", href: arMediaUrl(activeId, "execution.log", true), download: "",
                              style: { minHeight: "28px", fontSize: "12px", padding: "0 10px" },
                            }, " 下载 execution.log")),
                          h("pre", { className: "qa-ar-code-pre" }, executionLog || "（暂无原始日志内容）")))))))),

          // ==================== STEP 5: 评审总报告看板（一屏锁定 + 左右双栏内部滑轮 + 弹窗直看回放与截图） ====================
          viewedStep === "report" && (() => {
            const activeModObj = reportModule === "all" ? null : reportModules.find(m => m.module === reportModule);
            const scopedCases = activeModObj
              ? [...activeModObj.failedCases, ...activeModObj.passedCases]
              : resultCases;
            const visibleReportCases = scopedCases.filter(rc => {
              if (reportOutcomeFilter === "failed") return rc.outcome === "failed" || rc.outcome === "error";
              if (reportOutcomeFilter === "passed") return rc.outcome === "passed";
              return true;
            });
            return h("div", { className: "qa-stage-pane", style: { overflow: "hidden", gap: "10px" } },
              // 顶部执行总览 KPI 卡片条 + 导出操作区（结构化 5 卡均布，层次清晰，无空白塌陷）
              h("div", {
                className: "qa-ar-exec-bar",
                style: {
                  flex: "none", padding: "10px 12px", gap: "12px",
                  display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "center",
                },
              },
                h("div", {
                  style: {
                    display: "grid", gridTemplateColumns: "repeat(5, minmax(92px, 1fr))", gap: "8px",
                  },
                },
                  // 1. 总执行用例
                  h("div", {
                    style: {
                      padding: "8px 12px", borderRadius: "10px",
                      background: "#f8fafc", border: "1px solid #e2e8f0",
                      display: "grid", gap: "2px",
                    },
                  },
                    h("span", { style: { fontSize: "11px", fontWeight: 600, color: "#64748b" } }, " 总执行用例"),
                    h("div", { style: { display: "flex", alignItems: "baseline", gap: "4px" } },
                      h("strong", { style: { fontSize: "20px", lineHeight: 1.15, color: "#0f172a", fontVariantNumeric: "tabular-nums" } }, String(rTotal)),
                      h("span", { style: { fontSize: "11px", color: "#64748b" } }, "条"))),
                  // 2. 通过数
                  h("div", {
                    style: {
                      padding: "8px 12px", borderRadius: "10px",
                      background: "#f0fdf4", border: "1px solid #bbf7d0",
                      display: "grid", gap: "2px",
                    },
                  },
                    h("span", { style: { fontSize: "11px", fontWeight: 600, color: "#15803d" } }, "✅ 验证通过"),
                    h("div", { style: { display: "flex", alignItems: "baseline", gap: "4px" } },
                      h("strong", { style: { fontSize: "20px", lineHeight: 1.15, color: "#047857", fontVariantNumeric: "tabular-nums" } }, String(rPassed)),
                      h("span", { style: { fontSize: "11px", color: "#15803d" } }, "条"))),
                  // 3. 失败数
                  h("div", {
                    style: {
                      padding: "8px 12px", borderRadius: "10px",
                      background: rFailed > 0 ? "#fef2f2" : "#f8fafc",
                      border: rFailed > 0 ? "1px solid #fecaca" : "1px solid #e2e8f0",
                      display: "grid", gap: "2px",
                    },
                  },
                    h("span", { style: { fontSize: "11px", fontWeight: 600, color: rFailed > 0 ? "#b91c1c" : "#64748b" } }, "❌ 发现问题"),
                    h("div", { style: { display: "flex", alignItems: "baseline", gap: "4px" } },
                      h("strong", { style: { fontSize: "20px", lineHeight: 1.15, color: rFailed > 0 ? "#dc2626" : "#475569", fontVariantNumeric: "tabular-nums" } }, String(rFailed)),
                      h("span", { style: { fontSize: "11px", color: rFailed > 0 ? "#b91c1c" : "#64748b" } }, "项"))),
                  // 4. 整体通过率（含迷你进度条）
                  h("div", {
                    style: {
                      padding: "8px 12px", borderRadius: "10px",
                      background: rPassRate >= 99.9 ? "#f0fdf4" : rPassRate >= 60 ? "#fffbeb" : "#fef2f2",
                      border: "1px solid " + (rPassRate >= 99.9 ? "#bbf7d0" : rPassRate >= 60 ? "#fde68a" : "#fecaca"),
                      display: "grid", gap: "4px",
                    },
                  },
                    h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "4px" } },
                      h("span", { style: { fontSize: "11px", fontWeight: 600, color: "#475569" } }, " 通过率"),
                      h("strong", {
                        style: { fontSize: "17px", lineHeight: 1.1, fontVariantNumeric: "tabular-nums", color: rPassRate >= 99.9 ? "#047857" : rPassRate >= 60 ? "#b45309" : "#dc2626" },
                      }, rPassRate.toFixed(1) + "%")),
                    h("div", { className: "qa-ar-mini-bar", style: { height: "5px" } },
                      h("div", {
                        className: "qa-ar-mini-fill",
                        style: { width: rPassRate + "%", background: rPassRate >= 99.9 ? "#10b981" : rPassRate >= 60 ? "#f59e0b" : "#ef4444" },
                      }))),
                  // 5. 执行总耗时
                  h("div", {
                    style: {
                      padding: "8px 12px", borderRadius: "10px",
                      background: "#eff6ff", border: "1px solid #bfdbfe",
                      display: "grid", gap: "2px",
                    },
                  },
                    h("span", { style: { fontSize: "11px", fontWeight: 600, color: "#1d4ed8" } }, "️ 执行总耗时"),
                    h("strong", { style: { fontSize: "17px", lineHeight: 1.25, color: "#1e3a8a", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } }, arFormatDuration(rDuration)))),
                h("div", { className: "qa-row", style: { gap: "6px", flexWrap: "nowrap" } },
                  h("a", {
                    className: "qa-export qa-primary",
                    href: arMediaUrl(activeId, "review-report.html", true),
                    download: "",
                    title: "下载单文件离线 HTML 报告（已自动内嵌全部录屏视频与截图，双击即可离线播放）",
                    style: { whiteSpace: "nowrap" },
                  }, " 下载报告 (含视频)"),
                  h("a", {
                    className: "qa-export",
                    href: arMediaUrl(activeId, "review-report-bundle.zip", true),
                    download: "",
                    title: "打包下载完整 ZIP（含 HTML 报告 + 全部原始 .webm 视频文件 + 截图 + JSON）",
                    style: { whiteSpace: "nowrap" },
                  }, " 打包下载 (.zip)"),
                  h("a", {
                    className: "qa-export",
                    href: arMediaUrl(activeId, "review-report.html"),
                    target: "_blank",
                    rel: "noopener noreferrer",
                    style: { whiteSpace: "nowrap" },
                  }, "↗ 在线打开"))),

              // 下方左右双栏（严格各自内部滑轮，彻底告别大片空白与外部滚动）
              h("div", { className: "qa-split-board", style: { gridTemplateColumns: "300px minmax(0, 1fr)" } },
                // 左栏：分板块健康卡片（内部滑轮）
                h("div", { className: "qa-board-left" },
                  h("div", { className: "qa-row", style: { justifyContent: "space-between", flex: "none" } },
                    h("strong", { style: { fontSize: "13px", color: "#0f172a" } }, " 分板块健康概览 (" + reportModules.length + ")"),
                    h("span", { className: "qa-muted", style: { fontSize: "11px" } }, "点击筛选右侧")),
                  h("div", { className: "qa-board-left-scroll" },
                    h("button", {
                      type: "button",
                      className: "qa-ar-report-mod-card",
                      "data-fail": String(rFailed > 0),
                      "aria-pressed": reportModule === "all",
                      onClick: () => setReportModule("all"),
                    },
                      h("div", { className: "qa-hflow-node-top" },
                        h("strong", { style: { fontSize: "13px", color: "#0f172a" } }, "全部功能板块"),
                        h("span", { className: "qa-status-badge", "data-state": rFailed > 0 ? "failed" : "complete" },
                          rFailed > 0 ? ("✕ " + rFailed + " 项失败") : "✓ 全部通过")),
                      h("div", { className: "qa-ar-mini-bar" },
                        h("div", { className: "qa-ar-mini-fill", style: { width: rPassRate + "%", background: rFailed > 0 ? "#f59e0b" : "#10b981" } })),
                      h("div", { className: "qa-row", style: { justifyContent: "space-between", fontSize: "11.5px", color: "#64748b" } },
                        h("span", null, "通过 " + rPassed + " / " + rTotal),
                        h("strong", { style: { color: "#0f172a" } }, rPassRate.toFixed(1) + "%"))),
                    reportModules.map(mod => {
                      const modRate = mod.total > 0 ? Math.round((mod.passed / mod.total) * 1000) / 10 : 0;
                      const hasFail = mod.failed > 0;
                      return h("button", {
                        key: mod.module,
                        type: "button",
                        className: "qa-ar-report-mod-card",
                        "data-fail": String(hasFail),
                        "aria-pressed": reportModule === mod.module,
                        onClick: () => {
                          setReportModule(mod.module);
                          if (!hasFail && reportOutcomeFilter === "failed") setReportOutcomeFilter("all");
                        },
                      },
                        h("div", { className: "qa-hflow-node-top" },
                          h("strong", { style: { fontSize: "13px", color: "#0f172a" } }, mod.module),
                          hasFail
                            ? h("span", { className: "qa-status-badge", "data-state": "failed" }, "✕ " + mod.failed + " 项问题")
                            : h("span", { className: "qa-status-badge", "data-state": "complete" }, "✓ 全通")),
                        h("div", { className: "qa-ar-mini-bar" },
                          h("div", { className: "qa-ar-mini-fill", style: { width: modRate + "%", background: hasFail ? "#ef4444" : "#10b981" } })),
                        h("div", { className: "qa-row", style: { justifyContent: "space-between", fontSize: "11.5px", color: "#64748b" } },
                          h("span", null, "通过 " + mod.passed + " / " + mod.total),
                          h("strong", { style: { color: hasFail ? "#b91c1c" : "#047857" } }, modRate.toFixed(1) + "%")));
                    }))),

                // 右栏：当前选中板块的用例明细（弹窗直看视频与截图，内部滑轮）
                h("div", { className: "qa-board-right" },
                  h("div", { className: "qa-row", style: { justifyContent: "space-between", flex: "none", gap: "8px", flexWrap: "wrap" } },
                    h("div", { className: "qa-row", style: { gap: "8px" } },
                      h("strong", { style: { fontSize: "14.5px", color: "#0f172a" } },
                        reportModule === "all" ? "全部板块明细" : ("板块「" + reportModule + "」明细")),
                      h("span", { className: "qa-muted", style: { fontSize: "12px" } },
                        "共 " + visibleReportCases.length + " 条 · 可直接弹窗看视频回放与截图")),
                    h("div", { className: "qa-row", style: { gap: "6px", flexWrap: "wrap" } },
                      rFailed > 0 && h("button", {
                        type: "button",
                        disabled: isRunning || diagnosingBatch,
                        style: { height: "30px", minHeight: "30px", padding: "0 11px", fontSize: "12px", color: "#1D4ED8", borderColor: "#c4b5fd", background: "#EFF6FF", fontWeight: 700, whiteSpace: "nowrap" },
                        onClick: () => void handleDiagnoseBatch("failed"),
                      }, diagnosingBatch ? "🤖 Harness 批量排查中…" : ("🤖 Harness 一键排查全部失败 (" + rFailed + ")")),
                      h("div", { className: "qa-master-filters", role: "tablist" },
                        h("button", {
                          type: "button", "aria-pressed": reportOutcomeFilter === "failed",
                          onClick: () => setReportOutcomeFilter("failed"),
                        }, "仅看失败 (" + scopedCases.filter(c => c.outcome === "failed" || c.outcome === "error").length + ")"),
                        h("button", {
                          type: "button", "aria-pressed": reportOutcomeFilter === "all",
                          onClick: () => setReportOutcomeFilter("all"),
                        }, "全部 (" + scopedCases.length + ")"),
                        h("button", {
                          type: "button", "aria-pressed": reportOutcomeFilter === "passed",
                          onClick: () => setReportOutcomeFilter("passed"),
                        }, "仅看通过 (" + scopedCases.filter(c => c.outcome === "passed").length + ")")))),
                  h("div", { className: "qa-board-scroll" },
                    visibleReportCases.length === 0
                      ? h("div", { className: "qa-info" },
                        h("strong", null, reportOutcomeFilter === "failed" ? "🎉 当前板块无失败项，全部验证通过！" : "当前筛选下暂无用例。"),
                        reportOutcomeFilter === "failed" && h("p", { className: "qa-muted", style: { margin: "4px 0 0", fontSize: "12.5px" } },
                          "可切换上方「全部」或「仅看通过」查看通过用例的录屏与截图。"))
                      : visibleReportCases.map(rc => {
                        const isFail = rc.outcome === "failed" || rc.outcome === "error";
                        const shots = arCollectCaseShots(rc);
                        return h("article", {
                          key: rc.case_id,
                          style: {
                            border: isFail ? "1.5px solid #fecaca" : "1.5px solid #bbf7d0",
                            background: isFail ? "#fffafa" : "#f8fffb",
                            borderRadius: "11px",
                            padding: "11px 14px",
                            display: "grid",
                            gap: "6px",
                          },
                        },
                          h("div", { className: "qa-row", style: { justifyContent: "space-between", gap: "10px", alignItems: "flex-start" } },
                            h("div", { style: { minWidth: 0, flex: 1, display: "grid", gap: "4px" } },
                              h("div", { className: "qa-row", style: { gap: "6px", flexWrap: "wrap" } },
                                h("span", { className: "qa-ar-id-pill" }, rc.case_id),
                                h("span", { className: "qa-ar-mod-pill" }, rc.module || "默认板块"),
                                h("span", { className: "qa-status-badge", "data-state": isFail ? "failed" : "complete" },
                                  isFail ? "✕ 失败" : "✓ 通过"),
                                h("span", { className: "qa-muted", style: { fontSize: "11.5px" } }, arFormatDuration(rc.duration))),
                              h("strong", { style: { fontSize: "13.5px", color: "#0f172a" } }, rc.title)),
                            h("div", { className: "qa-row", style: { gap: "6px", flex: "none" } },
                              isFail && !(rc.harnessDiagnosis || scriptsMap[rc.case_id]?.harnessDiagnosis) && h("button", {
                                type: "button",
                                disabled: isRunning || isDiagRunning || diagnosingCaseId === rc.case_id,
                                style: { height: "30px", minHeight: "30px", padding: "0 10px", fontSize: "12px", color: "#1D4ED8", borderColor: "#c4b5fd", background: "#EFF6FF", fontWeight: 700, whiteSpace: "nowrap" },
                                onClick: () => void handleDiagnoseCase(rc.case_id, "review_failure", false),
                              }, (isDiagRunning && diagStatus?.currentCaseId === rc.case_id) ? "分析中…" : "🤖 分析原因"),
                              rc.video && h("button", {
                                type: "button", className: "qa-primary",
                                style: { height: "30px", minHeight: "30px", padding: "0 10px", fontSize: "12px", whiteSpace: "nowrap" },
                                onClick: () => openCaseVideoModal(rc),
                              }, " 弹窗看回放"),
                              shots.length > 0 && h("button", {
                                type: "button",
                                style: { height: "30px", minHeight: "30px", padding: "0 10px", fontSize: "12px", whiteSpace: "nowrap" },
                                onClick: () => openCaseShotsLightbox(rc),
                              }, "️ 看截图 (" + shots.length + ")"),
                              h("button", {
                                type: "button",
                                style: { height: "30px", minHeight: "30px", padding: "0 10px", fontSize: "12px", whiteSpace: "nowrap" },
                                onClick: () => jumpToEvidence(rc.case_id),
                              }, "详情日志 →"))),
                          isFail && rc.error && h("div", {
                            style: {
                              fontSize: "12px", color: "#991b1b", background: "#fef2f2",
                              border: "1px solid #fee2e2", borderRadius: "7px", padding: "7px 10px",
                              overflowWrap: "anywhere", lineHeight: 1.45,
                            },
                          }, String(rc.error).slice(0, 260)),
                          renderHarnessDiagnosisCard(rc.case_id, rc.harnessDiagnosis || scriptsMap[rc.case_id]?.harnessDiagnosis));
                      })))));
          })()));
    }

    const announce = (value) => window.dispatchEvent(new CustomEvent(UPDATED, { detail: value }));

    function useWorkbench() {
      const [data, setData] = useState(null);
      const [problem, setProblem] = useState("");
      useEffect(() => {
        const lifetime = new AbortController();
        const update = (event) => setData(event.detail);
        window.addEventListener(UPDATED, update);
        request(undefined, lifetime.signal).then(setData).catch(error => {
          if (!lifetime.signal.aborted) setProblem(error.message);
        });
        return () => {
          lifetime.abort();
          window.removeEventListener(UPDATED, update);
        };
      }, []);
      return [data, problem];
    }

    function ErrorMessage({ children }) {
      return children ? h("p", { className: "qa-error", role: "alert" }, children) : null;
    }

    function WorkspaceField({ data, title, value, update, pick, allowDefault, disabled }) {
      const id = useId();
      const selected = data.workspaces.find(item => item.id === (value || data.defaults.workspaceId));
      return h("div", { className: "qa-field" },
        h("label", { htmlFor: id }, title),
        h("div", { className: "qa-row" },
          h("select", { id, value, disabled, onChange: event => update(event.target.value) },
            h("option", { value: "" }, allowDefault && selected ? "使用默认工作区" : "请选择工作区"),
            data.workspaces.map(item => h("option", { key: item.id, value: item.id }, item.title))),
          h("button", { type: "button", onClick: pick, disabled }, "添加工作区…")),
        h("code", null, selected?.path || "选择已添加的工作区，或添加一个本地项目。"));
    }

    function OutputField({ title, output, placeholder, update, pick, disabled }) {
      const id = useId();
      return h("div", { className: "qa-field" },
        h("label", { htmlFor: id }, title),
        h("div", { className: "qa-row" },
          h("input", { id, value: output, placeholder, spellCheck: false, disabled,
            onChange: event => update(event.target.value) }),
          h("button", { type: "button", onClick: pick, disabled }, "选择目录…")));
    }

    async function addWorkspace(pickDirectory) {
      const path = await pickDirectory();
      if (!path) return null;
      const result = await request({ action: "addWorkspace", path });
      announce(result);
      return result.workspaceId;
    }

    // 运行环境：真实浏览器评审依赖 Python + Playwright + Chromium。
    // 这里给出状态与"一键安装"，让用户在跑之前就能自查，而不是等到评审失败才看到报错。
    function RuntimeEnv() {
      const [info, setInfo] = useState(null);
      const [busy, setBusy] = useState(false);
      const load = async () => {
        try {
          const res = await request({ action: "tcRuntimeStatus" });
          if (res && !res.error) { setInfo(res); return res; }
        } catch {}
        return null;
      };
      useEffect(() => { void load(); }, []);
      const install = async (force) => {
        if (busy) return;
        setBusy(true);
        try {
          await request({ action: "tcSetupRuntime", force: Boolean(force) });
          const tick = async () => {
            const res = await load();
            if (res && res.install && res.install.running) { window.setTimeout(() => void tick(), 2000); return; }
            setBusy(false);
          };
          window.setTimeout(() => void tick(), 1500);
        } catch { setBusy(false); }
      };
      const row = (k, v) => h("div", { className: "qa-row", style: { justifyContent: "space-between", gap: "10px", fontSize: "12.5px" } },
        h("span", { className: "qa-muted", style: { flex: "none" } }, k),
        h("code", { style: { textAlign: "right", wordBreak: "break-all" } }, String(v)));
      const installInfo = (info && info.install) || {};
      const running = Boolean(installInfo.running);
      return h("div", { className: "qa-field" },
        h("div", { className: "qa-row", style: { alignItems: "center", gap: "8px" } },
          h("label", { style: { margin: 0 } }, "运行环境"),
          h("span", { style: { fontSize: "12px", fontWeight: 600, color: info && info.ready ? "#067647" : "#B54708" } },
            info ? (info.ready ? "就绪" : "未就绪") : "检测中…")),
        row("Python", info && info.python ? (info.python.base ? ("v" + info.python.base.version + "（" + info.python.base.source + "）") : ("未找到，需要 " + (info.python.minVersion || "3.9") + "+")) : "…"),
        row("Playwright", info && info.playwright ? (info.playwright.installed ? ("v" + info.playwright.version) : "未安装") : "…"),
        row("Chromium", info && info.chromium ? (info.chromium.installed ? ((info.chromium.versions || []).join("、") || "已下载") : "未下载") : "…"),
        row("实际使用", info && info.effectivePython ? info.effectivePython : "无可用解释器"),
        (info && Array.isArray(info.notes) && info.notes.length > 0)
          ? h("p", { className: "qa-muted", style: { margin: 0, fontSize: "11.5px" } }, info.notes.join("；"))
          : null,
        h("div", { className: "qa-row", style: { gap: "8px", flexWrap: "wrap" } },
          h("button", { type: "button", className: "qa-primary", disabled: busy || running, onClick: () => void install(false) },
            running ? ((installInfo.label || "安装中") + "…") : (info && info.ready ? "检测并修复" : "一键安装运行环境")),
          h("button", { type: "button", disabled: busy || running, onClick: () => void install(true) }, "强制重装"),
          h("button", { type: "button", disabled: busy || running, onClick: () => void load() }, "重新检测")),
        h("p", { className: "qa-muted", style: { margin: 0, fontSize: "11px" } }, "安装产物落在 DSH_HOME，不会写进项目目录。"),
        (installInfo.log && installInfo.log.length > 0)
          ? h("pre", { style: { maxHeight: "150px", overflow: "auto", fontSize: "11px", background: "#0f172a", color: "#e2e8f0", borderRadius: "8px", padding: "8px 10px", margin: 0, whiteSpace: "pre-wrap" } }, installInfo.log.slice(-20).join("\n"))
          : null,
        installInfo.error ? h("p", { style: { margin: 0, fontSize: "11.5px", color: "#B42318" } }, installInfo.error) : null);
    }

    function Defaults({ data, pickDirectory, close, afterSave }) {
      const [workspaceId, setWorkspace] = useState(data.defaults.workspaceId);
      const [output, setOutput] = useState(data.defaults.output);
      const [pending, setPending] = useState(false);
      const [error, setError] = useState("");
      const [message, setMessage] = useState("");
      const perform = async (action) => {
        setPending(true);
        setError("");
        setMessage("");
        try { await action(); }
        catch (failure) { setError(failure.message); }
        finally { setPending(false); }
      };
      return h("form", { className: "qa-list", onSubmit: event => {
        event.preventDefault();
        void perform(async () => {
          const result = await request({ action: "saveDefaults", workspaceId, output: output.trim() });
          announce(result);
          if (afterSave) afterSave();
          else setMessage("默认设置已保存。");
        });
      } },
        h("h2", null, "测试设置"),
        h(WorkspaceField, { data, title: "默认读取工作区", value: workspaceId, update: setWorkspace,
          disabled: pending, pick: () => void perform(async () => {
            const id = await addWorkspace(pickDirectory);
            if (id) setWorkspace(id);
          }) }),
        h(OutputField, { title: "默认结果目录", output, update: setOutput, disabled: pending,
          pick: () => void perform(async () => {
            const path = await pickDirectory();
            if (path) setOutput(path);
          }) }),
        h(RuntimeEnv, null),
        h("div", { className: "qa-row" },
          close ? h("button", { type: "button", onClick: close, disabled: pending }, "取消") : null,
          h("button", { type: "submit", className: "qa-primary", disabled: pending || !output.trim() },
            pending ? "处理中…" : "保存默认设置")),
        h(ErrorMessage, null, error),
        h("p", { role: "status" }, message));
    }

    function SettingsDialog({ data, pickDirectory, close, afterSave }) {
      const ref = useRef(null);
      useEffect(() => {
        ref.current.showModal();
      }, []);
      return h("dialog", { ref, "aria-label": "测试设置", onCancel: event => {
        event.preventDefault(); close();
      } }, h(Defaults, { data, pickDirectory, close, afterSave }));
    }

    function SessionTaskDialog({ task, close }) {
      const { session } = task;
      const dialog = useRef(null);
      useEffect(() => { dialog.current.showModal(); }, []);
      const dismiss = () => { dialog.current.close(); close(); };
      return h("dialog", { ref: dialog, className: "qa-task-dialog", "aria-label": "本对话的项目分析",
        onCancel: event => { event.preventDefault(); dismiss(); } },
      h("header", { className: "qa-task-header" },
        h("div", null, h("h2", null, "本对话的项目分析"), h("code", null, session.sourcePath)),
        h("div", { className: "qa-row" }, h(ExcelDownload, { job: task.job }),
          h("button", { type: "button", autoFocus: true, onClick: dismiss }, "关闭"))),
      h(WorkflowControls, { kind: "project", task, sessionId: session.id }));
    }

    function SessionTaskCard({ sessionId }) {
      const task = useReviewJob("?session=" + encodeURIComponent(sessionId));
      const [open, setOpen] = useState(false);
      if (!task.session) return null;
      const job = task.job;
      const caseStage = job?.caseStatus?.stage;
      const status = caseStage === "cases_complete" && job.casePlan?.validationOnly ? "测试用例已生成"
        : caseStage ? workflowStages[caseStage]
        : job?.review ? decisions[job.review.outcome] : job ? workflowStages[job.stage] : "未开始";
      const summary = job?.casePlan ? job.casePlan.cases.length + " 条用例，"
        + (job.casePlan.validationOnly ? "待执行" : job.casePlan.metrics.caseCounts.approved + " 条通过评审")
        : job?.analysis?.overview ?? (job?.detail || "扫描源码、梳理业务路径并评审");
      const action = job?.stage === "complete" ? "查看分析结果" : job ? "打开分析任务" : "开始项目分析";
      return h("div", { "data-dumate-qaw": true, "data-dumate-task": true },
        h("style", null, styles + "\n" + taskStyles),
        h("section", { className: "qa-task-card", "aria-label": "本对话测试任务", "data-running": job?.running === true },
          h("button", { type: "button", onClick: () => setOpen(true), "aria-label": action, "aria-haspopup": "dialog" },
            h("span", { className: "qa-task-copy", role: "status" },
              h("span", { className: "qa-task-dot", "aria-hidden": true }),
              h("strong", null, (caseStage ? "测试用例 · " : "项目分析 · ") + status),
              h("span", { className: "qa-task-summary", title: summary }, summary)),
            h("span", { className: "qa-task-action", "aria-hidden": true }, action + " ›"))),
        open && h(SessionTaskDialog, { task, close: () => setOpen(false) }));
    }

    function ConversationTaskDock({ useSession }) {
      const sessionId = useSession(session => session.sessionId);
      return h(SessionTaskCard, { key: sessionId, sessionId });
    }

    function ConversationSeat({ useSession, renderFactorySlot }) {
      const running = useSession(session => session.running);
      function protectModel(event) {
        if (!running || !(event.target instanceof Element)) return;
        if (event.type === "keydown" && ![" ", "Enter", "ArrowDown", "ArrowUp"].includes(event.key)) return;
        const button = event.target.closest('button[aria-haspopup="menu"]');
        if (event.target.closest("[data-model-menu]") || button?.querySelector("[data-model-id]")) {
          event.preventDefault();
          event.stopPropagation();
        }
      }
      return h("div", { className: "qa-chat", onClickCapture: protectModel, onKeyDownCapture: protectModel },
        running ? h("p", { className: "qa-muted qa-status", role: "status" }, "本轮分析进行中，结束后可切换模型。") : null,
        renderFactorySlot("conversation.content", {
          variant: "embedded", phase: "active", hero: false, onWorkspaceSelected: async () => {},
        }, { slots: { views: ({ renderSlot }) => renderSlot("conversation.session", { view: "chat" }) } }));
    }

    function TestConversation({ sessions, sessionId, SessionProvider, renderSlot, seat = CHAT }) {
      const [reference, setReference] = useState(null);
      const [error, setError] = useState("");
      const [attempt, setAttempt] = useState(0);
      useEffect(() => {
        let mounted = true;
        let opening = false;
        let next;
        const timer = setTimeout(() => {
          setError("测试对话已创建，当前还未能连接。");
        }, 12000);
        const openWhenKnown = async () => {
          if (!mounted || opening || !sessions.list.getSnapshot().byId[sessionId]) return;
          opening = true;
          try {
            next = sessions.retain(sessionId, { source: "dumateTestWorkbench", facets: { conversation: true } });
            await next.ready;
            if (mounted) {
              setError("");
              setReference(next);
            }
          } catch {
            if (mounted) setError("暂时无法打开已创建的测试对话。");
          } finally {
            clearTimeout(timer);
          }
        };
        const unsubscribe = sessions.list.subscribe(() => { void openWhenKnown(); });
        void openWhenKnown();
        // A Host-created session can reach the HTTP response before the catalog update.
        if (!opening) void sessions.refresh().catch(() => {});
        return () => {
          mounted = false;
          clearTimeout(timer);
          unsubscribe();
          next?.release();
        };
      }, [sessions, sessionId, attempt]);
      if (error) return h("div", null, h(ErrorMessage, null, error),
        h("button", { type: "button", onClick: () => {
          setError("");
          setAttempt(value => value + 1);
        } }, "重试连接"));
      return reference
        ? h(SessionProvider, { session: reference }, renderSlot(seat, {}))
        : h("p", { role: "status" }, "正在打开测试对话…");
    }

    function Workbench({ pickDirectory, sessions, SessionProvider, renderSlot }) {
      const [data, loadError] = useWorkbench();
      const [workspaceId, setWorkspace] = useState("");
      const [output, setOutput] = useState("");
      const [pending, setPending] = useState(false);
      const [settings, setSettings] = useState(false);
      const [error, setError] = useState("");
      const [message, setMessage] = useState("");
      const [run, setRun] = useState(null);
      const [showWorkflow, setShowWorkflow] = useState("");
      const [editPaths, setEditPaths] = useState(false);
      const source = data?.workspaces.find(item => item.id === (workspaceId || data.defaults.workspaceId));
      const target = output.trim() || data?.defaults.output;
      const showPathFields = !run?.sessionId || editPaths || (showWorkflow && showWorkflow !== "full");
      const change = (setter, value) => {
        setter(value);
        setRun(null);
        setMessage("");
        setError("");
      };
      const perform = async (action) => {
        setPending(true);
        setError("");
        setMessage("");
        try { await action(); }
        catch (failure) { setError(failure.message); }
        finally { setPending(false); }
      };
      return h("div", { "data-dumate-qaw": true, className: "qa-page" },
        h("style", null, styles),
        h("div", { className: "qa-content" },
          h("div", { className: "qa-controls" },
            h("header", { className: "qa-header" },
              h("div", null, h("h1", null, "测试工作台"),
                h("p", { className: "qa-muted" }, "从项目分析到用例评审与浏览器执行。")),
              h("button", { type: "button", disabled: !data || pending, onClick: () => setSettings(true) }, "测试设置")),
            h("div", { className: "qa-primary-action" },
              h("div", null, h("h2", null, "一键全流程"),
                h("p", { className: "qa-muted" }, source
                  ? "当前项目 · " + source.title + "。选定测试站点后开始运行。"
                  : "先添加项目目录，再配置测试站点。")),
              h("button", { type: "button", className: showWorkflow === "full" ? undefined : "qa-primary",
                disabled: !source || pending,
                "aria-pressed": showWorkflow === "full",
                onClick: () => setShowWorkflow(value => value === "full" ? "" : "full") },
                showWorkflow === "full" ? "收起执行配置" : "打开执行配置")),
            data ? h("form", { className: "qa-list", onSubmit: event => {
              event.preventDefault();
              void perform(async () => {
                const result = await request({ action: "startChat", workspaceId: source?.id, output: target });
                setRun(result);
                setShowWorkflow("");
                setEditPaths(false);
                setWorkspace(source.id);
                setOutput(target);
                setMessage("可以输入想测试的功能，例如：整理登录测试用例。");
              });
            } },
              showPathFields ? h("div", { className: "qa-context" }, h(WorkspaceField, { data, title: "本次读取工作区（只读）", value: workspaceId,
                allowDefault: true, update: value => change(setWorkspace, value), disabled: pending,
                pick: () => void perform(async () => {
                  const id = await addWorkspace(pickDirectory);
                  if (id) change(setWorkspace, id);
                }) }),
              h(OutputField, { title: "本次结果目录", output, placeholder: data.defaults.output,
                update: value => change(setOutput, value), disabled: pending, pick: () => void perform(async () => {
                  const path = await pickDirectory();
                  if (path) change(setOutput, path);
                }) })) : h("div", { className: "qa-session-context" },
                h("div", null, h("strong", null, (source?.title || "项目") + " · 只读"),
                  h("code", null, run.path)),
                h("button", { type: "button", onClick: () => setEditPaths(true) }, "目录设置")),
              !showWorkflow && showPathFields && h("section", { className: "qa-info", "aria-label": "本次任务目录" },
                h("h2", null, "本次任务目录"),
                h("code", null, run ? run.path : target + "（开始对话后创建）")),
              h("div", { className: "qa-toolbar" },
                h("button", { type: "submit", disabled: !source || pending },
                  pending ? "正在准备…" : run ? "新建测试对话" : "开始测试对话"),
                h("nav", { className: "qa-view-tabs", "aria-label": "高级工具" },
                  h("span", { className: "qa-muted" }, "高级："),
                  h("button", { type: "button", disabled: !source || pending, "aria-pressed": showWorkflow === "project",
                    onClick: () => setShowWorkflow(value => value === "project" ? "" : "project") }, "项目分析与评审"),
                  h("button", { type: "button", disabled: !source || pending, "aria-pressed": showWorkflow === "login",
                    onClick: () => setShowWorkflow(value => value === "login" ? "" : "login") }, "登录用例流程")),
                h("p", { role: "status" }, message)),
              h(ErrorMessage, null, error)) : loadError ? h(ErrorMessage, null, loadError)
                : h("p", { role: "status" }, "正在读取工作区和默认设置…")),
          showWorkflow === "full" && source ? h(FullPipeline, { key: "full" + source.id, source, target })
            : showWorkflow && source ? h(ReviewWorkflow, { key: showWorkflow + source.id, source, target, kind: showWorkflow })
            : run?.sessionId ? h(TestConversation, { key: run.sessionId, sessionId: run.sessionId, sessions,
            SessionProvider, renderSlot }) : data ? h("section", { className: "qa-chat qa-chat-empty" },
            h("p", { className: "qa-muted" }, "开始测试对话后，可在输入框上方打开项目分析。")) : null,
          settings && data ? h(SettingsDialog, { data, pickDirectory, close: () => setSettings(false),
            afterSave: () => { setSettings(false); setMessage("默认设置已保存。"); } }) : null));
    }

    function SettingsSection({ pickDirectory }) {
      const [data, problem] = useWorkbench();
      return h("section", { "data-dumate-qaw": true, className: "qa-list", style: { gap: "20px" } },
        h("style", null, styles),
        data ? h(Defaults, { data, pickDirectory }) : problem ? h(ErrorMessage, null, problem)
          : h("p", { role: "status" }, "正在读取测试设置…"),
        h(HarnessModelToolsCard, null));
    }

    let workbenchExpanded = false;
    const navigationStyles = [
      "nav > div:has([data-dumate-nav-child]) {display:none;}",
      "nav:has(button[data-dumate-nav-parent][aria-expanded=true]) > div:has([data-dumate-nav-child]) {display:flex;}",
      "nav:has(button[data-dumate-nav-parent]>span:not([aria-hidden])) > div:has([data-dumate-nav-child]) {margin-inline-start:18px;border-inline-start:1px solid var(--dsw-alias-border-l3,#dce3ee);padding-inline-start:5px;}",
      "button[data-dumate-nav-parent]:has(>span:not([aria-hidden]))::after {content:'';margin-inline-start:auto;margin-inline-end:17px;width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);opacity:.64;}",
      "button[data-dumate-nav-parent][aria-expanded=true]:has(>span:not([aria-hidden]))::after {transform:rotate(45deg);}",
    ].join("\n");

    function WorkbenchNavIcon({ size }) {
      const icon = useRef(null);
      useEffect(() => {
        const button = icon.current?.closest("button");
        if (!button) return;
        const update = () => button.setAttribute("aria-expanded", String(workbenchExpanded));
        const toggle = () => { workbenchExpanded = !workbenchExpanded; update(); };
        button.dataset.dumateNavParent = "";
        update();
        button.addEventListener("click", toggle);
        return () => {
          button.removeEventListener("click", toggle);
          button.removeAttribute("aria-expanded");
          delete button.dataset.dumateNavParent;
        };
      }, []);
      return h("span", { ref: icon, "aria-hidden": true, style: { fontSize: size } },
        h("style", null, navigationStyles), "▦");
    }

    const methodColors = {
      GET: { bg: "#dcfce7", fg: "#15803d", bd: "#86efac" },
      POST: { bg: "#dbeafe", fg: "#1d4ed8", bd: "#93c5fd" },
      PUT: { bg: "#fef3c7", fg: "#b45309", bd: "#fcd34d" },
      DELETE: { bg: "#fee2e2", fg: "#b91c1c", bd: "#fca5a5" },
      PATCH: { bg: "#f3e8ff", fg: "#1D4ED8", bd: "#d8b4fe" },
    };

    function MethodBadge({ method }) {
      const m = String(method || "GET").toUpperCase();
      const c = methodColors[m] || methodColors.GET;
      return h("span", {
        style: {
          display: "inline-block", minWidth: "44px", textAlign: "center",
          fontSize: "10.5px", fontWeight: 800, padding: "1px 5px", borderRadius: "5px",
          background: c.bg, color: c.fg, border: "1px solid " + c.bd, flex: "none",
          fontFamily: "ui-monospace,Consolas,monospace",
        },
      }, m);
    }

    function ApiWhiteboxWorkbench({ pickDirectory, embedded = false }) {
      const [wbData] = useWorkbench();
      const [runs, setRuns] = useState([]);
      const [activeId, setActiveId] = useState("");
      const [detail, setDetail] = useState(null);
      const [creating, setCreating] = useState(false);
      const [busy, setBusy] = useState(false);
      const [busyMsg, setBusyMsg] = useState("");
      const [error, setError] = useState("");
      const [notice, setNotice] = useState("");

      // 新建表单状态
      const [newSourcePath, setNewSourcePath] = useState("");
      const [newSourceTitle, setNewSourceTitle] = useState("");
      const [newBaseUrl, setNewBaseUrl] = useState("http://127.0.0.1:8080");
      const [newAdminUser, setNewAdminUser] = useState("");
      const [newAdminPass, setNewAdminPass] = useState("");
      const [newNormalUser, setNewNormalUser] = useState("");
      const [newNormalPass, setNewNormalPass] = useState("");

      // 运行环境与账号编辑状态
      const [baseUrl, setBaseUrl] = useState("");
      const [loginPath, setLoginPath] = useState("/login");
      const [showAuthBar, setShowAuthBar] = useState(false);
      const [adminUser, setAdminUser] = useState("");
      const [adminPass, setAdminPass] = useState("");
      const [normalUser, setNormalUser] = useState("");
      const [normalPass, setNormalPass] = useState("");
      const [connMsg, setConnMsg] = useState(null);

      // MeterSphere 风格左右分栏状态
      const [moduleFilter, setModuleFilter] = useState("");
      const [epSearch, setEpSearch] = useState("");
      const [epKindFilter, setEpKindFilter] = useState("all"); // all | failed | passed | destructive
      const [selectedEpId, setSelectedEpId] = useState("");
      const [focusEndpointOnly, setFocusEndpointOnly] = useState(false);
      const [rightTab, setRightTab] = useState("cases"); // cases | debug

      // 单接口调试状态
      const [dbgPath, setDbgPath] = useState("");
      const [dbgAuthRole, setDbgAuthRole] = useState("admin");
      const [dbgQuery, setDbgQuery] = useState("{}");
      const [dbgBody, setDbgBody] = useState("{}");
      const [dbgLoading, setDbgLoading] = useState(false);
      const [dbgResult, setDbgResult] = useState(null);

      // 白盒用例选择与诊断状态
      const [selectedCaseIds, setSelectedCaseIds] = useState(new Set());
      const [caseFilter, setCaseFilter] = useState("all"); // all | failed | passed
      const [diagBusyId, setDiagBusyId] = useState("");

      async function loadRuns(preferId = "") {
        try {
          const data = await request(undefined, undefined, "?apiWhitebox=1");
          const list = Array.isArray(data?.runs) ? data.runs : [];
          setRuns(list);
          const pick = preferId || activeId || list[0]?.id || "";
          if (pick && list.some(r => r.id === pick)) {
            await loadDetail(pick);
          } else if (!list.length) {
            setCreating(true);
          }
        } catch (err) {
          setError(err?.message || "读取接口测试列表失败。");
        }
      }

      async function loadDetail(id) {
        if (!id) return;
        setActiveId(id);
        setCreating(false);
        try {
          const d = await request(undefined, undefined, "?apiWhiteboxId=" + encodeURIComponent(id));
          applyDetail(d);
        } catch (err) {
          setError(err?.message || "读取接口测试详情失败。");
        }
      }

      function applyDetail(d) {
        setDetail(d);
        setBaseUrl(d.baseUrl || "http://127.0.0.1:8080");
        setLoginPath(d.loginPath || "/login");
        setAdminUser(d.adminUsername || "");
        setAdminPass("");
        setNormalUser(d.normalUsername || "");
        setNormalPass("");
        const eps = d.catalog?.endpoints || [];
        if (eps.length && (!selectedEpId || !eps.some(e => e.id === selectedEpId))) {
          pickEndpoint(eps[0]);
        }
        const cases = d.casesData?.cases || [];
        setSelectedCaseIds(new Set(cases.filter(c => !c.destructive).map(c => c.id)));
      }

      function pickEndpoint(ep) {
        if (!ep) return;
        setSelectedEpId(ep.id);
        setDbgPath(ep.path || "/");
        setDbgAuthRole(ep.authRequired ? "admin" : "none");
        const q = {};
        for (const p of ep.params || []) {
          if (p.in === "query") q[p.name] = p.name.toLowerCase().includes("page") ? 1 : "";
        }
        setDbgQuery(Object.keys(q).length ? JSON.stringify(q, null, 2) : "{}");
        setDbgBody(ep.hasBody ? "{\n  \n}" : "");
        setDbgResult(null);
      }

      useEffect(() => { void loadRuns(); }, []);
      useEffect(() => {
        if (!detail?.id || !detail?.running) return;
        let cancelled = false;
        let timer;
        const poll = async () => {
          try {
            const next = await request(undefined, undefined, "?apiWhiteboxId=" + encodeURIComponent(detail.id));
            if (cancelled) return;
            setDetail(next);
            if (!next.running) {
              const listData = await request(undefined, undefined, "?apiWhitebox=1").catch(() => null);
              if (!cancelled && listData?.runs) setRuns(listData.runs);
              if (next.execStatus?.stage === "failed" && next.execStatus?.detail) {
                setError(next.execStatus.detail);
              } else if (next.resultsData?.summary) {
                const s = next.resultsData.summary;
                setNotice("白盒测试完成：通过 " + s.passed + " / 失败 " + s.failed + " / 跳过 " + s.skipped + "（通过率 " + s.passRate + "%）");
              }
              return;
            }
          } catch {}
          if (!cancelled) timer = window.setTimeout(poll, 600);
        };
        timer = window.setTimeout(poll, 500);
        return () => { cancelled = true; window.clearTimeout(timer); };
      }, [detail?.id, detail?.running]);
      useEffect(() => {
        if (!newSourcePath && wbData?.workspaces?.length) {
          setNewSourcePath(wbData.workspaces[0].path);
          setNewSourceTitle(wbData.workspaces[0].name || wbData.workspaces[0].title || "");
        }
      }, [wbData]);

      async function handleCreate(e) {
        e.preventDefault();
        if (!newSourcePath.trim()) { setError("请先选择被测项目目录。"); return; }
        setBusy(true); setBusyMsg("正在只读扫描后端源码并识别全部接口…"); setError(""); setNotice("");
        try {
          const d = await request({
            action: "createApiWhiteboxRun",
            sourcePath: newSourcePath.trim(),
            sourceTitle: newSourceTitle.trim(),
            baseUrl: newBaseUrl.trim() || "http://127.0.0.1:8080",
            adminUsername: newAdminUser.trim(),
            adminPassword: newAdminPass,
            normalUsername: newNormalUser.trim(),
            normalPassword: newNormalPass,
          });
          applyDetail(d);
          setActiveId(d.id);
          setCreating(false);
          setNotice("扫描完成！共发现 " + (d.catalog?.totalEndpoints ?? 0) + " 个后端接口（其中 " + (d.catalog?.frontendLinkedCount ?? 0) + " 个已与前端调用对齐）。");
          const listData = await request(undefined, undefined, "?apiWhitebox=1");
          setRuns(listData?.runs || []);
        } catch (err) {
          setError(err?.message || "创建并扫描接口失败。");
        } finally {
          setBusy(false); setBusyMsg("");
        }
      }

      async function handleRescan() {
        if (!detail?.id) return;
        setBusy(true); setBusyMsg("正在重新扫描后端源码接口…"); setError(""); setNotice("");
        try {
          const d = await request({ action: "scanApiWhitebox", id: detail.id });
          applyDetail(d);
          setNotice("重扫完成：共识别 " + (d.catalog?.totalEndpoints ?? 0) + " 个后端接口。");
        } catch (err) {
          setError(err?.message || "重扫接口失败。");
        } finally { setBusy(false); setBusyMsg(""); }
      }

      async function handleGenerateCases(onlyCurrentModule = false) {
        if (!detail?.id) return;
        setBusy(true); setBusyMsg("正在根据源码白盒规则生成接口测试用例…"); setError(""); setNotice("");
        try {
          const epIds = onlyCurrentModule && moduleFilter
            ? (detail.catalog?.endpoints || []).filter(e => e.module === moduleFilter).map(e => e.id)
            : [];
          const d = await request({
            action: "generateApiWhiteboxCases",
            id: detail.id,
            endpointIds: epIds,
            includeDestructive: false,
          });
          applyDetail(d);
          setRightTab("cases");
          setNotice("已自动生成 " + (d.casesData?.totalCases ?? 0) + " 条白盒接口用例（已自动跳过破坏性写删接口防误删）。");
        } catch (err) {
          setError(err?.message || "生成白盒用例失败。");
        } finally { setBusy(false); setBusyMsg(""); }
      }

      async function handleTestConn() {
        if (!detail?.id) return;
        setBusy(true); setBusyMsg("正在检测接口服务连通性与登录鉴权…"); setError(""); setConnMsg(null);
        try {
          const res = await request({
            action: "testApiWhiteboxConnection",
            id: detail.id,
            baseUrl: baseUrl.trim(),
            loginPath: loginPath.trim(),
            adminUsername: adminUser.trim(),
            adminPassword: adminPass,
            normalUsername: normalUser.trim(),
            normalPassword: normalPass,
          });
          setConnMsg(res);
        } catch (err) {
          setConnMsg({ ok: false, detail: err?.message || "测试连通失败" });
        } finally { setBusy(false); setBusyMsg(""); }
      }

      async function handleDebugSend() {
        if (!detail?.id || !activeEp) return;
        if (activeEp.destructive && !window.confirm("️ 数据安全警告：「" + activeEp.method + " " + activeEp.path + "」属于删除/清空类接口，可能会直接修改或删除数据库真实数据！确认要手动发送吗？")) {
          return;
        }
        let qObj = {};
        let bObj = null;
        try { qObj = dbgQuery.trim() ? JSON.parse(dbgQuery) : {}; } catch { setError("Query 参数必须是合法 JSON 格式。"); return; }
        if (activeEp.hasBody && dbgBody.trim()) {
          try { bObj = JSON.parse(dbgBody); } catch { setError("Body 请求体必须是合法 JSON 格式。"); return; }
        }
        setDbgLoading(true); setError(""); setDbgResult(null);
        try {
          const res = await request({
            action: "debugApiWhiteboxEndpoint",
            id: detail.id,
            baseUrl: baseUrl.trim(),
            loginPath: loginPath.trim(),
            method: activeEp.method,
            path: dbgPath.trim() || activeEp.path,
            query: qObj,
            body: bObj,
            authRole: dbgAuthRole,
          });
          setDbgResult(res);
        } catch (err) {
          setError(err?.message || "单接口调试失败。");
        } finally { setDbgLoading(false); }
      }

      async function handleExecute(opts = {}) {
        if (!detail?.id) return;
        const runAll = Boolean(opts.runAll);
        const endpointId = opts.endpointId || "";
        const explicitIds = Array.isArray(opts.caseIds) ? opts.caseIds : null;
        const ids = runAll ? [] : (explicitIds || [...selectedCaseIds]);
        if (!runAll && !endpointId && !ids.length) {
          setError("请先勾选要执行的接口用例，或直接点「 一键全部测试」。");
          return;
        }
        setBusy(true);
        setBusyMsg(
          runAll
            ? "正在一键执行全部安全接口白盒测试（已自动屏蔽删除类接口）…"
            : endpointId
              ? "正在单独测试当前接口…"
              : ("正在执行 " + ids.length + " 条白盒接口测试…"),
        );
        setError(""); setNotice("");
        try {
          const d = await request({
            action: "executeApiWhitebox",
            id: detail.id,
            baseUrl: baseUrl.trim(),
            loginPath: loginPath.trim(),
            runAll,
            autoGenerate: runAll,
            endpointId: endpointId || undefined,
            caseIds: (!runAll && !endpointId) ? ids : undefined,
            adminUsername: adminUser.trim(),
            adminPassword: adminPass,
            normalUsername: normalUser.trim(),
            normalPassword: normalPass,
          });
          applyDetail(d);
          setRightTab("cases");
          if (d.running) {
            setNotice(" 白盒测试已启动，正在 16 路并发执行（所有删除类接口已自动屏蔽保护）…");
          } else if (d.execStatus?.stage === "failed") {
            setError(d.execStatus.detail || "执行白盒接口测试失败。");
          } else if (d.resultsData?.summary) {
            const s = d.resultsData.summary;
            setNotice("✅ 白盒执行完成：通过 " + s.passed + " / 失败 " + s.failed + " / 跳过 " + s.skipped + "（通过率 " + s.passRate + "%）。");
          }
        } catch (err) {
          setError(err?.message || "执行白盒接口测试失败。");
        } finally { setBusy(false); setBusyMsg(""); }
      }

      async function handleDiagnoseCase(caseId) {
        if (!detail?.id) return;
        setDiagBusyId(caseId); setError("");
        try {
          await request({ action: "diagnoseApiWhiteboxCase", id: detail.id, caseId });
          await loadDetail(detail.id);
        } catch (err) {
          setError("DeepSeek 源码诊断失败：" + (err?.message || "未知错误"));
        } finally { setDiagBusyId(""); }
      }

      async function handleDeleteCurrent() {
        if (!detail?.id || !window.confirm("确认删除当前白盒接口测试任务「" + detail.title + "」？")) return;
        setBusy(true); setError("");
        try {
          const data = await request({ action: "deleteApiWhiteboxRun", id: detail.id });
          const list = data?.runs || [];
          setRuns(list);
          if (list[0]) await loadDetail(list[0].id);
          else { setDetail(null); setActiveId(""); setCreating(true); }
        } catch (err) {
          setError(err?.message || "删除失败。");
        } finally { setBusy(false); }
      }

      const catalog = detail?.catalog;
      const endpoints = catalog?.endpoints || [];
      const modules = catalog?.modules || [];
      const resultsList = detail?.resultsData?.results || [];
      const resultByCaseId = new Map(resultsList.map(r => [r.id, r]));
      const epStatusMap = new Map();
      for (const r of resultsList) {
        const prev = epStatusMap.get(r.endpointId);
        if (r.status === "failed" || !prev) epStatusMap.set(r.endpointId, r.status);
      }

      const qText = epSearch.trim().toLowerCase();
      const epFailedCount = endpoints.filter(ep => epStatusMap.get(ep.id) === "failed").length;
      const epPassedCount = endpoints.filter(ep => epStatusMap.get(ep.id) === "passed").length;
      const visibleEndpoints = endpoints.filter(ep => {
        if (moduleFilter && ep.module !== moduleFilter) return false;
        if (epKindFilter === "failed" && epStatusMap.get(ep.id) !== "failed") return false;
        if (epKindFilter === "passed" && epStatusMap.get(ep.id) !== "passed") return false;
        if (epKindFilter === "destructive" && !ep.destructive) return false;
        if (qText && ![ep.path, ep.name, ep.module, ep.method, ep.file].some(v => String(v || "").toLowerCase().includes(qText))) return false;
        return true;
      });
      const activeEp = endpoints.find(e => e.id === selectedEpId) || visibleEndpoints[0] || null;
      const allCases = detail?.casesData?.cases || [];
      const visibleCases = allCases.filter(c => {
        if (focusEndpointOnly && activeEp && c.endpointId !== activeEp.id) return false;
        if (!focusEndpointOnly && moduleFilter && c.module !== moduleFilter) return false;
        const r = resultByCaseId.get(c.id);
        if (caseFilter === "failed") return r?.status === "failed";
        if (caseFilter === "passed") return r?.status === "passed";
        return true;
      });
      const summary = detail?.resultsData?.summary || null;

      return h("div", { "data-dumate-qaw": true, className: "qa-page qa-case-page" },
        h("style", null, styles),
        // 顶部统一导航栏
        h("header", { className: "qa-topbar", style: embedded ? { padding: "6px 14px", background: "#f8fafc", justifyContent: "flex-end" } : undefined },
          !embedded && h("div", { className: "qa-brand" },
            h("div", { className: "qa-brand-logo", style: { background: "linear-gradient(135deg,#0f766e,#0d9488)" }, "aria-hidden": true }, "API"),
            h("div", { className: "qa-case-title" },
              h("h1", null, "接口测试（白盒）· DUMate"),
              h("p", { className: "qa-muted" },
                detail && !creating
                  ? (detail.sourceTitle + " · 共 " + endpoints.length + " 个后端接口 · 仿 MeterSphere 源码白盒引擎")
                  : "自动扫描后端源码接口 · 单接口调试 + 鉴权/越权/防500白盒测试"))),
          h("div", { className: "qa-topbar-actions" },
            runs.length > 0 && h("select", {
              value: creating ? "" : activeId,
              disabled: busy,
              "aria-label": "切换接口测试任务",
              onChange: e => { if (e.target.value) void loadDetail(e.target.value); },
            },
              h("option", { value: "", disabled: true }, "切换历史接口任务…"),
              runs.map(r => h("option", { key: r.id, value: r.id },
                r.title + " (" + (r.endpointCount || 0) + " 接口" + (r.summary ? (" · " + r.summary.passRate + "%通过") : "") + ")"))),
            detail && !creating && h("button", {
              type: "button", disabled: busy,
              style: { minHeight: "30px", fontSize: "12px", color: "#b91c1c", borderColor: "#fca5a5" },
              onClick: () => void handleDeleteCurrent(),
            }, "🗑️ 删除"),
            h("button", {
              type: "button", className: creating ? undefined : "qa-primary",
              onClick: () => { setCreating(true); setError(""); setNotice(""); },
            }, "+ 新建接口扫描"))),

        // 主画布（严格一屏定高）
        h("section", { className: "qa-stage-canvas" },
          (creating || !detail)
            ? h("div", { className: "qa-wizard-wrap" },
              h("form", { className: "qa-wizard-card", onSubmit: handleCreate },
                h("div", { className: "qa-wizard-head" },
                  h("div", null,
                    h("h2", { style: { fontSize: "16px", margin: 0 } }, " 新建白盒接口测试（自动扫描后端全部接口）"),
                    h("p", { className: "qa-muted", style: { fontSize: "12px", marginTop: "3px" } },
                      "支持 Java Spring Boot / Python Flask & FastAPI / Node Express · 只读扫描不改源码")),
                  detail && h("button", { type: "button", style: { minHeight: "30px", fontSize: "12px" }, onClick: () => setCreating(false) }, "返回当前任务")),
                h("div", { className: "qa-wizard-body" },
                  h("div", { className: "qa-wizard-grid" },
                    h("section", { className: "qa-wizard-box" },
                      h("strong", { style: { fontSize: "13px" } }, "1. 选择被测项目源码目录"),
                      wbData?.workspaces?.length > 0 && h("select", {
                        value: newSourcePath,
                        style: { minHeight: "34px", fontSize: "12.5px" },
                        onChange: e => {
                          setNewSourcePath(e.target.value);
                          const ws = wbData.workspaces.find(w => w.path === e.target.value);
                          if (ws) setNewSourceTitle(ws.name || ws.title || "");
                        },
                      }, wbData.workspaces.map(w => h("option", { key: w.id, value: w.path }, (w.name || w.title) + " · " + w.path))),
                      h("div", { className: "qa-row" },
                        h("input", {
                          type: "text", value: newSourcePath, required: true,
                          placeholder: "本地项目根目录绝对路径（如 D:\\projects\\my-web-app）",
                          style: { flex: 1, minHeight: "32px", fontSize: "12.5px" },
                          onChange: e => setNewSourcePath(e.target.value),
                        }),
                        h("button", {
                          type: "button", style: { minHeight: "32px", fontSize: "12px" },
                          onClick: async () => { const p = await pickDirectory(); if (p) setNewSourcePath(p); },
                        }, "浏览…")),
                      h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                        "接口服务地址（Base URL，后端或前端代理端口均可）",
                        h("input", {
                          type: "url", value: newBaseUrl,
                          placeholder: "例如：http://127.0.0.1:8080 或 http://127.0.0.1:5175",
                          style: { minHeight: "32px", fontSize: "12.5px" },
                          onChange: e => setNewBaseUrl(e.target.value),
                        }))),
                    h("section", { className: "qa-wizard-box" },
                      h("strong", { style: { fontSize: "13px" } }, "2. 测试登录账号（选填，用于自动带 Token 与测越权）"),
                      h("div", { className: "qa-row", style: { gap: "6px" } },
                        h("input", { type: "text", value: newAdminUser, placeholder: "管理员账号（如 admin）", style: { flex: 1, minHeight: "32px", fontSize: "12.5px" }, onChange: e => setNewAdminUser(e.target.value) }),
                        h("input", { type: "password", value: newAdminPass, placeholder: "管理员密码", style: { flex: 1, minHeight: "32px", fontSize: "12.5px" }, onChange: e => setNewAdminPass(e.target.value) })),
                      h("div", { className: "qa-row", style: { gap: "6px" } },
                        h("input", { type: "text", value: newNormalUser, placeholder: "普通用户账号（选填，测越权用）", style: { flex: 1, minHeight: "32px", fontSize: "12.5px" }, onChange: e => setNewNormalUser(e.target.value) }),
                        h("input", { type: "password", value: newNormalPass, placeholder: "普通用户密码", style: { flex: 1, minHeight: "32px", fontSize: "12.5px" }, onChange: e => setNewNormalPass(e.target.value) })),
                      h("p", { className: "qa-muted", style: { fontSize: "11.5px", margin: 0 } },
                        " 账号仅保存在本地加密目录，绝不写入报告；不填也可直接扫描全部接口并测公开/未登录拦截。"))),
                  error && h(ErrorMessage, null, error)),
                h("div", { className: "qa-compose-footer" },
                  h("span", { className: "qa-muted", style: { fontSize: "12px" } }, busyMsg || " 秒级静态扫描全部后端 Controller / Route"),
                  h("button", { type: "submit", className: "qa-primary", disabled: busy || !newSourcePath.trim() },
                    busy ? "正在扫描接口…" : " 开始扫描全部后端接口 →"),
                  h("span", { "aria-hidden": true }))))

            // 主工作台：极简融合顶栏（控制 + 4步流水线 + 进度条合二为一）+ 零截断左右分栏
            : h("div", { className: "qa-stage-pane", style: { gap: "10px" } },
              (() => {
                const es = detail.execStatus || {};
                const isRunning = Boolean(detail.running);
                const stage = isRunning ? (es.stage || "executing") : (summary ? "complete" : (es.stage === "failed" ? "failed" : "scanned"));
                const total = isRunning ? (es.total || allCases.length || 1) : (summary?.total ?? allCases.length);
                const completed = isRunning ? (es.completed || 0) : (summary ? summary.total : 0);
                const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 1000) / 10) : 0;
                const livePassed = isRunning ? (es.passed || 0) : (summary?.passed ?? 0);
                const liveFailed = isRunning ? (es.failed || 0) : (summary?.failed ?? 0);
                const liveSkipped = isRunning ? (es.skipped || 0) : (summary?.skipped ?? 0);
                const liveRate = (livePassed + liveFailed) > 0 ? Math.round((livePassed / (livePassed + liveFailed)) * 1000) / 10 : (summary?.passRate ?? 0);
                const authOk = Boolean(detail.resultsData?.authSummary?.admin?.includes("成功"));
                const s1 = endpoints.length > 0 ? "done" : "active";
                const s2 = (stage === "connecting" || stage === "authenticating") ? "active"
                  : (stage === "executing" || stage === "complete") ? (authOk || !adminUser ? "done" : "warn")
                    : stage === "failed" ? "failed" : "pending";
                const s3 = stage === "executing" ? "active" : stage === "complete" ? "done" : "pending";
                const s4 = stage === "complete" ? "done" : "pending";
                const pillStyle = st => ({
                  display: "inline-flex", alignItems: "center", gap: "4px",
                  padding: "3px 9px", borderRadius: "999px", fontSize: "11.5px", fontWeight: 650, whiteSpace: "nowrap",
                  background: st === "done" ? "#ecfdf5" : st === "active" ? "#eff6ff" : st === "warn" ? "#fffbeb" : st === "failed" ? "#fef2f2" : "#f1f5f9",
                  color: st === "done" ? "#047857" : st === "active" ? "#1d4ed8" : st === "warn" ? "#b45309" : st === "failed" ? "#b91c1c" : "#64748b",
                  border: "1px solid " + (st === "done" ? "#a7f3d0" : st === "active" ? "#93c5fd" : st === "warn" ? "#fde68a" : st === "failed" ? "#fecaca" : "#e2e8f0"),
                });
                return h("div", {
                  style: {
                    flex: "none", padding: "10px 14px", borderRadius: "12px",
                    background: "#ffffff", border: "1px solid #dbe4f0",
                    display: "grid", gap: "8px", boxShadow: "0 1px 3px rgba(15,23,42,.04)",
                  },
                },
                  // Row 1: 服务地址 + 账号 + 一键全部测试 + 导出
                  h("div", { className: "qa-row", style: { justifyContent: "space-between", gap: "8px", flexWrap: "wrap" } },
                    h("div", { className: "qa-row", style: { gap: "6px", flexWrap: "wrap", flex: 1, minWidth: 0 } },
                      h("span", { style: { fontSize: "12px", fontWeight: 700, color: "#0f766e", whiteSpace: "nowrap" } }, "🌐 服务"),
                      h("input", {
                        type: "url", value: baseUrl, disabled: busy || isRunning,
                        placeholder: "http://127.0.0.1:8080",
                        style: { minHeight: "32px", width: "220px", fontSize: "12.5px", borderRadius: "8px" },
                        onChange: e => setBaseUrl(e.target.value),
                      }),
                      h("button", { type: "button", disabled: busy || isRunning, style: { minHeight: "32px", fontSize: "12px", borderRadius: "8px" }, onClick: () => setShowAuthBar(v => !v) },
                        showAuthBar ? "收起账号 ▴" : (" " + (adminUser || "配置账号") + " ▾")),
                      h("button", { type: "button", disabled: busy || isRunning, style: { minHeight: "32px", fontSize: "12px", borderRadius: "8px" }, onClick: () => void handleTestConn() }, "🔌 测连通"),
                      connMsg && h("span", {
                        style: { fontSize: "12px", fontWeight: 650, color: connMsg.ok ? "#15803d" : "#b91c1c" },
                      }, (connMsg.ok ? "✓ " : "✕ ") + (connMsg.detail || "") + (connMsg.adminAuth ? (" · " + connMsg.adminAuth.detail) : ""))),
                    h("div", { className: "qa-row", style: { gap: "8px", flex: "none" } },
                      h("button", {
                        type: "button", className: "qa-primary",
                        disabled: busy || isRunning || !endpoints.length,
                        title: "一键自动扫描 + 屏蔽删除类危险操作 + 自动登录 + 16路并发全测",
                        style: { minHeight: "34px", padding: "0 16px", fontSize: "13px", fontWeight: 700, borderRadius: "8px", background: "linear-gradient(135deg,#0f766e,#0d9488)", borderColor: "#0f766e" },
                        onClick: () => void handleExecute({ runAll: true }),
                      }, isRunning ? " 正在并发测试…" : " 一键全部测试（已屏蔽删除）"),
                      summary && !isRunning && h("a", {
                        href: ROUTE + "?apiWhiteboxReport=" + encodeURIComponent(detail.id),
                        target: "_blank", rel: "noreferrer",
                        style: { display: "inline-flex", alignItems: "center", minHeight: "34px", padding: "0 12px", borderRadius: "8px", border: "1px solid #CBD5E1", background: "#f8fafc", fontSize: "12px", fontWeight: 650, color: "#0f172a", textDecoration: "none" },
                      }, " 导出报告"))),
                  // Row 2: 极简 4 步流程胶囊 + 实时进度条 + 核心 4 指标
                  h("div", { className: "qa-row", style: { justifyContent: "space-between", gap: "10px", flexWrap: "wrap", alignItems: "center" } },
                    h("div", { className: "qa-row", style: { gap: "5px", flexWrap: "wrap" } },
                      h("span", { style: pillStyle(s1) }, "1. 扫描 " + endpoints.length + " 接口"),
                      h("span", { style: { color: "#94a3b8", fontSize: "11px" } }, "→"),
                      h("span", { style: pillStyle(s2), title: detail.resultsData?.authSummary?.admin || "" },
                        "2. " + (s2 === "warn" ? "登录需检查" : "连通与登录")),
                      h("span", { style: { color: "#94a3b8", fontSize: "11px" } }, "→"),
                      h("span", { style: pillStyle(s3) }, "3. 并发测试 (" + completed + "/" + total + ")"),
                      h("span", { style: { color: "#94a3b8", fontSize: "11px" } }, "→"),
                      h("span", { style: pillStyle(s4) }, "4. 通过率 " + liveRate + "%")),
                    h("div", { className: "qa-row", style: { gap: "10px", fontSize: "12px", fontVariantNumeric: "tabular-nums" } },
                      h("span", { style: { color: "#15803d", fontWeight: 700 } }, "✓ 通过 " + livePassed),
                      h("span", { style: { color: liveFailed > 0 ? "#dc2626" : "#64748b", fontWeight: 700 } }, "✕ 失败 " + liveFailed),
                      h("span", { style: { color: "#64748b" } }, "⏭ 跳过 " + liveSkipped),
                      h("span", { style: { color: "#64748b", fontSize: "11.5px" } }, "️ 屏蔽删除 " + (catalog?.destructiveCount ?? 0) + " 个"))),
                  // Slim live progress bar
                  h("div", { style: { height: "6px", borderRadius: "999px", background: "#e2e8f0", overflow: "hidden" } },
                    h("div", {
                      style: {
                        width: (isRunning ? Math.max(5, pct) : (summary ? 100 : 0)) + "%",
                        height: "100%", borderRadius: "999px", transition: "width .25s ease",
                        background: stage === "failed" ? "#dc2626"
                          : (summary && !isRunning && liveFailed === 0) ? "linear-gradient(90deg,#16a34a,#22c55e)"
                            : "linear-gradient(90deg,#0f766e,#14b8a6,#2563eb)",
                      },
                    })));
              })(),

              // 折叠账号与登录接口配置条
              showAuthBar && h("div", {
                style: { display: "flex", flexWrap: "wrap", gap: "8px", padding: "8px 14px", background: "#f8fafc", border: "1px solid #CBD5E1", borderRadius: "10px", alignItems: "center", flex: "none" },
              },
                h("label", { style: { fontSize: "12px", fontWeight: 600 } }, "登录接口:"),
                h("input", { type: "text", value: loginPath, style: { width: "150px", minHeight: "28px", fontSize: "12px" }, onChange: e => setLoginPath(e.target.value) }),
                h("input", { type: "text", value: adminUser, placeholder: "管理员账号", style: { width: "120px", minHeight: "28px", fontSize: "12px" }, onChange: e => setAdminUser(e.target.value) }),
                h("input", { type: "password", value: adminPass, autoComplete: "new-password", placeholder: detail.hasAdminPassword ? "已存密码(留空不变)" : "管理员密码", style: { width: "130px", minHeight: "28px", fontSize: "12px" }, onChange: e => setAdminPass(e.target.value) }),
                h("input", { type: "text", value: normalUser, placeholder: "普通账号(测越权)", style: { width: "125px", minHeight: "28px", fontSize: "12px" }, onChange: e => setNormalUser(e.target.value) }),
                h("input", { type: "password", value: normalPass, autoComplete: "new-password", placeholder: detail.hasNormalPassword ? "已存密码(留空不变)" : "普通密码", style: { width: "130px", minHeight: "28px", fontSize: "12px" }, onChange: e => setNormalPass(e.target.value) }),
                h("button", { type: "button", className: "qa-primary", style: { minHeight: "28px", fontSize: "12px" }, onClick: () => void handleTestConn() }, " 保存并验证登录")),

              notice && h("div", { style: { padding: "6px 12px", borderRadius: "8px", background: "#f0fdf4", border: "1px solid #86efac", color: "#15803d", fontSize: "12.5px", fontWeight: 600, flex: "none" } }, "✓ " + notice),
              error && h("div", { style: { flex: "none" } }, h(ErrorMessage, null, error)),

              // 核心零截断分栏：自适应左侧精简接口状态列 + 宽敞右侧详细结果区
              h("div", {
                className: "qa-split-board",
                style: { gridTemplateColumns: "clamp(250px, 28%, 310px) minmax(0, 1fr)", gap: "12px" },
              },
                // 左栏：精简清晰的接口与状态列表（border-box 严格贴合、零裁切零重叠）
                h("aside", {
                  className: "qa-board-left",
                  style: { width: "100%", boxSizing: "border-box", minWidth: 0, overflow: "hidden", padding: "10px", gap: "8px" },
                  "aria-label": "后端接口状态列表",
                },
                  h("input", {
                    type: "search", value: epSearch, placeholder: " 搜索接口路径或名称…",
                    style: { minHeight: "30px", fontSize: "12px", width: "100%", boxSizing: "border-box", flex: "none" },
                    onChange: e => setEpSearch(e.target.value),
                  }),
                  h("div", { style: { display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: "4px", flex: "none" } },
                    [["all", "全部 " + endpoints.length],
                     ["failed", "失败 " + epFailedCount],
                     ["passed", "通过 " + epPassedCount],
                     ["destructive", "屏蔽 " + (catalog?.destructiveCount ?? 0)]].map(([k, lbl]) =>
                      h("button", {
                        key: k, type: "button",
                        "aria-pressed": epKindFilter === k,
                        style: {
                          minHeight: "26px", padding: "2px 4px", fontSize: "11px", borderRadius: "6px",
                          whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
                          background: epKindFilter === k ? "#0f766e" : "#f8fafc",
                          color: epKindFilter === k ? "#fff" : "#475569",
                          border: "1px solid " + (epKindFilter === k ? "#0f766e" : "#e2e8f0"),
                          fontWeight: epKindFilter === k ? 700 : 500,
                        },
                        onClick: () => setEpKindFilter(k),
                      }, lbl))),
                  modules.length > 0 && h("select", {
                    value: moduleFilter,
                    style: { minHeight: "28px", fontSize: "12px", width: "100%", boxSizing: "border-box", flex: "none" },
                    onChange: e => { setModuleFilter(e.target.value); setFocusEndpointOnly(false); },
                  },
                    h("option", { value: "" }, " 全部模块 (" + modules.length + ")"),
                    modules.map(m => h("option", { key: m.name, value: m.name }, m.name + " (" + m.count + ")"))),
                  // 接口列表（零横向溢出）
                  h("ul", { className: "qa-board-left-scroll", style: { listStyle: "none", margin: 0, padding: "0 2px 0 0", display: "grid", gap: "6px", alignContent: "start", overflowX: "hidden" } },
                    visibleEndpoints.map(ep => {
                      const active = activeEp?.id === ep.id;
                      const epSt = epStatusMap.get(ep.id);
                      const statusTag = ep.destructive
                        ? { text: "️ 屏蔽", bg: "#f1f5f9", fg: "#64748b" }
                        : epSt === "passed"
                          ? { text: "✓ 通过", bg: "#dcfce7", fg: "#15803d" }
                          : epSt === "failed"
                            ? { text: "✕ 失败", bg: "#fee2e2", fg: "#b91c1c" }
                            : null;
                      return h("li", { key: ep.id, style: { minWidth: 0 } },
                        h("button", {
                          type: "button",
                          "aria-pressed": active,
                          style: {
                            width: "100%", boxSizing: "border-box", textAlign: "left",
                            padding: "8px 10px", borderRadius: "9px", display: "grid", gap: "4px",
                            background: active ? "#f0fdfa" : "#ffffff",
                            border: "1px solid " + (active ? "#0d9488" : "#e2e8f0"),
                            boxShadow: active ? "0 0 0 2px rgba(13,148,136,.12)" : "none",
                            cursor: "pointer",
                          },
                          onClick: () => { pickEndpoint(ep); setFocusEndpointOnly(true); },
                        },
                          h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", minWidth: 0 } },
                            h("div", { style: { display: "flex", alignItems: "center", gap: "6px", minWidth: 0, flex: 1 } },
                              h(MethodBadge, { method: ep.method }),
                              h("code", {
                                title: ep.path,
                                style: { fontSize: "11.5px", fontWeight: 700, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 },
                              }, ep.path)),
                            statusTag && h("span", {
                              style: {
                                fontSize: "10.5px", fontWeight: 700, padding: "1px 6px", borderRadius: "999px",
                                background: statusTag.bg, color: statusTag.fg, flex: "none", whiteSpace: "nowrap",
                              },
                            }, statusTag.text)),
                          h("div", {
                            title: ep.name,
                            style: { fontSize: "11.5px", color: "#64748b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
                          }, ep.name)));
                    }))),

                // 右栏：清爽宽敞的详细结果与单接口调试区
                h("section", { className: "qa-board-right", style: { minWidth: 0, padding: "12px 16px", gap: "10px" } },
                  h("div", { className: "qa-row", style: { justifyContent: "space-between", paddingBottom: "8px", borderBottom: "1px solid #e2e8f0", flex: "none", gap: "8px", flexWrap: "wrap" } },
                    h("div", { className: "qa-row", style: { gap: "8px", alignItems: "center" } },
                      h("div", { className: "qa-subtabs", role: "tablist" },
                        h("button", { type: "button", "aria-pressed": rightTab === "cases", onClick: () => setRightTab("cases") },
                          " 详细测试结果 (" + visibleCases.length + ")"),
                        h("button", { type: "button", "aria-pressed": rightTab === "debug", onClick: () => setRightTab("debug") }, " 单接口在线调试")),
                      focusEndpointOnly && activeEp && h("button", {
                        type: "button",
                        style: { minHeight: "28px", fontSize: "11.5px", padding: "2px 10px", borderRadius: "999px", background: "#f0fdfa", color: "#0f766e", border: "1px solid #99f6e4", fontWeight: 650 },
                        onClick: () => setFocusEndpointOnly(false),
                      }, "当前接口：" + activeEp.path + "✕ 查看全部")),
                    rightTab === "cases" && allCases.length > 0 && h("div", { className: "qa-row", style: { gap: "6px" } },
                      [["all", "全部"], ["failed", "仅失败"], ["passed", "已通过"]].map(([k, lbl]) =>
                        h("button", {
                          key: k, type: "button",
                          style: {
                            minHeight: "26px", padding: "2px 9px", fontSize: "11.5px", borderRadius: "6px",
                            background: caseFilter === k ? "#eff6ff" : "#fff",
                            color: caseFilter === k ? "#1d4ed8" : "#475569",
                            border: "1px solid " + (caseFilter === k ? "#93c5fd" : "#e2e8f0"),
                            fontWeight: caseFilter === k ? 700 : 500,
                          },
                          onClick: () => setCaseFilter(k),
                        }, lbl)))),

                  // Tab 1: 接口定义与单接口调试（仿 MeterSphere / Postman）
                  rightTab === "debug" && h("div", { className: "qa-board-scroll", style: { display: "grid", gap: "12px", alignContent: "start" } },
                    !activeEp
                      ? h("p", { className: "qa-muted" }, "请从左侧选择一个后端接口查看源码定义与在线调试。")
                      : h(Fragment, null,
                        h("div", { style: { padding: "12px 14px", borderRadius: "10px", background: "#f8fafc", border: "1px solid #e2e8f0", display: "grid", gap: "6px" } },
                          h("div", { className: "qa-row", style: { gap: "8px", flexWrap: "wrap" } },
                            h(MethodBadge, { method: activeEp.method }),
                            h("strong", { style: { fontSize: "15px" } }, activeEp.name),
                            h("span", { className: "qa-status-badge", "data-state": "queued" }, activeEp.framework),
                            activeEp.usedByFrontend && h("span", { className: "qa-status-badge", "data-state": "complete" }, "🔗 前端已调用"),
                            activeEp.authRequired && h("span", { className: "qa-status-badge", "data-state": "running" }, activeEp.adminOnly ? "️ 管理员接口" : " 需登录"),
                            activeEp.destructive && h("span", { className: "qa-status-badge", "data-state": "failed" }, "️ 禁止自动删（保护原有数据）")),
                          h("div", { className: "qa-muted", style: { fontSize: "12px", fontFamily: "ui-monospace,Consolas,monospace" } },
                            "源码定位：" + activeEp.file + ":" + activeEp.line + " · 处理器：" + activeEp.module + "." + activeEp.handler)),

                        activeEp.destructive && h("div", {
                          style: { padding: "8px 12px", borderRadius: "8px", background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", fontSize: "12.5px", fontWeight: 600 },
                        }, "️ 数据安全保护：该接口为删除/清空类写删接口，已从「一键全部测试」与自动用例生成中永久排除，绝不会误删原有数据。"),

                        // 请求调试条
                        h("div", { className: "qa-row", style: { gap: "8px" } },
                          h(MethodBadge, { method: activeEp.method }),
                          h("input", {
                            type: "text", value: dbgPath,
                            style: { flex: 1, minHeight: "34px", fontFamily: "ui-monospace,Consolas,monospace", fontSize: "12.5px" },
                            onChange: e => setDbgPath(e.target.value),
                          }),
                          h("select", {
                            value: dbgAuthRole,
                            style: { minHeight: "34px", fontSize: "12px" },
                            onChange: e => setDbgAuthRole(e.target.value),
                          },
                            h("option", { value: "admin" }, " 管理员身份"),
                            h("option", { value: "normal" }, " 普通用户身份"),
                            h("option", { value: "none" }, "🚫 不带登录态")),
                          !activeEp.destructive && h("button", {
                            type: "button", disabled: busy,
                            title: "单独执行该接口的全部白盒用例（正常 + 未登录拦截 + 越权 + 防500）",
                            style: { minHeight: "34px", padding: "0 12px", fontSize: "12px", fontWeight: 650, color: "#0f766e", borderColor: "#99f6e4", background: "#f0fdfa" },
                            onClick: () => void handleExecute({ endpointId: activeEp.id }),
                          }, "▶ 单测此接口"),
                          h("button", {
                            type: "button", className: "qa-primary", disabled: dbgLoading,
                            style: { minHeight: "34px", padding: "0 16px", background: "#0f766e", borderColor: "#0f766e" },
                            onClick: () => void handleDebugSend(),
                          }, dbgLoading ? "发送中…" : " 发送调试")),

                        // Query & Body 编辑器
                        h("div", { style: { display: "grid", gridTemplateColumns: activeEp.hasBody ? "1fr 1fr" : "1fr", gap: "10px" } },
                          h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                            "Query 参数 (JSON)",
                            h("textarea", {
                              rows: 4, value: dbgQuery,
                              style: { fontFamily: "ui-monospace,Consolas,monospace", fontSize: "12px", padding: "8px", borderRadius: "8px", border: "1px solid #CBD5E1" },
                              onChange: e => setDbgQuery(e.target.value),
                            })),
                          activeEp.hasBody && h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                            "Request Body (JSON)",
                            h("textarea", {
                              rows: 4, value: dbgBody,
                              style: { fontFamily: "ui-monospace,Consolas,monospace", fontSize: "12px", padding: "8px", borderRadius: "8px", border: "1px solid #CBD5E1" },
                              onChange: e => setDbgBody(e.target.value),
                            }))),

                        // 响应报文面板
                        dbgResult && h("div", { style: { padding: "12px", borderRadius: "10px", border: "1px solid #CBD5E1", background: "#0f172a", color: "#e2e8f0", display: "grid", gap: "8px" } },
                          h("div", { className: "qa-row", style: { justifyContent: "space-between", fontSize: "12px" } },
                            h("div", { className: "qa-row", style: { gap: "8px" } },
                              h("strong", { style: { color: dbgResult.status >= 200 && dbgResult.status < 300 ? "#4ade80" : "#f87171" } },
                                "HTTP " + dbgResult.status),
                              h("span", null, dbgResult.latencyMs + " ms"),
                              dbgResult.authNote && h("span", { style: { color: "#94a3b8" } }, dbgResult.authNote)),
                            dbgResult.error && h("span", { style: { color: "#fca5a5" } }, dbgResult.error)),
                          h("pre", { style: { margin: 0, maxHeight: "260px", overflow: "auto", fontSize: "12px", whiteSpace: "pre-wrap", wordBreak: "break-word" } },
                            typeof dbgResult.responseBody === "object" && dbgResult.responseBody !== null
                              ? JSON.stringify(dbgResult.responseBody, null, 2)
                              : (dbgResult.responseText || "(空响应)"))))),

                  // Tab 2: 白盒用例与执行报告
                  rightTab === "cases" && h("div", { className: "qa-board-scroll", style: { display: "grid", gap: "10px", alignContent: "start" } },
                    !allCases.length
                      ? h("div", { style: { padding: "24px", textAlign: "center", borderRadius: "10px", border: "1px dashed #CBD5E1" } },
                        h("p", { className: "qa-muted" }, "尚未生成白盒接口用例。"),
                        h("button", { type: "button", className: "qa-primary", disabled: busy, onClick: () => void handleGenerateCases(false) },
                          " 立即生成全项目白盒用例（正常 + 未登录拦截 + 越权 + 防500）"))
                      : h(Fragment, null,
                        h("div", { className: "qa-row", style: { justifyContent: "space-between", gap: "8px", flexWrap: "wrap", padding: "2px 0" } },
                          h("label", { className: "qa-row", style: { gap: "6px", fontSize: "12px", fontWeight: 650, cursor: "pointer", color: "#334155" } },
                            h("input", {
                              type: "checkbox",
                              checked: visibleCases.length > 0 && visibleCases.every(c => selectedCaseIds.has(c.id)),
                              onChange: e => {
                                if (e.target.checked) {
                                  setSelectedCaseIds(new Set(visibleCases.filter(c => !c.destructive).map(c => c.id)));
                                } else {
                                  setSelectedCaseIds(new Set());
                                }
                              },
                            }),
                            "全选当前列表 (" + visibleCases.length + " 条)"),
                          selectedCaseIds.size > 0 && h("button", {
                            type: "button", disabled: busy || detail.running,
                            style: { minHeight: "26px", fontSize: "11.5px", padding: "2px 10px", borderRadius: "6px", background: "#f0fdfa", color: "#0f766e", border: "1px solid #99f6e4", fontWeight: 650 },
                            onClick: () => void handleExecute({ runAll: false }),
                          }, "▶ 仅执行已勾选 (" + selectedCaseIds.size + ")")),

                        visibleCases.map(c => {
                          const checked = selectedCaseIds.has(c.id);
                          const r = resultByCaseId.get(c.id);
                          const diag = detail?.diagnostics?.[c.id];
                          const isDiagBusy = diagBusyId === c.id;
                          return h("div", {
                            key: c.id,
                            className: "qa-compact-row",
                            "data-checked": checked ? "true" : "false",
                            style: { padding: "10px 12px", display: "grid", gap: "6px" },
                          },
                            h("div", { className: "qa-row", style: { justifyContent: "space-between", gap: "8px" } },
                              h("label", { className: "qa-row", style: { gap: "7px", cursor: "pointer", minWidth: 0, flex: 1 } },
                                h("input", {
                                  type: "checkbox", checked,
                                  onChange: () => setSelectedCaseIds(prev => {
                                    const next = new Set(prev);
                                    if (next.has(c.id)) next.delete(c.id); else next.add(c.id);
                                    return next;
                                  }),
                                }),
                                h("strong", { style: { fontSize: "12px", color: "#475569", flex: "none" } }, c.id),
                                h(MethodBadge, { method: c.method }),
                                h("span", { style: { fontWeight: 650, fontSize: "13px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, c.title)),
                              h("div", { className: "qa-row", style: { gap: "6px", flex: "none" } },
                                h("button", {
                                  type: "button", disabled: busy,
                                  title: "单独执行这一条白盒接口用例",
                                  style: { minHeight: "24px", fontSize: "11px", padding: "1px 8px" },
                                  onClick: () => void handleExecute({ caseIds: [c.id] }),
                                }, "▶ 单测"),
                                r && h("span", { className: "qa-status-badge", "data-state": r.status === "passed" ? "complete" : r.status === "failed" ? "failed" : "queued" },
                                  r.status === "passed" ? ("✓ HTTP " + r.httpStatus + " · " + r.latencyMs + "ms")
                                    : r.status === "skipped" ? "已跳过"
                                      : ("✕ HTTP " + r.httpStatus + " · " + r.latencyMs + "ms")),
                                r?.status === "failed" && h("button", {
                                  type: "button", disabled: Boolean(diagBusyId),
                                  style: { minHeight: "26px", fontSize: "11.5px", padding: "2px 9px", background: "#f3e8ff", color: "#1D4ED8", borderColor: "#c4b5fd", fontWeight: 700 },
                                  onClick: () => void handleDiagnoseCase(c.id),
                                }, isDiagBusy ? " 诊断中…" : " DeepSeek 查后端源码"))),
                            r && h("div", { style: { paddingLeft: "24px", fontSize: "12px", display: "grid", gap: "4px" } },
                              (r.checks || []).map((ck, i) => h("div", {
                                key: i, style: { color: ck.passed ? "#15803d" : "#b91c1c" },
                              }, (ck.passed ? "✓ " : "✕ ") + ck.name + "：" + ck.detail)),
                              r.responseText && h("details", null,
                                h("summary", { style: { cursor: "pointer", color: "#475569" } }, "查看响应报文 (" + c.sourceFile + ":" + c.sourceLine + ")"),
                                h("pre", { style: { margin: "4px 0 0", padding: "8px", borderRadius: "6px", background: "#0f172a", color: "#e2e8f0", fontSize: "11.5px", overflow: "auto", maxHeight: "160px", whiteSpace: "pre-wrap" } }, r.responseText))),
                            diag && h("div", {
                              style: { marginLeft: "24px", padding: "10px 12px", borderRadius: "8px", background: "#faf5ff", border: "1px solid #d8b4fe", fontSize: "12.5px", whiteSpace: "pre-wrap", color: "#3b0764" },
                            },
                              h("strong", { style: { display: "block", marginBottom: "4px", color: "#1D4ED8" } }, " DeepSeek Harness 后端源码诊断报告（检索源码 " + (diag.toolCallCount ?? 0) + " 次）"),
                              diag.analysis));
                        }))))))));
    }

    const tcStyles = `
[data-dumate-tc]{
  --bg:#f5f6f8;--panel:#fff;--sub:#fafbfc;--line:#E5E7EB;--line2:#EEF2F7;
  --tx:#0f172a;--tx2:#4B5563;--tx3:#9CA3AF;
  --pri:#2563EB;--pri2:#1D4ED8;--pri-50:#EFF6FF;--pri-100:#DBEAFE;
  --ok:#16A34A;--ok-50:#ecfdf3;--ok-100:#d1fadf;
  --bad:#DC2626;--bad-50:#fef3f2;--bad-100:#fee4e2;
  --warn:#d97706;--warn-50:#fffaeb;--warn-100:#fef0c7;
  --deep:#2563EB;--deep-50:#EFF6FF;--deep-100:#DBEAFE;
  --gray-50:#f2f4f7;--gray-100:#eaecf0;
  --mono:"JetBrains Mono","Cascadia Code",Consolas,"SF Mono",Menlo,monospace;
  --r:10px;--sh:0 1px 2px rgba(16,24,40,.05);
  display:flex;flex-direction:column;height:100%;width:100%;min-width:0;
  font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
  color:var(--tx);background:var(--bg);overflow:hidden;position:relative;
}
[data-dumate-tc] *{box-sizing:border-box}
[data-dumate-tc] .tc-mono{font-family:var(--mono)}
[data-dumate-tc] .tc-top{height:52px;flex:none;background:var(--panel);border-bottom:1px solid var(--line);display:flex;align-items:center;padding:0 14px 0 16px;gap:10px;min-width:0}
[data-dumate-tc] .tc-brand{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px;white-space:nowrap}
[data-dumate-tc] .tc-brand .tag{font-size:11px;font-weight:600;color:var(--pri);background:var(--pri-50);padding:1px 8px;border-radius:20px}
[data-dumate-tc] .tc-vsep{width:1px;height:22px;background:var(--line);flex:none}
[data-dumate-tc] .tc-pswitch{display:flex;align-items:center;gap:8px;padding:4px 9px 4px 6px;border-radius:9px;border:1px solid transparent;max-width:270px;min-width:0;background:transparent;cursor:pointer}
[data-dumate-tc] .tc-pswitch:hover,[data-dumate-tc] .tc-pswitch.open{background:var(--gray-50);border-color:var(--line)}
[data-dumate-tc] .tc-pav{width:28px;height:28px;border-radius:8px;color:#fff;font-weight:700;display:grid;place-items:center;font-size:13px;flex:none}
[data-dumate-tc] .tc-pmeta{min-width:0;text-align:left}
[data-dumate-tc] .tc-pname{font-weight:650;font-size:13px;line-height:17px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-dumate-tc] .tc-psub{font-size:11px;color:var(--tx3);line-height:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-dumate-tc] .tc-grow{flex:1;min-width:0;display:flex;justify-content:center}
[data-dumate-tc] .tc-runpill{display:flex;align-items:center;gap:8px;height:32px;padding:0 8px 0 12px;border-radius:30px;border:1px solid var(--line);background:var(--sub);max-width:460px;min-width:0;font-size:12px}
[data-dumate-tc] .tc-runpill.run{border-color:var(--pri-100);background:var(--pri-50);color:var(--pri)}
[data-dumate-tc] .tc-runpill.gate{border-color:var(--warn-100);background:var(--warn-50);color:#b54708}
[data-dumate-tc] .tc-mini{width:84px;height:5px;border-radius:5px;background:#fff;overflow:hidden;flex:none}
[data-dumate-tc] .tc-mini i{display:block;height:100%;background:var(--pri);border-radius:5px;transition:width .3s}
[data-dumate-tc] .tc-tbtn{height:32px;padding:0 10px;border-radius:8px;display:inline-flex;align-items:center;gap:5px;color:var(--tx2);font-size:12.5px;white-space:nowrap;background:transparent;border:1px solid transparent;cursor:pointer}
[data-dumate-tc] .tc-tbtn:hover{background:var(--gray-50);color:var(--tx);border-color:var(--line)}
[data-dumate-tc] .tc-rail{height:64px;flex:none;background:var(--panel);border-bottom:1px solid var(--line);display:flex;align-items:center;padding:0 14px 0 16px;gap:10px;min-width:0}
[data-dumate-tc] .tc-stages{flex:1;min-width:0;display:flex;align-items:center}
[data-dumate-tc] .tc-stg{flex:1;min-width:0;display:flex;align-items:center;gap:9px;padding:7px 9px;border-radius:10px;text-align:left;border:1px solid transparent;background:transparent;cursor:pointer}
[data-dumate-tc] .tc-stg:hover{background:var(--sub)}
[data-dumate-tc] .tc-stg.on{background:var(--pri-50);border-color:var(--pri-100)}
[data-dumate-tc] .tc-stg .num{width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:12px;flex:none;border:2px solid var(--line);color:var(--tx3);background:#fff}
[data-dumate-tc] .tc-stg.s-done .num{background:var(--ok);border-color:var(--ok);color:#fff}
[data-dumate-tc] .tc-stg.s-wait .num{background:var(--warn-50);border-color:var(--warn);color:var(--warn)}
[data-dumate-tc] .tc-stg.s-run .num{border-color:var(--pri);color:var(--pri);background:#fff}
[data-dumate-tc] .tc-stg.s-blocked .num{background:var(--bad);border-color:var(--bad);color:#fff}
[data-dumate-tc] .tc-stg.s-locked .num{background:var(--gray-50);border-color:var(--line);color:var(--tx3)}
[data-dumate-tc] .tc-stg.s-warn .num{background:var(--warn);border-color:var(--warn);color:#fff}
[data-dumate-tc] .tc-stg .sn{font-weight:650;font-size:12.5px;line-height:16px;white-space:nowrap}
[data-dumate-tc] .tc-stg .sm{font-size:11px;color:var(--tx3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:14px}
[data-dumate-tc] .tc-stg.s-blocked .sm{color:var(--bad)}
[data-dumate-tc] .tc-stg.s-wait .sm{color:var(--warn)}
[data-dumate-tc] .tc-conn{width:16px;flex:none;height:2px;background:var(--line);border-radius:2px}
[data-dumate-tc] .tc-conn.ok{background:var(--ok)}
[data-dumate-tc] .tc-conn.bad{background:repeating-linear-gradient(90deg,var(--bad) 0 4px,transparent 4px 7px)}
[data-dumate-tc] .tc-seg{display:inline-flex;background:var(--gray-50);border:1px solid var(--line);border-radius:9px;padding:2px;gap:2px;flex:none}
[data-dumate-tc] .tc-seg button{height:26px;padding:0 10px;border-radius:7px;font-size:12px;color:var(--tx2);white-space:nowrap;display:inline-flex;align-items:center;gap:4px;border:0;background:transparent;cursor:pointer}
[data-dumate-tc] .tc-seg button.on{background:#fff;color:var(--tx);font-weight:600;box-shadow:0 1px 2px rgba(16,24,40,.08),0 0 0 1px var(--line)}
[data-dumate-tc] .tc-seg button.on.deep{color:var(--deep);box-shadow:0 1px 2px rgba(124,58,237,.15),0 0 0 1px var(--deep-100)}
[data-dumate-tc] .tc-btn{height:32px;padding:0 12px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;gap:5px;font-size:12.5px;font-weight:550;white-space:nowrap;border:1px solid var(--line);background:#fff;color:var(--tx);box-shadow:var(--sh);cursor:pointer;flex:none}
[data-dumate-tc] .tc-btn:hover{background:var(--sub);border-color:#d0d5dd}
[data-dumate-tc] .tc-btn.pri{background:var(--pri);border-color:var(--pri);color:#fff}
[data-dumate-tc] .tc-btn.pri:hover{background:var(--pri2)}
[data-dumate-tc] .tc-btn.deep{background:var(--deep);border-color:var(--deep);color:#fff}
[data-dumate-tc] .tc-btn.danger{color:var(--bad);border-color:var(--bad-100);background:#fff}
[data-dumate-tc] .tc-btn.danger:hover{background:var(--bad-50)}
[data-dumate-tc] .tc-btn.sm{height:26px;padding:0 9px;font-size:12px;border-radius:7px}
[data-dumate-tc] .tc-btn:disabled{opacity:.45;cursor:not-allowed}
[data-dumate-tc] .tc-main{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;padding:10px 16px 12px;gap:10px}
[data-dumate-tc] .tc-ctx{display:flex;align-items:center;gap:6px;min-width:0;flex:none;flex-wrap:wrap}
[data-dumate-tc] .tc-chip{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 8px;border-radius:6px;font-size:11.5px;background:#fff;color:var(--tx2);white-space:nowrap;border:1px solid var(--line);max-width:260px;overflow:hidden;text-overflow:ellipsis;cursor:pointer}
[data-dumate-tc] .tc-chip:hover{border-color:var(--pri);color:var(--pri)}
[data-dumate-tc] .tc-chip.ok{background:var(--ok-50);color:#15803D;border-color:var(--ok-100)}
[data-dumate-tc] .tc-chip.bad{background:var(--bad-50);color:#B91C1C;border-color:var(--bad-100)}
[data-dumate-tc] .tc-chip.warn{background:var(--warn-50);color:#b54708;border-color:var(--warn-100)}
[data-dumate-tc] .tc-chip.deep{background:var(--deep-50);color:var(--deep);border-color:var(--deep-100)}
[data-dumate-tc] .tc-card{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--sh);min-width:0}
[data-dumate-tc] .tc-ch{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid var(--line2)}
[data-dumate-tc] .tc-ch h3{font-size:13.5px;font-weight:650;margin:0}
[data-dumate-tc] .tc-cb{padding:12px 14px}
[data-dumate-tc] .tc-cfg{flex:1;overflow:auto;display:grid;grid-template-columns:minmax(0,1fr);gap:12px;align-content:start;width:100%;max-width:920px;margin:0 auto;padding:0 8px}
[data-dumate-tc] .tc-in{height:34px;border:1px solid var(--line);border-radius:8px;padding:0 10px;background:#fff;width:100%;min-width:0;font-size:13px}
[data-dumate-tc] .tc-in:focus{border-color:var(--pri);box-shadow:0 0 0 3px var(--pri-50);outline:none}
[data-dumate-tc] textarea.tc-in{height:auto;padding:7px 10px;resize:vertical;line-height:1.5}
[data-dumate-tc] .tc-opt{border:1px solid var(--line);border-radius:9px;padding:9px 11px;text-align:left;display:flex;gap:8px;background:#fff;cursor:pointer;width:100%;min-width:0}
[data-dumate-tc] .tc-opt.on{border-color:var(--pri);background:var(--pri-50);box-shadow:0 0 0 1px var(--pri)}
[data-dumate-tc] .tc-redline{border:1px solid #fecdca;background:linear-gradient(180deg,#fff6f5,#fff);border-radius:10px;padding:12px}
[data-dumate-tc] .tc-split{flex:1;min-height:0;display:flex;gap:10px;overflow:hidden}
[data-dumate-tc] .tc-tbl{width:100%;border-collapse:separate;border-spacing:0;table-layout:fixed}
[data-dumate-tc] .tc-tbl th{position:sticky;top:0;z-index:2;background:var(--sub);font-weight:600;font-size:11.5px;color:var(--tx2);text-align:left;padding:7px 8px;border-bottom:1px solid var(--line)}
[data-dumate-tc] .tc-tbl td{padding:7px 8px;border-bottom:1px solid var(--line2);vertical-align:top;font-size:12.5px;word-break:break-word}
[data-dumate-tc] .tc-tbl tr.cr{cursor:pointer}
[data-dumate-tc] .tc-tbl tr.cr:hover td{background:#fafbff}
[data-dumate-tc] .tc-tbl tr.cr.open td{background:var(--pri-50)}
[data-dumate-tc] .tc-m{display:inline-flex;align-items:center;justify-content:center;width:48px;height:19px;border-radius:5px;font:600 10px/1 var(--mono);flex:none}
[data-dumate-tc] .tc-m.GET{background:#e7f6ec;color:#0a7c3a}
[data-dumate-tc] .tc-m.POST{background:#e8efff;color:#2f5bd3}
[data-dumate-tc] .tc-m.PUT{background:#fff3e0;color:#b45309}
[data-dumate-tc] .tc-m.PATCH{background:#f3e8ff;color:#7e22ce}
[data-dumate-tc] .tc-m.DELETE{background:#fde8e8;color:#c0262d}
[data-dumate-tc] .tc-pop{position:absolute;top:48px;left:130px;width:320px;background:#fff;border:1px solid var(--line);border-radius:12px;box-shadow:0 12px 32px -8px rgba(16,24,40,.18);z-index:40;padding:8px}
[data-dumate-tc] .tc-drawer-bg{position:fixed;inset:0;background:rgba(15,23,42,.35);z-index:60;display:flex;justify-content:flex-end}
[data-dumate-tc] .tc-drawer{width:min(440px,92vw);height:100%;background:#fff;display:flex;flex-direction:column;box-shadow:-8px 0 32px rgba(15,23,42,.18)}
[data-dumate-tc] .tc-modal-bg{position:fixed;inset:0;background:rgba(15,23,42,.42);z-index:70;display:grid;place-items:center;padding:16px}
[data-dumate-tc] .tc-modal{width:min(760px,95vw);max-height:90vh;background:#fff;border-radius:14px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 48px rgba(15,23,42,.24)}
[data-dumate-tc] .tc-foot{flex:none;display:flex;align-items:center;gap:10px;background:#fff;border:1px solid var(--line);border-radius:10px;padding:8px 12px;box-shadow:var(--sh)}
[data-dumate-tc] .tc-gate{flex:none;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:9px 14px;border-radius:10px;background:var(--bad-50);border:1px solid var(--bad-100);color:#B91C1C}
[data-dumate-tc] .tc-pbar{height:5px;border-radius:999px;background:#DBEAFE;overflow:hidden;position:relative}
[data-dumate-tc] .tc-pbar>i{position:absolute;top:0;bottom:0;width:42%;border-radius:999px;background:linear-gradient(90deg,#2563EB,#2563EB);animation:tc-slide 1.1s ease-in-out infinite}
@keyframes tc-slide{0%{left:-42%}100%{left:100%}}
/* 真实百分比进度条（0% ~ 100%，实心渐变填充，不再使用无限左右滑条） */
[data-dumate-tc] .tc-pct{display:flex;align-items:center;gap:8px;flex:1 1 auto;min-width:0}
[data-dumate-tc] .tc-pct-track{position:relative;flex:1 1 auto;min-width:56px;height:6px;border-radius:999px;background:#e5e7ff;overflow:hidden}
[data-dumate-tc] .tc-pct-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#818cf8,#2563EB,#2563EB);transition:width .3s ease}
[data-dumate-tc] .tc-pct-num{flex:none;min-width:40px;text-align:right;font-weight:800;font-size:12.5px;color:var(--pri);font-variant-numeric:tabular-nums}
[data-dumate-tc] .tc-pct-label{flex:1 1 150px;min-width:0;font-size:11.5px;color:var(--tx2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-dumate-tc] .tc-pct.compact{flex:none;width:170px;gap:6px}
[data-dumate-tc] .tc-pct.compact .tc-pct-track{min-width:48px}
/* ===== Classic dev-tool theme: Apifox / Feishu / Playwright UI ===== */
[data-dumate-tc]{
  --bg:#F5F7FA;--panel:#FFFFFF;--sub:#F9FAFB;--line:#E5E7EB;--line2:#EEF2F7;
  --tx:#111827;--tx2:#4B5563;--tx3:#9CA3AF;
  --pri:#2563EB;--pri2:#1D4ED8;--pri-50:#EFF6FF;--pri-100:#BFDBFE;
  --ok:#16A34A;--ok-50:#F0FDF4;--ok-100:#BBF7D0;
  --bad:#DC2626;--bad-50:#FEF2F2;--bad-100:#FECACA;
  --warn:#D97706;--warn-50:#FFFBEB;--warn-100:#FDE68A;
  --deep:#2563EB;--deep-50:#EFF6FF;--deep-100:#BFDBFE;
  --r:6px;--sh:none;
}
[data-dumate-tc] .tc-top{height:48px;padding:0 12px;gap:8px}
[data-dumate-tc] .tc-brand{font-size:13px;font-weight:700}
[data-dumate-tc] .tc-brand .tag{background:#EFF6FF;color:#2563EB;border:1px solid #BFDBFE}
[data-dumate-tc] .tc-rail{height:40px;padding:0 12px}
[data-dumate-tc] .tc-stages{gap:2px}
[data-dumate-tc] .tc-stg{flex:0 0 auto;padding:4px 7px;gap:6px;border:0;border-radius:4px;font-size:12px;color:#4B5563}
[data-dumate-tc] .tc-stg.on{background:#EFF6FF;border:0;color:#1D4ED8}
[data-dumate-tc] .tc-stg .num{width:18px;height:18px;border-width:1px;font-size:10px}
[data-dumate-tc] .tc-stg .sm{display:none}
[data-dumate-tc] .tc-conn{width:14px;height:1px;background:#D1D5DB;flex:none}
[data-dumate-tc] .tc-runpill{height:26px;border-radius:4px;background:#fff;border:1px solid #E5E7EB;color:#4B5563;max-width:none;padding:0 9px;font-size:11.5px}
[data-dumate-tc] .tc-runpill.run{background:#EFF6FF;border-color:#BFDBFE;color:#2563EB}
[data-dumate-tc] .tc-tbtn{height:28px;padding:0 8px;border-radius:4px;font-size:12px}
[data-dumate-tc] .tc-card{background:#fff;border:1px solid #E5E7EB;border-radius:6px;box-shadow:none}
[data-dumate-tc] .tc-ch{background:#fff;border-bottom:1px solid #E5E7EB}
[data-dumate-tc] .tc-btn{height:30px;border-radius:5px;border:1px solid #D1D5DB;background:#fff;color:#374151;box-shadow:none;font-weight:600;padding:0 10px}
[data-dumate-tc] .tc-btn:hover{background:#F3F4F6;border-color:#9CA3AF;color:#111827}
[data-dumate-tc] .tc-btn.sm{height:26px;padding:0 8px;font-size:11.5px}
[data-dumate-tc] .tc-btn.pri,[data-dumate-tc] .tc-btn.deep{background:#2563EB!important;background-image:none!important;border-color:#2563EB!important;color:#fff!important;box-shadow:none!important}
[data-dumate-tc] .tc-btn.pri:hover,[data-dumate-tc] .tc-btn.deep:hover{background:#1D4ED8!important;border-color:#1D4ED8!important}
[data-dumate-tc] .tc-btn.danger{background:#fff!important;border:1px solid #DC2626!important;color:#DC2626!important;box-shadow:none!important}
[data-dumate-tc] .tc-btn.danger:hover{background:#FEF2F2!important}
[data-dumate-tc] .tc-chip{background:#fff;border:1px solid #E5E7EB;color:#4B5563;border-radius:999px;padding:1px 8px;height:22px;font-weight:600}
[data-dumate-tc] .tc-chip.ok{background:#F0FDF4;border-color:#BBF7D0;color:#16A34A}
[data-dumate-tc] .tc-chip.bad{background:#FEF2F2;border-color:#FECACA;color:#DC2626}
[data-dumate-tc] .tc-chip.warn{background:#FFFBEB;border-color:#FDE68A;color:#D97706}
[data-dumate-tc] .tc-chip.deep{background:#EFF6FF;border-color:#BFDBFE;color:#2563EB}
[data-dumate-tc] .tc-seg{border:1px solid #E5E7EB;background:#F9FAFB;border-radius:5px;padding:2px}
[data-dumate-tc] .tc-seg button{border-radius:3px;color:#6B7280;font-size:12px;padding:3px 9px}
[data-dumate-tc] .tc-seg button.on{background:#fff;color:#1D4ED8;box-shadow:0 1px 2px rgba(0,0,0,.08)}
[data-dumate-tc] .tc-pbar{background:#E5E7EB;height:3px;border-radius:0;overflow:hidden}
[data-dumate-tc] .tc-pbar i{background:#2563EB!important;background-image:none!important;border-radius:0;height:3px}
[data-dumate-tc] .tc-gate{background:#FFFBEB;border:1px solid #FDE68A;border-left:3px solid #D97706;border-radius:4px}
[data-dumate-tc] .tc-m{font-size:10px;font-weight:700;padding:1px 6px;border-radius:3px}
[data-dumate-tc] .tc-m.GET{background:#EFF6FF;color:#2563EB}
[data-dumate-tc] .tc-m.POST{background:#F0FDF4;color:#16A34A}
[data-dumate-tc] .tc-m.PUT{background:#FFFBEB;color:#D97706}
[data-dumate-tc] .tc-m.DELETE{background:#FEF2F2;color:#DC2626}
[data-dumate-tc] .tc-in{border:1px solid #D1D5DB;border-radius:5px;background:#fff;color:#111827}
[data-dumate-tc] .tc-in:focus{outline:none;border-color:#2563EB;box-shadow:0 0 0 2px rgba(37,99,235,.12)}
[data-dumate-tc] .tc-modal{border:1px solid #E5E7EB;border-radius:8px;box-shadow:0 16px 40px rgba(17,24,39,.18)}
[data-dumate-tc] .tc-pop{border:1px solid #E5E7EB;border-radius:6px;box-shadow:0 8px 24px rgba(17,24,39,.12)}

/* Single 40px top bar */
[data-dumate-tc] .tc-top{height:40px!important;padding:0 8px!important;gap:6px!important}
[data-dumate-tc] .tc-top .tc-pswitch,.tc-top .tc-tbtn{height:28px!important}
[data-dumate-tc] .tc-main{padding:8px 10px 10px!important;gap:8px!important}
/* Review evidence board: zero page scroll, 56/44 split */
[data-dumate-tc] .tc-rv-evidence{display:grid!important;grid-template-columns:56% 44%!important;grid-template-rows:62% 38%!important;gap:8px!important;height:100%;min-height:0;overflow:hidden;padding:8px}
[data-dumate-tc] .tc-rv-evidence > div:nth-child(1){grid-column:1;grid-row:1;min-height:0;min-width:0;overflow:hidden;display:flex!important;height:100%}
[data-dumate-tc] .tc-rv-evidence > div:nth-child(1) > div:nth-child(2){display:none!important}
[data-dumate-tc] .tc-rv-evidence > div:nth-child(1) > div:first-child{flex:1;min-height:0;height:100%}
[data-dumate-tc] .tc-rv-evidence > div:nth-child(1) video{height:100%!important;max-height:100%!important;width:100%!important;object-fit:contain!important}
[data-dumate-tc] .tc-rv-evidence > div:nth-child(2){grid-column:1;grid-row:2;min-height:0;min-width:0;overflow:hidden;height:100%}
[data-dumate-tc] .tc-rv-evidence > div:nth-child(3){grid-column:2;grid-row:1 / span 2;min-height:0;min-width:0;overflow-y:auto;height:100%}
[data-dumate-tc] .tc-rv-evidence > div:nth-child(2) > div:first-child{display:none!important}
[data-dumate-tc] .tc-rv-evidence > div:nth-child(2) > div:last-child{height:100%;overflow:auto}
[data-dumate-tc] .tc-rv-evidence > div:nth-child(2) img{height:100%!important;object-fit:cover!important}

[data-dumate-tc] .tc-rv-evidence > div:nth-child(3) > div:nth-child(2){grid-template-columns:1fr!important;display:block!important;overflow-y:auto;overflow-x:hidden;padding:6px!important}
[data-dumate-tc] .tc-rv-evidence > div:nth-child(3) > div:nth-child(2) > div:nth-child(1){display:none!important}
[data-dumate-tc] .tc-rv-evidence > div:nth-child(3) > div:nth-child(2) > div:nth-child(2){display:grid!important;gap:4px!important}
[data-dumate-tc] .tc-rv-evidence > div:nth-child(3) > div:nth-child(2) > div:nth-child(2) > button{width:100%!important;padding:5px 8px!important}

`;

    // ---- 通用真实百分比进度条（0% ~ 100%）----
    function renderPercentBar(percent, label, compact = false) {
      const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
      return h("div", { className: "tc-pct" + (compact ? " compact" : "") },
        h("div", { className: "tc-pct-track", "aria-hidden": "true" },
          h("div", { className: "tc-pct-fill", style: { width: pct + "%", transition: "width 0.3s ease" } })),
        h("span", { className: "tc-pct-num" }, pct + "%"),
        label ? h("span", { className: "tc-pct-label", title: String(label) }, label) : null);
    }

    // 跟踪某阶段的真实进度（后端 activeRun.progress），完成瞬间先展示 100% 再收起
    function useRunProgress(active, stage, tcState, startPct, activeLabel) {
      const run = tcState?.activeRun && tcState.activeRun.stage === stage ? tcState.activeRun : null;
      const [finished, setFinished] = useState(false);
      const everActive = useRef(false);
      useEffect(() => {
        if (active || run) {
          everActive.current = true;
          if (finished) setFinished(false);
          return;
        }
        if (!everActive.current) return;
        everActive.current = false;
        setFinished(true);
        const timer = window.setTimeout(() => setFinished(false), 900);
        return () => window.clearTimeout(timer);
      }, [active, Boolean(run)]);
      const visible = Boolean(active || run || finished);
      const pct = finished ? 100 : run
        ? Math.max(0, Math.min(100, Number(run.progress) || 0))
        : (active ? startPct : 0);
      const detail = run?.detail || (finished ? "任务已完成" : (active ? activeLabel : ""));
      return { visible, pct, detail };
    }

    // ----  项目仓库全景弹窗（配置地址+令牌即可看全貌） ----
    function RepoOverviewModal({ project, data, loading, onRefresh, onClose }) {
      const ov = (data && data.overview) || (project && project.git && project.git.repoOverview) || null;
      const commits = ov && Array.isArray(ov.recentCommits) ? ov.recentCommits : [];
      const issues = ov && Array.isArray(ov.openIssues) ? ov.openIssues : [];
      const branches = ov && Array.isArray(ov.branches) ? ov.branches : [];
      const warnings = ov && Array.isArray(ov.warnings) ? ov.warnings : [];
      const shortTime = value => String(value || "").replace("T", " ").slice(0, 16);

      const commitRow = function (c, i) {
        const meta = (c.author || "未知作者") + (c.date ? " · " + shortTime(c.date) : "");
        return h("div", { key: (c.sha || i) + "-" + i, style: { display: "flex", gap: "8px", alignItems: "baseline", paddingBottom: "6px", borderBottom: "1px dashed #f2f4f7" } },
          h("code", { style: { fontSize: "11px", color: "#2563EB", flex: "none" } }, c.shortSha || c.sha),
          h("div", { style: { minWidth: 0, flex: 1 } },
            h("div", { style: { fontSize: "12px", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, c.message || "（无提交说明）"),
            h("div", { style: { fontSize: "10.5px", color: "#9CA3AF" } }, meta)));
      };
      const issueRow = function (it, i) {
        const titleNode = it.url
          ? h("a", { href: it.url, target: "_blank", rel: "noreferrer", style: { color: "#0f172a", textDecoration: "none" } }, it.title || "（无标题）")
          : (it.title || "（无标题）");
        return h("div", { key: (it.number || i) + "-" + i, style: { display: "flex", gap: "8px", alignItems: "baseline", padding: "6px 0", borderBottom: "1px dashed #f2f4f7" } },
          h("span", { style: { fontSize: "11px", color: "#B91C1C", fontWeight: 700, flex: "none" } }, "#" + (it.number || "")),
          h("div", { style: { minWidth: 0, flex: 1 } },
            h("div", { style: { fontSize: "12px", fontWeight: 600 } }, titleNode),
            h("div", { style: { fontSize: "10.5px", color: "#9CA3AF", display: "flex", gap: "5px", flexWrap: "wrap" } },
              (it.labels || []).map(function (lbl) { return h("span", { key: lbl, className: "tc-chip", style: { height: "18px", fontSize: "10px" } }, lbl); }),
              it.updatedAt ? h("span", null, "更新于 " + shortTime(it.updatedAt)) : null)));
      };

      const loadingNode = loading
        ? h("div", { style: { display: "grid", gap: "5px" } },
            h("div", { style: { fontSize: "12px", color: "#2563EB", fontWeight: 600 } }, " 正在读取仓库信息（提交记录 / 未关闭缺陷 / 分支）…"),
            h("div", { className: "tc-pbar" }, h("i", null)))
        : null;
      const errorNode = data && data.ok === false
        ? h("div", { style: { padding: "10px 12px", borderRadius: "9px", background: "#fffaeb", border: "1px solid #fef0c7", color: "#b54708", fontSize: "12.5px" } },
            " " + String(data.error || "读取仓库全景失败。"))
        : null;
      const emptyNode = h("div", { style: { padding: "28px 20px", textAlign: "center", display: "grid", gap: "10px", justifyItems: "center" } },
        h("div", { style: { fontSize: "30px" } }, ""),
        h("div", { style: { fontWeight: 650, fontSize: "14px" } }, "还没有仓库全景数据"),
        h("div", { style: { fontSize: "12.5px", color: "#64748b", maxWidth: "430px" } },
          "请在 ① 配置 →「代码仓库关联与执行策略」中绑定 Gitee / GitHub / GitLab 仓库并填写令牌，再点击「刷新全景」，即可查看最近提交、未关闭缺陷与分支概览。"));
      const summaryNode = ov
        ? h("div", { style: { padding: "12px 14px", borderRadius: "12px", background: "linear-gradient(135deg,#EFF6FF,#EFF6FF)", border: "1px solid #BFDBFE", display: "grid", gap: "6px" } },
            h("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
              h("strong", { style: { fontSize: "15px" } }, " " + (ov.repoName || "远端仓库")),
              ov.defaultBranch ? h("span", { className: "tc-chip ok", style: { height: "20px", fontSize: "11px" } }, "默认分支 " + ov.defaultBranch) : null,
              ov.provider ? h("span", { className: "tc-chip deep", style: { height: "20px", fontSize: "11px" } }, String(ov.provider).toUpperCase()) : null,
              ov.webUrl ? h("a", { href: ov.webUrl, target: "_blank", rel: "noreferrer", style: { marginLeft: "auto", fontSize: "11.5px", color: "#2563EB" } }, "↗ 打开仓库") : null),
            h("div", { style: { fontSize: "12.5px", color: "#3730a3" } }, ov.summary || "已读取仓库概览"))
        : null;
      const warningsNode = warnings.length > 0
        ? h("div", { style: { padding: "8px 12px", borderRadius: "9px", background: "#f8fafc", border: "1px solid #E5E7EB", color: "#4B5563", fontSize: "11.5px" } },
            "提示：" + warnings.slice(0, 4).join("；"))
        : null;
      const branchesCard = h("div", { style: { background: "#fff", border: "1px solid #E5E7EB", borderRadius: "12px", padding: "12px" } },
        h("div", { style: { fontWeight: 700, fontSize: "13px", marginBottom: "8px" } }, "🌿 分支概览（" + branches.length + "）"),
        branches.length === 0
          ? h("div", { style: { fontSize: "12px", color: "#9CA3AF" } }, "未读取到分支信息")
          : h("div", { style: { display: "flex", gap: "5px", flexWrap: "wrap" } },
              branches.slice(0, 30).map(function (b) { return h("span", { key: b, className: "tc-chip" + (b === ov.defaultBranch ? " ok" : ""), style: { height: "20px", fontSize: "11px" } }, b); })));
      const commitsCard = h("div", { style: { background: "#fff", border: "1px solid #E5E7EB", borderRadius: "12px", padding: "12px" } },
        h("div", { style: { fontWeight: 700, fontSize: "13px", marginBottom: "8px" } }, " 最近代码提交（" + commits.length + "）"),
        commits.length === 0
          ? h("div", { style: { fontSize: "12px", color: "#9CA3AF" } }, "未读取到提交记录")
          : h("div", { style: { display: "grid", gap: "6px" } }, commits.slice(0, 8).map(commitRow)));
      const issuesCard = h("div", { style: { background: "#fff", border: "1px solid #E5E7EB", borderRadius: "12px", padding: "12px" } },
        h("div", { style: { fontWeight: 700, fontSize: "13px", marginBottom: "8px" } }, " 未关闭缺陷 / Issue（" + issues.length + "）"),
        issues.length === 0
          ? h("div", { style: { fontSize: "12px", color: "#9CA3AF" } }, "当前没有未关闭的缺陷 / Issue")
          : h("div", { style: { display: "grid", gap: "6px" } }, issues.slice(0, 20).map(issueRow)));

      const bodyNode = ov
        ? h(Fragment, null,
            summaryNode,
            warningsNode,
            h("div", { style: { display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: "12px", alignItems: "start" } }, branchesCard, commitsCard),
            issuesCard)
        : emptyNode;

      return h("div", { className: "tc-modal-bg", onClick: onClose },
        h("div", { className: "tc-modal", style: { maxWidth: "920px", height: "84vh" }, onClick: e => e.stopPropagation() },
          h("div", { className: "tc-ch", style: { flexWrap: "wrap", gap: "8px" } },
            h("h3", null, " 项目仓库全景"),
            ov && ov.fetchedAt ? h("span", { className: "tc-chip", style: { height: "20px", fontSize: "11px" } }, "更新于 " + shortTime(ov.fetchedAt)) : null,
            h("div", { style: { marginLeft: "auto", display: "flex", gap: "6px" } },
              h("button", { type: "button", className: "tc-btn sm", disabled: loading, onClick: onRefresh }, loading ? " 读取中…" : " 刷新全景"),
              h("button", { type: "button", className: "tc-btn sm", onClick: onClose }, "✕ 关闭"))),
          h("div", { className: "tc-cb", style: { overflowY: "auto", display: "grid", gap: "12px" } }, loadingNode, errorNode, bodyNode)));
    }

    // ---- 剪贴板辅助：优先 Clipboard API，降级 execCommand ----
    async function copyTextToClipboard(text) {
      const value = String(text == null ? "" : text);
      try {
        if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          await navigator.clipboard.writeText(value);
          return true;
        }
      } catch {}
      try {
        const area = document.createElement("textarea");
        area.value = value;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.top = "-1000px";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(area);
        return ok;
      } catch {
        return false;
      }
    }

    function formatRateDeltaText(delta) {
      if (delta === null || delta === undefined || !Number.isFinite(Number(delta))) return "";
      const value = Number(delta);
      return value >= 0 ? "较上次 ↑ +" + value + "%" : "较上次 ↓ " + value + "%";
    }

    function PipelineWorkbench({ pickDirectory, onNavigatePanel }) {
      const [tcState, setTcState] = useState(null);
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState(false);
      const [toast, setToast] = useState("");
      const [error, setError] = useState("");

      // UI overlays
      const [switcherOpen, setSwitcherOpen] = useState(false);
      const [stageMenuOpen, setStageMenuOpen] = useState(false);
      const [moreOpen, setMoreOpen] = useState(false);
      const [switcherSearch, setSwitcherSearch] = useState("");
      const [newProjOpen, setNewProjOpen] = useState(false);
      const [historyOpen, setHistoryOpen] = useState(false);
      const [settingsOpen, setSettingsOpen] = useState(false);
      const [settingsTab, setSettingsTab] = useState("models");
      const [commitOpen, setCommitOpen] = useState(false);
      const [commitData, setCommitData] = useState(null);
      const [commitMsg, setCommitMsg] = useState("");
      const [commitBranch, setCommitBranch] = useState("");
      const [commitTargetDir, setCommitTargetDir] = useState("tests/test-center");
      const [commitKinds, setCommitKinds] = useState(["cases", "reports", "specs"]);
      const [commitLogs, setCommitLogs] = useState([]);
      const [bindRepoOpen, setBindRepoOpen] = useState(false);
      const [bindDraft, setBindDraft] = useState({ repoId: "", branch: "", targetDir: "tests/test-center", cases: true, specs: true, reports: true, pushMode: "pr" });
      const [gitTestMap, setGitTestMap] = useState({});
      const [gitTestingId, setGitTestingId] = useState("");
      const [connTesting, setConnTesting] = useState(false);
      const [shieldListOpen, setShieldListOpen] = useState(false);
      const [deleteProjTarget, setDeleteProjTarget] = useState(null);
      const [deleteCascade, setDeleteCascade] = useState(true);
      const [designSearch, setDesignSearch] = useState("");
      const [designPrioFilter, setDesignPrioFilter] = useState("all"); // all | P0 | P1 | P2 | edited

      // Native Model Management UI state
      const [modelFormOpen, setModelFormOpen] = useState(false);
      const [modelForm, setModelForm] = useState({ id: "", name: "", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat", apiKey: "", protocol: "openai", quotaLimit: "", quotaPeriod: "permanent" });
      const [modelTestMap, setModelTestMap] = useState({});
      const [modelBusyId, setModelBusyId] = useState("");
      const [addAccOpen, setAddAccOpen] = useState(false);
      const [accDraft, setAccDraft] = useState({ username: "", password: "", role: "管理员" });
      const [addEnvOpen, setAddEnvOpen] = useState(false);
      const [envDraft, setEnvDraft] = useState({ id: "", name: "", frontendUrl: "", backendUrl: "", backendTouched: false, username: "", password: "", hasPassword: false });
      const [envModalTesting, setEnvModalTesting] = useState(false);
      const [envModalConnResults, setEnvModalConnResults] = useState(null);
      const [zipUploading, setZipUploading] = useState(false);
      const [templateUploading, setTemplateUploading] = useState(false);
      const cfgZipRef = useRef(null);
      const npZipRef = useRef(null);
      const templateFileRef = useRef(null);
      const [routingBanner, setRoutingBanner] = useState("");

      // Native ② 设计 Page Scan & Case Generation state
      const [genModalOpen, setGenModalOpen] = useState(false);
      const [scanningPages, setScanningPages] = useState(false);
      const [generatingCases, setGeneratingCases] = useState(false);
      const [genAgentStep, setGenAgentStep] = useState(0);
      const [genPickedMods, setGenPickedMods] = useState([]);
      const [genFocusPrompt, setGenFocusPrompt] = useState("");
      const [designView, setDesignView] = useState("list");
      const [designLogs, setDesignLogs] = useState([]);
      const [designPageStates, setDesignPageStates] = useState({});
      const [designGenDone, setDesignGenDone] = useState(null);
      const designLogRef = useRef(null);
      const designAutoScanRef = useRef("");
      const loginResolveRef = useRef("");

      // Native ④ 评审 state
      const [rvGenerating, setRvGenerating] = useState(false);
      const [rvExecuting, setRvExecuting] = useState(false);
      const [rvReplayStepIdx, setRvReplayStepIdx] = useState(0);
      const [rvLightboxShot, setRvLightboxShot] = useState(null);
      // ④ 评审报告：生成中状态 + 预览弹窗
      const [rvReporting, setRvReporting] = useState(false);
      const [reportModalOpen, setReportModalOpen] = useState(false);
      const [wbReportModalOpen, setWbReportModalOpen] = useState(false);

      // ② 设计：新增用例弹窗 / 撤销栈
      const [newCaseOpen, setNewCaseOpen] = useState(false);
      const [newCaseDraft, setNewCaseDraft] = useState({ caseId: "", moduleName: "", title: "", priority: "P1", category: "功能", precondition: "", steps: "", expected: "" });
      const [addingCase, setAddingCase] = useState(false);
      const [designUndoStack, setDesignUndoStack] = useState([]);
      const [designFlashCaseId, setDesignFlashCaseId] = useState("");

      //  仓库全景 & ④ 缺陷推送
      const [repoOverviewOpen, setRepoOverviewOpen] = useState(false);
      const [repoOverviewData, setRepoOverviewData] = useState(null);
      const [repoOverviewLoading, setRepoOverviewLoading] = useState(false);
      const [rvStatusFilter, setRvStatusFilter] = useState("all");
      const [rvRunMenuOpen, setRvRunMenuOpen] = useState(false);
      const [copyingReport, setCopyingReport] = useState(false);
      const [pushingDefectId, setPushingDefectId] = useState("");

      // ① 配置 draft state (synced with active project)
      const [cfgDraft, setCfgDraft] = useState(null);
      const [cfgPassword, setCfgPassword] = useState("");
      const [customKwInput, setCustomKwInput] = useState("");
      const [connResults, setConnResults] = useState(null);
      const [highlightField, setHighlightField] = useState("");

      // ② 设计 state
      const [selModule, setSelModule] = useState("");
      const [editingCaseId, setEditingCaseId] = useState("");
      const [caseDraft, setCaseDraft] = useState(null);
      const [exportMenuOpen, setExportMenuOpen] = useState(false);
      const [designShowFull, setDesignShowFull] = useState(false);

      // ③ 白盒 live detail from api-whitebox
      const [wbDetail, setWbDetail] = useState(null);
      const [wbFilter, setWbFilter] = useState("all");
      const [wbModFilter, setWbModFilter] = useState("all");
      const [wbSearch, setWbSearch] = useState("");
      const [wbSelApiId, setWbSelApiId] = useState("");
      const [wbCheckedIds, setWbCheckedIds] = useState([]);
      const [wbScanning, setWbScanning] = useState(false);
      const [wbPendingEndpointIds, setWbPendingEndpointIds] = useState([]);
      const [wbTab, setWbTab] = useState("assert");
      const [debugForm, setDebugForm] = useState({ method: "GET", path: "", headers: "{}", body: "" });
      const [debugResp, setDebugResp] = useState(null);
      const [diagMap, setDiagMap] = useState({});
      const [diagLoading, setDiagLoading] = useState(false);

      // ④ 评审 live detail from auto-review
      const [rvDetail, setRvDetail] = useState(null);
      const [rvSelCaseId, setRvSelCaseId] = useState("");
      const [rvTab, setRvTab] = useState("replay");
      const [runJustStopped, setRunJustStopped] = useState(false);
      const [rvLoginError, setRvLoginError] = useState("");
      const [rvBasisOpen, setRvBasisOpen] = useState(false);
      const [rvSearch, setRvSearch] = useState("");
      const [rvCheckedIds, setRvCheckedIds] = useState([]);
      const [rvGenMenuOpen, setRvGenMenuOpen] = useState(false);
      const [stopping, setStopping] = useState(false);
      const [specDraft, setSpecDraft] = useState("");
      const [specDirty, setSpecDirty] = useState(false);
      const [rvShowFull, setRvShowFull] = useState(false);

      // New Project Modal state
      const [np, setNp] = useState({
        name: "", sourceDir: "", frontendUrl: "http://127.0.0.1:5175", backendUrl: "http://127.0.0.1:8081",
        username: "", password: "", loginMode: "auto", gatePolicy: "strict", advanceMode: "step", copyPolicyFromId: "",
      });

      const [gitForm, setGitForm] = useState({ platform: "gitee", name: "", url: "", defaultBranch: "main", token: "" });
      const [gitModalOpen, setGitModalOpen] = useState(false);
      const [modelPool, setModelPool] = useState(null);
      // 运行环境（Python / Playwright / Chromium）状态与安装进度
      const [runtimeInfo, setRuntimeInfo] = useState(null);
      const [runtimeBusy, setRuntimeBusy] = useState(false);

      // 真实百分比进度：② 生成用例 / ④ 生成测试代码 / ④ 运行评审（读取后端 activeRun.progress）
      const [designJustDone, setDesignJustDone] = useState(false);
      const designProgress = useRunProgress(generatingCases, "design", tcState, 5, "准备读取页面源码并调用模型…");
      const reviewCodeProgress = useRunProgress(rvGenerating, "review_code", tcState, 5, "正在读取源码并按模块分批生成…");
      const reviewRunProgress = useRunProgress(rvExecuting, "review_run", tcState, 8, "正在启动 Chromium 浏览器…");
      const reviewReportProgress = useRunProgress(rvReporting, "review_report", tcState, 0, "正在读取评审用例与运行目录…");

      // 设计阶段完成瞬间平滑展示 100%
      const designDisplayPct = designJustDone ? 100 : designProgress.pct;
      const designDisplayDetail = designJustDone ? "测试用例生成完成" : designProgress.detail;
      // 评审顶部操作条：优先跟随后端真实 activeRun 阶段（兼容“生成代码并自动执行评审”与“生成评审报告”）
      const reviewBarProgress = rvReporting
        ? reviewReportProgress
        : tcState?.activeRun?.stage === "review_report"
          ? reviewReportProgress
          : reviewReportProgress.visible
            ? reviewReportProgress
            : tcState?.activeRun?.stage === "review_run"
              ? reviewRunProgress
              : tcState?.activeRun?.stage === "review_code"
                ? reviewCodeProgress
                : (reviewRunProgress.visible && !rvGenerating ? reviewRunProgress : reviewCodeProgress);

      const showToast = msg => {
        setToast(msg);
        window.setTimeout(() => setToast(prev => (prev === msg ? "" : prev)), 3200);
      };

      const project = useMemo(() => {
        if (!tcState?.projects?.length) return null;
        return tcState.projects.find(p => p.id === tcState.activeProjectId) || tcState.projects[0];
      }, [tcState]);

      const activeStage = project?.lastStage || "config";
      const railCtaIsPrimary = !(activeStage === "design" && designView === "generate") && !(activeStage === "whitebox" && !(wbDetail && wbDetail.catalog && Array.isArray(wbDetail.catalog.endpoints) && wbDetail.catalog.endpoints.length > 0));
      const designRun = tcState?.activeRun && tcState.activeRun.stage === "design" ? tcState.activeRun : null;
      const designLastLog = project?.design?.lastGenLog || null;
      const designLiveLogs = Array.isArray(designRun?.streamLogs) ? designRun.streamLogs : [];
      const designLogsView = generatingCases
        ? (designLiveLogs.length > 0 ? designLiveLogs : designLogs)
        : (designLogs.length > 0 ? designLogs : (designLastLog?.streamLogs || []));
      const designPageStatesView = generatingCases
        ? (designRun?.pageStates || designPageStates)
        : (Object.keys(designPageStates).length > 0 ? designPageStates : (designLastLog?.pageStates || {}));
      const designCompletion = !generatingCases && (designGenDone || designLastLog);
      const designDoneAdded = designGenDone?.addedTotal != null ? designGenDone.addedTotal : (designLastLog?.addedTotal || 0);
      const designStepIdx = Number(designDisplayPct) <= 0 ? 0 : Number(designDisplayPct) >= 100 ? 4 : Number(designDisplayPct) >= 75 ? 3 : Number(designDisplayPct) >= 40 ? 2 : 1;
      const designScannedPages = project?.design?.scannedPages || [];
      const caseTemplate = project?.design?.template || { mode: "gitee_default", name: "Gitee 标准用例模板", headers: ["编号", "模块", "用例标题", "优先级", "前置条件", "操作步骤", "预期结果", "用例类型"], sampleRows: [] };
      const designCoverage = project?.design?.coverage || { totalPages: 0, generatedPages: 0, pendingPages: 0, pendingPageNames: [] };
      const designPendingPages = Number(designCoverage.pendingPages) || 0;

      // ④ 评审报告：持久化报告数据与在线预览/下载地址
      // 后端能力协商：旧版服务未返回 capabilities.reviewReport，说明服务端未加载最新代码
      const rvReportReady = tcState?.capabilities?.reviewReport === true;
      const rvReport = project?.review?.report || null;
      const rvReportRunId = rvReport?.reviewRunId || project?.links?.reviewRunId
        || ("tc-review-" + String(project?.id || "default").replace(/[^a-zA-Z0-9_-]/g, "-"));
      const rvReportMediaBase = ROUTE + "?autoReviewMedia=" + encodeURIComponent(rvReportRunId);
      const rvReportPreviewUrl = rvReport
        ? rvReportMediaBase + "&file=review-report.html&v=" + encodeURIComponent(String(rvReport.generatedAt || ""))
        : "";
      const rvReportDownloadUrl = rvReportMediaBase + "&file=review-report.html&download=1";
      const rvReportZipUrl = rvReportMediaBase + "&file=review-report-bundle.zip&download=1";
      const rvWhiteboxReportUrl = project?.links?.whiteboxRunId
        ? (ROUTE + "?apiWhiteboxReport=" + encodeURIComponent(project.links.whiteboxRunId))
        : "";
      const rvReportTimeLabel = rvReport?.generatedAt
        ? (() => {
            try {
              return new Date(rvReport.generatedAt).toLocaleString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
            } catch { return String(rvReport.generatedAt); }
          })()
        : "";

      async function loadState() {
        try {
          const data = await request(undefined, undefined, "?testCenter=1");
          setTcState(data);
          setError("");
        } catch (err) {
          setError(err?.message || "加载智测工坊状态失败。");
        } finally {
          setLoading(false);
        }
      }

      useEffect(() => { void loadState(); }, []);

      // 耗时任务进行中：每 700ms 拉取一次最新 activeRun 百分比；任务结束或组件卸载时自动停止
      const progressPolling = Boolean(generatingCases || rvGenerating || rvExecuting || rvReporting || tcState?.activeRun);
      useEffect(() => {
        if (!progressPolling) return;
        let stopped = false;
        let timer = 0;
        const schedule = () => {
          timer = window.setTimeout(async () => {
            try {
              const data = await request(undefined, undefined, "?testCenter=1");
              if (!stopped && data) setTcState(data);
            } catch {}
            if (!stopped) schedule();
          }, 700);
        };
        schedule();
        return () => { stopped = true; window.clearTimeout(timer); };
      }, [progressPolling]);

      // 切换项目时重置所有跨项目交互状态，杜绝串数据
      useEffect(() => {
        setSelModule("");
        setEditingCaseId("");
        setCaseDraft(null);
        setReportModalOpen(false);
        setWbReportModalOpen(false);
        setRvLightboxShot(null);
        setSpecDirty(false);
        setDesignUndoStack([]);
        setNewCaseOpen(false);
        setRepoOverviewOpen(false);
        setRepoOverviewData(null);
        setDesignFlashCaseId("");
        setExportMenuOpen(false);
        setDesignView("list");
        setDesignLogs([]);
        setDesignPageStates({});
        setDesignGenDone(null);
        setGenFocusPrompt("");
        setWbCheckedIds([]);
        setRvCheckedIds([]);
        setRvLoginError("");
        setRvGenMenuOpen(false);
        setRvRunMenuOpen(false);
        setWbSelApiId("");
        setWbDetail(null);
        setWbPendingEndpointIds([]);
        designAutoScanRef.current = "";
      }, [project?.id]);

      useEffect(() => {
        if (activeStage !== "design") return;
        if ((project?.design?.totalCases || 0) === 0 && !generatingCases) setDesignView("generate");
      }, [activeStage, project?.id, project?.design?.totalCases]);

      useEffect(() => {
        if (designView !== "generate" || !project) return;
        if ((project.design?.scannedPages || []).length > 0) return;
        if (scanningPages || generatingCases) return;
        const key = project.id + ":auto-scan";
        if (designAutoScanRef.current === key) return;
        designAutoScanRef.current = key;
        void handleScanPages(false);
      }, [designView, project?.id, project?.design?.scannedPages?.length, scanningPages, generatingCases]);

      // 打开项目 ① 配置时自动解析一次登录接口（命中白盒 catalog / 探测 / 源码），用户手改后不再覆盖
      useEffect(() => {
        if (!project || activeStage !== "config") return;
        if (loginResolveRef.current === project.id) return;
        loginResolveRef.current = project.id;
        void request({ action: "tcResolveLogin", projectId: project.id }).then(res => {
          if (res?.state) setTcState(res.state);
          if (res?.env) setCfgDraft(prev => ({ ...prev, loginPath: res.env.loginPath, loginMode: res.env.loginMode, loginPathManual: Boolean(res.env.loginPathManual), loginPathSource: res.env.loginPathSource || "", loginBaseUrl: res.env.loginBaseUrl || "" }));
          if (res?.source && res.source !== "manual") showToast("登录接口已识别为 " + res.path + "（" + res.source + "）");
        }).catch(() => {});
      }, [activeStage, project?.id]);

      // 进入生成工作区时默认勾选「未生成」页面，已生成页面默认不勾
      useEffect(() => {
        if (designView !== "generate") return;
        const pages = designScannedPages || [];
        if (pages.length === 0) return;
        const pendingNames = designCoverage.pendingPageNames || [];
        if (pendingNames.length === 0) return;
        setGenPickedMods(prev => {
          const valid = prev.filter(name => pages.some(p => p.name === name));
          if (valid.length === 0) return pendingNames;
          const onlyGenerated = valid.every(name => !pendingNames.includes(name));
          return onlyGenerated ? pendingNames : valid;
        });
      }, [designView, project?.id, project?.design?.scannedPages?.length, designCoverage.pendingPages]);

      // 实时信息流自动滚动到底部
      useEffect(() => {
        if (designView !== "generate" || !designLogRef.current) return;
        designLogRef.current.scrollTop = designLogRef.current.scrollHeight;
      }, [designView, designLogsView.length, generatingCases]);

      // ② 设计左右强一致：模块列表变化时自动校正当前选中模块（不出现空匹配/名称错位）
      useEffect(() => {
        if (!project) return;
        const names = (project.design?.modules || []).map(m => m.name);
        setSelModule(prev => (prev && names.includes(prev) ? prev : (names[0] || "")));
      }, [project?.id, project?.design?.modules]);

      // 所有弹窗支持 Esc 关闭（提交中禁用关闭的弹窗除外）
      useEffect(() => {
        const onKeyDown = event => {
          if (event.key !== "Escape") return;
          if (newCaseOpen) { if (!addingCase) setNewCaseOpen(false); return; }
          if (repoOverviewOpen) { setRepoOverviewOpen(false); return; }
          if (rvRunMenuOpen) { setRvRunMenuOpen(false); return; }
        if (wbReportModalOpen) { setWbReportModalOpen(false); return; }
        if (reportModalOpen) { setReportModalOpen(false); return; }
          if (rvLightboxShot) { setRvLightboxShot(null); return; }
          if (shieldListOpen) { setShieldListOpen(false); return; }
          if (genModalOpen) { if (!generatingCases) setGenModalOpen(false); return; }
          if (deleteProjTarget) { setDeleteProjTarget(null); return; }
          if (commitOpen) { setCommitOpen(false); return; }
          if (bindRepoOpen) { setBindRepoOpen(false); return; }
          if (addEnvOpen) { setAddEnvOpen(false); return; }
          if (addAccOpen) { setAddAccOpen(false); return; }
          if (modelFormOpen) { setModelFormOpen(false); return; }
          if (settingsOpen) { setSettingsOpen(false); return; }
          if (historyOpen) { setHistoryOpen(false); return; }
          if (newProjOpen) { setNewProjOpen(false); return; }
          if (switcherOpen) { setSwitcherOpen(false); return; }
          if (exportMenuOpen) setExportMenuOpen(false);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
      }, [newCaseOpen, addingCase, repoOverviewOpen, reportModalOpen, rvLightboxShot, shieldListOpen, genModalOpen, generatingCases,
        deleteProjTarget, commitOpen, bindRepoOpen, addEnvOpen, addAccOpen, modelFormOpen, settingsOpen, historyOpen, newProjOpen, switcherOpen, exportMenuOpen]);

      useEffect(() => {
        if (!project) return;
        setCfgDraft({
          name: project.meta.name,
          sourceDir: project.meta.sourceDir,
          frontendUrl: project.env.frontendUrl,
          backendUrl: project.env.backendUrl,
          username: project.env.username,
          loginMode: project.env.loginMode,
          loginPath: project.env.loginPath,
          loginPathManual: Boolean(project.env.loginPathManual),
          loginPathSource: project.env.loginPathSource || '',
          advanceMode: project.policy.advanceMode,
          gatePolicy: project.policy.gatePolicy,
          designMode: project.policy.designMode,
          reviewMode: project.policy.reviewMode,
          concurrency: project.policy.concurrency,
          timeoutSec: project.policy.timeoutSec,
          retries: project.policy.retries,
          browser: project.policy.browser,
          videoPolicy: project.policy.videoPolicy,
          customKeywords: [...(project.safety?.customKeywords || [])],
          commitStrategy: project.git?.commitStrategy || "remind",
        });
        setCfgPassword("");
        setConnResults(null);
        const firstMod = project.design?.modules?.[0]?.name || "";
        setSelModule(prev => (project.design?.modules?.some(m => m.name === prev) ? prev : firstMod));
      }, [project?.id]);

      useEffect(() => {
        if (!project?.links?.whiteboxRunId) { setWbDetail(null); return; }
        let stop = false;
        let timer;
        const loadWb = async () => {
          try {
            const d = await request(undefined, undefined, "?apiWhiteboxId=" + encodeURIComponent(project.links.whiteboxRunId));
            if (stop) return;
            setWbDetail(d);
            if (!wbSelApiId && d?.catalog?.endpoints?.[0]) {
              const first = d.catalog.endpoints[0];
              setWbSelApiId(first.id);
              setDebugForm({ method: first.method || "GET", path: first.path || "", headers: "{}", body: "" });
            }
            request(undefined, undefined, "?testCenter=1").then(s => { if (!stop) setTcState(s); }).catch(() => {});
            const stillRunning = Boolean(d?.execStatus?.running || (tcState?.activeRun && tcState.activeRun.stage === "whitebox"));
            if (stillRunning) {
              timer = window.setTimeout(loadWb, 700);
            }
          } catch {}
        };
        void loadWb();
        return () => { stop = true; window.clearTimeout(timer); };
      }, [project?.id, project?.links?.whiteboxRunId, activeStage, tcState?.activeRun?.stage]);

      const extractRvCases = d => Array.isArray(d?.cases) ? d.cases
        : Array.isArray(d?.cases?.cases) ? d.cases.cases
        : Array.isArray(d?.results) ? d.results
        : Array.isArray(d?.results?.cases) ? d.results.cases
        : Array.isArray(d?.results?.results) ? d.results.results
        : [];

      useEffect(() => {
        if (!project?.links?.reviewRunId) { setRvDetail(null); return; }
        let stop = false;
        let timer;
        const loadRv = async () => {
          try {
            const d = await request(undefined, undefined, "?autoReviewId=" + encodeURIComponent(project.links.reviewRunId));
            if (stop) return;
            setRvDetail(d);
            const list = extractRvCases(d);
            if (!rvSelCaseId && list[0]?.id) setRvSelCaseId(list[0].id);
            if (d?.running || d?.status === "running") {
              timer = window.setTimeout(loadRv, 1000);
            }
          } catch {}
        };
        void loadRv();
        return () => { stop = true; window.clearTimeout(timer); };
      }, [project?.id, project?.links?.reviewRunId, activeStage]);

      useEffect(() => {
        if (!project) return;
        const list = (project.review?.caseCards?.length > 0)
          ? project.review.caseCards
          : ((project.review?.items?.length > 0) ? project.review.items : extractRvCases(rvDetail));
        if (list.length > 0 && (!rvSelCaseId || !list.some(x => x.id === rvSelCaseId))) {
          setRvSelCaseId(list[0].id);
        }
        const c = list.find(x => x.id === rvSelCaseId) || list[0];
        if (c && !specDirty) {
          setSpecDraft(c.code || c.script || rvDetail?.scripts?.[c.id] || "");
          setRvReplayStepIdx(0);
        }
      }, [rvSelCaseId, rvDetail, project?.id, project?.review?.items]);

      async function patchProject(patch, msg = "") {
        if (!project) return;
        setBusy(true);
        setError("");
        try {
          const res = await request({ action: "tcUpdateProject", projectId: project.id, patch });
          if (res?.state) setTcState(res.state);
          if (msg) showToast(msg);
        } catch (err) {
          setError(err?.message || "保存配置失败。");
        } finally {
          setBusy(false);
        }
      }

      async function setStage(stage) {
        if (!project) return;
        setDesignShowFull(false);
        setRvShowFull(false);
        await patchProject({ lastStage: stage });
      }

      function jumpToConfigField(fieldKey) {
        setHighlightField(fieldKey);
        void setStage("config");
        window.setTimeout(() => setHighlightField(""), 1800);
      }

      async function handleSwitchProject(pid) {
        setSwitcherOpen(false);
        setBusy(true);
        try {
          const res = await request({ action: "tcSwitchProject", projectId: pid });
          if (res?.state) setTcState(res.state);
          setWbSelApiId("");
          setRvSelCaseId("");
          showToast("已切换项目，配置、用例、白盒结果与评审记录已同步切换");
        } catch (err) {
          setError(err?.message || "切换项目失败。");
        } finally {
          setBusy(false);
        }
      }

      async function handleUploadZip(file, onDone) {
        if (!file) return;
        setZipUploading(true);
        setError("");
        try {
          const resp = await fetch("api/dumate-case-upload", {
            method: "POST",
            headers: {
              "Content-Type": "application/zip",
              "X-Dumate-Case-Options": encodeURIComponent(JSON.stringify({ name: file.name, extractOnly: true })),
            },
            body: file,
          });
          const data = await resp.json().catch(() => ({}));
          if (!resp.ok || !data?.sourceDir) throw new Error(data?.error || `上传解压失败 (HTTP ${resp.status})`);
          onDone(data.sourceDir, data.name || "");
          showToast(`已上传并解压源码包「${file.name}」`);
        } catch (err) {
          setError(err?.message || "上传压缩包失败。");
        } finally {
          setZipUploading(false);
        }
      }

      async function handlePickFolder(onDone) {
        if (typeof pickDirectory !== "function") {
          setError("当前环境未启用本地目录选择器，请使用「上传源码 ZIP」。");
          return;
        }
        try {
          const picked = await pickDirectory();
          if (picked && typeof picked === "string") {
            onDone(picked);
            showToast("已选择本地源码目录");
          }
        } catch (err) {
          setError(err?.message || "选择目录失败。");
        }
      }

      async function handleCaseTemplateFile(file) {
        if (!file || !project) return;
        setTemplateUploading(true);
        setError("");
        try {
          const base64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || "").replace(/^data:[^,]*,/, ""));
            reader.onerror = () => reject(new Error("读取模板文件失败。"));
            reader.readAsDataURL(file);
          });
          const res = await request({
            action: "tcUploadCaseTemplate",
            projectId: project.id,
            fileName: file.name,
            contentBase64: base64,
          });
          if (res?.state) setTcState(res.state);
          const headers = res?.template?.headers || [];
          showToast(" 已导入用例模板「" + (res?.template?.name || file.name) + "」，表头：" + headers.join(" / "));
        } catch (err) {
          setError(err?.message || "导入用例模板失败。");
        } finally {
          setTemplateUploading(false);
        }
      }

      async function handleResetCaseTemplate() {
        if (!project) return;
        setTemplateUploading(true);
        setError("");
        try {
          const res = await request({ action: "tcResetCaseTemplate", projectId: project.id });
          if (res?.state) setTcState(res.state);
          showToast(" 已恢复 Gitee 标准用例模板");
        } catch (err) {
          setError(err?.message || "恢复默认用例模板失败。");
        } finally {
          setTemplateUploading(false);
        }
      }

      async function handleCreateProject(e) {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          const res = await request({ action: "tcCreateProject", ...np });
          if (res?.state) setTcState(res.state);
          setNewProjOpen(false);
          setNp({ name: "", sourceDir: "", frontendUrl: "http://127.0.0.1:5175", backendUrl: "http://127.0.0.1:8081", username: "", password: "", loginMode: "auto", gatePolicy: "strict", advanceMode: "step", copyPolicyFromId: "" });
          showToast("已创建项目并切换至 ① 配置，可立即进行连通性检测");
        } catch (err) {
          setError(err?.message || "新建项目失败。");
        } finally {
          setBusy(false);
        }
      }

      async function handleQuickCreateProject() {
        setSwitcherOpen(false);
        setBusy(true);
        setError("");
        try {
          const res = await request({ action: "tcCreateProject", quickDraft: true });
          if (res?.state) setTcState(res.state);
          setNewProjOpen(false);
          showToast("已新建测试项目并自动进入 ① 配置，请直接填写源码与环境信息");
        } catch (err) {
          setError(err?.message || "新建项目失败。");
        } finally {
          setBusy(false);
        }
      }

      async function saveConfigAndMaybeNext(goNext = false) {
        if (!cfgDraft) return;
        await patchProject({
          lastStage: goNext ? "design" : "config",
          meta: { name: cfgDraft.name, sourceDir: cfgDraft.sourceDir },
          env: {
            frontendUrl: cfgDraft.frontendUrl,
            backendUrl: cfgDraft.backendUrl,
            username: cfgDraft.username,
            password: cfgPassword || undefined,
            loginMode: cfgDraft.loginMode,
            loginPath: cfgDraft.loginPath,
            loginPathManual: Boolean(cfgDraft.loginPathManual),
          },
          policy: {
            advanceMode: cfgDraft.advanceMode,
            gatePolicy: cfgDraft.gatePolicy,
            designMode: cfgDraft.designMode,
            reviewMode: cfgDraft.reviewMode,
            concurrency: Number(cfgDraft.concurrency) || 16,
            timeoutSec: Number(cfgDraft.timeoutSec) || 30,
            retries: Number(cfgDraft.retries) ?? 1,
            browser: cfgDraft.browser,
            videoPolicy: "always",
          },
          safety: { customKeywords: cfgDraft.customKeywords },
          git: { commitStrategy: cfgDraft.commitStrategy },
        }, goNext ? "配置已保存，已进入 ② 设计" : "项目配置已保存，② ③ ④ 上下文条已同步更新");
        setCfgPassword("");
        if (goNext && !(project?.design?.totalCases > 0)) {
          void handleOpenGenModal();
        }
      }

      async function handleResolveLogin() {
        if (!project) return;
        setBusy(true);
        setError("");
        try {
          const res = await request({ action: "tcResolveLogin", projectId: project.id });
          if (res?.state) setTcState(res.state);
          if (res?.env) setCfgDraft(prev => ({ ...prev, loginPath: res.env.loginPath, loginMode: res.env.loginMode, loginPathManual: Boolean(res.env.loginPathManual), loginPathSource: res.env.loginPathSource || '' }));
          const sourceMap = { 'api-catalog.json': '自动识别自 api-catalog.json', manual: '手动配置', probe: '探测自 POST ' + (res?.path || '/login'), source: '源码正则识别', default: '默认值', fallback: '默认值' };
          showToast((res?.ok ? '登录配置已解析：' : '登录配置解析失败：') + (res?.path || '-') + '（' + (sourceMap[res?.source] || res?.source || '自动') + '）' + (res?.detail ? ' · ' + res.detail : ''));
        } catch (err) {
          setError(err?.message || '登录配置自动识别失败。');
        } finally {
          setBusy(false);
        }
      }

      async function handleTestConnectivity() {
        if (!project) return;
        setBusy(true);
        setConnTesting(true);
        setError("");
        try {
          await saveConfigAndMaybeNext(false);
          const res = await request({ action: "tcTestConnectivity", projectId: project.id });
          setConnResults(res?.results || []);
        } catch (err) {
          setError(err?.message || "连通性检测失败。");
        } finally {
          setConnTesting(false);
          setBusy(false);
        }
      }

      function pushDesignUndoSnapshot() {
        try {
          const snapshot = JSON.parse(JSON.stringify(project?.design?.modules || []));
          setDesignUndoStack(prev => [...prev.slice(-19), snapshot]);
        } catch {}
      }

      async function handleMutateCase(op, payload) {
        if (!project) return;
        const detailEdit = op === "update"
          && ["title", "priority", "precondition", "steps", "expected", "category"].some(k => Object.prototype.hasOwnProperty.call(payload || {}, k));
        if (op === "add" || op === "delete" || detailEdit) pushDesignUndoSnapshot();
        setBusy(true);
        try {
          await request({ action: "tcMutateDesignCase", projectId: project.id, op, ...payload });
          await loadState();
          if (op === "update") { setEditingCaseId(""); showToast("已保存用例修改（已标记「已手改」）"); }
          if (op === "add") {
            showToast("已新增用例");
            if (payload?.caseId) { setSelModule(String(payload.moduleName || "")); flashDesignCase(payload.caseId); }
          }
          if (op === "delete") { setEditingCaseId(""); showToast("已删除用例"); }
        } catch (err) {
          setError(err?.message || "更新用例失败。");
        } finally {
          setBusy(false);
        }
      }

      function flashDesignCase(caseId) {
        setDesignFlashCaseId(String(caseId || ""));
        window.setTimeout(() => {
          try {
            const el = document.getElementById("tc-case-row-" + caseId);
            if (el && el.scrollIntoView) el.scrollIntoView({ block: "center", behavior: "smooth" });
          } catch {}
        }, 120);
        window.setTimeout(() => setDesignFlashCaseId(prev => (prev === caseId ? "" : prev)), 2600);
      }

      function nextDesignCaseId() {
        let maxNum = 0;
        for (const mod of (project?.design?.modules || [])) {
          for (const item of (mod.cases || [])) {
            const hit = /^TC-(\d+)$/i.exec(String(item.id || ""));
            if (hit) maxNum = Math.max(maxNum, Number(hit[1]));
          }
        }
        return "TC-" + String(maxNum + 1).padStart(3, "0");
      }

      function handleOpenNewCaseModal(moduleName) {
        if (!project) return;
        const modules = project.design?.modules || [];
        setNewCaseDraft({
          caseId: nextDesignCaseId(),
          moduleName: String(moduleName || activeModObj?.name || modules[0]?.name || "核心功能"),
          title: "",
          priority: "P1",
          category: "功能",
          precondition: "",
          steps: "",
          expected: "",
        });
        setNewCaseOpen(true);
      }

      async function handleAddNewCase() {
        if (!project || addingCase) return;
        const draft = newCaseDraft;
        if (!String(draft.title || "").trim()) {
          setError("请填写用例标题。");
          return;
        }
        if (!String(draft.moduleName || "").trim()) {
          setError("请选择或填写所属模块。");
          return;
        }
        pushDesignUndoSnapshot();
        setAddingCase(true);
        setError("");
        try {
          await request({
            action: "tcMutateDesignCase",
            projectId: project.id,
            op: "add",
            moduleName: String(draft.moduleName).trim(),
            caseId: String(draft.caseId || "").trim(),
            title: String(draft.title).trim(),
            priority: draft.priority,
            category: draft.category,
            precondition: draft.precondition,
            steps: draft.steps,
            expected: draft.expected,
          });
          await loadState();
          setNewCaseOpen(false);
          setSelModule(String(draft.moduleName).trim());
          flashDesignCase(String(draft.caseId || "").trim());
          showToast("✅ 已新增用例 " + (String(draft.caseId || "").trim() || "") + "「" + String(draft.title).trim().slice(0, 20) + "」");
        } catch (err) {
          setError(err?.message || "新增用例失败。");
        } finally {
          setAddingCase(false);
        }
      }

      async function handleUndoDesign() {
        if (!project || designUndoStack.length === 0 || busy) return;
        const snapshot = designUndoStack[designUndoStack.length - 1];
        setBusy(true);
        try {
          const res = await request({ action: "tcRestoreDesignModules", projectId: project.id, modules: snapshot });
          if (res?.state) setTcState(res.state);
          else await loadState();
          setDesignUndoStack(prev => prev.slice(0, -1));
          setEditingCaseId("");
          showToast("↩ 已撤销上一步用例操作");
        } catch (err) {
          setError(err?.message || "撤销上一步失败。");
        } finally {
          setBusy(false);
        }
      }

      async function handleFetchRepoOverview() {
        if (!project) return;
        setRepoOverviewOpen(true);
        if (!repoOverviewData && project.git?.repoOverview) setRepoOverviewData({ ok: true, overview: project.git.repoOverview });
        setRepoOverviewLoading(true);
        try {
          const res = await request({ action: "tcFetchRepoOverview", projectId: project.id });
          if (res?.state) setTcState(res.state);
          setRepoOverviewData(res);
        } catch (err) {
          setRepoOverviewData({ ok: false, error: err?.message || "读取仓库全景失败。" });
        } finally {
          setRepoOverviewLoading(false);
        }
      }

      async function handlePushDefect(caseId) {
        if (!project || !caseId || pushingDefectId) return;
        setPushingDefectId(caseId);
        setError("");
        try {
          const res = await request({ action: "tcPushDefectIssue", projectId: project.id, caseId });
          if (res?.state) setTcState(res.state);
          if (res?.ok) {
            showToast(" 已推送缺陷单" + (res.defectNumber ? " #" + res.defectNumber : "") + "，已回写用例");
          } else {
            setError(res?.error || "推送缺陷失败。");
          }
        } catch (err) {
          setError(err?.message || "推送缺陷失败。");
        } finally {
          setPushingDefectId("");
        }
      }

      async function handleCopyInstallHint() {
        const hint = String(tcState?.readiness?.installHint || "pip install playwright && playwright install chromium");
        const ok = await copyTextToClipboard(hint);
        if (ok) showToast("已复制安装命令，粘贴到终端执行即可：" + hint);
        else setError("复制失败，请手动执行：" + hint);
      }

      function buildReviewReportMarkdown() {
        if (!project) return "";
        const lines = [];
        const reviewItems = Array.isArray(project.review?.items) ? project.review.items : [];
        const failedItems = reviewItems.filter(it => it.status === "failed");
        const total = reviewItems.length;
        const passed = reviewItems.filter(it => it.status === "passed").length;
        const passRate = total > 0 ? Math.round((passed / total) * 100) : 0;
        const delta = (project.review && project.review.passRateDelta !== null && project.review.passRateDelta !== undefined && Number.isFinite(Number(project.review.passRateDelta)))
          ? Number(project.review.passRateDelta) : null;
        const wbSummary = project.whitebox?.lastSummary || null;
        const wbTotal = Number(wbSummary?.total) || 0;
        const wbPassed = Number(wbSummary?.passed) || 0;
        const wbRate = wbTotal > 0 ? Math.round((wbPassed / wbTotal) * 100) : 0;
        const testTime = rvReport?.generatedAt || project.review?.lastReviewAt || project.updatedAt || new Date().toISOString();
        const shieldedCount = (typeof wbShielded !== "undefined" && Array.isArray(wbShielded)) ? wbShielded.length : 0;
        lines.push("# " + (project.meta?.name || "测试项目") + " · 测试汇报");
        lines.push("");
        lines.push("- 项目名称：" + (project.meta?.name || "-"));
        lines.push("- 测试时间：" + String(testTime).replace("T", " ").slice(0, 19));
        lines.push("- 被测地址：" + (project.env?.frontendUrl || "-"));
        lines.push("");
        lines.push("## ③ 白盒接口测试");
        lines.push("");
        lines.push("- 接口通过率：" + wbRate + "%（" + wbPassed + "/" + wbTotal + "）");
        lines.push("- 安全红线屏蔽：" + shieldedCount + " 个危险接口（永久屏蔽）");
        lines.push("");
        lines.push("## ④ 综合评审");
        lines.push("");
        lines.push("- 用例通过率：" + passRate + "%（" + passed + "/" + total + "）" + (delta === null ? "" : "，" + formatRateDeltaText(delta)));
        lines.push("- 失败用例：" + failedItems.length + " 条");
        if (failedItems.length > 0) {
          lines.push("");
          lines.push("### 失败用例清单");
          lines.push("");
          failedItems.forEach((it, index) => {
            lines.push((index + 1) + ". " + it.id + " " + (it.title || ""));
            if (it.error) lines.push(" - 失败原因：" + String(it.error).split(String.fromCharCode(10)).join(" ").slice(0, 300));
            if (it.attribution && it.attribution.cause) lines.push(" - 归因：" + String(it.attribution.cause).slice(0, 200));
            if (it.defectUrl) lines.push(" - 缺陷单：" + it.defectUrl);
          });
        }
        lines.push("");
        lines.push("---");
        lines.push("_本汇报由「智测工坊」自动生成_");
        return lines.join(String.fromCharCode(10));
      }

      async function handleCopyReportSummary() {
        if (!project) return;
        setCopyingReport(true);
        try {
          const markdown = buildReviewReportMarkdown();
          const ok = await copyTextToClipboard(markdown);
          if (ok) showToast(" 已复制测试汇报摘要，可直接粘贴到群聊或 PR");
          else setError("复制失败，请手动选择报告摘要内容复制。");
        } finally {
          setCopyingReport(false);
        }
      }

      async function handleConfirmDesign() {
        if (!project) return;
        setBusy(true);
        try {
          const res = await request({ action: "tcConfirmDesign", projectId: project.id });
          if (res?.state) setTcState(res.state);
          showToast("用例版本已确认，已进入 ③ 白盒门禁");
        } catch (err) {
          setError(err?.message || "确认用例失败。");
        } finally {
          setBusy(false);
        }
      }

      async function handleScanWhitebox() {
        if (!project || wbScanning) return;
        setWbScanning(true);
        setError("");
        setWbCheckedIds([]);
        setRvCheckedIds([]);
        setRvLoginError("");
        setRvGenMenuOpen(false);
        setRvRunMenuOpen(false);
        try {
          const res = await request({ action: "tcScanWhitebox", projectId: project.id });
          if (res?.state) setTcState(res.state);
          if (res?.runId) {
            const detail = await request(undefined, undefined, "?apiWhiteboxId=" + encodeURIComponent(res.runId)).catch(() => null);
            if (detail) setWbDetail(detail);
          }
          showToast(res?.detail || "接口扫描完成（只扫描源码，未发起业务请求）");
        } catch (err) {
          setError(err?.message || "扫描后端接口失败。");
        } finally {
          setWbScanning(false);
        }
      }

      async function handleRunWhitebox(opts = {}) {
        if (!project) return;
        setBusy(true);
        setError("");
        const endpointIds = Array.isArray(opts.endpointIds) ? opts.endpointIds : [];
        if (endpointIds.length > 0) setWbPendingEndpointIds(prev => [...new Set([...prev, ...endpointIds])]);
        try {
          const res = await request({ action: "tcRunWhitebox", projectId: project.id, ...opts });
          await loadState();
          if (res?.runId) {
            const d = await request(undefined, undefined, "?apiWhiteboxId=" + encodeURIComponent(res.runId)).catch(() => null);
            if (d) setWbDetail(d);
          }
          if (endpointIds.length > 0) {
            showToast("▶ 已开始测试 " + endpointIds.length + " 个接口（仅执行所选接口，安全红线已拦截删除类接口）");
          } else {
            showToast("▶ 已开始测试全部安全接口（已自动屏蔽删除类危险接口）");
          }
        } catch (err) {
          setError(err?.message || "启动白盒测试失败。");
        } finally {
          setBusy(false);
        }
      }

      async function handleOverrideGate() {
        if (!project) return;
        const reason = window.prompt("请输入手动放行白盒门禁的原因（将写入审计日志）：", "已知非核心接口问题，先验证主流程评审");
        if (reason === null) return;
        setBusy(true);
        try {
          const res = await request({ action: "tcOverrideGate", projectId: project.id, reason });
          if (res?.state) setTcState(res.state);
          showToast("已手动放行白盒门禁并写入审计，④ 评审已解锁");
        } catch (err) {
          setError(err?.message || "门禁放行失败。");
        } finally {
          setBusy(false);
        }
      }

      async function handleDebugSend() {
        if (!project) return;
        setBusy(true);
        setError("");
        try {
          let headers = {};
          try { headers = JSON.parse(debugForm.headers || "{}"); } catch {}
          const resp = await request({
            action: "tcDebugWhiteboxApi",
            projectId: project.id,
            runId: project.links.whiteboxRunId,
            method: debugForm.method,
            path: debugForm.path,
            headers,
            body: debugForm.body,
          });
          setDebugResp(resp);
        } catch (err) {
          setError(err?.message || "单接口调试失败。");
        } finally {
          setBusy(false);
        }
      }

      async function handleDiagnoseWbCase(caseId) {
        if (!project?.links?.whiteboxRunId || !caseId) return;
        setDiagLoading(true);
        try {
          const res = await request({ action: "diagnoseApiWhiteboxCase", id: project.links.whiteboxRunId, caseId });
          setDiagMap(prev => ({ ...prev, [caseId]: res }));
        } catch (err) {
          setError(err?.message || "DeepSeek 源码定位失败。");
        } finally {
          setDiagLoading(false);
        }
      }

      async function handleCancelRun() {
        if (!project) return;
        setBusy(true);
        setStopping(true);
        setError("");
        try {
          const res = await request({ action: "tcCancelRun", projectId: project.id });
          if (res?.state) setTcState(res.state);
          setGeneratingCases(false);
          setRvGenerating(false);
          setRvExecuting(false);
          setRvReporting(false);
          setWbScanning(false);
          setScanningPages(false);
          setRunJustStopped(true);
          window.setTimeout(() => setRunJustStopped(false), 1600);
          showToast(res?.detail || " 已手动停止，已完成的部分成果已保留。");
        } catch (err) {
          setError(err?.message || "停止任务失败。");
        } finally {
          setBusy(false);
          setStopping(false);
        }
      }

      async function openCommitModal() {
        if (!project) return;
        try {
          const data = await request(undefined, undefined, "?testCenterGitChanges=1&projectId=" + encodeURIComponent(project.id));
          setCommitData(data);
          setCommitMsg(data?.defaultMessage || "");
          const firstBind = (project.git?.bindings || [])[0];
          setCommitBranch(firstBind?.branch || ("test-center/" + ((project.meta.name || "app").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || ("project-" + String(project.id || "").slice(-6)))));
          setCommitTargetDir(firstBind?.targetDir || "tests/test-center");
          setCommitKinds(["cases", "reports", "specs"]);
          setCommitLogs([]);
          setCommitOpen(true);
        } catch (err) {
          setError(err?.message || "读取待提交变更失败。");
        }
      }

      async function handleCommitGit(runGitCommit, runGitPush = false) {
        if (!project) return;
        setBusy(true);
        try {
          const res = await request({
            action: "tcCommitGit",
            projectId: project.id,
            message: commitMsg,
            branch: commitBranch,
            targetDir: commitTargetDir,
            kinds: commitKinds,
            runGitCommit,
            runGitPush,
          });
          if (res?.state) setTcState(res.state);
          setCommitLogs(Array.isArray(res?.logs) ? res.logs : [res?.detail || "完成"]);
          showToast(res?.detail || "已同步测试资产到仓库");
        } catch (err) {
          setError(err?.message || "提交失败。");
        } finally {
          setBusy(false);
        }
      }

      async function openSettingsModal(tab = "models") {
        setSettingsTab(tab);
        setSettingsOpen(true);
        try {
          const pool = await request(undefined, undefined, "?harnessModels=1&fast=1");
          setModelPool(pool);
        } catch {}
        void loadRuntimeStatus();
      }

      // 读取运行环境状态；安装中时由轮询驱动，直到 running 结束
      async function loadRuntimeStatus() {
        try {
          const info = await request({ action: "tcRuntimeStatus" });
          if (info && !info.error) setRuntimeInfo(info);
          return info;
        } catch { return null; }
      }

      // 一键安装：后端是后台作业，这里按 2 秒轮询刷新日志与状态
      async function startRuntimeInstall(force = false) {
        if (runtimeBusy) return;
        setRuntimeBusy(true);
        try {
          await request({ action: "tcSetupRuntime", force: Boolean(force) });
          showToast("已开始安装运行环境，过程可能持续几分钟");
          const tick = async () => {
            const info = await loadRuntimeStatus();
            if (info && info.install && info.install.running) { setTimeout(() => void tick(), 2000); return; }
            setRuntimeBusy(false);
            if (info && info.install && info.install.ok) showToast("运行环境已就绪");
            else if (info && info.install && info.install.error) showToast("安装失败：" + info.install.error);
          };
          setTimeout(() => void tick(), 1500);
        } catch (err) {
          setRuntimeBusy(false);
          setError(err?.message || "启动运行环境安装失败。");
        }
      }

      async function handleScanPages(autoOpenModal = true) {
        if (!project) return;
        setScanningPages(true);
        setError("");
        try {
          const res = await request({ action: "tcScanPages", projectId: project.id });
          if (res?.state) setTcState(res.state);
          const pages = res?.scannedPages || [];
          const defPicked = pages.filter(p => p.defaultChecked).map(p => p.name);
          setGenPickedMods(defPicked.length > 0 ? defPicked : pages.map(p => p.name));
          showToast(`已扫描发现 ${pages.length} 个前端页面与业务模块`);
        } catch (err) {
          setError(err?.message || "扫描项目页面失败。");
        } finally {
          setScanningPages(false);
        }
      }

      async function handleOpenGenModal() {
        if (!project) return;
        setDesignView("generate");
        const existing = project.design?.scannedPages || [];
        if (existing.length === 0) {
          await handleScanPages(false);
        } else {
          const defPicked = existing.filter(p => p.defaultChecked).map(p => p.name);
          setGenPickedMods(defPicked.length > 0 ? defPicked : existing.map(p => p.name));
        }
      }

      async function handleGenerateCases() {
        if (!project) return;
        if (genPickedMods.length === 0) {
          setError("请至少勾选 1 个需要生成用例的页面或模块。");
          return;
        }
        setGeneratingCases(true);
        setGenAgentStep(1);
        setError("");
        setDesignLogs([]);
        setDesignPageStates({});
        setDesignGenDone(null);
        try {
          const res = await request({
            action: "tcGenerateCases",
            projectId: project.id,
            selectedModules: genPickedMods,
            mode: project.policy.designMode,
            focusPrompt: genFocusPrompt,
          });
          if (res?.state) setTcState(res.state);
          if (genPickedMods[0]) setSelModule(genPickedMods[0]);
          const finalLogs = res?.streamLogs || (res?.project && res.project.design && res.project.design.lastGenLog ? res.project.design.lastGenLog.streamLogs : []) || [];
          const finalStates = res?.pageStates || (res?.project && res.project.design && res.project.design.lastGenLog ? res.project.design.lastGenLog.pageStates : {}) || {};
          setDesignLogs(finalLogs);
          setDesignPageStates(finalStates);
          setDesignGenDone({ addedTotal: Number(res?.addedTotal) || 0 });
          setDesignJustDone(true);
          window.setTimeout(() => setDesignJustDone(false), 1200);
          setGenFocusPrompt("");
          if (res?.stopped) {
            showToast(res.detail || " 已手动停止用例生成，已完成的部分与历史用例已保留。");
          } else {
            showToast(" 已为 " + (res?.selectedCount || genPickedMods.length) + " 个页面/模块生成 " + (res?.addedTotal || 0) + " 条测试用例！");
          }
        } catch (err) {
          setError(err?.message || "生成测试用例失败。");
        } finally {
          setGeneratingCases(false);
          setGenAgentStep(0);
        }
      }

      async function handleGenerateReviewCode(autoExecute = false, options = {}) {
        if (!project) return;
        const pendingOnly = options && options.pendingOnly === true;
        const caseIds = Array.isArray(options.caseIds) && options.caseIds.length > 0 ? options.caseIds : undefined;
        setRvGenerating(true);
        setError("");
        try {
          const res = await request({
            action: "tcGenerateReviewCode",
            projectId: project.id,
            scope: project.review?.scope || "all",
            mode: project.policy.reviewMode,
            autoExecute: autoExecute,
            pendingOnly: pendingOnly,
            caseIds: caseIds,
          });
          if (res?.state) setTcState(res.state);
          setSpecDirty(false);
          if (res?.stopped) {
            showToast(res.detail || " 已手动停止生成代码，已完成的部分与历史结果已保留。");
          } else if (pendingOnly) {
            showToast(" 已仅补充生成新增用例代码，历史已生成/已跑通结果与录屏完整保留");
          } else if (autoExecute) {
            showToast(" 已生成测试代码并完成综合评审（通过 " + (res?.passCount ?? 0) + "/" + (res?.total ?? 0) + "）");
          } else {
            showToast(" 已生成 " + (res?.generatedCount || 0) + " 条 Playwright 测试脚本（可在线检查/修改后点运行评审）");
          }
        } catch (err) {
          setError(err?.message || "生成评审测试代码失败。");
        } finally {
          setRvGenerating(false);
        }
      }

      async function handleRunReviewCases(caseIds = undefined) {
        if (!project) return;
        setRvExecuting(true);
        setError("");
        setRvLoginError("");
        try {
          const res = await request({
            action: "tcRunReviewCases",
            projectId: project.id,
            caseIds,
          });
          if (res?.state) setTcState(res.state);
          if (res?.stopped) {
            showToast(res.detail || " 已手动停止综合评审，已完成的部分与历史录屏已保留。");
          } else {
            const loginNote = res?.loginConfig && res.loginConfig.corrected
              ? "；登录路径已自动修正为 " + res.loginConfig.path + "（" + res.loginConfig.source + "）"
              : "";
            showToast(caseIds
              ? "✓ 单条重跑完成（当前总通过 " + (res?.passCount ?? 0) + "/" + (res?.total ?? 0) + "）" + loginNote
              : "✓ 综合评审执行完成：通过 " + (res?.passCount ?? 0) + " / 共 " + (res?.total ?? 0) + " 条" + loginNote);
          }
        } catch (err) {
          const msg = err?.message || "执行综合评审失败。";
          if (/登录配置|登录路径|登录探测|登录接口/.test(msg)) setRvLoginError(msg);
          setError(msg);
        } finally {
          setRvExecuting(false);
        }
      }

      async function handleGenerateReviewReport() {
        if (!project || rvReporting) return;
        setRvReporting(true);
        setError("");
        try {
          const res = await request({ action: "tcGenerateReviewReport", projectId: project.id });
          if (res?.state) setTcState(res.state);
          if (res?.report) {
            setReportModalOpen(true);
            const sum = res.report.summary || {};
            showToast(` 评审报告已生成并保存（通过率 ${sum.passRate ?? 0}% · 通过 ${sum.passed ?? 0}/${sum.total ?? 0}）`);
          }
        } catch (err) {
          const msg = String(err?.message || "");
          setError(/操作不受支持|未知操作/.test(msg)
            ? "当前后端服务仍是旧版本（未注册「生成评审报告」接口），请重启 dsh web / 桌面端后刷新页面再试。"
            : (msg || "生成评审报告失败。"));
        } finally {
          setRvReporting(false);
        }
      }

      async function handleSaveSpec(andRerun = false, restoreAi = false) {
        if (!project || !rvSelCaseId) return;
        setBusy(true);
        if (andRerun) setRvExecuting(true);
        setError("");
        try {
          const res = await request({
            action: "tcSaveReviewSpec",
            projectId: project.id,
            caseId: rvSelCaseId,
            code: specDraft,
            andRerun,
            restoreAi,
          });
          if (res?.state) setTcState(res.state);
          setSpecDirty(false);
          if (restoreAi) {
            showToast("已还原为 AI 初始测试代码");
          } else if (andRerun) {
            showToast("✓ 已保存修改并完成单条重跑（其余用例结果保留不变）");
          } else {
            showToast("已保存测试代码（重新生成时将保留你的人工修改）");
          }
        } catch (err) {
          setError(err?.message || "保存/重跑测试代码失败。");
        } finally {
          setRvExecuting(false);
          setBusy(false);
        }
      }

      async function handleAiFixSpec(caseId) {
        if (!project || !caseId) return;
        setRvExecuting(true);
        setError("");
        let timer = null;
        try {
          const res = await Promise.race([
            request({ action: "tcAiFixReviewSpec", projectId: project.id, caseId }),
            new Promise((_, reject) => {
              timer = window.setTimeout(() => reject(new Error("AI 修复超时（60 秒）：请检查模型配置或网络后重试；本次修复状态已自动释放。")), 60_000);
            }),
          ]);
          if (res?.state) setTcState(res.state);
          setSpecDirty(false);
          showToast(res?.detail || "AI 已修复脚本并开始自动重跑，可在顶部状态栏停止。");
        } catch (err) {
          setError(err?.message || "AI 修复测试代码失败。");
          showToast(err?.message || "AI 修复失败，已释放修复状态。");
        } finally {
          if (timer) window.clearTimeout(timer);
          setRvExecuting(false);
        }
      }

      if (loading) {
        return h("div", { "data-dumate-tc": true, style: { display: "grid", placeItems: "center", height: "100%" } },
          h("style", null, tcStyles),
          h("div", { style: { color: "#4B5563", fontSize: "13px" } }, error || "正在加载智测工坊工作台…"));
      }

      if (!project || !cfgDraft) {
        return h("div", { "data-dumate-tc": true, style: { display: "grid", placeItems: "center", height: "100%", padding: "24px" } },
          h("style", null, tcStyles),
          h("div", { className: "tc-card", style: { maxWidth: "460px", width: "100%", padding: "28px 24px", textAlign: "center", display: "grid", gap: "12px" } },
            h("div", { style: { fontSize: "34px" } }, ""),
            h("h2", { style: { margin: 0, fontSize: "17px" } }, "当前暂无测试项目"),
            h("p", { style: { margin: 0, fontSize: "13px", color: "#4B5563" } }, "欢迎使用智测工坊（全流程 QA）。当前没有测试项目，点击下方按钮新建一个本地被测项目即可开始 ① 配置 → ② 设计 → ③ 白盒 → ④ 评审 全流程。"),
            h("div", { style: { display: "flex", justifyContent: "center", gap: "6px", flexWrap: "wrap", marginTop: "2px" } },
              [["hasModel", "① 模型配置"], ["hasPython", "② 浏览器环境"], ["hasProject", "③ 测试项目"]].map(item => {
                const ok = Boolean(tcState?.readiness && tcState.readiness[item[0]]);
                return h("span", {
                  key: item[0],
                  style: {
                    display: "inline-flex", alignItems: "center", gap: "5px", padding: "2px 9px", borderRadius: "999px",
                    background: ok ? "#ecfdf3" : "#fff", border: "1px solid " + (ok ? "#d1fadf" : "#E5E7EB"),
                    color: ok ? "#15803D" : "#b54708", fontWeight: 700, fontSize: "11.5px",
                  },
                }, (ok ? "● " : "○ ") + item[1]);
              })),
            h("div", { style: { display: "flex", justifyContent: "center", gap: "8px", flexWrap: "wrap", marginTop: "6px" } },
              h("button", { type: "button", className: "tc-btn pri", onClick: () => void handleQuickCreateProject() }, "＋ 新建测试项目"),
              tcState?.readiness && !tcState.readiness.hasModel && h("button", {
                type: "button", className: "tc-btn",
                style: { background: "#DBEAFE", color: "#1D4ED8", borderColor: "#c4b5fd", fontWeight: 700 },
                onClick: () => void openSettingsModal("models"),
              }, "去配置模型 →"),
              tcState?.readiness && !tcState.readiness.hasPython && h("button", {
                type: "button", className: "tc-btn",
                onClick: () => void handleCopyInstallHint(),
              }, " 复制安装命令"))),
          newProjOpen && h("div", { className: "tc-modal-bg", onClick: () => setNewProjOpen(false) },
            h("form", { className: "tc-modal", style: { maxWidth: "560px" }, onClick: e => e.stopPropagation(), onSubmit: handleCreateProject },
              h("div", { className: "tc-ch" },
                h("h3", null, "＋ 新建测试项目"),
                h("button", { type: "button", className: "tc-btn sm", style: { marginLeft: "auto" }, onClick: () => setNewProjOpen(false) }, "关闭")),
              h("div", { className: "tc-cb", style: { display: "grid", gap: "10px", overflowY: "auto" } },
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "项目名称 *",
                  h("input", { className: "tc-in", required: true, placeholder: "如 我的网站 / 管理后台", value: np.name, onChange: e => setNp({ ...np, name: e.target.value }) })),
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "本地源码目录 *",
                  h("input", { className: "tc-in tc-mono", required: true, placeholder: "如 D:\\projects\\my-web-app", value: np.sourceDir, onChange: e => setNp({ ...np, sourceDir: e.target.value }) })),
                h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" } },
                  h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                    "前端 URL *",
                    h("input", { className: "tc-in", required: true, value: np.frontendUrl, onChange: e => setNp({ ...np, frontendUrl: e.target.value }) })),
                  h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                    "后端 URL",
                    h("input", { className: "tc-in", value: np.backendUrl, onChange: e => setNp({ ...np, backendUrl: e.target.value }) })))),
              h("div", { className: "tc-ch", style: { justifyContent: "flex-end", borderTop: "1px solid #EEF2F7", borderBottom: 0 } },
                h("button", { type: "button", className: "tc-btn", onClick: () => setNewProjOpen(false) }, "取消"),
                h("button", { type: "submit", className: "tc-btn pri", disabled: busy }, "创建并进入 ① 配置")))));
      }

      const gate = project.whitebox?.gate || { status: "pending", unlocked: false, label: "待白盒验证" };
      const wbScanActive = tcState?.activeRun && tcState.activeRun.stage === "whitebox_scan" ? tcState.activeRun : null;
      const wbScanPct = Math.max(0, Math.min(100, Number(wbScanActive?.progress) || (wbScanning ? 15 : 0)));
      const wbScanDetail = wbScanActive?.detail || (wbScanning ? "正在扫描后端源码接口路由与参数…" : "");
      const wbRunning = Boolean(wbDetail?.execStatus?.running || (tcState?.activeRun && tcState.activeRun.stage === "whitebox"));
      const wbExec = wbDetail?.execStatus || null;
      const wbActive = tcState?.activeRun && tcState.activeRun.stage === "whitebox" ? tcState.activeRun : null;
      const wbExecCompleted = Number(wbExec?.completed || 0);
      const wbExecTotal = Number(wbExec?.total || 0);
      const wbExecPct = wbActive
        ? Math.max(0, Math.min(100, Number(wbActive.progress) || 0))
        : (wbExec?.percent != null
          ? Math.max(0, Math.min(100, Number(wbExec.percent) || 0))
          : (wbExecTotal > 0 ? Math.round((wbExecCompleted / wbExecTotal) * 100) : 0));
      const wbExecDetail = wbActive?.detail
        || wbExec?.currentLabel
        || wbExec?.currentPath
        || wbExec?.detail
        || (wbRunning ? "正在启动浏览器与接口测试…" : "");
      const wbLiveSummary = wbDetail?.resultsData?.summary || null;
      const wbResultSummary = wbLiveSummary || project.whitebox?.lastSummary || null;
      const rvRunning = Boolean(rvDetail?.running || rvDetail?.status === "running");
      const activeRunLive = Boolean(tcState?.activeRun && Number(tcState.activeRun.progress) < 100);
      const anyRunning = Boolean(activeRunLive || generatingCases || rvGenerating || rvExecuting || rvReporting || wbRunning || rvRunning);
      const activeTaskLabel = (activeRunLive ? tcState.activeRun.label : '')
        || (generatingCases ? "AI 生成测试用例" : rvGenerating ? "AI 生成测试代码" : rvExecuting ? "执行综合评审" : rvReporting ? "生成评审报告" : wbRunning ? "白盒接口测试" : "任务");
      const activeTaskPct = activeRunLive
        ? Math.max(0, Math.min(100, Number(tcState.activeRun.progress) || 0))
        : (generatingCases ? designDisplayPct : rvExecuting ? reviewRunProgress.pct : rvGenerating ? reviewCodeProgress.pct : rvReporting ? reviewReportProgress.pct : wbRunning ? wbExecPct : 0);
      const runPillPct = tcState?.activeRun
        ? Math.max(0, Math.min(100, Number(tcState.activeRun.progress) || 0))
        : (wbDetail?.execStatus?.percent != null
          ? Math.max(0, Math.min(100, Number(wbDetail.execStatus.percent) || 0))
          : 45);
      const wbSum = project.whitebox?.lastSummary;
      const rvSum = project.review?.summary;

      const stageItems = [
        {
          id: "config", num: "①", name: "配置",
          cls: project.env.frontendUrl && project.env.backendUrl ? "s-done" : "s-wait",
          meta: (project.env.backendUrl || "未配地址").replace(/^https?:\/\//, ""),
        },
        {
          id: "design", num: "②", name: "设计",
          cls: project.design.confirmedVersion > 0
            ? (project.design.dirtyAfterConfirm ? "s-wait" : "s-done")
            : (project.design.totalCases > 0 ? "s-wait" : ""),
          meta: project.design.totalCases > 0
            ? (project.design.totalCases + " 条" + (project.design.confirmedVersion ? " · v" + project.design.confirmedVersion : " · 待确认"))
            : "尚未生成用例",
        },
        {
          id: "whitebox", num: "③", name: "白盒",
          cls: wbRunning ? "s-run"
            : gate.status === "blocked" ? "s-blocked"
            : gate.status === "passed" ? "s-done"
            : gate.status === "warn" || gate.status === "overridden" ? "s-warn" : "",
          meta: wbRunning ? "并发执行中…" : gate.label,
        },
        {
          id: "review", num: "④", name: "评审",
          cls: !gate.unlocked ? "s-locked"
            : rvRunning ? "s-run"
            : rvSum?.failed > 0 ? "s-blocked"
            : rvSum?.total > 0 ? "s-done" : "",
          meta: !gate.unlocked ? " 白盒门禁锁定"
            : rvRunning ? "评审执行中…"
            : rvSum ? (`通过 ${rvSum.passed}/${rvSum.total}`) : "等待评审",
        },
      ];

      const allSafetyKws = [...(tcState.builtinSafetyKeywords || []), ...(project.safety?.customKeywords || [])];
      const debugBlockedReason = (() => {
        const m = String(debugForm.method || "").toUpperCase();
        if (m === "DELETE") return "内置安全红线：禁止发送 DELETE 请求";
        const lower = String(debugForm.path || "").toLowerCase();
        for (const kw of allSafetyKws) {
          if (kw && kw.toUpperCase() !== "DELETE" && lower.includes(kw.toLowerCase())) {
            return `安全红线拦截：路径命中「${kw}」`;
          }
        }
        return "";
      })();

      const wbEndpoints = wbDetail?.catalog?.endpoints || [];
      const wbShielded = wbEndpoints.filter(ep => ep.destructive || ep.shielded || String(ep.method || "").toUpperCase() === "DELETE");
      const wbShieldedCount = wbShielded.length || Number(wbResultSummary?.shieldedCount) || 0;
      const wbCases = wbDetail?.casesData?.cases || wbDetail?.cases?.cases || [];
      const wbResultsById = new Map(((wbDetail?.resultsData?.results || wbDetail?.results?.results || [])).map(r => [r.caseId || r.id, r]));
      const wbIsShieldedEndpoint = ep => Boolean(ep && (ep.destructive || ep.shielded || String(ep.method || "").toUpperCase() === "DELETE"));
      const wbSafeEndpoints = wbEndpoints.filter(ep => !wbIsShieldedEndpoint(ep));
      const wbResultPassed = r => Boolean(r && (r.passed === true || r.status === "passed"));
      const wbResultSkipped = r => Boolean(r && (r.skipped === true || r.status === "skipped"));
      const wbResultFailed = r => Boolean(r && (r.status === "failed" || (!wbResultPassed(r) && !wbResultSkipped(r))));
      const wbEndpointOutcome = ep => {
        const epCases = wbCases.filter(c => c.endpointId === ep.id);
        const results = epCases.map(c => wbResultsById.get(c.id)).filter(Boolean);
        const failed = results.find(wbResultFailed);
        const passed = results.find(wbResultPassed);
        if (failed) return { status: "failed", result: failed };
        if (passed) return { status: "passed", result: passed };
        if (epCases.length > 0) return { status: "untested", result: null };
        return { status: "untested", result: null };
      };
      const wbFailedEndpoints = wbSafeEndpoints.filter(ep => wbEndpointOutcome(ep).status === "failed");
      const wbPassedEndpoints = wbSafeEndpoints.filter(ep => wbEndpointOutcome(ep).status === "passed");
      const wbCheckedSafeIds = wbCheckedIds.filter(id => wbSafeEndpoints.some(ep => ep.id === id));


      const wbModules = [...new Set(wbEndpoints.map(e => e.controller || e.module || "默认").filter(Boolean))];
      const filteredWbEndpoints = wbEndpoints.filter(ep => {
        const isShield = Boolean(ep.destructive || ep.shielded || String(ep.method || "").toUpperCase() === "DELETE");
        if (wbFilter === "shielded" && !isShield) return false;
        if (wbFilter === "fe" && !ep.frontendCalled && !(ep.frontendCallSites?.length > 0)) return false;
        if (wbFilter === "failed") {
          const epCases = wbCases.filter(c => c.endpointId === ep.id);
          const hasFail = epCases.some(c => wbResultFailed(wbResultsById.get(c.id)));
          if (!hasFail) return false;
        }
        if (wbModFilter !== "all" && (ep.controller || ep.module || "默认") !== wbModFilter) return false;
        if (wbSearch.trim()) {
          const q = wbSearch.trim().toLowerCase();
          if (!`${ep.method} ${ep.path} ${ep.summary || ""} ${ep.controller || ""}`.toLowerCase().includes(q)) return false;
        }
        return true;
      });
      const activeWbEp = wbEndpoints.find(e => e.id === wbSelApiId) || filteredWbEndpoints[0] || null;
      const activeWbCases = activeWbEp ? wbCases.filter(c => c.endpointId === activeWbEp.id) : [];
      const wbActiveOutcome = activeWbEp ? wbEndpointOutcome(activeWbEp) : null;
      const wbActiveResult = activeWbEp ? (activeWbCases.map(c => wbResultsById.get(c.id)).find(Boolean) || null) : null;

      const designModules = project.design?.modules || [];
      const activeModObj = designModules.find(m => m.name === selModule) || designModules[0] || null;

      const rvCases = (project.review?.items?.length > 0) ? project.review.items : extractRvCases(rvDetail);
      const rvCards = Array.isArray(project.review?.caseCards) && project.review.caseCards.length > 0
        ? project.review.caseCards
        : rvCases.map(c => ({ ...c, caseId: c.id, pageName: c.moduleName || '评审用例', hasScript: Boolean(c.code), status: c.status || 'ready' }));
      const rvFailedCases = rvCards.filter(c => c.status === "failed" || c.passed === false);
      const rvPassedCases = rvCards.filter(c => c.status === "passed" || c.passed === true);
      const rvUnrunCases = rvCards.filter(c => c.status !== "passed" && c.status !== "failed" && c.passed !== true && c.passed !== false);
      const rvScriptCases = rvCases;
      const rvFailedIds = rvScriptCases.filter(c => c.status === "failed" || c.passed === false).map(c => c.id);
      const rvUnrunIds = rvScriptCases.filter(c => c.status !== "passed" && c.status !== "failed" && c.passed !== true && c.passed !== false).map(c => c.id);
      const rvPendingCodeCount = Number(project?.review?.pendingCodeCount) || rvCards.filter(c => !c.hasScript).length;
      const rvUnrunCount = Number(project?.review?.unrunCount) || rvScriptCases.filter(c => !['passed', 'failed'].includes(c.status)).length;
      const rvStatusCases = rvStatusFilter === "failed" ? rvFailedCases : rvStatusFilter === "passed" ? rvPassedCases : rvStatusFilter === "unrun" ? rvUnrunCases : rvCards;
      const rvLowerQuery = rvSearch.trim().toLowerCase();
      const rvVisibleCases = rvStatusCases
        .filter(c => !rvLowerQuery || (String(c.id) + " " + String(c.title || c.name || "") + " " + String(c.pageName || c.moduleName || "")).toLowerCase().includes(rvLowerQuery))
        .slice()
        .sort((a, b) => Number((b.status === "failed" || b.passed === false)) - Number((a.status === "failed" || a.passed === false)));
      const activeRvCase = rvCards.find(c => c.id === rvSelCaseId) || rvCards[0] || null;
      const rvTotal = rvCards.length || rvSum?.total || 0;
      const rvPassed = rvPassedCases.length || rvSum?.passed || 0;
      const rvReviewed = Number(project?.review?.reviewedCount) || (rvPassedCases.length + rvFailedCases.length);
      const rvScriptCount = Number(project?.review?.scriptCount) || rvCases.filter(c => c.code).length;
      const rvDesignPages = Number(project?.review?.designPages) || project.design?.coverage?.generatedPages || 0;
      const rvCurrentPassRate = rvReviewed > 0 ? Math.round((rvPassed / rvReviewed) * 100) : 0;
      const rvGeneratingActive = Boolean(rvGenerating || (tcState?.activeRun && tcState.activeRun.stage === "review_code"));
      const rvExecutingActive = Boolean(rvExecuting || rvRunning || (tcState?.activeRun && tcState.activeRun.stage === "review_run"));
      const rvGenerateLabel = rvGeneratingActive
        ? " 生成中 " + reviewCodeProgress.pct + "%"
        : (rvPendingCodeCount > 0 && rvScriptCount > 0
            ? " 补充生成新增代码 (" + rvPendingCodeCount + " 条)"
            : (rvPendingCodeCount > 0 ? " 生成测试代码 (" + rvPendingCodeCount + " 条)"
              : (rvScriptCount > 0 ? "↻ 重新生成全部代码" : " 生成测试代码")));
      const rvRunLabel = rvExecutingActive ? " 评审中 " + reviewRunProgress.pct + "%" : "▶ 运行评审 ▾";
      const rvPassRateDelta = (project.review && project.review.passRateDelta !== null && project.review.passRateDelta !== undefined && Number.isFinite(Number(project.review.passRateDelta)))
        ? Number(project.review.passRateDelta)
        : null;
      const rvTrendText = formatRateDeltaText(rvPassRateDelta);
      const readiness = tcState?.readiness || null;
      const readinessMissing = Boolean(readiness && (!readiness.hasModel || !readiness.hasPython || !readiness.hasProject));

      const nextCta = activeStage === "config"
        ? { label: "保存，进入 ② 设计 →", onClick: () => void saveConfigAndMaybeNext(true) }
        : activeStage === "design"
          ? ((project.design?.totalCases || 0) === 0
              ? { label: " 第一步：扫描页面并生成用例", onClick: () => void handleOpenGenModal() }
              : { label: "确认用例，进入 ③ 白盒 →", onClick: () => void handleConfirmDesign() })
          : activeStage === "whitebox"
            ? (gate.unlocked
              ? { label: "门禁已放行，进入 ④ 评审 →", onClick: () => void setStage("review") }
              : { label: "▶ 运行白盒门禁测试", onClick: () => void handleRunWhitebox() })
            : (rvCases.length === 0
              ? { label: ` 生成测试代码 (${project.design?.checkedCases || 0} 条)`, onClick: () => void handleGenerateReviewCode(false) }
              : { label: `▶ 运行评审 (${rvCases.length} 条)`, onClick: () => void handleRunReviewCases() });

      return h("div", { "data-dumate-tc": true },
        h("style", null, tcStyles),
        h("input", {
          ref: templateFileRef, type: "file", accept: ".csv,.xlsx", style: { display: "none" },
          onChange: e => {
            const f = e.target.files && e.target.files[0];
            e.target.value = "";
            if (f) void handleCaseTemplateFile(f);
          },
        }),

        // ================= 1. TOP BAR (52px) =================
        h("header", { className: "tc-top tc-top-v2", style: { height: "40px", padding: "0 8px", gap: "6px" } },
          h("button", {
            type: "button", className: "tc-pswitch" + (switcherOpen ? " open" : ""),
            style: { height: "28px", padding: "0 6px", gap: "6px", borderRadius: "4px", maxWidth: "240px" },
            onClick: () => { setSwitcherOpen(v => !v); setStageMenuOpen(false); setMoreOpen(false); },
          },
            h("span", { className: "tc-pav", style: { width: "20px", height: "20px", borderRadius: "4px", fontSize: "10px", background: project.color || "#2563EB" } }, (project.meta.name || "P").slice(0, 1).toUpperCase()),
            h("span", { style: { fontSize: "12px", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, project.meta.name || "未命名项目"),
            h("span", { style: { color: "#9CA3AF", fontSize: "9px" } }, "▾")),
          h("span", { className: "tc-vsep", style: { height: "16px" } }),
          h("div", { style: { position: "relative" } },
            h("button", {
              type: "button", className: "tc-tbtn",
              style: { height: "28px", padding: "0 8px", fontSize: "12px", fontWeight: 600 },
              onClick: () => { setStageMenuOpen(v => !v); setSwitcherOpen(false); setMoreOpen(false); },
            }, ({ config: "① 配置", design: "② 设计", whitebox: "③ 白盒", review: "④ 评审" }[activeStage] || "阶段") + " ▾"),
            stageMenuOpen && h("div", { className: "tc-pop", style: { top: "32px", left: 0, width: "260px", padding: "4px" } },
              stageItems.map(st => h("button", {
                key: st.id, type: "button",
                style: { width: "100%", height: "30px", display: "flex", alignItems: "center", gap: "8px", padding: "0 8px", border: 0, borderRadius: "4px", background: activeStage === st.id ? "#EFF6FF" : "transparent", cursor: "pointer", textAlign: "left", fontSize: "12px", color: activeStage === st.id ? "#1D4ED8" : "#374151" },
                onClick: () => { setStageMenuOpen(false); void setStage(st.id); },
              },
                h("span", { style: { width: "6px", height: "6px", borderRadius: "50%", background: st.cls === "s-done" ? "#16A34A" : st.cls === "s-blocked" ? "#DC2626" : st.cls === "s-locked" ? "#9CA3AF" : "#D97706", flex: "none" } }),
                h("span", { style: { fontWeight: activeStage === st.id ? 700 : 500, minWidth: "64px" } }, st.num + " " + st.name),
                h("span", { style: { color: "#6B7280", fontSize: "11px", marginLeft: "auto", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "120px" } }, st.meta))))),
          h("div", { style: { flex: 1, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: "10px", overflow: "hidden" } },
            anyRunning
              ? h(Fragment, null,
                  h("span", { style: { fontSize: "11.5px", color: "#2563EB", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "240px" } }, activeTaskLabel),
                  h("div", { className: "tc-pct", style: { width: "110px", height: "6px", borderRadius: "99px", background: "#E5E7EB", overflow: "hidden", flex: "none", display: "block", padding: 0 } },
                    h("div", { style: { width: Math.max(4, Math.min(100, Number(activeTaskPct) || 0)) + "%", height: "100%", background: "#2563EB", borderRadius: "99px", transition: "width .25s ease" } })),
                  h("span", { style: { fontSize: "11.5px", color: "#1D4ED8", fontWeight: 700, whiteSpace: "nowrap", flex: "none", fontVariantNumeric: "tabular-nums" } }, (Number(activeTaskPct) || 0) + "%"),
                  h("button", {
                    type: "button", className: "tc-btn sm danger", disabled: stopping,
                    style: { height: "24px", padding: "0 10px", fontSize: "11px", background: "#fff", color: "#DC2626", borderColor: "#DC2626", fontWeight: 700, flex: "none", whiteSpace: "nowrap" },
                    onClick: () => void handleCancelRun(),
                  }, stopping ? "正在停止…" : "停止"))
              : h("span", { style: { fontSize: "11.5px", color: "#4B5563", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } },
                  activeStage === "config"
                    ? "环境 " + ((project.env.frontendUrl || "未配置").replace(/^https?:\/\//, "") + " · " + (project.env.username || "匿名"))
                    : activeStage === "design"
                      ? project.design.totalCases + " 条用例 · 覆盖 " + (project.design.coverage?.generatedPages || designModules.filter(m => (m.cases || []).length > 0).length) + " 页"
                      : activeStage === "whitebox"
                        ? "通过 " + wbPassedEndpoints.length + "/" + wbSafeEndpoints.length + " · 失败 " + wbFailedEndpoints.length
                        : "通过 " + rvPassed + "/" + rvTotal + " · 失败 " + rvFailedCases.length)),
          h("div", { style: { display: "flex", alignItems: "center", gap: "4px", flex: "none" } },
            activeStage === "review"
              ? h(Fragment, null,
                  h("div", { style: { position: "relative" } },
                    h("button", { type: "button", className: "tc-btn sm pri", disabled: busy || rvGeneratingActive || rvExecutingActive, onClick: () => setRvGenMenuOpen(v => !v) },
                      rvGeneratingActive ? "生成中…" : "重新生成代码 ▾"),
                    rvGenMenuOpen && h("div", { className: "tc-pop", style: { top: "32px", right: 0, left: "auto", width: "230px", padding: "4px", zIndex: 90 } },
                      h("button", { type: "button", className: "tc-btn sm", style: { width: "100%", justifyContent: "flex-start" }, onClick: () => { setRvGenMenuOpen(false); void handleGenerateReviewCode(false, {}); } }, "重新生成全部代码 (" + rvTotal + " 条)"),
                      h("button", { type: "button", className: "tc-btn sm", style: { width: "100%", justifyContent: "flex-start" }, disabled: rvCheckedIds.length === 0, onClick: () => { setRvGenMenuOpen(false); void handleGenerateReviewCode(false, { caseIds: rvCheckedIds }); } }, "重新生成已选代码 (" + rvCheckedIds.length + " 条)"),
                      h("button", { type: "button", className: "tc-btn sm", style: { width: "100%", justifyContent: "flex-start" }, disabled: rvFailedCases.length === 0, onClick: () => { setRvGenMenuOpen(false); void handleGenerateReviewCode(false, { caseIds: rvFailedCases.map(c => c.id) }); } }, "仅重新生成失败用例代码 (" + rvFailedCases.length + " 条)"))),
                  h("div", { style: { position: "relative" } },
                    h("button", { type: "button", className: "tc-btn sm", disabled: busy || rvExecutingActive || rvScriptCount === 0, onClick: () => setRvRunMenuOpen(v => !v) },
                      rvExecutingActive ? "评审中…" : "运行评审 ▾"),
                    rvRunMenuOpen && h("div", { className: "tc-pop", style: { top: "32px", right: 0, left: "auto", width: "230px", padding: "4px", zIndex: 90 } },
                      h("button", { type: "button", className: "tc-btn sm", style: { width: "100%", justifyContent: "flex-start" }, onClick: () => { setRvRunMenuOpen(false); void handleRunReviewCases(); } }, "运行全部 (" + rvScriptCount + " 条)"),
                      h("button", { type: "button", className: "tc-btn sm", style: { width: "100%", justifyContent: "flex-start" }, disabled: rvCheckedIds.length === 0, onClick: () => { setRvRunMenuOpen(false); void handleRunReviewCases(rvCheckedIds); } }, "运行已选 (" + rvCheckedIds.length + " 条)"),
                      h("button", { type: "button", className: "tc-btn sm", style: { width: "100%", justifyContent: "flex-start" }, disabled: rvFailedIds.length === 0, onClick: () => { setRvRunMenuOpen(false); void handleRunReviewCases(rvFailedIds); } }, "仅重跑失败 (" + rvFailedIds.length + " 条)"))),
                  h("button", {
                    type: "button", className: "tc-btn sm",
                    disabled: rvReporting || rvTotal === 0,
                    title: "按当前全部用例与白盒结果实时生成并预览综合报告（弹窗内可下载 HTML / 白盒报告 / ZIP）",
                    onClick: () => void handleGenerateReviewReport(),
                  }, rvReporting ? "生成报告中…" : "预览报告"))
              : h("button", { type: "button", className: "tc-btn pri", disabled: busy || anyRunning, onClick: nextCta.onClick }, nextCta.label),
            h("div", { style: { position: "relative" } },
              h("button", { type: "button", className: "tc-tbtn", style: { height: "28px", padding: "0 7px" }, onClick: () => { setMoreOpen(v => !v); setSwitcherOpen(false); setStageMenuOpen(false); } }, "···"),
              moreOpen && h("div", { className: "tc-pop", style: { top: "32px", right: 0, left: "auto", width: "210px", padding: "4px" } },
                [
                  { label: "历史记录", run: () => setHistoryOpen(true) },
                  { label: "模型与设置", run: () => void openSettingsModal("models") },
                  ...(activeStage === "review" ? [
                    { label: "预览评审报告", run: () => void handleGenerateReviewReport() },
                    { label: "同步到仓库", run: () => void openCommitModal() },
                  ] : []),
                  ...(activeStage === "whitebox" ? [{ label: "查看屏蔽接口", run: () => setShieldListOpen(true) }] : []),
                  ...(activeStage === "design" && designPendingPages > 0 ? [{ label: "补测其他页面 (" + designPendingPages + " 页)", run: () => setDesignView("generate") }] : []),
                ].map(item => h("button", {
                  key: item.label, type: "button",
                  style: { width: "100%", height: "28px", textAlign: "left", padding: "0 8px", border: 0, background: "transparent", fontSize: "12px", cursor: "pointer", borderRadius: "4px" },
                  onClick: () => { setMoreOpen(false); item.run(); },
                }, item.label)))),
            h("button", { type: "button", className: "tc-tbtn", style: { height: "28px", padding: "0 6px" }, title: "历史记录", onClick: () => setHistoryOpen(true) }, "历史"),
            h("button", { type: "button", className: "tc-tbtn", style: { height: "28px", padding: "0 6px" }, title: "设置", onClick: () => void openSettingsModal("models") }, "设置"))),

        switcherOpen && h("div", { className: "tc-pop" },
          h("input", {
            className: "tc-in", placeholder: "搜索测试项目…", value: switcherSearch,
            style: { height: "30px", fontSize: "12px", marginBottom: "6px" },
            onChange: e => setSwitcherSearch(e.target.value),
          }),
          h("div", { style: { maxHeight: "240px", overflowY: "auto", display: "grid", gap: "4px" } },
            tcState.projects
              .filter(p => !switcherSearch.trim() || p.meta.name.toLowerCase().includes(switcherSearch.trim().toLowerCase()))
              .map(p => {
                const isCur = p.id === project.id;
                const pGate = p.whitebox?.gate?.status;
                return h("div", {
                  key: p.id,
                  style: {
                    display: "flex", alignItems: "center", gap: "6px", padding: "5px 6px", borderRadius: "8px",
                    border: "1px solid " + (isCur ? "#BFDBFE" : "transparent"),
                    background: isCur ? "#EFF6FF" : "transparent", width: "100%",
                  },
                },
                  h("button", {
                    type: "button",
                    style: { display: "flex", alignItems: "center", gap: "8px", flex: 1, minWidth: 0, border: 0, background: "transparent", cursor: "pointer", textAlign: "left", padding: "2px" },
                    onClick: () => void handleSwitchProject(p.id),
                  },
                    h("span", { className: "tc-pav", style: { background: p.color, width: "26px", height: "26px", fontSize: "12px" } },
                      (p.meta.name || "P").slice(0, 1).toUpperCase()),
                    h("div", { style: { flex: 1, minWidth: 0 } },
                      h("div", { className: "tc-pname" }, p.meta.name),
                      h("div", { className: "tc-psub" }, (p.env.backendUrl || p.meta.sourceDir || "").replace(/^https?:\/\//, ""))),
                    h("div", { style: { display: "flex", gap: "3px" }, title: "①配置 ②设计 ③白盒 ④评审" },
                      h("span", { style: { width: "6px", height: "6px", borderRadius: "50%", background: "#16A34A" } }),
                      h("span", { style: { width: "6px", height: "6px", borderRadius: "50%", background: p.design.totalCases > 0 ? "#16A34A" : "#CBD5E1" } }),
                      h("span", { style: { width: "6px", height: "6px", borderRadius: "50%", background: pGate === "passed" ? "#16A34A" : pGate === "blocked" ? "#DC2626" : "#CBD5E1" } }),
                      h("span", { style: { width: "6px", height: "6px", borderRadius: "50%", background: p.review?.summary?.passed > 0 ? "#16A34A" : "#CBD5E1" } }))),
                  h("button", {
                    type: "button",
                    title: `彻底删除项目「${p.meta.name}」`,
                    style: { height: "24px", padding: "0 7px", borderRadius: "6px", border: "1px solid #fecaca", background: "#fef3f2", color: "#B91C1C", cursor: "pointer", flex: "none", fontSize: "11px", fontWeight: 600 },
                    onClick: e => {
                      e.stopPropagation();
                      setSwitcherOpen(false);
                      setDeleteCascade(true);
                      setDeleteProjTarget(p);
                    },
                  }, "删除"));
              })),
          h("div", { style: { borderTop: "1px solid #EEF2F7", marginTop: "6px", paddingTop: "6px" } },
            h("button", {
              type: "button", className: "tc-btn pri", style: { width: "100%", height: "30px", fontSize: "12px" },
              onClick: () => void handleQuickCreateProject(),
            }, "＋ 新建测试项目"))),

        // Floating Toast (z-index 999, visible even over Settings/Commit Modals!)
        toast && h("div", {
          style: {
            position: "fixed", top: "16px", left: "50%", transform: "translateX(-50%)", zIndex: 999,
            padding: "8px 16px", borderRadius: "999px", background: "#065f46", color: "#fff",
            fontSize: "12.5px", fontWeight: 600, boxShadow: "0 8px 24px rgba(15,23,42,.22)", pointerEvents: "none",
          },
        }, "✓ " + toast),

        // ================= 3. MAIN WORKSPACE =================
        h("main", { className: "tc-main" },
          error && h("div", { style: { flex: "none", padding: "7px 12px", borderRadius: "8px", background: "#fef3f2", border: "1px solid #fee4e2", color: "#B91C1C", fontSize: "12px", display: "flex", justifyContent: "space-between", alignItems: "center" } },
            h("span", null, "✕ " + error),
            h("button", { type: "button", className: "tc-btn sm", onClick: () => setError("") }, "关闭")),

          // ---------- STAGE ① 配置 ----------
          activeStage === "config" && (() => {
            const cfgProjectCard = h("section", { className: "tc-card" },
              h("div", { className: "tc-ch" },
                h("h3", { style: { display: "flex", alignItems: "center", gap: "8px", minWidth: 0 } },
                  "📁 项目与源码",
                  h("span", { style: { fontSize: "12.5px", color: "#2563EB", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "180px" } },
                    project.meta.name || "未命名项目")),
                h("button", {
                  type: "button", className: "tc-btn sm danger", disabled: busy,
                  title: "彻底删除当前测试项目及其关联测试数据（用例 / 白盒报告 / 评审录屏）",
                  style: { fontWeight: 800, marginLeft: "4px" },
                  onClick: () => { setDeleteCascade(true); setDeleteProjTarget(project); },
                }, "🗑 删除当前项目"),
                h("div", { style: { marginLeft: "auto", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" } },
                  (project.meta.stack || []).map(t => h("span", { key: t, className: "tc-chip", style: { height: "20px", fontSize: "11px" } }, t)))),
              h("div", { className: "tc-cb", style: { display: "grid", gap: "10px" } },
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600, color: "#4B5563" } },
                  "项目名称",
                  h("input", { className: "tc-in", value: cfgDraft.name, onChange: e => setCfgDraft({ ...cfgDraft, name: e.target.value }) })),
                h("div", { style: { display: "grid", gap: "6px" } },
                  h("div", { style: { fontSize: "12px", fontWeight: 600, color: "#4B5563" } }, "被测项目源码（支持选择本地目录或上传 ZIP 压缩包，只读扫描绝不改源码）"),
                  h("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
                    h("div", {
                      className: "tc-in tc-mono",
                      style: { flex: 1, display: "flex", alignItems: "center", background: "#f8fafc", color: cfgDraft.sourceDir ? "#0f172a" : "#9CA3AF", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
                      title: cfgDraft.sourceDir || "尚未选择源码目录",
                    }, cfgDraft.sourceDir || "请点击右侧选择本地目录或上传 ZIP…"),
                    h("button", {
                      type: "button", className: "tc-btn sm", disabled: busy || zipUploading,
                      onClick: () => void handlePickFolder(dir => {
                        setCfgDraft(prev => ({ ...prev, sourceDir: dir }));
                        void patchProject({ meta: { sourceDir: dir } }, "已更新本地源码目录并重新识别技术栈");
                      }),
                    }, " 选择本地目录"),
                    h("button", {
                      type: "button", className: "tc-btn sm", disabled: busy || zipUploading,
                      onClick: () => cfgZipRef.current?.click(),
                    }, zipUploading ? " 上传解压中…" : " 上传源码 ZIP"),
                    h("input", {
                      ref: cfgZipRef, type: "file", accept: ".zip", style: { display: "none" },
                      onChange: e => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) void handleUploadZip(f, dir => {
                          setCfgDraft(prev => ({ ...prev, sourceDir: dir }));
                          void patchProject({ meta: { sourceDir: dir } }, "已上传解压源码包并更新项目目录");
                        });
                      },
                    })),
                  zipUploading && h("div", { className: "tc-pbar" }, h("i", null))),
                h("div", { style: { display: "grid", gap: "5px", borderTop: "1px dashed #E5E7EB", paddingTop: "8px" } },
                  h("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
                    h("span", { style: { fontSize: "12px", fontWeight: 650, color: "#374151" } }, " 当前用例模板：" + caseTemplate.name),
                    h("div", { style: { marginLeft: "auto", display: "flex", gap: "6px", flexWrap: "wrap" } },
                      h("button", { type: "button", className: "tc-btn sm", disabled: templateUploading || busy, onClick: () => templateFileRef.current?.click() },
                        templateUploading ? " 解析模板中…" : " 导入用例模板 (.csv/.xlsx)"),
                      h("button", { type: "button", className: "tc-btn sm", disabled: templateUploading || busy, onClick: () => void handleResetCaseTemplate() },
                        " 恢复 Gitee 默认模板"))),
                  h("div", { style: { fontSize: "11.5px", color: "#64748b", lineHeight: 1.6 } },
                    "表头预览：" + (caseTemplate.headers || []).join(" · "))
                ),
                h("div", { style: { fontSize: "11.5px", color: "#9CA3AF" } },
                  "项目名称、源码、环境账号与仓库绑定统一保存在 ProjectContext 中，② ③ ④ 实时共享；删除项目会同时清理关联测试数据。")));
            const cfgEnvCard = h("section", { className: "tc-card" },
              h("div", { className: "tc-ch" },
                h("h3", null, "🌐 环境与账号列表"),
                h("span", { className: "tc-chip", style: { fontSize: "10.5px", background: "#f0fdf4", color: "#15803d", borderColor: "#bbf7d0" } }, "全局独立 · 删项目不丢失"),
                h("div", { style: { marginLeft: "auto", display: "flex", gap: "6px" } },
                  h("button", {
                    type: "button", className: "tc-btn sm", disabled: busy,
                    onClick: () => {
                      setEnvDraft({ id: "", name: "", frontendUrl: "", backendUrl: "", backendTouched: false, username: "", password: "", hasPassword: false });
                      setEnvModalConnResults(null);
                      setAddEnvOpen(true);
                    },
                  }, "＋ 新增环境"),
                  h("button", {
                    type: "button", className: "tc-btn sm", disabled: busy,
                    onClick: () => void handleTestConnectivity(),
                  }, connTesting ? " 检测中…" : "🔌 连通性检测"))),
              h("div", { className: "tc-cb", style: { display: "grid", gap: "10px" } },
                h("div", { style: { display: "grid", gap: "6px" } },
                  !(project.env.profiles?.length)
                    ? h("div", { style: { padding: "14px", textAlign: "center", fontSize: "12px", color: "#9CA3AF", background: "#fafbfc", borderRadius: "8px", border: "1px dashed #E5E7EB" } },
                        "暂未添加环境配置，点击右上角「＋ 新增环境」添加前端/后端地址与账号。")
                    : (project.env.profiles || []).map(pr => {
                        const isAct = project.env.activeProfileId === pr.id;
                        return h("div", {
                          key: pr.id,
                          style: {
                            display: "flex", alignItems: "center", gap: "8px", padding: "8px 10px", borderRadius: "9px",
                            border: "1px solid " + (isAct ? "#818cf8" : "#E5E7EB"),
                            background: isAct ? "#EFF6FF" : "#fff",
                          },
                        },
                          h("label", { style: { display: "flex", alignItems: "center", gap: "8px", flex: 1, minWidth: 0, cursor: "pointer" } },
                            h("input", {
                              type: "radio", name: "tc-active-profile", checked: isAct,
                              onChange: () => {
                                setCfgDraft(d => ({ ...d, frontendUrl: pr.frontendUrl || d.frontendUrl, backendUrl: pr.backendUrl || d.backendUrl, username: pr.username || d.username, loginMode: "auto" }));
                                void patchProject({ env: { activeProfileId: pr.id } }, "已切换至环境「" + pr.name + "」");
                              },
                            }),
                            h("div", { style: { minWidth: 0, flex: 1 } },
                              h("div", { style: { display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" } },
                                h("strong", { style: { fontSize: "12.5px" } }, pr.name),
                                pr.username
                                  ? h("span", { className: "tc-chip ok", style: { height: "19px", fontSize: "10.5px" } }, " " + pr.username + (pr.hasPassword ? " · " : ""))
                                  : h("span", { className: "tc-chip", style: { height: "19px", fontSize: "10.5px" } }, "匿名访问")),
                              h("div", { className: "tc-mono", style: { fontSize: "11px", color: "#4B5563", marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                                "前端: " + (pr.frontendUrl || "—") + "|  后端: " + (pr.backendUrl || "—")))),
                          h("div", { style: { display: "flex", gap: "5px", flex: "none" } },
                            h("button", {
                              type: "button", className: "tc-btn sm",
                              style: { height: "24px", padding: "0 8px", fontSize: "11px" },
                              onClick: () => {
                                setEnvDraft({
                                  id: pr.id,
                                  name: pr.name || "",
                                  frontendUrl: pr.frontendUrl || "",
                                  backendUrl: pr.backendUrl || "",
                                  backendTouched: true,
                                  username: pr.username || "",
                                  password: "",
                                  hasPassword: Boolean(pr.hasPassword),
                                });
                                setEnvModalConnResults(null);
                                setAddEnvOpen(true);
                              },
                            }, "编辑"),
                            h("button", {
                              type: "button", className: "tc-btn sm danger",
                              style: { height: "24px", padding: "0 8px", fontSize: "11px" },
                              onClick: () => void patchProject({ env: { deleteProfileId: pr.id } }, "已删除环境「" + pr.name + "」"),
                            }, "删除")));
                      })),
                h("div", { style: { display: "grid", gap: "5px", borderTop: "1px dashed #E5E7EB", paddingTop: "8px" } },
                  h("div", { style: { display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" } },
                    h("span", { style: { fontSize: "12px", fontWeight: 600, color: "#374151" } }, "登录接口"),
                    h("input", {
                      className: "tc-in tc-mono", value: cfgDraft.loginPath || "", placeholder: "/login",
                      style: { flex: "0 1 200px", height: "26px", fontSize: "12px" },
                      onChange: e => setCfgDraft(prev => ({ ...prev, loginPath: e.target.value, loginPathManual: true, loginPathSource: "manual" })),
                    }),
                    h("button", { type: "button", className: "tc-btn sm", disabled: busy, onClick: () => void handleResolveLogin() }, "自动识别"),
                    h("span", { style: { fontSize: "11px", color: project.env.loginPathSource === "manual" ? "#D97706" : "#2563EB" } },
                      ({ "api-catalog.json": "自动识别自 api-catalog.json", manual: "手动配置（优先）", probe: "探测自登录接口", source: "源码正则识别", default: "默认值", fallback: "默认值" }[project.env.loginPathSource] || "待识别")),
                    h("span", { style: { fontSize: "11px", color: "#9CA3AF" } }, "基础地址：" + (project.env.loginBaseUrl || project.env.backendUrl || "未配置"))),
                  h("div", { style: { fontSize: "11px", color: "#9CA3AF" } }, "自动识别优先级：白盒 api-catalog.json → 候选探测 → 源码正则；手动修改后不再自动覆盖。")),
                connTesting && h("div", { style: { display: "grid", gap: "4px", marginTop: "4px" } },
                  h("div", { style: { fontSize: "11.5px", color: "#2563EB", fontWeight: 600 } }, " 正在检测前端站点、后端服务与账号连通性…"),
                  h("div", { className: "tc-pbar" }, h("i", null))),
                connResults && h("div", { style: { display: "grid", gap: "5px", marginTop: "4px" } },
                  connResults.map((r, i) => h("div", {
                    key: i,
                    style: {
                      display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 10px",
                      borderRadius: "8px", fontSize: "12px",
                      background: r.ok ? "#ecfdf3" : "#fef3f2",
                      color: r.ok ? "#15803D" : "#B91C1C",
                      border: "1px solid " + (r.ok ? "#d1fadf" : "#fee4e2"),
                    },
                  },
                    h("span", { style: { fontWeight: 600 } }, (r.ok ? "✓ " : "✕ ") + r.label),
                    h("span", { className: "tc-mono" }, r.detail + (r.ms ? " · " + r.ms + "ms" : "")))))));
            const cfgRepoCard = h("section", { className: "tc-card" },
              h("div", { className: "tc-ch" },
                h("h3", null, "⎇ 代码仓库关联（Gitee / Git）"),
                h("span", { className: "tc-chip", style: { height: "20px", fontSize: "11px" } }, (project.git?.bindings || []).length + " 个已绑定"),
                h("div", { style: { marginLeft: "auto", display: "flex", gap: "6px", flexWrap: "wrap" } },
                  h("button", { type: "button", className: "tc-btn sm", onClick: () => void handleFetchRepoOverview() }, " 项目全景"),
                  h("button", { type: "button", className: "tc-btn sm", onClick: () => void openSettingsModal("git") }, "管理全局仓库"))),
              h("div", { className: "tc-cb", style: { display: "grid", gap: "10px" } },
                project.git?.repoOverview?.provider === "gitee-ent" && h("div", { style: { fontSize: "12px", color: "#b54708", background: "#fffaeb", border: "1px solid #fef0c7", borderRadius: "8px", padding: "8px 10px", lineHeight: 1.6 } },
                  "ℹ Gitee 企业版 MCP 令牌通常没有分支/提交读取权限：项目全景会展示可读取的信息；这不影响用例同步与「 推送缺陷」。"),
                h("div", { style: { fontSize: "12px", color: "#4B5563" } }, "② 用例表、③ 白盒报告与 ④ 测试代码默认写入项目 tests/test-center/，绑定仓库后可一键同步推送。"),
                (project.git?.bindings || []).length > 0
                  ? h("div", { style: { display: "grid", gap: "6px" } },
                      (project.git.bindings || []).map((b, idx) => {
                        const repo = (tcState.settings?.gitRepos || []).find(r => r.id === b.repoId);
                        return h("div", { key: idx, style: { display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", background: "#fafbfc", border: "1px solid #E5E7EB", flexWrap: "wrap" } },
                          h("span", { className: "tc-chip deep", style: { height: "20px", fontSize: "10.5px" } }, (repo?.platform || "GIT").toUpperCase()),
                          h("div", { style: { flex: 1, minWidth: "120px" } },
                            h("div", { style: { fontWeight: 600, fontSize: "12px" } }, repo?.name || "已登记仓库"),
                            h("div", { className: "tc-mono", style: { fontSize: "11px", color: "#9CA3AF" } }, "⎇ " + b.branch + " · 📁 " + b.targetDir)),
                          h("span", { className: "tc-chip", style: { height: "20px", fontSize: "10.5px" } }, b.pushMode === "pr" ? "提 PR/MR" : "直接推送"),
                          repo && h("button", {
                            type: "button", className: "tc-btn sm",
                            onClick: () => {
                              setGitForm({
                                id: repo.id,
                                platform: repo.platform || "gitee",
                                name: repo.name || "",
                                url: repo.url || "",
                                defaultBranch: repo.defaultBranch || "main",
                                token: "",
                                hasToken: Boolean(repo.hasToken),
                              });
                              setGitModalOpen(true);
                            },
                          }, "✎ 编辑"),
                          h("button", {
                            type: "button", className: "tc-btn sm danger",
                            onClick: () => {
                              const nextB = (project.git.bindings || []).filter((_, i) => i !== idx);
                              void patchProject({ git: { bindings: nextB } }, "已解绑仓库");
                            },
                          }, "解绑"));
                      }))
                  : h("div", { style: { fontSize: "12px", color: "#9CA3AF", padding: "4px 0" } }, "暂未绑定远端仓库（仍可导出到本地目录）。"),
                h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" } },
                  h("button", {
                    type: "button", className: "tc-btn sm",
                    onClick: () => {
                      const firstRepo = (tcState.settings?.gitRepos || [])[0];
                      setBindDraft({
                        repoId: firstRepo?.id || "",
                        branch: "test-center/" + ((project.meta.name || "app").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || ("project-" + String(project.id || "").slice(-6))),
                        targetDir: "tests/test-center",
                        cases: true, specs: true, reports: true, pushMode: "pr",
                      });
                      setBindRepoOpen(true);
                    },
                  }, "＋ 绑定仓库"),
                  h("div", { className: "tc-seg" },
                    [
                      { id: "manual", label: "手动" },
                      { id: "remind", label: "完成后提醒" },
                      { id: "auto_branch", label: "自动推分支" },
                    ].map(opt => h("button", {
                      key: opt.id, type: "button",
                      className: cfgDraft.commitStrategy === opt.id ? "on" : "",
                      onClick: () => setCfgDraft({ ...cfgDraft, commitStrategy: opt.id }),
                    }, opt.label)))),
            ));
            const cfgFoot = h("div", { className: "tc-foot" },
              h("span", { style: { fontSize: "12px", color: "#4B5563" } }, "配置修改后点击保存即生效，② ③ ④ 实时共享同一份 ProjectContext。"),
              h("div", { style: { marginLeft: "auto", display: "flex", gap: "8px" } },
                h("button", { type: "button", className: "tc-btn", disabled: busy, onClick: () => void saveConfigAndMaybeNext(false) }, "保存配置"),
                h("button", { type: "button", className: "tc-btn", disabled: busy, onClick: () => void saveConfigAndMaybeNext(true) }, "保存，进入 ② 设计 →")));
            return h(Fragment, null,
              h("div", { style: { flex: "none", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", alignItems: "start" } },
                cfgProjectCard, cfgEnvCard),
              cfgRepoCard,
              cfgFoot);
          })(),

          // ---------- STAGE ② AI 生成用例工作区（左页面状态板 + 右实时信息流） ----------
          activeStage === "design" && designView === "generate" && h("div", { style: { flex: 1, minHeight: 0, display: "grid", gridTemplateRows: "auto minmax(0,1fr)", gap: "8px" } },
            h("div", { className: "tc-card", style: { flex: "none", padding: "9px 14px", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
              h("button", { type: "button", className: "tc-btn sm", disabled: generatingCases, onClick: () => setDesignView("list") }, "← 返回用例列表"),
              h("strong", { style: { fontSize: "13.5px" } }, " AI 生成测试用例"),
              designCoverage.totalPages > 0 && h("span", { className: "tc-chip", style: { fontSize: "11px" } },
                " 页面覆盖：已生成 " + designCoverage.generatedPages + " / 共 " + designCoverage.totalPages + " 页（还有 " + designPendingPages + " 页待生成）"),
              h("div", { className: "tc-seg", style: { marginLeft: "10px" } },
                h("button", {
                  type: "button", className: project.policy.designMode === "fast" ? "on" : "",
                  disabled: generatingCases,
                  onClick: () => void patchProject({ policy: { designMode: "fast" } }, "生成模式已切换为  极速模式"),
                }, " 极速模式"),
                h("button", {
                  type: "button", className: project.policy.designMode === "deep" ? "on deep" : "",
                  disabled: generatingCases,
                  onClick: () => void patchProject({ policy: { designMode: "deep" } }, "生成模式已切换为  DeepSeek 深度模式"),
                }, " DeepSeek 深度模式")),
              h("div", { style: { marginLeft: "auto", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" } },
                h("button", { type: "button", className: "tc-btn sm", disabled: scanningPages || generatingCases, onClick: () => void handleScanPages(false) },
                  scanningPages ? " 扫描中…" : "↻ 重新扫描源码"),
                h("button", {
                  type: "button", className: "tc-btn deep",
                  disabled: generatingCases || scanningPages || genPickedMods.length === 0,
                  onClick: () => void handleGenerateCases(),
                }, generatingCases ? "生成中 " + designDisplayPct + "%" : "▶ 开始生成用例（已选 " + genPickedMods.length + " 页）"),
              ),
                h("div", { style: { width: "100%", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", borderTop: "1px dashed #E5E7EB", paddingTop: "6px", fontSize: "11.5px" } },
                  h("span", { style: { fontWeight: 650, color: "#374151" } }, " 当前用例模板：" + caseTemplate.name),
                  h("button", { type: "button", className: "tc-btn sm", disabled: templateUploading || generatingCases, onClick: () => templateFileRef.current?.click() },
                    templateUploading ? " 解析模板中…" : " 导入用例模板 (.csv/.xlsx)"),
                  h("button", { type: "button", className: "tc-btn sm", disabled: templateUploading || generatingCases, onClick: () => void handleResetCaseTemplate() },
                    " 恢复 Gitee 默认模板"),
                  h("span", { style: { color: "#64748b", marginLeft: "4px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "520px" } },
                    "表头：" + (caseTemplate.headers || []).join(" · ")))),

            h("div", { style: { minHeight: 0, display: "grid", gridTemplateColumns: "340px 1fr", gap: "10px" } },
              h("section", { className: "tc-card", style: { minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" } },
                h("div", { className: "tc-ch" },
                  h("h3", null, " 扫描到的页面板块"),
                  h("span", { style: { marginLeft: "auto", fontSize: "11.5px", color: "#9CA3AF" } }, designScannedPages.length + " 个")),
                h("div", { style: { padding: "6px 8px", display: "flex", gap: "4px", flexWrap: "wrap", borderBottom: "1px solid #EEF2F7" } },
                  h("button", { type: "button", className: "tc-btn sm", disabled: generatingCases || scanningPages || designScannedPages.length === 0, onClick: () => setGenPickedMods(designScannedPages.map(p => p.name)) }, "全选"),
                  h("button", { type: "button", className: "tc-btn sm", disabled: generatingCases || scanningPages || designScannedPages.length === 0, onClick: () => setGenPickedMods(designScannedPages.filter(p => genPickedMods.includes(p.name)).map(p => p.name).length === designScannedPages.length ? [] : designScannedPages.map(p => p.name)) }, "反选"),
                  h("button", { type: "button", className: "tc-btn sm", disabled: generatingCases || scanningPages || designScannedPages.length === 0, onClick: () => { const ungen = designScannedPages.filter(p => !(p.existingCount > 0)).map(p => p.name); setGenPickedMods(ungen.length > 0 ? ungen : designScannedPages.map(p => p.name)); } }, "仅未生成")),
                h("div", { style: { flex: 1, overflowY: "auto", padding: "6px", display: "grid", gap: "5px", alignContent: "start" } },
                  designScannedPages.length === 0
                    ? h("div", { style: { padding: "28px 12px", textAlign: "center", fontSize: "12px", color: "#9CA3AF", lineHeight: 1.7 } },
                        scanningPages ? " 正在只读扫描源码中的页面与模块…" : "尚未扫描到页面，点击右上角「↻ 重新扫描源码」")
                    : designScannedPages.map(pg => {
                        const checked = genPickedMods.includes(pg.name);
                        const ps = designPageStatesView[pg.name] || { status: "pending", count: 0, model: "", detail: "" };
                        const badge = ps.status === "done"
                          ? { label: "✓ 已生成 " + ps.count + " 条", color: "#15803D", bg: "#ecfdf3", border: "#d1fadf" }
                          : ps.status === "running"
                            ? { label: " 生成中…", color: "#1D4ED8", bg: "#EFF6FF", border: "#BFDBFE" }
                            : ps.status === "error"
                              ? { label: "✕ 失败", color: "#B91C1C", bg: "#fef3f2", border: "#fee4e2" }
                              : { label: "○ 待生成", color: "#4B5563", bg: "#f8fafc", border: "#E5E7EB" };
                        return h("label", {
                          key: pg.name,
                          style: {
                            display: "flex", alignItems: "flex-start", gap: "8px", padding: "8px 9px", borderRadius: "8px", cursor: generatingCases ? "default" : "pointer",
                            border: "1px solid " + (checked ? "#BFDBFE" : "#EEF2F7"),
                            background: checked ? "#EFF6FF" : "#fff",
                          },
                        },
                          h("input", {
                            type: "checkbox", checked, disabled: generatingCases || scanningPages,
                            style: { marginTop: "2px" },
                            onChange: e => setGenPickedMods(prev => e.target.checked ? [...new Set([...prev, pg.name])] : prev.filter(n => n !== pg.name)),
                          }),
                          h("div", { style: { flex: 1, minWidth: 0 } },
                            h("div", { style: { display: "flex", alignItems: "center", gap: "5px", flexWrap: "wrap" } },
                              h("strong", { style: { fontSize: "12.5px" } }, pg.name),
                              h("span", { className: "tc-mono", style: { fontSize: "10.5px", color: "#2563EB" } }, pg.route || "/")),
                            h("div", { style: { fontSize: "10.5px", color: "#9CA3AF", marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                              pg.kind || "前端页面" + (pg.existingCount > 0 ? " · 已有 " + pg.existingCount + " 条" : "")),
                            ps.detail && h("div", { style: { fontSize: "10.5px", color: "#64748b", marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, ps.detail)),
                          h("span", { style: { flex: "none", fontSize: "10.5px", fontWeight: 700, padding: "1px 6px", borderRadius: "999px", color: badge.color, background: badge.bg, border: "1px solid " + badge.border } }, badge.label));
                      }))),

              h("section", { className: "tc-card", style: { minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" } },
                h("div", { className: "tc-ch" },
                  h("h3", null, "📡 实时生成信息流与配置"),
                  h("span", { className: "tc-chip " + (generatingCases ? "deep" : designCompletion ? "ok" : ""), style: { marginLeft: "auto" } },
                    generatingCases ? "生成中 " + designDisplayPct + "%" : (designCompletion ? "已完成" : "待开始"))),
                h("div", { style: { flex: "none", padding: "9px 12px", display: "grid", gap: "8px", borderBottom: "1px solid #EEF2F7" } },
                  h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                    "补充专项要求（选填）",
                    h("input", {
                      className: "tc-in", disabled: generatingCases,
                      placeholder: "如：重点覆盖空参数防 500、管理员与普通用户权限边界…",
                      value: genFocusPrompt,
                      onChange: e => setGenFocusPrompt(e.target.value),
                    })),
                  h("div", { style: { display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: "5px" } },
                    ["1 源码解析", project.policy.designMode === "deep" ? "2 业务建模（深度）" : "2 页面建模", "3 用例生成", "4 覆盖率校验"].map((label, idx) => h("div", {
                      key: label,
                      style: {
                        padding: "5px 6px", borderRadius: "6px", fontSize: "11px", fontWeight: 600, textAlign: "center",
                        background: designStepIdx > idx ? "#ecfdf3" : designStepIdx === idx ? "#DBEAFE" : "#fff",
                        color: designStepIdx > idx ? "#15803D" : designStepIdx === idx ? "#1D4ED8" : "#9CA3AF",
                        border: "1px solid " + (designStepIdx >= idx ? "#c4b5fd" : "#E5E7EB"),
                      },
                    }, (designStepIdx > idx ? "✓ " : designStepIdx === idx ? "● " : "○ ") + label))),
                  renderPercentBar(designDisplayPct, designDisplayDetail || "等待开始生成")),
                h("div", { ref: designLogRef, style: { flex: 1, minHeight: 0, overflowY: "auto", background: "#0f172a", padding: "8px 10px", display: "grid", gap: "4px", alignContent: "start" } },
                  designLogsView.length === 0
                    ? h("div", { style: { color: "#94a3b8", fontSize: "12px", textAlign: "center", padding: "26px 10px", lineHeight: 1.7 } },
                        generatingCases ? " 正在初始化生成流程…" : "点击右上角「▶ 开始生成用例」，这里会实时滚动展示源码解析、业务建模、模型调用与生成结果。")
                    : designLogsView.map((log, idx) => {
                        const tone = log.level === "ok" ? "#86efac" : log.level === "warn" ? "#fcd34d" : log.level === "error" ? "#fca5a5" : "#CBD5E1";
                        return h("div", { key: idx, style: { display: "flex", alignItems: "flex-start", gap: "6px", fontSize: "11.5px", lineHeight: 1.55, fontFamily: "Consolas, monospace" } },
                          h("span", { style: { color: "#64748b", flex: "none" } }, log.time || "--:--:--"),
                          log.page && h("span", { style: { color: "#a5b4fc", flex: "none", maxWidth: "130px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, "[" + log.page + "]"),
                          h("span", { style: { color: tone, wordBreak: "break-word" } }, log.text || ""));
                      })),
                designCompletion && h("div", { style: { flex: "none", padding: "8px 12px", borderTop: "1px solid #EEF2F7", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap", background: "#f0fdf4" } },
                  h("span", { style: { fontSize: "12.5px", color: "#15803D", fontWeight: 650 } },
                    (designGenDone ? "✅ 生成完成" : "✅ 上次生成记录") + "（共新增 " + designDoneAdded + " 条用例）"),
                  h("button", {
                    type: "button", className: "tc-btn pri",
                    onClick: () => { setDesignView("list"); if (genPickedMods[0]) setSelModule(genPickedMods[0]); },
                  }, "查看用例列表 →"))))),

          // ---------- STAGE ② 设计用例列表 ----------
          activeStage === "design" && designView !== "generate" && h(Fragment, null,
              h("div", { style: { flex: "none", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
                h("button", {
                  type: "button", className: "tc-btn deep",
                  disabled: busy || scanningPages || generatingCases,
                  onClick: () => void handleOpenGenModal(),
                }, generatingCases ? " 生成用例中 " + designDisplayPct + "%" : (designCoverage.generatedPages > 0 && designPendingPages > 0 ? " 继续生成剩余页面（还有 " + designPendingPages + " 页）" : " 扫描与生成用例")),
                h("button", {
                  type: "button", className: "tc-btn", disabled: busy,
                  title: "打开「新增测试用例」表单弹窗，编号自动生成",
                  onClick: () => handleOpenNewCaseModal(activeModObj?.name),
                }, "＋ 新增用例"),
                h("button", {
                  type: "button", className: "tc-btn sm", disabled: busy || designUndoStack.length === 0,
                  title: designUndoStack.length > 0 ? "撤销上一步「新增 / 编辑 / 删除用例」操作" : "暂无可撤销的操作",
                  onClick: () => void handleUndoDesign(),
                }, "↩ 撤销" + (designUndoStack.length > 0 ? " (" + designUndoStack.length + ")" : "")),
                designCoverage.totalPages > 0 && h("span", { className: "tc-chip " + (designPendingPages > 0 ? "" : "ok") },
                  " 页面覆盖：已生成 " + designCoverage.generatedPages + " / 共 " + designCoverage.totalPages + " 页" + (designPendingPages > 0 ? "（还有 " + designPendingPages + " 页待生成）" : "")),
                h("div", { style: { position: "relative", marginLeft: "auto" } },
                  h("button", { type: "button", className: "tc-btn", onClick: () => setExportMenuOpen(v => !v) }, " 导出用例 ▾"),
                  exportMenuOpen && h("div", {
                    style: { position: "absolute", right: 0, top: "36px", width: "180px", background: "#fff", border: "1px solid #E5E7EB", borderRadius: "9px", boxShadow: "0 10px 24px rgba(15,23,42,.12)", padding: "4px", zIndex: 30, display: "grid", gap: "2px" },
                  },
                    h("a", {
                      href: ROUTE + "?testCenterExportCsv=1&projectId=" + encodeURIComponent(project.id),
                      className: "tc-tbtn", style: { textDecoration: "none", width: "100%" },
                      onClick: () => setExportMenuOpen(false),
                    }, " 导出全部 (.csv)"),
                    activeModObj && h("a", {
                      href: ROUTE + "?testCenterExportCsv=1&projectId=" + encodeURIComponent(project.id) + "&module=" + encodeURIComponent(activeModObj.name),
                      className: "tc-tbtn", style: { textDecoration: "none", width: "100%" },
                      onClick: () => setExportMenuOpen(false),
                    }, " 导出当前模块 (.csv)")))),

              h("div", { className: "tc-split" },
                h("aside", { className: "tc-card", style: { width: "230px", flex: "none", display: "flex", flexDirection: "column", overflow: "hidden" } },
                  h("div", { className: "tc-ch" },
                    h("h3", null, "页面 / 模块"),
                    h("span", { style: { marginLeft: "auto", fontSize: "11.5px", color: "#9CA3AF" } }, designModules.length + " 个")),
                  h("div", { style: { flex: 1, overflowY: "auto", padding: "6px", display: "grid", gap: "4px", alignContent: "start" } },
                    designModules.length === 0
                      ? h("div", { style: { padding: "18px 10px", textAlign: "center", fontSize: "12px", color: "#9CA3AF", display: "grid", gap: "8px" } },
                          "尚未生成模块用例",
                          h("button", { type: "button", className: "tc-btn sm", onClick: () => void handleOpenGenModal() }, " 进入 AI 生成工作区"))
                      : designModules.map(m => {
                          const isSel = activeModObj?.name === m.name;
                          const chk = (m.cases || []).filter(c => c.checked !== false).length;
                          return h("button", {
                            key: m.name, type: "button",
                            style: {
                              width: "100%", display: "flex", alignItems: "center", gap: "8px", padding: "8px 9px",
                              borderRadius: "8px", border: "1px solid " + (isSel ? "#BFDBFE" : "transparent"),
                              background: isSel ? "#EFF6FF" : "transparent", cursor: "pointer", textAlign: "left",
                            },
                            onClick: () => { setSelModule(m.name); setEditingCaseId(""); },
                          },
                            h("div", { style: { flex: 1, minWidth: 0 } },
                              h("div", { style: { fontWeight: 600, fontSize: "12.5px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, m.name),
                              h("div", { style: { fontSize: "11px", color: "#9CA3AF" } }, `共 ${m.cases?.length || 0} 条 · 已选 ${chk} · ${m.mode === "deep" ? " 深度" : " 极速"}`)),
                            h("span", { className: "tc-mono", style: { fontSize: "11px", padding: "1px 6px", borderRadius: "10px", background: "#fff", border: "1px solid #E5E7EB" } }, m.cases?.length || 0));
                        }))),

                h("section", { className: "tc-card", style: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden", position: "relative" } },
                  h("div", { className: "tc-ch", style: { flexWrap: "wrap", gap: "8px" } },
                    h("h3", null, activeModObj ? `${activeModObj.name} · 测试用例（点击行原地编辑）` : "测试用例预览与编辑"),
                    activeModObj && h("div", { style: { marginLeft: "auto", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" } },
                      h("input", {
                        className: "tc-in", placeholder: "搜索用例编号/标题…", value: designSearch,
                        style: { width: "165px", height: "26px", fontSize: "12px" },
                        onChange: e => setDesignSearch(e.target.value),
                      }),
                      ["all", "P0", "P1", "P2", "edited"].map(f => h("button", {
                        key: f, type: "button",
                        className: "tc-chip" + (designPrioFilter === f ? " deep" : ""),
                        style: { height: "22px", fontSize: "11px" },
                        onClick: () => setDesignPrioFilter(f),
                      }, f === "all" ? "全部" : f === "edited" ? "已手改" : f)),
                      h("button", { type: "button", className: "tc-btn sm", onClick: () => void handleMutateCase("toggleAll", { moduleName: activeModObj.name, checked: true }) }, "全选"),
                      h("button", { type: "button", className: "tc-btn sm", onClick: () => void handleMutateCase("toggleAll", { moduleName: activeModObj.name, checked: false }) }, "全不选"))),
                  h("div", { style: { flex: 1, overflowY: "auto" } },
                    !activeModObj || !(activeModObj.cases?.length)
                      ? h("div", { style: { padding: "48px 24px", textAlign: "center", display: "grid", gap: "12px", justifyItems: "center" } },
                          h("div", { style: { fontSize: "28px" } }, ""),
                          h("div", { style: { fontWeight: 650, fontSize: "14.5px", color: "#0f172a" } }, "还没有测试用例，先让 AI 扫描并生成一批吧"),
                          h("div", { style: { fontSize: "12.5px", color: "#64748b", maxWidth: "460px" } },
                            `将自动只读扫描「${project.meta.sourceDir || project.meta.name}」中的前端页面路由、按钮表单与业务模块，你可以勾选要测的页面并选择  极速或  DeepSeek 深度模式一键生成。`),
                          h("div", { style: { display: "flex", gap: "10px", marginTop: "4px" } },
                            h("button", { type: "button", className: "tc-btn", onClick: () => void handleOpenGenModal() }, " 进入 AI 生成工作区"),
                            h("button", { type: "button", className: "tc-btn", onClick: () => handleOpenNewCaseModal("核心功能") }, "＋ 新增用例")))
                      : h("table", { className: "tc-tbl" },
                          h("thead", null,
                            h("tr", null,
                              h("th", { style: { width: "36px" } }, "选"),
                              h("th", { style: { width: "86px" } }, "编号"),
                              h("th", { style: { width: "28%" } }, "用例标题"),
                              h("th", { style: { width: "32%" } }, "前置条件 / 步骤"),
                              h("th", { style: { width: "26%" } }, "预期结果"),
                              h("th", { style: { width: "56px" } }, "级别"))),
                          h("tbody", null,
                            activeModObj.cases
                              .filter(c => {
                                if (designPrioFilter === "edited" && !c.edited) return false;
                                if (["P0", "P1", "P2"].includes(designPrioFilter) && (c.priority || "P1") !== designPrioFilter) return false;
                                if (designSearch.trim()) {
                                  const q = designSearch.trim().toLowerCase();
                                  if (!`${c.id} ${c.title} ${c.steps || ""} ${c.expected || ""}`.toLowerCase().includes(q)) return false;
                                }
                                return true;
                              })
                              .map(c => {
                              const isOpen = editingCaseId === c.id;
                              return h(Fragment, { key: c.id },
                                h("tr", {
                                  id: "tc-case-row-" + c.id,
                                  className: "cr" + (isOpen ? " open" : ""),
                                  style: designFlashCaseId === c.id ? { background: "#EFF6FF", boxShadow: "inset 3px 0 0 #2563EB" } : undefined,
                                  onClick: () => {
                                    if (isOpen) { setEditingCaseId(""); }
                                    else { setEditingCaseId(c.id); setCaseDraft({ ...c }); }
                                  },
                                },
                                  h("td", { onClick: e => e.stopPropagation() },
                                    h("input", {
                                      type: "checkbox", checked: c.checked !== false,
                                      onChange: e => void handleMutateCase("update", { moduleName: activeModObj.name, caseId: c.id, checked: e.target.checked, markEdited: false }),
                                    })),
                                  h("td", { className: "tc-mono", style: { fontSize: "11.5px", color: "#4B5563" } }, c.id),
                                  h("td", null,
                                    h("div", { style: { fontWeight: 600 } }, c.title),
                                    h("div", { style: { display: "flex", gap: "4px", marginTop: "3px", flexWrap: "wrap" } },
                                      c.edited && h("span", { style: { fontSize: "10.5px", padding: "0 5px", borderRadius: "4px", background: "#fffaeb", color: "#b54708", fontWeight: 600 } }, "已手改"),
                                      c.isNew && h("span", { style: { fontSize: "10.5px", padding: "0 5px", borderRadius: "4px", background: "#2563EB", color: "#fff" } }, "NEW"))),
                                  h("td", { style: { color: "#4B5563", fontSize: "12px", whiteSpace: "pre-line", lineHeight: 1.65 } }, c.steps || c.precondition || "—"),
                                  h("td", { style: { color: "#4B5563", fontSize: "12px", whiteSpace: "pre-line", lineHeight: 1.65 } }, c.expected || "—"),
                                  h("td", { style: { fontWeight: 650, color: c.priority === "P0" ? "#c0262d" : c.priority === "P1" ? "#b45309" : "#4B5563" } }, c.priority || "P1")),
                                isOpen && caseDraft && h("tr", null,
                                  h("td", { colSpan: 6, style: { background: "#EFF6FF", padding: "8px 10px" } },
                                    h("div", { style: { background: "#fff", border: "1px solid #BFDBFE", borderRadius: "10px", padding: "12px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" } },
                                      h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                                        "用例标题",
                                        h("input", { className: "tc-in", value: caseDraft.title, onChange: e => setCaseDraft({ ...caseDraft, title: e.target.value }) })),
                                      h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                                        "优先级",
                                        h("select", { className: "tc-in", value: caseDraft.priority || "P1", onChange: e => setCaseDraft({ ...caseDraft, priority: e.target.value }) },
                                          h("option", { value: "P0" }, "P0 · 核心阻断"),
                                          h("option", { value: "P1" }, "P1 · 重要功能"),
                                          h("option", { value: "P2" }, "P2 · 一般边界"))),
                                      h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                                        "前置条件 / 操作步骤",
                                        h("textarea", { rows: 4, className: "tc-in", style: { lineHeight: 1.65 }, placeholder: "每行一步，例如：\n1. 打开页面\n2. 输入内容\n3. 点击发送", value: caseDraft.steps || "", onChange: e => setCaseDraft({ ...caseDraft, steps: e.target.value }) })),
                                      h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                                        "预期结果",
                                        h("textarea", { rows: 3, className: "tc-in", value: caseDraft.expected || "", onChange: e => setCaseDraft({ ...caseDraft, expected: e.target.value }) })),
                                      h("div", { style: { gridColumn: "1/-1", display: "flex", justifyContent: "space-between", alignItems: "center" } },
                                        h("button", { type: "button", className: "tc-btn sm danger", onClick: () => void handleMutateCase("delete", { moduleName: activeModObj.name, caseId: c.id }) }, "删除此用例"),
                                        h("div", { style: { display: "flex", gap: "8px" } },
                                          h("button", { type: "button", className: "tc-btn sm", onClick: () => setEditingCaseId("") }, "取消"),
                                          h("button", {
                                            type: "button", className: "tc-btn sm", disabled: busy,
                                            onClick: () => void handleMutateCase("update", {
                                              moduleName: activeModObj.name, caseId: c.id,
                                              title: caseDraft.title, priority: caseDraft.priority,
                                              steps: caseDraft.steps, expected: caseDraft.expected,
                                            }),
                                          }, "保存修改")))))));
                            })))))),

              h("div", { className: "tc-foot" },
                h("span", { style: { fontSize: "12.5px", color: "#4B5563" } },
                  `已选 ${project.design.checkedCases || 0} / ${project.design.totalCases || 0} 条用例，确认后作为 ④ 评审输入`
                  + (project.design.confirmedVersion ? `（当前已确认 v${project.design.confirmedVersion}）` : "")),
                h("div", { style: { marginLeft: "auto", display: "flex", gap: "8px" } },
                  h("button", { type: "button", className: "tc-btn", onClick: () => void openCommitModal() }, "⤴ 同步到仓库"),
                  h("button", { type: "button", className: "tc-btn", disabled: busy || (project.design.totalCases || 0) === 0, onClick: () => void handleConfirmDesign() }, "确认用例，进入 ③ 白盒 →")))),

          // ---------- STAGE ③ 白盒 · 第一步：扫描接口 ----------
          activeStage === "whitebox" && wbEndpoints.length === 0 && h("div", { style: { flex: 1, minHeight: 0, display: "grid", placeItems: "center", padding: "24px" } },
            h("div", { className: "tc-card", style: { width: "min(680px, 92vw)", padding: "28px 26px", display: "grid", gap: "14px", textAlign: "center" } },
              h("div", { style: { fontSize: "44px" } }, ""),
              h("h2", { style: { margin: 0, fontSize: "19px" } }, "第一步：扫描后端源码接口"),
              h("p", { style: { margin: 0, fontSize: "13px", color: "#4B5563", lineHeight: 1.75 } },
                "只读扫描后端源码中的路由、Controller、请求参数与安全规则，自动识别删除类危险接口并永久屏蔽；扫描过程不会向你的业务服务发起任何 HTTP 请求。"),
              (wbScanning || wbScanActive) && h("div", { style: { display: "grid", gap: "5px", textAlign: "left", padding: "10px 12px", borderRadius: "9px", background: "#EFF6FF", border: "1px solid #BFDBFE" } },
                renderPercentBar(wbScanPct, wbScanDetail || "正在扫描后端源码接口路由与参数…")),
              h("div", { style: { display: "flex", alignItems: "center", justifyContent: "center", gap: "10px", flexWrap: "wrap" } },
                h("button", {
                  type: "button", className: "tc-btn pri",
                  disabled: busy || wbScanning || wbRunning,
                  onClick: () => void handleScanWhitebox(),
                }, wbScanning ? "正在扫描源码 " + wbScanPct + "%" : "扫描后端接口（不发请求）"),
                wbScanning && h("span", { style: { fontSize: "12px", color: "#1D4ED8" } }, "首次扫描会自动生成安全接口用例，可能需要几秒钟…")),
              h("div", { style: { fontSize: "11.5px", color: "#9CA3AF" } },
                "扫描完成后即可看到完整接口列表，支持逐个接口测试、勾选批量测试、全部测试与仅重跑失败。"))),

          // ---------- STAGE ③ 白盒 ----------
          activeStage === "whitebox" && wbEndpoints.length > 0 && h(Fragment, null,
            h("div", { className: "tc-card", style: { flex: "none", padding: "9px 14px", display: "grid", gap: "8px" } },
              h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" } },
                h("div", { style: { display: "flex", alignItems: "center", gap: "7px", flexWrap: "wrap", fontSize: "12px" } },
                  h("span", { className: "tc-chip", style: { fontWeight: 700 } }, "总接口 " + wbEndpoints.length + " 个"),
                  h("span", { className: "tc-chip ok" }, "✓ 通过 " + wbPassedEndpoints.length),
                  h("span", { className: "tc-chip " + (wbFailedEndpoints.length > 0 ? "bad" : "") }, "✕ 失败 " + wbFailedEndpoints.length),
                  h("button", { type: "button", className: "tc-chip bad", onClick: () => setShieldListOpen(true) },
                    " 已永久屏蔽 " + wbShielded.length + " 个删除类接口")),
                h("div", { style: { display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" } },
                  project.links.whiteboxRunId && h("button", {
                    type: "button", className: "tc-btn sm",
                    onClick: () => setWbReportModalOpen(true),
                  }, "预览白盒报告"),
                  h("button", { type: "button", className: "tc-btn sm", disabled: busy || wbRunning || wbScanning, onClick: () => void handleScanWhitebox() },
                    wbScanning ? " 扫描中 " + wbScanPct + "%" : " 重新扫描接口"),
                  h("button", {
                    type: "button", className: "tc-btn sm deep",
                    disabled: busy || wbRunning || wbScanning || wbCheckedSafeIds.length === 0,
                    onClick: () => void handleRunWhitebox({ endpointIds: wbCheckedSafeIds }),
                  }, "▶ 测试已选接口 (" + wbCheckedSafeIds.length + ")"),
                  h("button", {
                    type: "button", className: "tc-btn sm",
                    disabled: busy || wbRunning || wbScanning || wbSafeEndpoints.length === 0,
                    onClick: () => void handleRunWhitebox({ endpointIds: wbSafeEndpoints.map(ep => ep.id) }),
                  }, "▶ 运行全部安全接口 (" + wbSafeEndpoints.length + ")"),
                  wbFailedEndpoints.length > 0 && h("button", {
                    type: "button", className: "tc-btn sm",
                    style: { background: "#fef3f2", color: "#B91C1C", borderColor: "#fee4e2", fontWeight: 700 },
                    disabled: busy || wbRunning || wbScanning,
                    onClick: () => void handleRunWhitebox({ endpointIds: wbFailedEndpoints.map(ep => ep.id) }),
                  }, "仅重跑失败 (" + wbFailedEndpoints.length + ")"),
                  )),
              (wbRunning || wbScanning) && h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", padding: "5px 10px", borderRadius: "6px", background: wbScanning && !wbRunning ? "#EFF6FF" : "#F8FAFC", border: "1px solid " + (wbScanning && !wbRunning ? "#BFDBFE" : "#E5E7EB"), fontSize: "11.5px", color: wbScanning && !wbRunning ? "#1D4ED8" : "#374151" } },
                h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                  wbScanning && !wbRunning
                    ? (wbScanDetail || "正在扫描后端源码接口（只读源码，不发请求）…")
                    : String(wbExecDetail || "正在测试接口用例…").replace(/^(?:正在测试[：:]\s*)+/, "正在测试：")),
                wbExecTotal > 0 && !wbScanning && h("span", { style: { flex: "none", fontWeight: 600, color: "#2563EB", whiteSpace: "nowrap" } },
                  "已完成 " + wbExecCompleted + " / " + wbExecTotal + " 条")),
              wbResultSummary && h("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", fontSize: "12px" } },
                h("span", { style: { color: "#4B5563" } }, "扫描接口 " + Number(wbResultSummary.scannedEndpoints || wbEndpoints.length) + " 个 · 已执行 " + Number(wbResultSummary.total || 0) + " 条用例"),
                h("span", { className: "tc-chip ok" }, "✓ 通过 " + Number(wbResultSummary.passed || 0)),
                h("span", { className: "tc-chip " + (Number(wbResultSummary.failed || 0) > 0 ? "bad" : "") }, "✕ 失败 " + Number(wbResultSummary.failed || 0)),
                wbResultSummary.updatedAt && h("span", { style: { color: "#9CA3AF", fontSize: "11px" } },
                  "更新于 " + new Date(wbResultSummary.updatedAt).toLocaleTimeString("zh-CN", { hour12: false })))),

            gate.status === "blocked" && h("div", { className: "tc-gate" },
              h("div", { style: { fontWeight: 650, fontSize: "12.5px" } },
                "门禁熔断：白盒有 " + (wbSum?.failed || 0) + " 个接口用例未通过，④ 评审已自动锁定"),
              h("div", { style: { display: "flex", gap: "8px" } },
                h("button", { type: "button", className: "tc-btn sm", disabled: busy || wbRunning, onClick: () => void handleRunWhitebox({ endpointIds: wbFailedEndpoints.map(ep => ep.id) }) }, "仅重跑失败 (" + wbFailedEndpoints.length + ")"),
                h("button", { type: "button", className: "tc-btn sm", disabled: busy, onClick: () => void handleOverrideGate() }, "忽略门禁继续评审"))),

            h("div", { className: "tc-split" },
              h("aside", { className: "tc-card", style: { width: "380px", flex: "none", display: "flex", flexDirection: "column", overflow: "hidden" } },
                h("div", { style: { padding: "8px 10px", borderBottom: "1px solid #EEF2F7", display: "grid", gap: "6px" } },
                  h("input", { className: "tc-in", style: { height: "30px", fontSize: "12px" }, placeholder: "搜索接口路径 / 名称…", value: wbSearch, onChange: e => setWbSearch(e.target.value) }),
                  h("div", { style: { display: "flex", alignItems: "center", gap: "4px", flexWrap: "wrap" } },
                    h("button", { type: "button", className: "tc-btn sm", disabled: wbRunning || wbScanning, onClick: () => setWbCheckedIds(wbSafeEndpoints.map(ep => ep.id)) },
                      " 全选安全接口 (" + wbSafeEndpoints.length + ")"),
                    h("button", { type: "button", className: "tc-btn sm", disabled: wbRunning || wbScanning || wbCheckedIds.length === 0, onClick: () => setWbCheckedIds([]) }, "全不选"),
                    h("span", { style: { marginLeft: "auto", fontSize: "11px", color: "#2563EB", fontWeight: 700 } }, "已选 " + wbCheckedSafeIds.length)),
                  h("div", { style: { display: "flex", gap: "4px", flexWrap: "wrap" } },
                    [
                      { id: "all", label: "全部(" + wbEndpoints.length + ")" },
                      { id: "fe", label: "仅前端调用" },
                      { id: "failed", label: "仅失败(" + wbFailedEndpoints.length + ")" },
                      { id: "shielded", label: " 已屏蔽(" + wbShielded.length + ")" },
                    ].map(f => h("button", {
                      key: f.id, type: "button", className: "tc-chip" + (wbFilter === f.id ? " deep" : ""),
                      style: { height: "22px", fontSize: "11px" },
                      onClick: () => setWbFilter(f.id),
                    }, f.label))),
                  wbModules.length > 1 && h("select", { className: "tc-in", style: { height: "28px", fontSize: "11.5px" }, value: wbModFilter, onChange: e => setWbModFilter(e.target.value) },
                    h("option", { value: "all" }, "全部后端模块 (" + wbModules.length + ")"),
                    wbModules.map(m => h("option", { key: m, value: m }, m)))),
                h("div", { style: { flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden", padding: "6px", display: "flex", flexDirection: "column", gap: "4px" } },
                  filteredWbEndpoints.length === 0
                    ? h("div", { style: { padding: "24px 10px", textAlign: "center", fontSize: "12px", color: "#9CA3AF" } },
                        wbEndpoints.length === 0 ? "尚未扫描到接口，请先点击「 扫描后端接口」" : "无匹配接口")
                    : filteredWbEndpoints.map(ep => {
                        const isSel = activeWbEp?.id === ep.id;
                        const isShield = wbIsShieldedEndpoint(ep);
                        const isChecked = wbCheckedIds.includes(ep.id);
                        const outcome = wbEndpointOutcome(ep);
                        const res = outcome.result;
                        const isPending = !isShield && !res && (wbPendingEndpointIds.includes(ep.id) || (wbRunning && String(wbExecDetail || "").includes(String(ep.path || ""))));
                        const status = isShield
                          ? { text: "屏蔽", color: "#9CA3AF" }
                          : isPending
                            ? { text: "测试中", color: "#2563EB" }
                            : outcome.status === "passed"
                              ? { text: "✓ 通过", color: "#16A34A" }
                              : outcome.status === "failed"
                                ? { text: "✕ 失败", color: "#DC2626" }
                                : { text: "○ 未测", color: "#9CA3AF" };
                        return h("div", {
                          key: ep.id,
                          style: {
                            width: "100%", boxSizing: "border-box", minWidth: 0, display: "flex", alignItems: "center", gap: "6px", padding: "6px 8px",
                            borderRadius: "6px", border: "1px solid " + (isSel ? "#BFDBFE" : "#EEF2F7"),
                            background: isSel ? "#EFF6FF" : (isShield ? "#f8fafc" : "#fff"), cursor: isShield ? "default" : "pointer", textAlign: "left",
                          },
                          onClick: () => {
                            setWbSelApiId(ep.id);
                            setDebugForm({ method: ep.method || "GET", path: ep.path || "", headers: "{}", body: "" });
                            setDebugResp(null);
                          },
                        },
                          h("input", {
                            type: "checkbox", checked: isChecked, disabled: isShield || wbRunning || wbScanning,
                            style: { accentColor: "#2563EB", flex: "none", cursor: isShield ? "not-allowed" : "pointer" },
                            onClick: e => e.stopPropagation(),
                            onChange: e => setWbCheckedIds(prev => e.target.checked ? [...new Set([...prev, ep.id])] : prev.filter(id => id !== ep.id)),
                          }),
                          h("span", { className: "tc-m " + String(ep.method || "GET").toUpperCase(), style: { flex: "none" } }, ep.method),
                          h("div", { style: { flex: 1, minWidth: 0, overflow: "hidden" } },
                            h("div", { className: "tc-mono", title: ep.path, style: { fontSize: "11.5px", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, ep.path),
                            h("div", { style: { fontSize: "10.5px", color: "#9CA3AF", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                              (ep.controller || ep.module || "默认模块") + (ep.summary ? " · " + ep.summary : ""))),
                          h("span", { style: { fontSize: "10.5px", flex: "none", color: status.color, whiteSpace: "nowrap", fontWeight: 700 } }, status.text),
                          !isShield && h("button", {
                            type: "button", className: "tc-btn sm", disabled: busy || wbRunning || wbScanning,
                            title: "仅真实测试这一个接口",
                            style: { height: "22px", padding: "0 7px", fontSize: "10.5px", flex: "none" },
                            onClick: e => { e.stopPropagation(); setWbPendingEndpointIds(prev => [...new Set([...prev, ep.id])]); void handleRunWhitebox({ endpointIds: [ep.id] }); },
                          }, "测试"));
                      }))),

              h("section", { className: "tc-card", style: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" } },
                h("div", { className: "tc-ch", style: { justifyContent: "space-between", flexWrap: "wrap" } },
                  h("div", { style: { display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flexWrap: "wrap" } },
                    activeWbEp && h("span", { className: "tc-m " + String(activeWbEp.method || "GET").toUpperCase() }, activeWbEp.method),
                    h("div", { style: { minWidth: 0, display: "grid", gap: "2px" } },
                      h("span", { className: "tc-mono", style: { fontWeight: 650, fontSize: "13px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                        activeWbEp ? activeWbEp.path : "请选择左侧接口"),
                      activeWbEp && h("span", { style: { fontSize: "11px", color: "#64748b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                        "Controller：" + (activeWbEp.controller || activeWbEp.module || "默认模块") + (activeWbEp.sourceFile ? " · " + activeWbEp.sourceFile : "")))),
                  h("div", { style: { display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" } },
                    activeWbEp && h("span", { className: "tc-chip " + (wbActiveOutcome && wbActiveOutcome.status === "passed" ? "ok" : wbActiveOutcome && wbActiveOutcome.status === "failed" ? "bad" : "") },
                      wbIsShieldedEndpoint(activeWbEp) ? " 屏蔽" : wbActiveOutcome && wbActiveOutcome.status === "passed" ? "✓ 通过" : wbActiveOutcome && wbActiveOutcome.status === "failed" ? "✕ 失败" : "○ 未测试"),
                    activeWbEp && h("button", {
                      type: "button", className: "tc-btn sm deep",
                      disabled: busy || wbRunning || wbScanning || wbIsShieldedEndpoint(activeWbEp),
                      style: wbIsShieldedEndpoint(activeWbEp) ? { background: "#f2f4f7", color: "#9CA3AF", borderColor: "#E5E7EB" } : undefined,
                      onClick: () => { setWbPendingEndpointIds(prev => [...new Set([...prev, activeWbEp.id])]); void handleRunWhitebox({ endpointIds: [activeWbEp.id] }); },
                    }, wbIsShieldedEndpoint(activeWbEp) ? " 安全红线已永久拦截" : "▶ 测试此接口"),
                    h("div", { className: "tc-seg" },
                      h("button", { type: "button", className: wbTab === "assert" ? "on" : "", onClick: () => setWbTab("assert") }, " 接口用例与断言结果"),
                      h("button", { type: "button", className: wbTab === "debug" ? "on" : "", onClick: () => setWbTab("debug") }, " 在线参数调试（含 DELETE 红线拦截）"),
                      h("button", { type: "button", className: wbTab === "source" ? "on deep" : "", onClick: () => setWbTab("source") }, " 原始请求/响应体")))),

                h("div", { style: { flex: 1, overflowY: "auto", padding: "12px 14px" } },
                  !activeWbEp
                    ? h("div", { style: { padding: "40px 20px", textAlign: "center", color: "#9CA3AF" } }, "请选择左侧接口查看用例断言、在线参数调试或原始请求/响应体。")
                    : wbTab === "assert"
                      ? h("div", { style: { display: "grid", gap: "10px" } },
                          activeWbCases.length === 0
                            ? h("div", { style: { padding: "20px", color: "#9CA3AF", textAlign: "center" } },
                                (activeWbEp.destructive || String(activeWbEp.method || "").toUpperCase() === "DELETE")
                                  ? " 该接口已被安全红线永久屏蔽，不会生成或执行自动化用例。"
                                  : "该接口暂无白盒用例（可能为静态视图或尚未运行）。")
                            : activeWbCases.map(c => {
                                const r = wbResultsById.get(c.id);
                                const isPass = wbResultPassed(r);
                                const isSkip = wbResultSkipped(r);
                                const isFail = wbResultFailed(r);
                                const httpCode = r ? (r.httpStatus ?? r.statusCode ?? "-") : "-";
                                const costMs = r ? (r.latencyMs ?? r.durationMs ?? 0) : 0;
                                const checkItems = (r?.checks?.length > 0 ? r.checks : r?.assertions) || [];
                                return h("div", {
                                  key: c.id,
                                  style: {
                                    padding: "10px 12px", borderRadius: "9px",
                                    border: "1px solid " + (isFail ? "#fee4e2" : isPass ? "#d1fadf" : "#E5E7EB"),
                                    background: isFail ? "#fef3f2" : "#fff",
                                  },
                                },
                                  h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" } },
                                    h("strong", { style: { fontSize: "12.5px" } }, `${c.id} · ${c.name || c.title}`),
                                    h("div", { style: { display: "flex", alignItems: "center", gap: "6px" } },
                                      r && h("span", { className: "tc-chip " + (isPass ? "ok" : isSkip ? "warn" : "bad") },
                                        `${isPass ? "✓" : isSkip ? "跳过" : "✕"} HTTP ${httpCode} · ${costMs}ms`),
                                      isFail && h("button", {
                                        type: "button", className: "tc-btn sm deep", disabled: diagLoading,
                                        onClick: () => { setWbTab("source"); void handleDiagnoseWbCase(c.id); },
                                      }, " 查后端源码"))),
                                  r?.error && h("div", { style: { marginTop: "4px", fontSize: "12px", color: "#B91C1C" } }, "错误：" + r.error),
                                  checkItems.length > 0 && h("div", { style: { marginTop: "6px", display: "grid", gap: "3px", fontSize: "12px" } },
                                    checkItems.map((a, idx) => h("div", { key: idx, style: { color: a.passed ? "#15803D" : "#B91C1C" } },
                                      (a.passed ? "✓ " : "✕ ") + (a.detail ? `${a.name || "断言"}：${a.detail}` : (a.message || a.name))))));
                              }))
                      : wbTab === "debug"
                        ? h("div", { style: { display: "grid", gap: "10px" } },
                            debugBlockedReason && h("div", { style: { padding: "8px 10px", borderRadius: "8px", background: "#fef3f2", border: "1px solid #fecdca", color: "#B91C1C", fontSize: "12px", fontWeight: 600 } },
                              " " + debugBlockedReason + "（发送按钮已锁定）"),
                            h("div", { style: { display: "flex", gap: "8px" } },
                              h("select", { className: "tc-in", style: { width: "108px", flex: "none" }, value: debugForm.method, onChange: e => setDebugForm({ ...debugForm, method: e.target.value }) },
                                ["GET", "POST", "PUT", "PATCH", "DELETE"].map(m => h("option", { key: m, value: m }, m))),
                              h("input", { className: "tc-in tc-mono", value: debugForm.path, onChange: e => setDebugForm({ ...debugForm, path: e.target.value }) }),
                              h("button", { type: "button", className: "tc-btn", disabled: busy || Boolean(debugBlockedReason), onClick: () => void handleDebugSend() },
                                debugBlockedReason ? " 已锁定" : "▶ 发送请求")),
                            h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                              "Headers (JSON)",
                              h("textarea", { rows: 2, className: "tc-in tc-mono", value: debugForm.headers, onChange: e => setDebugForm({ ...debugForm, headers: e.target.value }) })),
                            h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                              "Body (JSON)",
                              h("textarea", { rows: 4, className: "tc-in tc-mono", value: debugForm.body, onChange: e => setDebugForm({ ...debugForm, body: e.target.value }) })),
                            debugResp && h("pre", { className: "tc-mono", style: { background: "#0f172a", color: "#e2e8f0", padding: "10px", borderRadius: "8px", fontSize: "11.5px", overflow: "auto", maxHeight: "220px" } },
                              JSON.stringify(debugResp, null, 2)))
                        : h("div", { style: { display: "grid", gap: "10px" } },
                            h("div", { style: { fontSize: "12px", fontWeight: 700, color: "#374151" } }, " 原始请求"),
                            h("pre", { className: "tc-mono", style: { background: "#0f172a", color: "#e2e8f0", padding: "10px", borderRadius: "8px", fontSize: "11.5px", overflow: "auto", margin: 0, maxHeight: "180px" } },
                              JSON.stringify((wbActiveResult && (wbActiveResult.request || wbActiveResult.requestPayload)) || { method: activeWbEp && activeWbEp.method, path: activeWbEp && activeWbEp.path }, null, 2)),
                            h("div", { style: { fontSize: "12px", fontWeight: 700, color: "#374151" } }, " 原始响应"),
                            h("pre", { className: "tc-mono", style: { background: "#0f172a", color: "#e2e8f0", padding: "10px", borderRadius: "8px", fontSize: "11.5px", overflow: "auto", margin: 0, maxHeight: "240px" } },
                              (wbActiveResult && (wbActiveResult.responseText || wbActiveResult.response || wbActiveResult.rawResponse)) || "尚未测试，点击右上角「▶ 测试此接口」发起真实请求。"),
                            h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" } },
                              h("span", { style: { fontSize: "12px", color: "#4B5563" } },
                                "源码位置：" + (activeWbEp.sourceFile ? `${activeWbEp.sourceFile}:${activeWbEp.line || ""}` : "自动沿调用链定位")),
                              h("div", { style: { display: "flex", gap: "6px" } },
                                activeWbCases[0] && h("button", {
                                  type: "button", className: "tc-btn sm deep", disabled: diagLoading,
                                  onClick: () => void handleDiagnoseWbCase(activeWbCases[0].id),
                                }, diagLoading ? " DeepSeek 查源码中…" : " 启动 DeepSeek 源码定位"),
                                h("button", {
                                  type: "button", className: "tc-btn sm", disabled: busy || wbRunning,
                                  onClick: () => void handleRunWhitebox({ caseIds: activeWbCases.map(c => c.id) }),
                                }, "我已修复，重测此接口"))),
                            (() => {
                              const hitDiag = activeWbCases.map(c => diagMap[c.id]).find(Boolean);
                              return hitDiag
                                ? h("pre", { style: { whiteSpace: "pre-wrap", background: "#EFF6FF", border: "1px solid #BFDBFE", borderRadius: "9px", padding: "12px", fontSize: "12.5px", color: "#1e1b4b", lineHeight: 1.6 } },
                                    hitDiag.analysis || JSON.stringify(hitDiag, null, 2))
                                : h("div", { style: { padding: "24px", textAlign: "center", color: "#9CA3AF", fontSize: "12.5px" } },
                                    "点击右上角「 启动 DeepSeek 源码定位」，AI 将沿 路由 → Controller → Service 自动定位报错行并给出修复建议。");
                            })()))))),

          // ---------- STAGE ④ 评审 ----------
          activeStage === "review" && (!gate.unlocked
            ? h("div", { className: "tc-card", style: { maxWidth: "620px", margin: "28px auto", padding: "24px", textAlign: "center", display: "grid", gap: "12px" } },
                h("div", { style: { fontSize: "34px" } }, ""),
                h("h2", { style: { margin: 0, fontSize: "17px" } }, "④ 评审已被白盒门禁锁定"),
                h("p", { style: { margin: 0, fontSize: "13px", color: "#4B5563" } }, gate.reason),
                h("div", { style: { display: "flex", justifyContent: "center", gap: "10px", marginTop: "6px" } },
                  h("button", { type: "button", className: "tc-btn", onClick: () => void setStage("whitebox") }, "← 去 ③ 白盒修复"),
                  h("button", { type: "button", className: "tc-btn", onClick: () => void handleOverrideGate() }, " 忽略门禁继续评审（记入审计）")))
            : h(Fragment, null,
                rvLoginError && h("div", { style: { flex: "none", margin: "0 0 6px", padding: "7px 10px", borderRadius: "5px", background: "#FEF2F2", border: "1px solid #FECACA", borderLeft: "3px solid #DC2626", color: "#991B1B", fontSize: "12px", display: "flex", alignItems: "center", gap: "8px" } },
                  h("span", { style: { flex: 1, minWidth: 0 } }, rvLoginError),
                  h("button", { type: "button", className: "tc-btn sm", onClick: () => { setStage("config"); setCfgDraft(prev => ({ ...prev, loginPathManual: true })); } }, "去 ① 手动设置"),
                  h("button", { type: "button", className: "tc-btn sm", onClick: () => setRvLoginError("") }, "关闭")),
                h("div", { className: "tc-split" },
                  h("aside", { className: "tc-card", style: { width: "312px", flex: "none", display: "flex", flexDirection: "column", overflow: "hidden" } },
                    h("div", { className: "tc-ch", style: { flexWrap: "wrap" } },
                      h("h3", null, "评审用例列表"),
                      rvSum && h("span", { className: "tc-chip " + (rvSum.failed > 0 ? "bad" : "ok"), style: { marginLeft: "auto" } },
                        `通过 ${rvSum.passed}/${rvSum.total}`)),
                    h("div", { style: { display: "flex", gap: "4px", flexWrap: "wrap", padding: "7px 8px", borderBottom: "1px solid #EEF2F7", alignItems: "center" } },
                      [
                        ["all", "全部 (" + rvCards.length + ")"],
                        ["unrun", "待运行 (" + rvUnrunCases.length + ")"],
                        ["passed", "✓ 通过 (" + rvPassedCases.length + ")"],
                        ["failed", "✕ 失败 (" + rvFailedCases.length + ")"],
                      ].map(f => h("button", {
                        key: "rvs-" + f[0], type: "button",
                        className: "tc-chip" + (rvStatusFilter === f[0] ? (f[0] === "failed" ? " bad" : " ok") : ""),
                        style: { height: "23px", fontSize: "11.5px" },
                        onClick: () => setRvStatusFilter(f[0]),
                      }, f[1]))),
                    h("div", { style: { display: "flex", alignItems: "center", gap: "4px", padding: "0 8px 5px" } },
                      h("button", { type: "button", className: "tc-btn sm", style: { height: "22px", padding: "0 6px", fontSize: "11px" }, onClick: () => setRvCheckedIds(rvCards.map(c => c.id)) }, "全选"),
                      h("button", { type: "button", className: "tc-btn sm", style: { height: "22px", padding: "0 6px", fontSize: "11px" }, onClick: () => setRvCheckedIds(rvFailedCases.map(c => c.id)) }, "仅选失败"),
                      h("button", { type: "button", className: "tc-btn sm", style: { height: "22px", padding: "0 6px", fontSize: "11px" }, disabled: rvCheckedIds.length === 0, onClick: () => setRvCheckedIds([]) }, "清空"),
                      h("span", { style: { marginLeft: "auto", fontSize: "11px", color: "#2563EB", fontWeight: 600 } }, "已选 " + rvCheckedIds.length)),
                    h("div", { style: { padding: "0 8px 7px" } },
                      h("input", { className: "tc-in", style: { width: "100%", height: "28px", fontSize: "12px" }, placeholder: "搜索编号 / 标题 / 页面…", value: rvSearch, onChange: e => setRvSearch(e.target.value) })),
                    h("div", { style: { flex: 1, overflowY: "auto", padding: "6px", display: "grid", gap: "3px", alignContent: "start" } },
                      rvCards.length === 0
                        ? h("div", { style: { padding: "28px 12px", textAlign: "center", fontSize: "12px", color: "#9CA3AF", lineHeight: 1.8 } },
                            h("div", { style: { fontSize: "26px" } }, ""),
                            "② 设计暂无已勾选的业务用例。",
                            h("div", null, "请先在 ② 设计生成并勾选用例，再回到 ④ 进入评审。"))
                        : rvVisibleCases.length === 0
                          ? h("div", { style: { padding: "22px 12px", textAlign: "center", fontSize: "12px", color: "#9CA3AF" } }, "当前筛选下没有符合条件的用例")
                          : rvVisibleCases.map(c => {
                            const isSel = activeRvCase?.id === c.id;
                            const isEdited = c.edited || (project.review?.editedSpecIds || []).includes(c.id);
                            const passed = c.status === "passed" || c.passed === true;
                            const failed = c.status === "failed" || c.passed === false;
                            const generatingThis = rvGeneratingActive && !c.hasScript;
                            const runningThis = rvExecutingActive && c.hasScript && !passed && !failed;
                            const statusInfo = passed
                              ? { text: "✓ 通过", color: "#15803D", bg: "#ecfdf3" }
                              : failed
                                ? { text: "✕ 失败", color: "#B91C1C", bg: "#fef3f2" }
                                : generatingThis
                                  ? { text: " 生成脚本中", color: "#1D4ED8", bg: "#EFF6FF" }
                                  : runningThis
                                    ? { text: " 评审中", color: "#2563EB", bg: "#EFF6FF" }
                                    : !c.hasScript
                                      ? { text: "○ 待生成脚本", color: "#9CA3AF", bg: "#f8fafc" }
                                      : { text: " 脚本就绪·待运行", color: "#1D4ED8", bg: "#EFF6FF" };
                            return h("button", {
                              key: c.id, type: "button",
                              style: {
                                width: "100%", display: "flex", alignItems: "flex-start", gap: "7px", padding: "8px 9px",
                                borderRadius: "8px", border: "1px solid " + (isSel ? "#BFDBFE" : "#EEF2F7"),
                                background: isSel ? "#EFF6FF" : "#fff", cursor: "pointer", textAlign: "left",
                              },
                              onClick: () => { setRvSelCaseId(c.id); setSpecDirty(false); },
                            },
                              h("input", {
                                type: "checkbox", checked: rvCheckedIds.includes(c.id),
                                style: { margin: "4px 0 0", flex: "none", accentColor: "#2563EB", cursor: "pointer" },
                                onClick: e => e.stopPropagation(),
                                onChange: e => setRvCheckedIds(prev => e.target.checked ? [...new Set([...prev, c.id])] : prev.filter(id => id !== c.id)),
                              }),
                              h("span", { style: { width: "6px", height: "6px", borderRadius: "50%", background: statusInfo.color, flex: "none", marginTop: "6px" } }),
                              h("div", { style: { flex: 1, minWidth: 0, display: "grid", gap: "1px" } },
                                h("div", { style: { fontWeight: 600, fontSize: "12px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#111827" } }, c.title || c.name || c.id),
                                h("div", { style: { fontSize: "10.5px", color: "#6B7280", display: "flex", gap: "5px", overflow: "hidden", whiteSpace: "nowrap" } },
                                  h("span", null, c.id),
                                  h("span", { style: { color: statusInfo.color, fontWeight: 600 } }, statusInfo.text),
                                  c.durationMs > 0 && h("span", null, c.durationMs + "ms"),
                                  c.needsRerun && h("span", { style: { color: "#D97706", fontWeight: 600 } }, "代码已更新·待重跑"),
                                  isEdited && h("span", { style: { color: "#D97706" } }, "已改代码"))));
                          }))),

                  h("section", { className: "tc-card", style: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" } },
                    h("div", { className: "tc-ch", style: { justifyContent: "space-between", flexWrap: "nowrap", gap: "8px", height: "40px", padding: "0 10px", overflow: "hidden" } },
                      h("div", { style: { display: "flex", alignItems: "center", gap: "7px", minWidth: 0, flex: 1 } },
                        activeRvCase && h("span", { style: { width: "7px", height: "7px", borderRadius: "50%", flex: "none", background: activeRvCase.status === "passed" ? "#16A34A" : activeRvCase.status === "failed" ? "#DC2626" : "#9CA3AF" } }),
                        h("strong", { style: { fontSize: "12.5px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, activeRvCase ? (activeRvCase.id + " · " + (activeRvCase.title || "")) : "选择左侧用例")),
                      h("div", { style: { display: "flex", alignItems: "center", gap: "4px", flex: "none" } },
                        activeRvCase && activeRvCase.defectUrl && h("a", { href: activeRvCase.defectUrl, target: "_blank", rel: "noreferrer", style: { fontSize: "11px", color: "#2563EB", fontWeight: 700 } }, "缺陷单"),
                        activeRvCase && h("button", { type: "button", className: "tc-btn sm", disabled: busy || rvGeneratingActive || rvExecutingActive, onClick: () => void handleGenerateReviewCode(false, { caseIds: [activeRvCase.id] }) }, "重生成代码"),
                        activeRvCase && h("button", { type: "button", className: "tc-btn sm", disabled: busy || rvExecuting, onClick: () => void handleRunReviewCases([activeRvCase.id]) }, "重跑"),
                        activeRvCase && activeRvCase.status === "failed" && h("button", { type: "button", className: "tc-btn sm pri", disabled: rvExecuting, onClick: () => void handleAiFixSpec(activeRvCase.id) }, rvExecuting ? "修复中…" : "AI 修复并重跑"),
                        h("div", { className: "tc-seg" },
                          h("button", { type: "button", className: rvTab === "replay" ? "on" : "", onClick: () => setRvTab("replay") }, "证据"),
                          h("button", { type: "button", className: rvTab === "code" ? "on" : "", onClick: () => setRvTab("code") }, "代码"),
                          h("button", { type: "button", className: rvTab === "log" ? "on" : "", onClick: () => setRvTab("log") }, "日志")))),

                    activeRvCase && h("div", {
                      style: { flex: "none", height: "32px", display: "flex", alignItems: "center", gap: "8px", padding: "0 10px", background: activeRvCase.status === "failed" ? "#FEF2F2" : "#fff", borderTop: "1px solid #EEF2F7", borderBottom: "1px solid #E5E7EB", overflow: "hidden" },
                    },
                      h("span", { style: { width: "3px", height: "16px", flex: "none", background: activeRvCase.status === "failed" ? "#DC2626" : activeRvCase.status === "passed" ? "#16A34A" : "#9CA3AF" } }),
                      h("span", { style: { flex: 1, minWidth: 0, fontSize: "11.5px", color: activeRvCase.status === "failed" ? "#991B1B" : "#4B5563", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: String(activeRvCase.error || "") },
                        activeRvCase.needsRerun
                          ? "代码已更新，点击右上角「重跑」录制最新回放（旧录屏保留可读）"
                          : activeRvCase.status === "failed"
                            ? "失败：" + String(activeRvCase.error || (activeRvCase.attribution && activeRvCase.attribution.cause) || "自动化断言未通过").split(/\r?\n/)[0]
                            : activeRvCase.status === "passed"
                              ? "通过 · 耗时 " + (activeRvCase.durationMs || 0) + "ms" + (activeRvCase.route ? " · " + activeRvCase.route : "")
                              : "尚未执行，点击右上角重跑即可录制回放"),
                      h("button", { type: "button", className: "tc-btn sm", style: { height: "22px", padding: "0 7px", fontSize: "11px", flex: "none" }, onClick: () => setRvBasisOpen(v => !v) }, "用例依据 " + (rvBasisOpen ? "▴" : "▾"))),
                    rvBasisOpen && h("div", { "data-basis-overlay": "1", style: { position: "fixed", inset: 0, zIndex: 75 }, onClick: () => setRvBasisOpen(false) }),
                    rvBasisOpen && activeRvCase && h("div", {
                      style: { position: "absolute", right: "12px", top: "72px", zIndex: 80, width: "420px", maxWidth: "70%", background: "#fff", border: "1px solid #D1D5DB", borderRadius: "6px", boxShadow: "0 10px 28px rgba(17,24,39,.16)", padding: "10px 12px", display: "grid", gap: "6px", fontSize: "11.5px", color: "#374151", lineHeight: 1.6 },
                    },
                      h("div", { style: { display: "flex", alignItems: "center", gap: "8px" } },
                        h("strong", null, "用例依据（来自 ② 设计）"),
                        h("span", { style: { color: "#9CA3AF" } }, (activeRvCase.pageName || activeRvCase.moduleName || "未分页") + " · " + (activeRvCase.priority || "P1")),
                        h("button", { type: "button", className: "tc-btn sm", style: { marginLeft: "auto", height: "20px", padding: "0 6px" }, onClick: () => setRvBasisOpen(false) }, "收起")),
                      h("div", null, h("strong", null, "操作步骤："), String(activeRvCase.steps || "② 用例未填写操作步骤").slice(0, 600)),
                      h("div", null, h("strong", null, "预期结果："), String(activeRvCase.expected || "② 用例未填写预期结果").slice(0, 400))),

                    h("div", { style: { flex: 1, minHeight: 0, overflow: "hidden", padding: "0" } },
                      !activeRvCase
                        ? h("div", { style: { padding: "40px 20px", textAlign: "center", color: "#9CA3AF" } },
                            "点击左上角「 生成测试代码」或「▶ 运行评审」，即可在此原地查看录屏回放、在线修改 Playwright 代码并单条重跑。")
                        : rvTab === "replay"
                          ? (() => {
                              const effRunId = project.links?.reviewRunId || ("tc-review-" + String(project.id || "default").replace(/[^a-zA-Z0-9_-]/g, "-"));
                              const safeCid = String(activeRvCase.id || "TC-001").replace(/[^a-zA-Z0-9_-]/g, "_");
                              const mediaVer = encodeURIComponent(String(project.updatedAt || activeRvCase.rerunCount || "1"));
                              const steps = Array.isArray(activeRvCase.traceSteps) ? activeRvCase.traceSteps : [];
                              const shotSteps = steps.filter(st => st && st.screenshotAvailable !== false);
                              const shots = shotSteps.map((st, idx) => {
                                const rel = st.screenshot || ("evidence/screenshots/" + safeCid + "/0" + (idx + 1) + ".png");
                                return {
                                  index: idx,
                                  stepNum: st.index || (idx + 1),
                                  title: st.title || ("步骤 " + (idx + 1)),
                                  status: st.status || "ok",
                                  ms: st.ms || 0,
                                  detail: st.detail || "",
                                  src: ROUTE + "?autoReviewMedia=" + encodeURIComponent(effRunId) + "&file=" + encodeURIComponent(rel) + "&v=" + mediaVer,
                                };
                              });
                              const videoRel = activeRvCase.videoFile || activeRvCase.video || (steps.length > 0 ? ("evidence/videos/" + safeCid + ".webm") : "");
                              const videoSrc = videoRel ? (ROUTE + "?autoReviewMedia=" + encodeURIComponent(effRunId) + "&file=" + encodeURIComponent(videoRel) + "&v=" + mediaVer) : "";
                              const route = activeRvCase.route || "/";
                              const openShot = (i) => {
                                const sh = shots[i];
                                if (!sh) return;
                                setRvLightboxShot({ kind: "image", shots, index: i, src: sh.src, title: activeRvCase.id + " · 步骤 " + sh.stepNum + "：" + sh.title });
                              };
                              const openVideo = () => {
                                if (!videoSrc) return;
                                setRvLightboxShot({ kind: "video", src: videoSrc, title: activeRvCase.id + " · " + (activeRvCase.title || "全程录屏回放") });
                              };
                              const moveShot = (delta) => {
                                if (!rvLightboxShot || rvLightboxShot.kind !== "image") return;
                                const list = rvLightboxShot.shots || [];
                                const next = (Number(rvLightboxShot.index) || 0) + delta;
                                if (next < 0 || next >= list.length) return;
                                const sh = list[next];
                                setRvLightboxShot({ ...rvLightboxShot, index: next, src: sh.src, title: activeRvCase.id + " · 步骤 " + sh.stepNum + "：" + sh.title });
                              };
                              const lightbox = rvLightboxShot && h("div", {
                                className: "tc-modal-bg",
                                tabIndex: 0,
                                ref: node => { if (node && !node.__tcFocused2) { node.__tcFocused2 = true; try { node.focus() } catch {} } },
                                onClick: () => setRvLightboxShot(null),
                                onKeyDown: e => {
                                  if (rvLightboxShot.kind !== "image") return;
                                  if (e.key === "ArrowLeft") { e.preventDefault(); moveShot(-1) }
                                  if (e.key === "ArrowRight") { e.preventDefault(); moveShot(1) }
                                  if (e.key === "Escape") setRvLightboxShot(null)
                                },
                                style: { zIndex: 9999, outline: "none" },
                              },
                                h("div", {
                                  className: "tc-modal",
                                  style: { maxWidth: "90vw", width: "auto", background: "#0F172A", color: "#F8FAFC", border: "1px solid #334155" },
                                  onClick: e => e.stopPropagation(),
                                },
                                  h("div", { className: "tc-ch", style: { borderBottom: "1px solid #1E293B", justifyContent: "space-between", gap: "10px" } },
                                    h("strong", { style: { fontSize: "12.5px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, rvLightboxShot.title || ""),
                                    h("div", { style: { display: "flex", gap: "5px" } },
                                      rvLightboxShot.kind === "image" && h("button", { type: "button", className: "tc-btn sm", onClick: () => moveShot(-1) }, "← 上一张"),
                                      rvLightboxShot.kind === "image" && h("button", { type: "button", className: "tc-btn sm", onClick: () => moveShot(1) }, "下一张 →"),
                                      h("button", { type: "button", className: "tc-btn sm", onClick: () => setRvLightboxShot(null) }, "关闭"))),
                                  h("div", { style: { padding: "12px", display: "grid", placeItems: "center", maxHeight: "86vh", overflow: "auto", background: "#020617" } },
                                    rvLightboxShot.kind === "video"
                                      ? h("video", { controls: true, autoPlay: true, src: rvLightboxShot.src, style: { maxWidth: "86vw", maxHeight: "82vh", objectFit: "contain", background: "#020617" } })
                                      : h("img", { src: rvLightboxShot.src, alt: rvLightboxShot.title || "", style: { maxWidth: "86vw", maxHeight: "82vh", objectFit: "contain", background: "#020617" } }))));
                              return h(Fragment, null,
                                h("div", { className: "tc-evidence-v2", style: { height: "100%", display: "flex", flexDirection: "column", gap: "8px", padding: "8px", minHeight: 0, overflow: "hidden" } },
                                  h("div", { style: { flex: "1 1 62%", minHeight: 0, display: "flex", gap: "10px" } },
                                    h("div", { style: { flex: "0 0 68%", minWidth: 0, display: "flex", flexDirection: "column", background: "#fff", border: "1px solid #E5E7EB", borderRadius: "8px", overflow: "hidden" } },
                                      h("div", { style: { height: "32px", flex: "none", display: "flex", alignItems: "center", gap: "6px", padding: "0 9px", background: "#F8FAFC", borderBottom: "1px solid #E5E7EB" } },
                                        h("span", { style: { fontSize: "11.5px", fontWeight: 600, color: "#374151" } }, "全程录屏回放"),
                                        h("div", { style: { marginLeft: "auto", display: "flex", alignItems: "center", gap: "4px" } },
                                          h("select", {
                                            className: "tc-in", defaultValue: "1", title: "播放速度",
                                            style: { height: "22px", width: "58px", fontSize: "11px", padding: "0 2px" },
                                            onChange: e => { const v = document.querySelector('[data-rv-video-v2]'); if (v) v.playbackRate = Number(e.target.value); },
                                          }, ["0.5", "1", "1.5", "2"].map(s => h("option", { key: s, value: s }, s + "x"))),
                                          h("button", { type: "button", className: "tc-btn sm", style: { height: "22px", padding: "0 7px", fontSize: "11px" }, disabled: !videoSrc, onClick: openVideo }, "大屏放大"),
                                          h("a", { href: videoSrc ? videoSrc + "&download=1" : "#", target: "_blank", rel: "noreferrer", style: { fontSize: "11px", color: "#2563EB", textDecoration: "none", padding: "0 4px" } }, "下载视频"))),
                                      h("div", { style: { flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "#0F172A", padding: "4px" } },
                                        videoSrc
                                          ? h("video", {
                                              "data-rv-video-v2": "1",
                                              key: videoSrc + "-" + (activeRvCase.rerunCount || 0),
                                              controls: true, preload: "metadata", src: videoSrc,
                                              onClick: openVideo,
                                              style: { width: "100%", height: "100%", maxWidth: "100%", maxHeight: "100%", objectFit: "contain", display: "block", background: "#0F172A", cursor: "zoom-in" },
                                            })
                                          : h("div", { style: { color: "#94A3B8", fontSize: "12px" } }, "暂无录屏文件"))),
                                    h("div", { style: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", background: "#fff", border: "1px solid #E5E7EB", borderRadius: "8px", overflow: "hidden" } },
                                      h("div", { style: { height: "32px", flex: "none", display: "flex", alignItems: "center", gap: "6px", padding: "0 9px", background: "#F8FAFC", borderBottom: "1px solid #E5E7EB" } },
                                        h("span", { style: { fontSize: "11.5px", fontWeight: 600, color: "#374151", whiteSpace: "nowrap" } }, "执行步骤 (" + steps.length + " 步)"),
                                        h("span", { style: { fontSize: "10.5px", color: "#9CA3AF", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, route)),
                                      h("div", { style: { flex: 1, minHeight: 0, overflowY: "auto", padding: "8px", display: "grid", gap: "5px", alignContent: "start" } },
                                        steps.length === 0
                                          ? h("div", { style: { color: "#9CA3AF", fontSize: "11.5px", textAlign: "center", padding: "16px 4px" } }, "暂无执行步骤")
                                          : steps.map((st, idx) => h("button", {
                                              key: st.index || idx, type: "button",
                                              onClick: () => setRvReplayStepIdx(idx),
                                              style: { display: "flex", alignItems: "flex-start", gap: "6px", width: "100%", padding: "5px 7px", textAlign: "left", background: idx === rvReplayStepIdx ? "#EFF6FF" : "#fff", border: "1px solid " + (idx === rvReplayStepIdx ? "#BFDBFE" : "#E5E7EB"), borderRadius: "5px", cursor: "pointer" },
                                            },
                                              h("span", { style: { color: st.status === "fail" ? "#DC2626" : "#16A34A", fontSize: "10px", lineHeight: "16px", flex: "none" } }, st.status === "fail" ? "✕" : "✓"),
                                              h("span", { style: { flex: 1, minWidth: 0, fontSize: "11px", color: "#374151", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, (st.index || (idx + 1)) + ". " + (st.title || "")),
                                              h("span", { style: { fontSize: "10px", color: "#9CA3AF", flex: "none" } }, (st.ms || 0) + "ms")))))),
                                  h("div", { style: { flex: "1 1 38%", minHeight: "155px", display: "flex", flexDirection: "column", background: "#fff", border: "1px solid #E5E7EB", borderRadius: "8px", overflow: "hidden" } },
                                    h("div", { style: { height: "30px", flex: "none", display: "flex", alignItems: "center", padding: "0 9px", background: "#F8FAFC", borderBottom: "1px solid #E5E7EB", fontSize: "11.5px", fontWeight: 600, color: "#374151" } },
                                      "步骤截图 (" + shots.length + " 张) · 点击任意图片放大查看"),
                                    h("div", { style: { flex: 1, minHeight: 0, overflowX: "auto", overflowY: "hidden", display: "flex", gap: "10px", padding: "8px 10px", alignItems: "stretch" } },
                                      shots.length === 0
                                        ? h("div", { style: { color: "#9CA3AF", fontSize: "11.5px", alignSelf: "center" } }, "暂无步骤截图")
                                        : shots.map((sh, idx) => h("button", {
                                            key: sh.stepNum, type: "button",
                                            onClick: () => openShot(idx),
                                            style: { flex: "0 0 200px", width: "200px", display: "flex", flexDirection: "column", padding: 0, background: "#fff", border: idx === rvReplayStepIdx ? "2px solid #2563EB" : "1px solid #E5E7EB", borderRadius: "6px", overflow: "hidden", cursor: "zoom-in", textAlign: "left" },
                                          },
                                            h("div", { style: { height: "72%", minHeight: 0, position: "relative", background: "#0F172A" } },
                                              h("img", { src: sh.src, alt: sh.title, style: { width: "100%", height: "100%", objectFit: "cover", display: "block" } }),
                                              h("span", { style: { position: "absolute", top: "4px", right: "4px", background: "rgba(255,255,255,.88)", color: "#374151", fontSize: "10px", borderRadius: "3px", padding: "1px 5px" } }, "放大")),
                                            h("div", { style: { flex: 1, minHeight: 0, padding: "4px 6px", display: "grid", gap: "1px", alignContent: "center" } },
                                              h("span", { style: { fontSize: "10.5px", fontWeight: 600, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, sh.stepNum + ". " + sh.title),
                                              h("span", { style: { fontSize: "10px", color: sh.status === "fail" ? "#DC2626" : "#16A34A" } }, (sh.status === "fail" ? "✕ 失败" : "✓ 通过") + " · " + sh.ms + "ms")))))),
                                lightbox));
                            })()
                          : rvTab === "code"
                            ? h("div", { style: { display: "grid", gap: "10px", height: "100%" } },
                                h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", padding: "7px 10px", borderRadius: "8px", background: "#f8fafc", border: "1px solid #E5E7EB", fontSize: "12px" } },
                                  h("span", null, `注入环境（来自 ①）：baseURL = ${project.env.frontendUrl} · 账号 = ${project.env.username || "匿名"}`),
                                  h("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap" } },
                                    activeRvCase.edited && h("button", { type: "button", className: "tc-btn sm", disabled: busy, onClick: () => void handleSaveSpec(false, true) }, " 还原默认代码"),
                                    h("button", { type: "button", className: "tc-btn sm deep", disabled: busy || rvExecuting, onClick: () => void handleAiFixSpec(activeRvCase.id) }, " DeepSeek 自动修复"),
                                    h("button", { type: "button", className: "tc-btn sm", disabled: busy, onClick: () => void handleSaveSpec(false, false) }, "保存代码"),
                                    h("button", { type: "button", className: "tc-btn sm", disabled: busy || rvExecuting, onClick: () => void handleSaveSpec(true, false) }, "▶ 保存并单条重跑"))),
                                h("textarea", {
                                  className: "tc-in tc-mono",
                                  rows: 16,
                                  style: { background: "#0f172a", color: "#e2e8f0", borderColor: "#334155", fontSize: "12px", lineHeight: 1.6 },
                                  value: specDraft,
                                  placeholder: "// 在此直接编辑 Playwright 测试代码，保存后点击「保存并单条重跑」…",
                                  onChange: e => { setSpecDraft(e.target.value); setSpecDirty(true); },
                                }))
                            : h("div", { style: { display: "grid", gap: "10px" } },
                                Array.isArray(activeRvCase.assertions) && activeRvCase.assertions.length > 0 && h("div", { style: { display: "grid", gap: "4px" } },
                                  activeRvCase.assertions.map((a, i) => h("div", {
                                    key: i,
                                    style: { padding: "6px 10px", borderRadius: "7px", fontSize: "12px", background: a.passed ? "#ecfdf3" : "#fef3f2", color: a.passed ? "#15803D" : "#B91C1C" },
                                  }, (a.passed ? "✓ " : "✕ ") + a.message))),
                                h("pre", { className: "tc-mono", style: { background: "#0f172a", color: "#CBD5E1", padding: "12px", borderRadius: "9px", fontSize: "12px", whiteSpace: "pre-wrap", margin: 0 } },
                                  activeRvCase.log || activeRvCase.error || JSON.stringify(activeRvCase, null, 2))))))))),

        // ④ 评审 · 评审报告预览弹窗（内嵌完整 HTML 报告：图表 / AI 分析 / 视频 / 截图）
        reportModalOpen && rvReport && h("div", { className: "tc-modal-bg", onClick: () => setReportModalOpen(false) },
          h("div", {
            className: "tc-modal",
            style: { width: "95vw", maxWidth: "1280px", height: "90vh", maxHeight: "90vh" },
            onClick: e => e.stopPropagation(),
          },
            h("div", { className: "tc-ch", style: { flexWrap: "wrap", gap: "8px", flex: "none" } },
              h("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", minWidth: 0 } },
                h("h3", { style: { margin: 0 } }, " 全流程 QA 综合报告"),
                h("span", { className: "tc-chip ok" },
                  "通过率 " + (rvReport.summary?.passRate ?? 0) + "%"
                  + (formatRateDeltaText(rvReport.summary?.passRateDelta) ? "（" + formatRateDeltaText(rvReport.summary?.passRateDelta) + "）" : "")),
                h("span", { className: "tc-chip", style: { background: "#EFF6FF", color: "#1D4ED8", borderColor: "#BFDBFE" } },
                  `通过 ${rvReport.summary?.passed ?? 0} / 失败 ${rvReport.summary?.failed ?? 0} · 共 ${rvReport.summary?.total ?? 0} 条`),
                h("span", { style: { fontSize: "11.5px", color: "#9CA3AF" } }, "保存于 " + rvReportTimeLabel)),
              h("div", { style: { marginLeft: "auto", display: "flex", gap: "6px", flexWrap: "wrap" } },
                h("button", {
                  type: "button", className: "tc-btn sm", disabled: rvReporting,
                  onClick: () => void handleGenerateReviewReport(),
                }, rvReporting ? " 刷新中 " + reviewReportProgress.pct + "%" : " 刷新报告"),
                h("a", {
                  className: "tc-btn sm", href: rvReportDownloadUrl, target: "_blank", rel: "noreferrer",
                  style: { textDecoration: "none" },
                }, " 下载离线 HTML（含视频与图片）"),
                h("a", {
                  className: "tc-btn sm", href: rvWhiteboxReportUrl || "#", target: "_blank", rel: "noreferrer",
                  style: { textDecoration: "none", opacity: rvWhiteboxReportUrl ? 1 : 0.45, pointerEvents: rvWhiteboxReportUrl ? "auto" : "none" },
                  title: rvWhiteboxReportUrl ? "下载新版独立白盒专项报告" : "本轮未执行白盒测试，暂无白盒报告",
                }, " 导出白盒报告 (HTML)"),
                h("a", {
                  className: "tc-btn sm", href: rvReportZipUrl, target: "_blank", rel: "noreferrer",
                  style: { textDecoration: "none" },
                }, " 下载完整包（HTML + 原始视频/图片 ZIP）"),
                h("a", {
                  className: "tc-btn sm", href: rvReportPreviewUrl, target: "_blank", rel: "noreferrer",
                  style: { textDecoration: "none" },
                }, "↗ 新标签页打开"),
                h("button", {
                  type: "button", className: "tc-btn sm", disabled: copyingReport,
                  title: "生成 Markdown 测试汇报摘要并复制到剪贴板，可直接粘贴到群聊或 PR",
                  onClick: () => void handleCopyReportSummary(),
                }, copyingReport ? " 复制中…" : " 复制汇报摘要"),
                h("button", { type: "button", className: "tc-btn sm", onClick: () => setReportModalOpen(false) }, "✕ 关闭"))),
            (rvReporting || reviewReportProgress.visible) && h("div", { style: { flex: "none", padding: "6px 14px", borderTop: "1px solid #EEF2F7", borderBottom: "1px solid #EEF2F7", background: "#fafbff" } },
              renderPercentBar(reviewReportProgress.pct, reviewReportProgress.detail)),
            h("div", { style: { flex: 1, minHeight: 0, display: "flex", background: "#fff" } },
              h("iframe", {
                src: rvReportPreviewUrl,
                title: "评审报告预览",
                style: { flex: 1, width: "100%", height: "100%", border: 0, display: "block" },
              })))),

        // ③ 白盒 · 白盒报告预览弹窗（点「预览白盒报告」弹出查看，顶部提供「导出白盒报告」按钮）
        wbReportModalOpen && project.links.whiteboxRunId && h("div", { className: "tc-modal-bg", onClick: () => setWbReportModalOpen(false) },
          h("div", {
            className: "tc-modal",
            style: { width: "94vw", maxWidth: "1240px", height: "88vh", maxHeight: "88vh" },
            onClick: e => e.stopPropagation(),
          },
            h("div", { className: "tc-ch", style: { flexWrap: "wrap", gap: "8px", flex: "none" } },
              h("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
                h("h3", { style: { margin: 0 } }, "白盒接口测试报告"),
                h("span", { className: "tc-chip" }, "总接口 " + wbEndpoints.length),
                h("span", { className: "tc-chip ok" }, "✓ 通过 " + wbPassedEndpoints.length),
                h("span", { className: "tc-chip " + (wbFailedEndpoints.length > 0 ? "bad" : "") }, "✕ 失败 " + wbFailedEndpoints.length)),
              h("div", { style: { marginLeft: "auto", display: "flex", gap: "6px", flexWrap: "wrap" } },
                h("a", {
                  className: "tc-btn sm pri",
                  href: ROUTE + "?apiWhiteboxReport=" + encodeURIComponent(project.links.whiteboxRunId),
                  download: "whitebox-report.html",
                  target: "_blank", rel: "noreferrer",
                  style: { textDecoration: "none" },
                }, "导出白盒报告"),
                h("a", {
                  className: "tc-btn sm",
                  href: ROUTE + "?apiWhiteboxReport=" + encodeURIComponent(project.links.whiteboxRunId),
                  target: "_blank", rel: "noreferrer",
                  style: { textDecoration: "none" },
                }, "↗ 新标签页打开"),
                h("button", { type: "button", className: "tc-btn sm", onClick: () => setWbReportModalOpen(false) }, "✕ 关闭"))),
            h("div", { style: { flex: 1, minHeight: 0, display: "flex", background: "#fff" } },
              h("iframe", {
                src: ROUTE + "?apiWhiteboxReport=" + encodeURIComponent(project.links.whiteboxRunId) + "&v=" + encodeURIComponent(wbResultSummary?.updatedAt || project.updatedAt || ""),
                title: "白盒报告预览",
                style: { flex: 1, width: "100%", height: "100%", border: 0, display: "block" },
              })))),

        // ② 设计 · 新增测试用例表单弹窗（编号自动生成）
        newCaseOpen && h("div", { className: "tc-modal-bg", onClick: () => !addingCase && setNewCaseOpen(false) },
          h("form", {
            className: "tc-modal", style: { maxWidth: "660px" }, onClick: e => e.stopPropagation(),
            onSubmit: e => { e.preventDefault(); void handleAddNewCase(); },
          },
            h("div", { className: "tc-ch" },
              h("h3", null, "＋ 新增测试用例"),
              h("button", { type: "button", className: "tc-btn sm", style: { marginLeft: "auto" }, disabled: addingCase, onClick: () => setNewCaseOpen(false) }, "关闭")),
            h("div", { className: "tc-cb", style: { display: "grid", gap: "10px", overflowY: "auto" } },
              h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" } },
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600, color: "#4B5563" } },
                  "用例编号（自动生成，可微调）",
                  h("input", { className: "tc-in tc-mono", value: newCaseDraft.caseId, placeholder: "TC-023", onChange: e => setNewCaseDraft({ ...newCaseDraft, caseId: e.target.value }) })),
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600, color: "#4B5563" } },
                  "所属模块（可选现有模块或输入新模块名）",
                  h("input", { className: "tc-in", list: "tc-newcase-modules", value: newCaseDraft.moduleName, placeholder: "例如：登录模块", onChange: e => setNewCaseDraft({ ...newCaseDraft, moduleName: e.target.value }) }),
                  h("datalist", { id: "tc-newcase-modules" }, (project.design?.modules || []).map(m => h("option", { key: m.name, value: m.name }))))),
              h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600, color: "#4B5563" } },
                "用例标题（必填）",
                h("input", { className: "tc-in", required: true, autoFocus: true, value: newCaseDraft.title, placeholder: "用一句话描述要验证的业务行为", onChange: e => setNewCaseDraft({ ...newCaseDraft, title: e.target.value }) })),
              h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" } },
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600, color: "#4B5563" } },
                  "优先级",
                  h("select", { className: "tc-in", value: newCaseDraft.priority, onChange: e => setNewCaseDraft({ ...newCaseDraft, priority: e.target.value }) },
                    h("option", { value: "P0" }, "P0 · 核心阻断"),
                    h("option", { value: "P1" }, "P1 · 重要功能"),
                    h("option", { value: "P2" }, "P2 · 一般边界"))),
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600, color: "#4B5563" } },
                  "分类",
                  h("select", { className: "tc-in", value: newCaseDraft.category, onChange: e => setNewCaseDraft({ ...newCaseDraft, category: e.target.value }) },
                    ["功能", "边界", "异常", "安全"].map(cat => h("option", { key: cat, value: cat }, cat))))),
              h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600, color: "#4B5563" } },
                "前置条件",
                h("input", { className: "tc-in", value: newCaseDraft.precondition, placeholder: "例如：已使用管理员账号登录", onChange: e => setNewCaseDraft({ ...newCaseDraft, precondition: e.target.value }) })),
              h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600, color: "#4B5563" } },
                "操作步骤（多行）",
                h("textarea", { rows: 3, className: "tc-in", value: newCaseDraft.steps, placeholder: "1. 打开页面\n2. 输入测试数据\n3. 点击提交", onChange: e => setNewCaseDraft({ ...newCaseDraft, steps: e.target.value }) })),
              h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600, color: "#4B5563" } },
                "预期结果（多行）",
                h("textarea", { rows: 3, className: "tc-in", value: newCaseDraft.expected, placeholder: "描述页面应出现的可见输出或状态变化", onChange: e => setNewCaseDraft({ ...newCaseDraft, expected: e.target.value }) })),
              h("div", { style: { fontSize: "11.5px", color: "#9CA3AF" } }, "提示：保存后会自动选中该模块并高亮滚动到新用例，可通过「↩ 撤销」回退。")),
            h("div", { className: "tc-ch", style: { justifyContent: "flex-end", borderTop: "1px solid #EEF2F7", borderBottom: 0 } },
              h("button", { type: "button", className: "tc-btn", disabled: addingCase, onClick: () => setNewCaseOpen(false) }, "取消"),
              h("button", { type: "submit", className: "tc-btn pri", disabled: addingCase || busy }, addingCase ? " 保存中…" : "✅ 确认新增")))),

        repoOverviewOpen && h(RepoOverviewModal, { project, data: repoOverviewData, loading: repoOverviewLoading, onRefresh: handleFetchRepoOverview, onClose: () => setRepoOverviewOpen(false) }),

        // Native ② 设计 Page Scan & Case Generation Modal
        genModalOpen && h("div", { className: "tc-modal-bg", onClick: () => !generatingCases && setGenModalOpen(false) },
          h("div", { className: "tc-modal", style: { maxWidth: "680px" }, onClick: e => e.stopPropagation() },
            h("div", { className: "tc-ch" },
              h("h3", null, ` 扫描项目页面并生成测试用例 · ${project.meta.name}`),
              h("div", { style: { marginLeft: "auto", display: "flex", gap: "6px" } },
                h("button", { type: "button", className: "tc-btn sm", disabled: scanningPages || generatingCases, onClick: () => void handleScanPages(false) },
                  scanningPages ? " 扫描中…" : "↻ 重新扫描源码"),
                h("button", { type: "button", className: "tc-btn sm", disabled: generatingCases, onClick: () => setGenModalOpen(false) }, "关闭"))),
            h("div", { className: "tc-cb", style: { display: "grid", gap: "12px", overflowY: "auto" } },
              h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap", padding: "8px 12px", borderRadius: "9px", background: "#f8fafc", border: "1px solid #E5E7EB" } },
                h("div", { style: { fontSize: "12px", color: "#4B5563" } },
                  "源码目录：", h("code", { className: "tc-mono" }, project.meta.sourceDir || "未设置")),
                h("div", { className: "tc-seg" },
                  h("button", {
                    type: "button", className: project.policy.designMode === "fast" ? "on" : "",
                    onClick: () => void patchProject({ policy: { designMode: "fast" } }),
                  }, " 极速生成（4条/页）"),
                  h("button", {
                    type: "button", className: project.policy.designMode === "deep" ? "on deep" : "",
                    onClick: () => void patchProject({ policy: { designMode: "deep" } }),
                  }, " DeepSeek 深度（7条/页）"))),

              scanningPages && h("div", { style: { display: "grid", gap: "5px" } },
                h("div", { style: { fontSize: "12px", color: "#2563EB", fontWeight: 600 } }, " 正在只读扫描源码中的前端路由、页面视图与后端模块…"),
                h("div", { className: "tc-pbar" }, h("i", null))),

              (generatingCases || designProgress.visible) && h("div", { style: { padding: "12px", borderRadius: "10px", background: "#EFF6FF", border: "1px solid #BFDBFE", display: "grid", gap: "8px" } },
                h("div", { style: { fontWeight: 650, fontSize: "12.5px", color: "#5b21b6" } },
                  generatingCases
                    ? (project.policy.designMode === "deep" ? " DeepSeek 4-Agent 深度建模与用例生成中…" : " 极速模式正在分析源码并生成测试用例…")
                    : "✅ 测试用例生成完成"),
                h("div", { style: { display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: "6px" } },
                  ["1 源码与路由解析", "2 业务规则建模", "3 用例生成", "4 覆盖率评审"].map((st, idx) => h("div", {
                    key: st,
                    style: {
                      padding: "6px 8px", borderRadius: "7px", fontSize: "11.5px", fontWeight: 600, textAlign: "center",
                      background: genAgentStep > idx + 1 ? "#ecfdf3" : genAgentStep === idx + 1 ? "#DBEAFE" : "#fff",
                      color: genAgentStep > idx + 1 ? "#15803D" : genAgentStep === idx + 1 ? "#1D4ED8" : "#9CA3AF",
                      border: "1px solid " + (genAgentStep >= idx + 1 ? "#c4b5fd" : "#E5E7EB"),
                    },
                  }, (genAgentStep > idx + 1 ? "✓ " : genAgentStep === idx + 1 ? "● " : "○ ") + st))),
                renderPercentBar(designDisplayPct, designDisplayDetail)),

              h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" } },
                h("strong", { style: { fontSize: "12.5px" } }, `已识别的页面与业务模块 (${(project.design?.scannedPages || []).length})`),
                h("div", { style: { display: "flex", gap: "6px" } },
                  h("button", {
                    type: "button", className: "tc-btn sm",
                    onClick: () => {
                      const ungen = (project.design?.scannedPages || []).filter(p => !(p.existingCount > 0)).map(p => p.name);
                      setGenPickedMods(ungen.length ? ungen : (project.design?.scannedPages || []).map(p => p.name));
                    },
                  }, "仅选未生成页面（增量保留）"),
                  h("button", { type: "button", className: "tc-btn sm", onClick: () => setGenPickedMods((project.design?.scannedPages || []).map(p => p.name)) }, "全选"),
                  h("button", { type: "button", className: "tc-btn sm", onClick: () => setGenPickedMods([]) }, "清空"))),

              h("div", { style: { maxHeight: "240px", overflowY: "auto", display: "grid", gap: "6px", border: "1px solid #E5E7EB", borderRadius: "9px", padding: "8px" } },
                (project.design?.scannedPages || []).map(pg => {
                  const checked = genPickedMods.includes(pg.name);
                  return h("label", {
                    key: pg.name,
                    style: {
                      display: "flex", alignItems: "center", gap: "9px", padding: "8px 10px", borderRadius: "8px", cursor: "pointer",
                      border: "1px solid " + (checked ? "#BFDBFE" : "#EEF2F7"),
                      background: checked ? "#EFF6FF" : "#fff",
                    },
                  },
                    h("input", {
                      type: "checkbox", checked,
                      onChange: e => setGenPickedMods(prev => e.target.checked ? [...new Set([...prev, pg.name])] : prev.filter(n => n !== pg.name)),
                    }),
                    h("div", { style: { flex: 1, minWidth: 0 } },
                      h("div", { style: { display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" } },
                        h("strong", { style: { fontSize: "12.5px" } }, pg.name),
                        h("span", { className: "tc-mono", style: { fontSize: "11px", color: "#2563EB" } }, pg.route || "/"),
                        h("span", { className: "tc-chip", style: { height: "18px", fontSize: "10.5px" } }, pg.kind || "前端页面"),
                        pg.existingCount > 0 && h("span", { className: "tc-chip ok", style: { height: "18px", fontSize: "10.5px" } }, `已有 ${pg.existingCount} 条（手改用例自动保留）`)),
                      h("div", { style: { fontSize: "11px", color: "#64748b", marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
                        `源码: ${pg.sourceFile || "自动识别"}`
                        + (pg.buttons?.length ? ` · 按钮: ${pg.buttons.slice(0, 3).join("/")}` : "")
                        + (pg.inputs?.length ? ` · 字段: ${pg.inputs.slice(0, 3).join("/")}` : ""))));
                })),

              h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                "专项验收要求 / 补充说明（选填）",
                h("input", {
                  className: "tc-in", placeholder: "如：重点覆盖空参数防 500、管理员与普通用户权限边界…",
                  value: genFocusPrompt,
                  onChange: e => setGenFocusPrompt(e.target.value),
                }))),
            h("div", { className: "tc-ch", style: { justifyContent: "space-between", borderTop: "1px solid #EEF2F7", borderBottom: 0 } },
              h("span", { style: { fontSize: "12px", color: "#4B5563" } },
                `已勾选 ${genPickedMods.length} 个页面/模块 · 预计新增 ${genPickedMods.length * (project.policy.designMode === "deep" ? 7 : 4)} 条用例`),
              h("div", { style: { display: "flex", gap: "8px" } },
                h("button", { type: "button", className: "tc-btn", disabled: generatingCases, onClick: () => setGenModalOpen(false) }, "取消"),
                h("button", {
                  type: "button", className: "tc-btn" + (project.policy.designMode === "deep" ? " deep" : ""),
                  disabled: generatingCases || scanningPages || genPickedMods.length === 0,
                  onClick: () => void handleGenerateCases(),
                }, generatingCases ? " 正在生成用例 " + designDisplayPct + "%" : ` 开始生成选中页面用例 (${genPickedMods.length})`))))),

        // Environment Profile Add / Edit Modal (with live connectivity test!)
        addEnvOpen && h("div", { className: "tc-modal-bg", onClick: () => setAddEnvOpen(false) },
          h("div", { className: "tc-modal", style: { maxWidth: "580px" }, onClick: e => e.stopPropagation() },
            h("div", { className: "tc-ch" },
              h("h3", null, envDraft.id ? `✎ 编辑环境与账号 · ${envDraft.name || "环境配置"}` : "＋ 新增环境与账号配置"),
              h("button", { type: "button", className: "tc-btn sm", style: { marginLeft: "auto" }, onClick: () => setAddEnvOpen(false) }, "关闭")),
            h("div", { className: "tc-cb", style: { display: "grid", gap: "12px", overflowY: "auto" } },
              h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                "环境名称",
                h("input", { className: "tc-in", placeholder: "如 本地开发 / 测试环境 / 管理员环境", value: envDraft.name, onChange: e => setEnvDraft({ ...envDraft, name: e.target.value }) })),
              h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" } },
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "前端访问地址 *" + (!envDraft.id ? "（自动联动后端）" : ""),
                  h("input", {
                    className: "tc-in tc-mono", placeholder: "http://127.0.0.1:5175",
                    value: envDraft.frontendUrl,
                    onChange: e => {
                      const v = e.target.value;
                      setEnvDraft(prev => ({
                        ...prev,
                        frontendUrl: v,
                        backendUrl: prev.backendTouched ? prev.backendUrl : v,
                      }));
                    },
                  })),
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "后端接口地址（可单独修改）",
                  h("input", {
                    className: "tc-in tc-mono", placeholder: "http://127.0.0.1:8081",
                    value: envDraft.backendUrl,
                    onChange: e => setEnvDraft({ ...envDraft, backendUrl: e.target.value, backendTouched: true }),
                  }))),
              h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" } },
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "测试账号（如管理员，选填）",
                  h("input", { className: "tc-in", placeholder: "留空则按匿名访问", value: envDraft.username, onChange: e => setEnvDraft({ ...envDraft, username: e.target.value }) })),
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "登录密码" + (envDraft.hasPassword ? "（已存本机，留空保持不变）" : "（选填，仅存本机）"),
                  h("input", { type: "password", autoComplete: "new-password", className: "tc-in", placeholder: envDraft.hasPassword ? "留空保持原密码" : "输入密码", value: envDraft.password, onChange: e => setEnvDraft({ ...envDraft, password: e.target.value }) }))),
              envModalTesting && h("div", { style: { display: "grid", gap: "4px" } },
                h("div", { style: { fontSize: "11.5px", color: "#2563EB", fontWeight: 600 } }, " 正在测试前端、后端与账号连通性…"),
                h("div", { className: "tc-pbar" }, h("i", null))),
              envModalConnResults && h("div", { style: { display: "grid", gap: "5px" } },
                envModalConnResults.map((r, i) => h("div", {
                  key: i,
                  style: {
                    display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 10px",
                    borderRadius: "8px", fontSize: "12px",
                    background: r.ok ? "#ecfdf3" : "#fef3f2",
                    color: r.ok ? "#15803D" : "#B91C1C",
                    border: "1px solid " + (r.ok ? "#d1fadf" : "#fee4e2"),
                  },
                },
                  h("span", { style: { fontWeight: 600 } }, (r.ok ? "✓ " : "✕ ") + r.label),
                  h("span", { className: "tc-mono" }, r.detail + (r.ms ? ` · ${r.ms}ms` : "")))))),
            h("div", { className: "tc-ch", style: { justifyContent: "space-between", borderTop: "1px solid #EEF2F7", borderBottom: 0, gap: "8px" } },
              h("button", {
                type: "button", className: "tc-btn",
                disabled: envModalTesting || !(envDraft.frontendUrl.trim() || envDraft.backendUrl.trim()),
                onClick: async () => {
                  setEnvModalTesting(true);
                  setEnvModalConnResults(null);
                  try {
                    const res = await request({
                      action: "tcTestConnectivity",
                      projectId: project.id,
                      override: {
                        profileId: envDraft.id || undefined,
                        frontendUrl: envDraft.frontendUrl.trim() || envDraft.backendUrl.trim(),
                        backendUrl: envDraft.backendUrl.trim() || envDraft.frontendUrl.trim(),
                        username: envDraft.username.trim(),
                        password: envDraft.password,
                      },
                    });
                    setEnvModalConnResults(res?.results || []);
                  } catch (err) {
                    setError(err?.message || "连通性检测失败");
                  } finally {
                    setEnvModalTesting(false);
                  }
                },
              }, envModalTesting ? " 测试中…" : "🔌 测试连通性"),
              h("div", { style: { display: "flex", gap: "8px" } },
                h("button", { type: "button", className: "tc-btn", onClick: () => setAddEnvOpen(false) }, "取消"),
                h("button", {
                  type: "button", className: "tc-btn pri",
                  disabled: busy || !(envDraft.frontendUrl.trim() || envDraft.backendUrl.trim()),
                  onClick: async () => {
                    const payload = {
                      name: envDraft.name.trim() || `环境 ${(project.env.profiles?.length || 0) + 1}`,
                      frontendUrl: envDraft.frontendUrl.trim() || envDraft.backendUrl.trim(),
                      backendUrl: envDraft.backendUrl.trim() || envDraft.frontendUrl.trim(),
                      username: envDraft.username.trim(),
                      password: envDraft.password,
                    };
                    if (envDraft.id) {
                      await patchProject({ env: { updateProfile: { id: envDraft.id, ...payload } } }, `已更新环境「${payload.name}」`);
                    } else {
                      await patchProject({ env: { addProfile: payload } }, `已新增并启用环境「${payload.name}」`);
                    }
                    setAddEnvOpen(false);
                  },
                }, envDraft.id ? "保存修改" : "保存并启用"))))),

        // ================= MODALS & DRAWERS =================
        newProjOpen && h("div", { className: "tc-modal-bg", onClick: () => setNewProjOpen(false) },
          h("form", { className: "tc-modal", style: { maxWidth: "560px" }, onClick: e => e.stopPropagation(), onSubmit: handleCreateProject },
            h("div", { className: "tc-ch" },
              h("h3", null, "＋ 新建测试项目"),
              h("button", { type: "button", className: "tc-btn sm", style: { marginLeft: "auto" }, onClick: () => setNewProjOpen(false) }, "关闭")),
            h("div", { className: "tc-cb", style: { display: "grid", gap: "10px", overflowY: "auto" } },
              h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" } },
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "项目名称 *",
                  h("input", { className: "tc-in", required: true, placeholder: "如 DrugTesting", value: np.name, onChange: e => setNp({ ...np, name: e.target.value }) })),
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "从已有项目复制策略",
                  h("select", { className: "tc-in", value: np.copyPolicyFromId, onChange: e => setNp({ ...np, copyPolicyFromId: e.target.value }) },
                    h("option", { value: "" }, "使用默认策略"),
                    tcState.projects.map(p => h("option", { key: p.id, value: p.id }, "复制：" + p.meta.name))))),
              h("div", { style: { display: "grid", gap: "5px" } },
                h("div", { style: { fontSize: "12px", fontWeight: 600 } }, "项目源码 *（选择本地目录或上传 ZIP 压缩包）"),
                h("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
                  h("div", {
                    className: "tc-in tc-mono",
                    style: { flex: 1, display: "flex", alignItems: "center", background: "#f8fafc", color: np.sourceDir ? "#0f172a" : "#9CA3AF", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
                  }, np.sourceDir || "请点击右侧选择本地目录或上传 ZIP…"),
                  h("button", {
                    type: "button", className: "tc-btn sm", disabled: busy || zipUploading,
                    onClick: () => void handlePickFolder(dir => setNp(prev => ({ ...prev, sourceDir: dir, name: prev.name || dir.split(/[\\/]/).filter(Boolean).pop() || "" }))),
                  }, " 选择本地"),
                  h("button", {
                    type: "button", className: "tc-btn sm", disabled: busy || zipUploading,
                    onClick: () => npZipRef.current?.click(),
                  }, zipUploading ? " 解压中…" : " 上传 ZIP"),
                  h("input", {
                    ref: npZipRef, type: "file", accept: ".zip", style: { display: "none" },
                    onChange: e => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void handleUploadZip(f, (dir, zname) => setNp(prev => ({ ...prev, sourceDir: dir, name: prev.name || zname })));
                    },
                  })),
                zipUploading && h("div", { className: "tc-pbar" }, h("i", null))),
              h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" } },
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "前端 URL *（自动同步填充后端）",
                  h("input", {
                    className: "tc-in", required: true, value: np.frontendUrl,
                    onChange: e => {
                      const v = e.target.value;
                      setNp(prev => ({ ...prev, frontendUrl: v, backendUrl: prev.backendUrl === prev.frontendUrl || !prev.backendUrl ? v : prev.backendUrl }));
                    },
                  })),
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "后端 URL（可单独修改）",
                  h("input", { className: "tc-in", value: np.backendUrl, onChange: e => setNp({ ...np, backendUrl: e.target.value }) }))),
              h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" } },
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "测试账号",
                  h("input", { className: "tc-in", placeholder: "选填", value: np.username, onChange: e => setNp({ ...np, username: e.target.value }) })),
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "测试密码",
                  h("input", { type: "password", className: "tc-in", placeholder: "选填（仅存本机）", value: np.password, onChange: e => setNp({ ...np, password: e.target.value }) })))),
            h("div", { className: "tc-ch", style: { justifyContent: "flex-end", borderTop: "1px solid #EEF2F7", borderBottom: 0 } },
              h("button", { type: "button", className: "tc-btn", onClick: () => setNewProjOpen(false) }, "取消"),
              h("button", { type: "submit", className: "tc-btn pri", disabled: busy }, "创建并进入 ① 配置")))),

        historyOpen && h("div", { className: "tc-drawer-bg", onClick: () => setHistoryOpen(false) },
          h("div", { className: "tc-drawer", onClick: e => e.stopPropagation() },
            h("div", { className: "tc-ch" },
              h("h3", null, ` 运行与审计历史 · ${project.meta.name}`),
              h("button", { type: "button", className: "tc-btn sm", style: { marginLeft: "auto" }, onClick: () => setHistoryOpen(false) }, "关闭")),
            h("div", { style: { flex: 1, overflowY: "auto", padding: "12px 14px", display: "grid", gap: "8px", alignContent: "start" } },
              !(project.history?.length)
                ? h("div", { style: { padding: "30px 10px", textAlign: "center", color: "#9CA3AF" } }, "暂无运行或审计记录。")
                : project.history.map(item => h("div", {
                    key: item.id,
                    style: { padding: "9px 11px", borderRadius: "9px", border: "1px solid #E5E7EB", background: "#fafbfc", fontSize: "12px" },
                  },
                    h("div", { style: { display: "flex", justifyContent: "space-between", marginBottom: "3px" } },
                      h("strong", null, item.stage || "全局"),
                      h("span", { style: { color: "#9CA3AF", fontSize: "11px" } }, (item.at || "").replace("T", " ").slice(0, 19))),
                    h("div", { style: { color: "#374151" } }, item.summary)))))),

        shieldListOpen && h("div", { className: "tc-modal-bg", onClick: () => setShieldListOpen(false) },
          h("div", { className: "tc-modal", style: { maxWidth: "560px" }, onClick: e => e.stopPropagation() },
            h("div", { className: "tc-ch" },
              h("h3", null, ` 已永久屏蔽的危险接口 (${wbShielded.length})`),
              h("button", { type: "button", className: "tc-btn sm", style: { marginLeft: "auto" }, onClick: () => setShieldListOpen(false) }, "关闭")),
            h("div", { className: "tc-cb", style: { maxHeight: "60vh", overflowY: "auto", display: "grid", gap: "6px" } },
              wbShielded.length === 0
                ? h("div", { style: { color: "#9CA3AF", textAlign: "center", padding: "20px" } }, "当前扫描未发现危险删除类接口。")
                : wbShielded.map(ep => h("div", { key: ep.id, style: { display: "flex", alignItems: "center", gap: "8px", padding: "7px 9px", borderRadius: "8px", background: "#fef3f2", border: "1px solid #fee4e2" } },
                    h("span", { className: "tc-m " + String(ep.method || "DELETE").toUpperCase() }, ep.method),
                    h("span", { className: "tc-mono", style: { fontSize: "12px", flex: 1 } }, ep.path),
                    h("span", { style: { fontSize: "11px", color: "#B91C1C" } }, "永久屏蔽")))))),

        bindRepoOpen && h("div", { className: "tc-modal-bg", onClick: () => setBindRepoOpen(false) },
          h("div", { className: "tc-modal", style: { maxWidth: "580px" }, onClick: e => e.stopPropagation() },
            h("div", { className: "tc-ch" },
              h("h3", null, `⎇ 绑定 Git 仓库 · ${project.meta.name}`),
              h("button", { type: "button", className: "tc-btn sm", style: { marginLeft: "auto" }, onClick: () => setBindRepoOpen(false) }, "关闭")),
            h("div", { className: "tc-cb", style: { display: "grid", gap: "12px", maxHeight: "70vh", overflowY: "auto" } },
              h("div", { style: { display: "grid", gap: "6px" } },
                h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" } },
                  h("span", { style: { fontSize: "12px", fontWeight: 600 } }, "选择已登记的全局仓库（点击选择）"),
                  h("button", {
                    type: "button", className: "tc-btn sm",
                    onClick: () => {
                      setGitForm({ platform: "gitee", name: "", url: "", defaultBranch: "main", token: "" });
                      setGitModalOpen(true);
                    },
                  }, "＋ 新增仓库")),
                !(tcState.settings?.gitRepos?.length)
                  ? h("div", { style: { padding: "14px", borderRadius: "9px", background: "#fffaeb", border: "1px solid #fef0c7", color: "#b54708", fontSize: "12.5px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" } },
                      h("span", null, "全局还没有登记 Git 仓库，请点击右上角「＋ 新增仓库」添加地址与令牌。"))
                  : h("div", { style: { display: "grid", gap: "6px", maxHeight: "200px", overflowY: "auto" } },
                      (tcState.settings?.gitRepos || []).map(r => {
                        const isSel = bindDraft.repoId === r.id;
                        return h("div", {
                          key: r.id,
                          onClick: () => setBindDraft(prev => ({ ...prev, repoId: r.id })),
                          style: {
                            display: "flex", alignItems: "center", gap: "8px", padding: "8px 10px", borderRadius: "9px", cursor: "pointer",
                            border: "1px solid " + (isSel ? "#818cf8" : "#E5E7EB"),
                            background: isSel ? "#EFF6FF" : "#fff",
                          },
                        },
                          h("input", {
                            type: "radio",
                            name: "tc-bind-repo-radio",
                            checked: isSel,
                            onChange: () => setBindDraft(prev => ({ ...prev, repoId: r.id })),
                            style: { accentColor: "#2563EB", cursor: "pointer", flex: "none" },
                          }),
                          h("span", { className: "tc-chip deep", style: { height: "20px", fontSize: "10.5px", flex: "none" } }, (r.platform || "GIT").toUpperCase()),
                          h("div", { style: { flex: 1, minWidth: 0 } },
                            h("div", { style: { fontWeight: 650, fontSize: "12.5px", display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" } },
                              h("span", null, r.name),
                              h("span", { className: "tc-chip " + (r.hasToken ? "ok" : "warn"), style: { height: "18px", fontSize: "10px" } }, r.hasToken ? " 已配令牌" : "未配令牌"),
                              r.verified && h("span", { className: "tc-chip ok", style: { height: "18px", fontSize: "10px" } }, "✓ 已验证")),
                            h("div", { className: "tc-mono", style: { fontSize: "11px", color: "#64748b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, r.url)),
                          h("button", {
                            type: "button", className: "tc-btn sm",
                            onClick: e => {
                              e.stopPropagation();
                              setGitForm({
                                id: r.id,
                                platform: r.platform || "gitee",
                                name: r.name || "",
                                url: r.url || "",
                                defaultBranch: r.defaultBranch || "main",
                                token: "",
                                hasToken: Boolean(r.hasToken),
                              });
                              setGitModalOpen(true);
                            },
                          }, "✎ 编辑"));
                      }))),
              h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" } },
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "工作分支（不存在自动新建）",
                  h("input", { className: "tc-in tc-mono", value: bindDraft.branch, onChange: e => setBindDraft({ ...bindDraft, branch: e.target.value }) })),
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "存放目录（相对仓库根）",
                  h("input", { className: "tc-in tc-mono", value: bindDraft.targetDir, onChange: e => setBindDraft({ ...bindDraft, targetDir: e.target.value }) }))),
              h("div", { style: { display: "grid", gap: "6px" } },
                h("div", { style: { fontSize: "12px", fontWeight: 600 } }, "提交内容"),
                h("div", { style: { display: "flex", gap: "10px", flexWrap: "wrap", fontSize: "12.5px" } },
                  h("label", { style: { display: "inline-flex", alignItems: "center", gap: "5px", cursor: "pointer" } },
                    h("input", { type: "checkbox", checked: bindDraft.cases, onChange: e => setBindDraft({ ...bindDraft, cases: e.target.checked }) }), "② 用例表 (.csv/.xlsx)"),
                  h("label", { style: { display: "inline-flex", alignItems: "center", gap: "5px", cursor: "pointer" } },
                    h("input", { type: "checkbox", checked: bindDraft.specs, onChange: e => setBindDraft({ ...bindDraft, specs: e.target.checked }) }), "④ 测试代码 (.spec.ts)"),
                  h("label", { style: { display: "inline-flex", alignItems: "center", gap: "5px", cursor: "pointer" } },
                    h("input", { type: "checkbox", checked: bindDraft.reports, onChange: e => setBindDraft({ ...bindDraft, reports: e.target.checked }) }), "③④ HTML 报告"))),
              h("div", { style: { display: "grid", gap: "6px" } },
                h("div", { style: { fontSize: "12px", fontWeight: 600 } }, "推送方式"),
                h("div", { className: "tc-seg", style: { width: "fit-content" } },
                  h("button", { type: "button", className: bindDraft.pushMode === "pr" ? "on" : "", onClick: () => setBindDraft({ ...bindDraft, pushMode: "pr" }) }, "推送到工作分支并创建 PR/MR（推荐）"),
                  h("button", { type: "button", className: bindDraft.pushMode === "push" ? "on" : "", onClick: () => setBindDraft({ ...bindDraft, pushMode: "push" }) }, "直接推送到工作分支")))),
            h("div", { className: "tc-ch", style: { justifyContent: "flex-end", borderTop: "1px solid #EEF2F7", borderBottom: 0, gap: "8px" } },
              h("button", { type: "button", className: "tc-btn", onClick: () => setBindRepoOpen(false) }, "取消"),
              h("button", {
                type: "button", className: "tc-btn pri", disabled: !bindDraft.repoId || busy,
                onClick: async () => {
                  const nextB = [...(project.git?.bindings || []), {
                    repoId: bindDraft.repoId,
                    branch: bindDraft.branch || "test-center/main",
                    targetDir: bindDraft.targetDir || "tests/test-center",
                    contents: [bindDraft.cases && "cases", bindDraft.specs && "specs", bindDraft.reports && "reports"].filter(Boolean),
                    pushMode: bindDraft.pushMode,
                  }];
                  await patchProject({ git: { bindings: nextB } }, "已绑定 Git 仓库");
                  setBindRepoOpen(false);
                },
              }, "保存绑定")))),

        commitOpen && h("div", { className: "tc-modal-bg", onClick: () => setCommitOpen(false) },
          h("div", { className: "tc-modal", style: { maxWidth: "640px" }, onClick: e => e.stopPropagation() },
            h("div", { className: "tc-ch" },
              h("h3", null, `⤴ 同步测试资产到 Git 仓库 · ${project.meta.name}`),
              h("button", { type: "button", className: "tc-btn sm", style: { marginLeft: "auto" }, onClick: () => setCommitOpen(false) }, "关闭")),
            h("div", { className: "tc-cb", style: { display: "grid", gap: "10px", overflowY: "auto" } },
              !(project.git?.bindings?.length) && h("div", { style: { padding: "8px 10px", borderRadius: "8px", background: "#fffaeb", border: "1px solid #fef0c7", color: "#b54708", fontSize: "12px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" } },
                h("span", null, "当前项目尚未绑定远端仓库，可直接写入本地目录或先去绑定仓库。"),
                h("button", { type: "button", className: "tc-btn sm", onClick: () => { setCommitOpen(false); void setStage("config"); } }, "去 ① 绑定仓库")),
              h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" } },
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "工作分支（Git Commit / Push 用）",
                  h("input", { className: "tc-in tc-mono", value: commitBranch, onChange: e => setCommitBranch(e.target.value) })),
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "存放目录（相对项目根）",
                  h("input", { className: "tc-in tc-mono", value: commitTargetDir, onChange: e => setCommitTargetDir(e.target.value) }))),
              h("div", { style: { fontSize: "12px", fontWeight: 600 } }, `待提交文件（勾选需要包含的资产）`),
              h("div", { style: { display: "grid", gap: "5px" } },
                (commitData?.files || []).length === 0
                  ? h("div", { style: { fontSize: "12px", color: "#9CA3AF", padding: "8px 0" } }, "暂无新生成的测试资产（请先在 ② 设计或 ③ 白盒生成）。")
                  : (commitData?.files || []).map((f, i) => {
                      const checked = commitKinds.includes(f.kind);
                      return h("label", { key: i, style: { display: "flex", alignItems: "center", gap: "8px", padding: "6px 9px", borderRadius: "7px", background: "#f8fafc", border: "1px solid #E5E7EB", fontSize: "12px", cursor: "pointer" } },
                        h("input", {
                          type: "checkbox", checked,
                          onChange: e => setCommitKinds(prev => e.target.checked ? [...new Set([...prev, f.kind])] : prev.filter(k => k !== f.kind)),
                        }),
                        h("span", { className: "tc-mono", style: { color: "#2563EB", fontWeight: 700 } }, f.status),
                        h("span", { className: "tc-mono", style: { flex: 1 } }, f.path),
                        h("span", { style: { color: "#64748b" } }, f.label));
                    })),
              h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                "提交说明（自动生成，可编辑）",
                h("textarea", { rows: 3, className: "tc-in tc-mono", style: { fontSize: "12px" }, value: commitMsg, onChange: e => setCommitMsg(e.target.value) })),
              commitLogs.length > 0 && h("pre", { className: "tc-mono", style: { background: "#0f172a", color: "#86efac", padding: "10px", borderRadius: "8px", fontSize: "11.5px", margin: 0, maxHeight: "130px", overflow: "auto" } },
                commitLogs.join("\n"))),
            h("div", { className: "tc-ch", style: { justifyContent: "flex-end", borderTop: "1px solid #EEF2F7", borderBottom: 0, gap: "8px", flexWrap: "wrap" } },
              h("button", { type: "button", className: "tc-btn", disabled: busy, onClick: () => void handleCommitGit(false, false) }, "仅写入项目目录"),
              h("button", { type: "button", className: "tc-btn", disabled: busy, onClick: () => void handleCommitGit(true, false) }, "本地 Git Commit"),
              h("button", { type: "button", className: "tc-btn pri", disabled: busy, onClick: () => void handleCommitGit(true, true) }, "⤴ 同步并推送到远端 (Push)")))),

        deleteProjTarget && h("div", { className: "tc-modal-bg", onClick: () => setDeleteProjTarget(null) },
          h("div", { className: "tc-modal", style: { maxWidth: "520px" }, onClick: e => e.stopPropagation() },
            h("div", { className: "tc-ch" },
              h("h3", { style: { color: "#B91C1C" } }, "🗑 彻底删除测试项目 · " + (deleteProjTarget.meta?.name || "")),
              h("button", { type: "button", className: "tc-btn sm", style: { marginLeft: "auto" }, onClick: () => setDeleteProjTarget(null) }, "关闭")),
            h("div", { className: "tc-cb", style: { display: "grid", gap: "12px" } },
              h("div", { style: { padding: "10px 12px", borderRadius: "9px", background: "#fef3f2", border: "1px solid #fee4e2", color: "#B91C1C", fontSize: "12.5px", lineHeight: 1.6 } },
                "将彻底清空该项目的扫描缓存、用例、白盒与评审录屏记录（方便重新干净测试）；但你的大模型配置、独立测试环境账号、Git/Gitee 仓库及本地源码目录会完整保留。"),
              h("div", { style: { padding: "9px 12px", borderRadius: "9px", background: "#ecfdf3", border: "1px solid #d1fadf", color: "#15803D", fontSize: "12px", lineHeight: 1.6 } },
                "完整保留： 全部大模型配置与阶段分配 · 🔐 全部独立测试环境与账号密码 · ⎇ 全部 Git/Gitee 仓库与令牌 · 📁 本地真实源码目录绝不触碰"),
              h("div", { style: { fontSize: "12px", color: "#4B5563" } },
                "当前项目：", h("strong", null, deleteProjTarget.meta?.name || "未命名"),
                " · 用例 " + (deleteProjTarget.design?.totalCases || 0) + " 条",
                " · 白盒 " + (deleteProjTarget.whitebox?.lastSummary?.total || 0) + " 条",
                " · 评审 " + (deleteProjTarget.review?.summary?.total || 0) + " 条")),
            h("div", { className: "tc-ch", style: { justifyContent: "flex-end", borderTop: "1px solid #EEF2F7", borderBottom: 0, gap: "8px" } },
              h("button", { type: "button", className: "tc-btn", onClick: () => setDeleteProjTarget(null) }, "取消"),
              h("button", {
                type: "button", className: "tc-btn danger", disabled: busy,
                style: { background: "#DC2626", color: "#fff", borderColor: "#DC2626" },
                onClick: async () => {
                  setBusy(true);
                  try {
                    const res = await request({ action: "tcDeleteProject", projectId: deleteProjTarget.id, cascadeRuns: true });
                    if (res?.state) setTcState(res.state);
                    setDeleteProjTarget(null);
                    showToast("已彻底删除项目「" + (res?.deletedName || "") + "」" + (res?.cleaned?.length ? "（并清理了 " + res.cleaned.join("、") + "）" : ""));
                  } catch (err) {
                    setError(err?.message || "删除项目失败。");
                  } finally {
                    setBusy(false);
                  }
                },
              }, "确认彻底删除")))),

        settingsOpen && h("div", { className: "tc-modal-bg", onClick: () => setSettingsOpen(false) },
          h("div", { className: "tc-modal", style: { width: "min(960px,95vw)", height: "min(680px,90vh)" }, onClick: e => e.stopPropagation() },
            h("div", { className: "tc-ch" },
              h("h3", null, " 智测工坊设置（全局 · 所有项目共用）"),
              h("button", { type: "button", className: "tc-btn sm", style: { marginLeft: "auto" }, onClick: () => setSettingsOpen(false) }, "关闭")),
            h("div", { style: { flex: 1, minHeight: 0, display: "flex", overflow: "hidden" } },
              h("aside", { style: { width: "180px", flex: "none", borderRight: "1px solid #EEF2F7", padding: "10px 8px", display: "grid", gap: "4px", alignContent: "start", background: "#fafbfc" } },
                [
                  { id: "models", label: " 模型管理" },
                  { id: "routing", label: "🔀 阶段模型分配" },
                  { id: "runtime", label: "🐍 运行环境" },
                  { id: "git", label: "⎇ Git 仓库与凭据" },
                  { id: "usage", label: " 用量与额度" },
                ].map(t => h("button", {
                  key: t.id, type: "button",
                  className: "tc-tbtn",
                  style: {
                    width: "100%", justifyContent: "flex-start",
                    background: settingsTab === t.id ? "#EFF6FF" : "transparent",
                    color: settingsTab === t.id ? "#2563EB" : "#4B5563",
                    fontWeight: settingsTab === t.id ? 650 : 500,
                  },
                  onClick: () => setSettingsTab(t.id),
                }, t.label)),
                h("div", { style: { padding: "12px 8px 0", fontSize: "11px", color: "#9CA3AF", lineHeight: 1.55 } },
                  "模型已从 DeepSeek Harness 移植至此独立管理；项目级仓库绑定请在每个项目的 ① 配置中设置。")),
              h("div", { style: { flex: 1, overflowY: "auto", padding: "14px 16px" } },
                settingsTab === "runtime" && h("div", { style: { display: "grid", gap: "12px" } },
                  h("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
                    h("h4", { style: { margin: 0, fontSize: "15.5px" } }, "🐍 运行环境"),
                    h("span", { className: "tc-chip " + (runtimeInfo && runtimeInfo.ready ? "ok" : "warn") },
                      runtimeInfo ? (runtimeInfo.ready ? "就绪" : "未就绪") : "检测中"),
                    h("span", { style: { fontSize: "12px", color: "#667085" } }, "真实浏览器评审依赖 Python + Playwright + Chromium"),
                    h("button", {
                      type: "button", className: "tc-btn sm", style: { marginLeft: "auto" }, disabled: runtimeBusy,
                      onClick: () => void loadRuntimeStatus(),
                    }, "↻ 重新检测")),
                  ...[
                    ["Python", runtimeInfo && runtimeInfo.python
                      ? (runtimeInfo.python.base
                        ? ("v" + runtimeInfo.python.base.version + " · " + (runtimeInfo.python.base.source === "managed" ? "插件托管" : runtimeInfo.python.base.source))
                        : ("未找到（需要 " + (runtimeInfo.python.minVersion || "3.9") + "+）"))
                      : "检测中…"],
                    ["虚拟环境", runtimeInfo && runtimeInfo.venv
                      ? (runtimeInfo.venv.exists ? ("已创建 · " + runtimeInfo.venv.dir) : "未创建")
                      : "检测中…"],
                    ["Playwright", runtimeInfo && runtimeInfo.playwright
                      ? (runtimeInfo.playwright.installed ? ("v" + runtimeInfo.playwright.version) : "未安装")
                      : "检测中…"],
                    ["Chromium", runtimeInfo && runtimeInfo.chromium
                      ? (runtimeInfo.chromium.installed ? ((runtimeInfo.chromium.versions || []).join("、") || "已下载") : "未下载")
                      : "检测中…"],
                    ["实际使用", runtimeInfo && runtimeInfo.effectivePython ? runtimeInfo.effectivePython : "无可用解释器"],
                  ].map(([k, v]) => h("div", {
                    key: k,
                    style: { display: "flex", gap: "10px", padding: "8px 10px", border: "1px solid #EEF2F7", borderRadius: "8px", background: "#fff" },
                  },
                    h("div", { style: { width: "82px", flex: "none", color: "#667085", fontSize: "12.5px" } }, k),
                    h("div", { style: { minWidth: 0, fontSize: "12.5px", color: "#0f172a", wordBreak: "break-all", fontFamily: k === "实际使用" ? "ui-monospace,monospace" : "inherit" } }, String(v)))),
                  (runtimeInfo && Array.isArray(runtimeInfo.notes) && runtimeInfo.notes.length > 0) && h("div", {
                    style: { fontSize: "12px", color: "#B54708", background: "#FFFAEB", border: "1px solid #FEDF89", borderRadius: "8px", padding: "8px 10px", lineHeight: 1.6 },
                  }, runtimeInfo.notes.map(n => h("div", { key: n }, "· " + n))),
                  h("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" } },
                    h("button", {
                      type: "button", className: "tc-btn pri",
                      disabled: runtimeBusy || Boolean(runtimeInfo && runtimeInfo.install && runtimeInfo.install.running),
                      onClick: () => void startRuntimeInstall(false),
                    }, (runtimeInfo && runtimeInfo.install && runtimeInfo.install.running)
                      ? ((runtimeInfo.install.label || "安装中") + "…")
                      : (runtimeInfo && runtimeInfo.ready ? "检测并修复" : "一键安装运行环境")),
                    h("button", { type: "button", className: "tc-btn sm", disabled: runtimeBusy, onClick: () => void startRuntimeInstall(true) }, "强制重装"),
                    h("span", { style: { fontSize: "11.5px", color: "#9CA3AF" } }, "安装产物落在 DSH_HOME，不会写进你的项目目录")),
                  (runtimeInfo && runtimeInfo.install && (runtimeInfo.install.log || []).length > 0) && h("div", {
                    style: { background: "#0f172a", color: "#e2e8f0", borderRadius: "8px", padding: "10px 12px", fontSize: "11.5px", fontFamily: "ui-monospace,monospace", maxHeight: "220px", overflow: "auto", whiteSpace: "pre-wrap", lineHeight: 1.55 },
                  }, (runtimeInfo.install.log || []).join("\n")),
                  (runtimeInfo && runtimeInfo.install && runtimeInfo.install.error) && h("div", {
                    style: { fontSize: "12px", color: "#B42318", background: "#FEF3F2", border: "1px solid #FECDCA", borderRadius: "8px", padding: "8px 10px", lineHeight: 1.6 },
                  }, runtimeInfo.install.error)),
                settingsTab === "models" && h("div", { style: { display: "grid", gap: "12px" } },
                  h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" } },
                    h("div", { style: { display: "flex", alignItems: "center", gap: "8px" } },
                      h("h4", { style: { margin: 0, fontSize: "15.5px" } }, " 模型管理"),
                      h("span", { className: "tc-chip ok" },
                        `已启用 ${(modelPool?.cards || []).filter(c => c.enabled !== false).length} / ${(modelPool?.cards || []).length}`)),
                    h("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap" } },
                      h("button", {
                        type: "button", className: "tc-btn sm", disabled: busy,
                        onClick: async () => {
                          setBusy(true);
                          try {
                            const pool = await request(undefined, undefined, "?harnessModels=1&refreshBalance=1");
                            if (pool) setModelPool(pool);
                            showToast("已刷新全部模型余额与额度");
                          } catch {} finally { setBusy(false); }
                        },
                      }, "↻ 刷新余额"),
                      h("button", { type: "button", className: "tc-btn sm", onClick: () => setSettingsTab("routing") }, " 去一键智能分配"),
                      h("button", {
                        type: "button", className: "tc-btn sm pri",
                        onClick: () => {
                          setModelForm({ id: "", name: "", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat", apiKey: "", protocol: "openai", quotaLimit: "", quotaPeriod: "permanent" });
                          setModelFormOpen(v => !v);
                        },
                      }, modelFormOpen ? "收起表单" : "＋ 添加模型"))),

                  // Inline Add/Edit Model Card
                  modelFormOpen && h("div", { style: { padding: "12px 14px", borderRadius: "10px", background: "#f8faff", border: "1px solid #BFDBFE", display: "grid", gap: "10px" } },
                    h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } },
                      h("strong", { style: { fontSize: "13px", color: "#312e81" } }, modelForm.id ? `编辑模型 · ${modelForm.name}` : "添加 OpenAI 兼容模型（DeepSeek / Kimi / LongCat / Qwen / Ollama 等）"),
                      h("button", { type: "button", className: "tc-btn sm", onClick: () => setModelFormOpen(false) }, "取消")),
                    h("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" } },
                      h("label", { style: { display: "grid", gap: "3px", fontSize: "11.5px", fontWeight: 600 } },
                        "显示名称 *",
                        h("input", { className: "tc-in", placeholder: "如 DeepSeek-V3 / 龙猫 LongCat", value: modelForm.name, onChange: e => setModelForm({ ...modelForm, name: e.target.value }) })),
                      h("label", { style: { display: "grid", gap: "3px", fontSize: "11.5px", fontWeight: 600 } },
                        "模型 ID *",
                        h("input", { className: "tc-in tc-mono", placeholder: "如 deepseek-chat / kimi-k2", value: modelForm.model, onChange: e => setModelForm({ ...modelForm, model: e.target.value }) })),
                      h("label", { style: { display: "grid", gap: "3px", fontSize: "11.5px", fontWeight: 600 } },
                        "接口地址 Base URL *",
                        h("input", { className: "tc-in tc-mono", placeholder: "https://api.deepseek.com/v1", value: modelForm.baseUrl, onChange: e => setModelForm({ ...modelForm, baseUrl: e.target.value }) })),
                      h("label", { style: { display: "grid", gap: "3px", fontSize: "11.5px", fontWeight: 600 } },
                        "API Key（仅存本机，留空保持原 Key）",
                        h("input", { type: "password", autoComplete: "new-password", className: "tc-in tc-mono", placeholder: "sk-...", value: modelForm.apiKey, onChange: e => setModelForm({ ...modelForm, apiKey: e.target.value }) }))),
                    h("div", { style: { display: "flex", justifyContent: "flex-end", gap: "8px" } },
                      h("button", {
                        type: "button", className: "tc-btn sm pri", disabled: busy,
                        onClick: async () => {
                          setBusy(true);
                          try {
                            const pool = await request({
                              action: "saveModelAccount",
                              id: modelForm.id || undefined,
                              name: modelForm.name,
                              baseUrl: modelForm.baseUrl,
                              model: modelForm.model,
                              apiKey: modelForm.apiKey,
                              protocol: modelForm.protocol,
                            });
                            if (pool?.cards) setModelPool(pool);
                            setModelFormOpen(false);
                            showToast("模型配置已保存并启用");
                          } catch (err) { setError(err?.message || "保存模型失败"); }
                          finally { setBusy(false); }
                        },
                      }, "保存并启用"))),

                  // 2-Column Native .tc- Model Cards Grid
                  h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(310px,1fr))", gap: "10px" } },
                    (modelPool?.cards || []).map(card => {
                      const isEnabled = card.enabled !== false;
                      const isHarness = card.id === "__harness_default__" || card.kind === "harness";
                      const tRes = modelTestMap[card.id];
                      const usedTasks = (tcState.stageRoutingTasks || [])
                        .filter(t => {
                          const r = tcState.settings?.stageRouting?.[t.id];
                          return r?.primaryModelId === card.id || r?.fallbackModelId === card.id;
                        })
                        .map(t => t.label);
                      return h("article", {
                        key: card.id,
                        className: "tc-card",
                        style: {
                          padding: "12px 14px", display: "grid", gap: "8px",
                          borderColor: isEnabled ? "#BFDBFE" : "#E5E7EB",
                          opacity: isEnabled ? 1 : 0.72,
                        },
                      },
                        h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" } },
                          h("div", { style: { minWidth: 0 } },
                            h("div", { style: { fontWeight: 700, fontSize: "13.5px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, card.name),
                            h("div", { className: "tc-mono", style: { fontSize: "11px", color: "#64748b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, card.model || card.id)),
                          h("label", { style: { display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", cursor: "pointer", flex: "none" } },
                            h("input", {
                              type: "checkbox", checked: isEnabled, disabled: isHarness || modelBusyId === card.id,
                              onChange: async e => {
                                setModelBusyId(card.id);
                                try {
                                  const pool = await request({ action: "toggleModelAccount", id: card.id, enabled: e.target.checked });
                                  if (pool?.cards) setModelPool(pool);
                                  showToast(e.target.checked ? `已启用「${card.name}」` : `已停用「${card.name}」`);
                                } catch (err) { setError(err?.message || "切换失败"); }
                                finally { setModelBusyId(""); }
                              },
                            }),
                            h("span", { className: "tc-chip " + (isEnabled ? "ok" : ""), style: { height: "20px", fontSize: "10.5px" } },
                              isHarness ? "内置" : isEnabled ? "已启用" : "已停用"))),

                        // Balance + Quota + Usage bar
                        h("div", { style: { display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", fontSize: "11.5px" } },
                          card.balance?.display && h("span", { className: "tc-chip ok", style: { height: "20px" } }, "余额 " + card.balance.display),
                          h("span", { className: "tc-chip", style: { height: "20px" } },
                            `已用 ${Number(card.usage?.totalTokens || 0).toLocaleString()} tokens · ${card.usage?.calls || 0} 次`),
                          usedTasks.length > 0 && h("span", { className: "tc-chip deep", style: { height: "20px" } },
                            `用于 ${usedTasks.length} 个任务`)),

                        modelBusyId === card.id && h("div", { style: { display: "grid", gap: "4px" } },
                          h("div", { style: { fontSize: "11px", color: "#2563EB", fontWeight: 600 } }, " 正在测试模型连通性…"),
                          h("div", { className: "tc-pbar" }, h("i", null))),
                        tRes && h("div", {
                          style: {
                            fontSize: "11.5px", padding: "5px 8px", borderRadius: "6px",
                            background: tRes.ok ? "#ecfdf3" : "#fef3f2",
                            color: tRes.ok ? "#15803D" : "#B91C1C",
                          },
                        }, tRes.ok ? `✓ 连通正常 · ${tRes.latencyMs || 0}ms` : `✕ 连接失败：${tRes.error || "未知错误"}`),

                        h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", paddingTop: "6px", borderTop: "1px solid #EEF2F7" } },
                          h("button", {
                            type: "button", className: "tc-btn sm", disabled: modelBusyId === card.id,
                            onClick: async () => {
                              setModelBusyId(card.id);
                              try {
                                const r = await request({ action: "testModelAccount", id: card.id, provider: card.provider, model: card.model });
                                setModelTestMap(prev => ({ ...prev, [card.id]: r }));
                              } catch (err) {
                                setModelTestMap(prev => ({ ...prev, [card.id]: { ok: false, error: err?.message } }));
                              } finally { setModelBusyId(""); }
                            },
                          }, modelBusyId === card.id ? "测试中…" : "🔌 测试连接"),
                          !isHarness && h("div", { style: { display: "flex", gap: "6px" } },
                            h("button", {
                              type: "button", className: "tc-btn sm",
                              onClick: () => {
                                setModelForm({
                                  id: card.id, name: card.name || "", baseUrl: card.baseUrl || "",
                                  model: card.model || "", apiKey: "", protocol: card.protocol || "openai",
                                  quotaLimit: card.quota?.limit || "", quotaPeriod: card.quota?.period || "permanent",
                                });
                                setModelFormOpen(true);
                              },
                            }, "编辑"),
                            h("button", {
                              type: "button", className: "tc-btn sm danger", disabled: modelBusyId === card.id,
                              onClick: async () => {
                                if (!window.confirm(`确定删除模型「${card.name}」吗？`)) return;
                                setModelBusyId(card.id);
                                try {
                                  const pool = await request({ action: "deleteModelAccount", id: card.id });
                                  if (pool?.cards) setModelPool(pool);
                                  showToast(`已删除模型「${card.name}」`);
                                } catch (err) { setError(err?.message || "删除模型失败"); }
                                finally { setModelBusyId(""); }
                              },
                            }, "删除"))));
                    }))),

                settingsTab === "routing" && h("div", { style: { display: "grid", gap: "12px" } },
                  h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" } },
                    h("div", null,
                      h("h4", { style: { margin: 0, fontSize: "15px" } }, "🔀 阶段模型分配（8 个核心任务）"),
                      h("div", { style: { fontSize: "12px", color: "#4B5563", marginTop: "2px" } }, "主模型超时、限流或余额不足时自动切换备用模型；下拉框自动列出所有已启用模型。")),
                    h("div", { style: { display: "flex", gap: "8px" } },
                      h("button", {
                        type: "button", className: "tc-btn sm",
                        onClick: async () => {
                          const pool = await request(undefined, undefined, "?harnessModels=1&fast=1").catch(() => null);
                          if (pool) { setModelPool(pool); showToast("已刷新可用模型列表"); }
                        },
                      }, "↻ 刷新模型"),
                      h("button", {
                        type: "button", className: "tc-btn sm deep", disabled: busy,
                        onClick: async () => {
                          setBusy(true);
                          try {
                            const res = await request({ action: "tcSmartAssignRouting" });
                            if (res?.state) setTcState(res.state);
                            const pool = await request(undefined, undefined, "?harnessModels=1&fast=1").catch(() => null);
                            if (pool) setModelPool(pool);
                            setRoutingBanner("✓ 已按推理 / 代码 / 速度能力完成 8 个任务的一键智能分配！");
                            showToast(" 已完成 8 个任务的一键智能分配！");
                          } catch (err) { setError(err?.message || "智能分配失败"); }
                          finally { setBusy(false); }
                        },
                      }, " 一键智能分配"))),
                  routingBanner && h("div", { style: { padding: "7px 10px", borderRadius: "8px", background: "#ecfdf3", border: "1px solid #d1fadf", color: "#15803D", fontSize: "12px", fontWeight: 600 } }, routingBanner),
                  h("div", { style: { border: "1px solid #E5E7EB", borderRadius: "10px", overflow: "hidden" } },
                    h("table", { className: "tc-tbl" },
                      h("thead", null,
                        h("tr", null,
                          h("th", { style: { width: "32%" } }, "阶段与任务"),
                          h("th", { style: { width: "26%" } }, "主模型"),
                          h("th", { style: { width: "24%" } }, "备用模型"),
                          h("th", null, "能力建议"))),
                      h("tbody", null,
                        (tcState.stageRoutingTasks || []).map(task => {
                          const cur = tcState.settings?.stageRouting?.[task.id] || { primaryModelId: "__harness_default__", fallbackModelId: "" };
                          const opts = [
                            { id: "__harness_default__", name: "Harness 默认模型" },
                            ...((modelPool?.cards || []).filter(c => c.enabled !== false && c.id !== "__harness_default__").map(c => ({ id: c.id, name: c.name }))),
                          ];
                          return h("tr", { key: task.id },
                            h("td", { style: { fontWeight: 600 } }, `${task.stage} · ${task.label}`),
                            h("td", null,
                              h("select", {
                                className: "tc-in", style: { height: "28px", fontSize: "12px" }, value: cur.primaryModelId,
                                onChange: async e => {
                                  const res = await request({ action: "tcUpdateSettings", stageRouting: { [task.id]: { ...cur, primaryModelId: e.target.value } } });
                                  if (res?.state) setTcState(res.state);
                                  showToast("已更新主模型分配");
                                },
                              }, opts.map(o => h("option", { key: o.id, value: o.id }, o.name)))),
                            h("td", null,
                              h("select", {
                                className: "tc-in", style: { height: "28px", fontSize: "12px" }, value: cur.fallbackModelId || "",
                                onChange: async e => {
                                  const res = await request({ action: "tcUpdateSettings", stageRouting: { [task.id]: { ...cur, fallbackModelId: e.target.value } } });
                                  if (res?.state) setTcState(res.state);
                                  showToast("已更新备用模型分配");
                                },
                              },
                                h("option", { value: "" }, "无备用"),
                                opts.map(o => h("option", { key: o.id, value: o.id }, o.name)))),
                            h("td", { style: { fontSize: "11.5px", color: "#64748b" } }, task.hint));
                        }))))),

                settingsTab === "git" && h("div", { style: { display: "grid", gap: "12px" } },
                  h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" } },
                    h("div", null,
                      h("h4", { style: { margin: 0, fontSize: "15px" } }, "⎇ Git 仓库与凭据（全局登记）"),
                      h("div", { style: { fontSize: "12px", color: "#4B5563", marginTop: "2px" } }, "支持「Gitee 企业项目网址 + 企业版 MCP 令牌」或「普通仓库网址 + 个人私人令牌」（仅存本机，不混搭）。")),
                    h("button", {
                      type: "button", className: "tc-btn pri",
                      onClick: () => {
                        setGitForm({ platform: "gitee", name: "", url: "", defaultBranch: "main", token: "" });
                        setGitModalOpen(true);
                      },
                    }, "＋ 新增仓库")),
                  h("div", { style: { display: "grid", gap: "6px" } },
                    (tcState.settings?.gitRepos || []).length === 0
                      ? h("div", { style: { color: "#9CA3AF", fontSize: "12px", textAlign: "center", padding: "24px", border: "1px dashed #E5E7EB", borderRadius: "10px" } }, "尚未登记全局 Git 仓库，点击右上角「＋ 新增仓库」添加。")
                      : (tcState.settings?.gitRepos || []).map(r => {
                          const usedBy = (tcState.projects || []).filter(p => (p.git?.bindings || []).some(b => b.repoId === r.id)).map(p => p.meta.name);
                          const tRes = gitTestMap[r.id];
                          return h("div", { key: r.id, style: { display: "grid", gap: "5px", padding: "9px 11px", borderRadius: "9px", border: "1px solid #E5E7EB", background: "#fff" } },
                            h("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
                              h("span", { className: "tc-chip deep" }, r.platform.toUpperCase()),
                              h("div", { style: { flex: 1, minWidth: "160px" } },
                                h("div", { style: { fontWeight: 650, fontSize: "12.5px" } }, r.name),
                                h("div", { className: "tc-mono", style: { fontSize: "11px", color: "#9CA3AF" } }, r.url)),
                              h("span", { className: "tc-chip " + (r.verified ? "ok" : "warn") }, r.verified ? "✓ 已验证" : "待验证"),
                              h("span", { style: { fontSize: "11.5px", color: "#64748b" } }, usedBy.length ? `用于：${usedBy.join("、")}` : "暂未绑定"),
                              h("button", {
                                type: "button", className: "tc-btn sm",
                                onClick: () => {
                                  setGitForm({
                                    id: r.id,
                                    platform: r.platform || "gitee",
                                    name: r.name || "",
                                    url: r.url || "",
                                    defaultBranch: r.defaultBranch || "main",
                                    token: "",
                                    hasToken: Boolean(r.hasToken),
                                  });
                                  setGitModalOpen(true);
                                },
                              }, "✎ 编辑"),
                              h("button", {
                                type: "button", className: "tc-btn sm", disabled: busy || gitTestingId === r.id,
                                onClick: async () => {
                                  setGitTestingId(r.id);
                                  setBusy(true);
                                  try {
                                    const res = await request({ action: "tcTestGitRepo", repoId: r.id });
                                    setGitTestMap(prev => ({ ...prev, [r.id]: res }));
                                    if (res?.state) setTcState(res.state);
                                    if (res?.ok) showToast("仓库连接验证通过！");
                                  } catch (err) { setError(err?.message || "连接测试失败"); }
                                  finally { setGitTestingId(""); setBusy(false); }
                                },
                              }, gitTestingId === r.id ? " 测试中…" : "🔌 测试连接"),
                              h("button", {
                                type: "button", className: "tc-btn sm danger", disabled: usedBy.length > 0,
                                title: usedBy.length ? "仍有项目绑定，请先解绑" : "删除仓库",
                                onClick: async () => {
                                  try {
                                    const res = await request({ action: "tcUpdateSettings", deleteGitRepoId: r.id });
                                    if (res?.state) setTcState(res.state);
                                  } catch (err) { setError(err?.message || "删除失败"); }
                                },
                              }, "删除")),
                            gitTestingId === r.id && h("div", { style: { display: "grid", gap: "4px", marginTop: "2px" } },
                              h("div", { style: { fontSize: "11.5px", color: "#2563EB", fontWeight: 600 } }, " 正在探测仓库地址与令牌权限…"),
                              h("div", { className: "tc-pbar" }, h("i", null))),
                            tRes && h("div", { style: { fontSize: "11.5px", color: tRes.ok ? "#15803D" : "#B91C1C" } },
                              (tRes.ok ? "✓ " : "✕ ") + tRes.detail));
                        }))),

                settingsTab === "usage" && h("div", { style: { display: "grid", gap: "14px" } },
                  h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between" } },
                    h("div", null,
                      h("h4", { style: { margin: 0, fontSize: "15px" } }, " 模型余额与 Token 用量统计"),
                      h("div", { style: { fontSize: "12px", color: "#4B5563", marginTop: "2px" } }, "汇总各模型真实 Token 消耗与余额状态（自动同步自本地模型池）。")),
                    h("button", {
                      type: "button", className: "tc-btn sm",
                      onClick: async () => {
                        const pool = await request(undefined, undefined, "?harnessModels=1&refreshBalance=1").catch(() => null);
                        if (pool) { setModelPool(pool); showToast("已刷新全部模型余额与用量"); }
                      },
                    }, "↻ 刷新余额")),
                  h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(210px,1fr))", gap: "10px" } },
                    (modelPool?.cards || []).map(card => h("div", { key: card.id, style: { padding: "12px", borderRadius: "10px", border: "1px solid #E5E7EB", background: "#fafbfc", display: "grid", gap: "5px" } },
                      h("div", { style: { fontWeight: 650, fontSize: "13px" } }, card.name),
                      h("div", { className: "tc-mono", style: { fontSize: "11px", color: "#64748b" } }, card.model || card.id),
                      h("div", { style: { fontSize: "15px", fontWeight: 700, color: "#0f172a" } },
                        card.balance?.display ? `余额 ${card.balance.display}` : `累计 ${Number(card.usage?.totalTokens || 0).toLocaleString()} tokens`),
                      h("div", { style: { fontSize: "11px", color: "#64748b" } },
                        `调用 ${card.usage?.calls || 0} 次 · ${card.enabled !== false ? "已启用" : "已停用"}`))))))))),

        // Git Repo Add / Edit Modal
        gitModalOpen && h("div", {
          className: "tc-modal-bg",
          style: { zIndex: 10050 },
          onClick: () => setGitModalOpen(false),
        },
          h("form", {
            className: "tc-modal",
            style: { maxWidth: "560px" },
            onClick: e => e.stopPropagation(),
            onSubmit: async e => {
              e.preventDefault();
              const isEdit = Boolean(gitForm.id);
              setBusy(true);
              try {
                const res = await request({ action: "tcUpdateSettings", addGitRepo: gitForm });
                if (res?.state) setTcState(res.state);
                setGitModalOpen(false);
                setGitForm({ platform: "gitee", name: "", url: "", defaultBranch: "main", token: "" });
                showToast(isEdit ? "已保存仓库修改，可点击「🔌 测试连接」验证" : "已新增 Git 仓库，可在 ① 配置中绑定给项目");
              } catch (err) {
                setError(err?.message || (isEdit ? "保存仓库失败" : "添加仓库失败"));
              } finally {
                setBusy(false);
              }
            },
          },
            h("div", { className: "tc-ch" },
              h("h3", null, gitForm.id ? `✎ 编辑 Git 仓库与凭据 · ${gitForm.name || ""}` : "＋ 新增 Git 仓库与凭据"),
              h("button", { type: "button", className: "tc-btn sm", style: { marginLeft: "auto" }, onClick: () => setGitModalOpen(false) }, "关闭")),
            h("div", { className: "tc-cb", style: { display: "grid", gap: "10px" } },
              h("div", { style: { fontSize: "11.5px", color: "#1D4ED8", background: "#EFF6FF", border: "1px solid #BFDBFE", borderRadius: "8px", padding: "8px 10px", lineHeight: 1.6 } },
                "💡 直接粘贴标准 Git 仓库地址（如 https://gitee.com/企业名或用户名/仓库名.git）即可：系统会自动识别普通私人令牌（个人仓）或 Gitee 企业版 MCP 令牌（自动匹配对应企业与项目，支持推用例与提缺陷）。"),
              h("div", { style: { display: "grid", gridTemplateColumns: "140px 1fr", gap: "10px" } },
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "代码平台",
                  h("select", { className: "tc-in", value: gitForm.platform, onChange: e => setGitForm({ ...gitForm, platform: e.target.value }) },
                    h("option", { value: "gitee" }, "Gitee 码云"),
                    h("option", { value: "github" }, "GitHub"),
                    h("option", { value: "gitlab" }, "GitLab"),
                    h("option", { value: "gitea" }, "Gitea"))),
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "仓库简称 *",
                  h("input", { className: "tc-in", required: true, placeholder: "如 智药管家", value: gitForm.name, onChange: e => setGitForm({ ...gitForm, name: e.target.value }) }))),
              h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                "Git 仓库地址 *",
                h("input", { className: "tc-in tc-mono", required: true, placeholder: "https://gitee.com/your-org/your-repo.git", value: gitForm.url, onChange: e => setGitForm({ ...gitForm, url: e.target.value }) })),
              h("div", { style: { display: "grid", gridTemplateColumns: "140px 1fr", gap: "10px" } },
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "默认分支",
                  h("input", { className: "tc-in tc-mono", placeholder: "main / master", value: gitForm.defaultBranch, onChange: e => setGitForm({ ...gitForm, defaultBranch: e.target.value }) })),
                h("label", { style: { display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 } },
                  "访问令牌 Token" + (gitForm.id && gitForm.hasToken ? "（已存本机，留空不变）" : "（仅存本机）"),
                  h("input", { type: "password", autoComplete: "new-password", className: "tc-in", placeholder: gitForm.id && gitForm.hasToken ? "不修改请留空，填新值将覆盖" : "粘贴个人私人令牌或企业版 MCP 令牌", value: gitForm.token, onChange: e => setGitForm({ ...gitForm, token: e.target.value }) })))),
            h("div", { className: "tc-ch", style: { justifyContent: "flex-end", borderTop: "1px solid #EEF2F7", borderBottom: 0, gap: "8px" } },
              h("button", { type: "button", className: "tc-btn", onClick: () => setGitModalOpen(false) }, "取消"),
              h("button", { type: "submit", className: "tc-btn pri", disabled: busy }, gitForm.id ? " 保存修改" : "保存并登记")))));
    }

    function apply(ctx) {
      ctx.effect(() => {
        const style = document.createElement("style");
        style.textContent = '[data-row-key^="session:"]:has([data-dumate-background-case-session]) {display:none;}';
        document.head.append(style);
        return () => style.remove();
      });
      ctx.slots.inject("sidebar.session.row.trailing", () => ctx.slots.register({
        name: "sidebar.session.row.trailing", id: "dumate-background-case-session",
      }, ({ sessionId, useSessions }) => {
        const background = useSessions(state => {
          const session = state.byId[sessionId];
          return session?.projectionValues?.agentPreset === "dumate-case-model-readonly"
            && /(?:^|[\\/])runtime[\\/]test-session-workdir[\\/]?$/i.test(session.cwd || "");
        });
        return background ? h("span", { hidden: true, "data-dumate-background-case-session": "" }) : null;
      }));
      const pickDirectory = () => openInBrowserDirectoryPicker();
      const navigateToPanel = (panelKey, fallbackLabel) => {
        try {
          if (typeof ctx.uiWorkspace?.openPanel === "function") { ctx.uiWorkspace.openPanel(panelKey); return; }
          if (typeof ctx.uiWorkspace?.activate === "function") { ctx.uiWorkspace.activate(panelKey); return; }
          if (typeof ctx.uiWorkspace?.setActivePanel === "function") { ctx.uiWorkspace.setActivePanel(panelKey); return; }
        } catch {}
        const btns = [...document.querySelectorAll("nav button")];
        const hit = btns.find(b => (b.textContent || "").trim().includes(fallbackLabel));
        if (hit) hit.click();
      };
      ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: PANEL,
        children: { [CHAT]: { kind: "single", scope: "session" } },
      }, (props) => h(Workbench, { ...props, pickDirectory, sessions: ctx.sessions })));
      ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: PIPELINE_PANEL },
        () => h(PipelineWorkbench, { pickDirectory, onNavigatePanel: navigateToPanel })));
      ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: CASE_PANEL },
        () => h(CaseAuthoring, { pickDirectory })));
      ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: API_WHITEBOX_PANEL },
        () => h(ApiWhiteboxWorkbench, { pickDirectory })));
      ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: REVIEW_PANEL },
        () => h(AutoReviewWorkbench, { pickDirectory })));
      ctx.slots.inject(CHAT, () => ctx.slots.register({ name: CHAT }, ConversationSeat));
      ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({
        name: "conversation.input.dock", id: "dumate-project-analysis", order: -10,
      }, ConversationTaskDock));
      ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
        name: "sidebar.panellist", id: PANEL, order: -20, label: "测试工作台",
      }, WorkbenchNavIcon));
      ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
        name: "sidebar.panellist", id: PIPELINE_PANEL, order: -19.5, label: "智测工坊",
      }, ({ size }) => h("span", { "data-dumate-nav-child": true, "aria-hidden": true, style: { fontSize: size } }, "")));
      ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
        name: "sidebar.panellist", id: CASE_PANEL, order: -19, label: "写测试用例",
      }, ({ size }) => h("span", { "data-dumate-nav-child": true, "aria-hidden": true, style: { fontSize: size } }, "▤")));
      ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
        name: "sidebar.panellist", id: API_WHITEBOX_PANEL, order: -18.5, label: "接口测试（白盒）",
      }, ({ size }) => h("span", { "data-dumate-nav-child": true, "aria-hidden": true, style: { fontSize: size } }, "")));
      ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
        name: "sidebar.panellist", id: REVIEW_PANEL, order: -18, label: "自动评审",
      }, ({ size }) => h("span", { "data-dumate-nav-child": true, "aria-hidden": true, style: { fontSize: size } }, "▶")));
    }

    return { inject: ["slots", "uiWorkspace", "sessions"], apply };
  },
});
