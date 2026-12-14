# zhice 工具速查表（tool-cheatsheet）

服务端：`@dumate/zhice-mcp`（本地 stdio MCP Server，源码计划位于仓库 `mcp/`）。
共 9 个 Tool，统一 `zhice_` 前缀。**参数以服务端 `tools/list` 为准**；本表按 v2 契约编写，签名变动以服务端为准并同步更新本文件。

| # | Tool | 一句话职责 | 必填 |
|---|------|-----------|------|
| 1 | `zhice_list_projects` | 列出全部测试项目与各阶段状态 | — |
| 2 | `zhice_get_project_summary` | 读项目概况：页面数、用例数、定稿版本、最近通过率、报告路径 | `projectId` |
| 3 | `zhice_scan_pages` | 源码扫描或 PRD 模式站点走查，产出页面清单 | `projectId`、`mode` |
| 4 | `zhice_probe_dom` | 真实浏览器抓 DOM 选择器白名单与 SPA 子路由 | `projectId`、`pageUrl` |
| 5 | `zhice_list_cases` | 按条件查询测试用例（挑执行范围、查现网覆盖） | `projectId` |
| 6 | `zhice_run_review` | 真实浏览器执行评审，录屏+截图取证 | `projectId`、`caseIds` |
| 7 | `zhice_scan_and_run_apis` | 扫描后端接口并执行只读探活 | `projectId`、`runReadonly` |
| 8 | `zhice_build_report` | 生成离线 HTML 报告与摘要 | `projectId` |
| 9 | `zhice_push_gitee` | 推送用例或缺陷到 Gitee（两步确认） | `projectId`、`confirm` |

---

## 1. `zhice_list_projects`

- 参数：无。返回项目数组：`id / name / mode(code|prd) / baseUrl / status / updatedAt`。
- 用途：**每个任务的第一步**，拿 `projectId` 与 `mode`。
- 示例：`zhice_list_projects()`
- 边界：多个项目且用户未指定时，把清单列给用户选，不自选；`baseUrl` 为空的条目提示用户先在工作台配置。

## 2. `zhice_get_project_summary`

- 参数：`{ projectId }`（必填）。
- 返回：`pageCount / caseCount / finalizedVersion / lastPassRate / lastReportPath / lastRunAt`。
- 用途：开工前对齐基线（现在覆盖率多少、上次通过率、报告在哪），以及收尾时取报告绝对路径。
- 示例：`zhice_get_project_summary({ projectId: "proj_1024" })`
- 边界：项目从未扫描时 `pageCount=0`，直接进入 `zhice_scan_pages`，不要拿空数据做结论。

## 3. `zhice_scan_pages`

- 参数：`{ projectId, mode: "code" | "prd", scope? }`；`scope` 可传页面路径/目录前缀，用于「只测刚改的模块」。
- 返回：页面清单（`pageId / route / title / forms / apis / sourceFile`）、SPA 路由表、扫描告警（无法解析的文件/动态路由）。
- 示例：
  - 源码：`zhice_scan_pages({ projectId: "proj_1024", mode: "code", scope: "src/views/auth" })`
  - 需求：`zhice_scan_pages({ projectId: "proj_1024", mode: "prd" })`
- 边界：`prd` 模式要求 `baseUrl` 可访问；站点打不开先解决环境，别转去读源码硬编用例。

## 4. `zhice_probe_dom`

- 参数：`{ projectId, pageUrl }`；`pageUrl` 可传完整地址或站内路由（如 `/auth/login`）。
- 返回：选择器白名单（`selector / role / label / type / required`）、可见文案、SPA 子路由、登录态判定（是否被重定向到登录页）。
- 用途：**所有页面类用例的 selector 唯一来源**。
- 示例：`zhice_probe_dom({ projectId: "proj_1024", pageUrl: "/account/profile" })`
- 边界：返回里没有的元素 → 用例标「阻塞」；探测显示跳登录 → 先修登录态，再谈用例。

## 5. `zhice_list_cases`

- 参数：`{ projectId, pageId?, onlyIncluded? }`；`onlyIncluded=true` 只取已纳入执行的用例。
- 返回：`caseId / title / pageId / priority / steps / expected / version`。
- 用途：执行前确定 `caseIds` 集合；PRD 模式核对 AC 覆盖；避免重复造用例。
- 示例：`zhice_list_cases({ projectId: "proj_1024", pageId: "page_login", onlyIncluded: true })`
- 边界：用例步骤里的 selector 与最近一次 `zhice_probe_dom` 不一致时，先重探再执行。

## 6. `zhice_run_review`

- 参数：`{ projectId, caseIds: string[], headless? }`。
- 返回：逐条 `caseId / verdict(passed|conditional|failed|skipped) / failedStep / error / screenshot / video / duration`。
- 示例：`zhice_run_review({ projectId: "proj_1024", caseIds: ["CASE-012", "CASE-013"] })`
- 边界：单批 ≤ 8 条；失败先读 `error` 再决定继续；不传全量用例硬跑（耗时且噪音大）。写操作类用例要确认目标环境。

## 7. `zhice_scan_and_run_apis`

- 参数：`{ projectId, runReadonly: boolean }`；`runReadonly=true` 只跑 GET/HEAD。
- 返回：接口清单（`method / path / status / duration`）、连通性、契约差异、鉴权结论。
- 示例：`zhice_scan_and_run_apis({ projectId: "proj_1024", runReadonly: true })`
- 边界：`runReadonly=false` 会触达写/删接口——**必须先说明环境、接口、可能产生的数据，取得用户明确同意**；否则只跑只读并如实说明范围。

## 8. `zhice_build_report`

- 参数：`{ projectId, runId?, format?: "html" }`；不传 `runId` 取最近一次评审。
- 返回：报告绝对路径 `reportPath`、摘要统计（通过/有条件通过/失败/跳过/通过率）、AC 覆盖（prd 模式）。
- 示例：`zhice_build_report({ projectId: "proj_1024" })`
- 边界：汇报里给可直接打开的绝对路径；不伪造统计，数字必须与 `zhice_run_review` 结果一致。

## 9. `zhice_push_gitee`

- 参数：`{ projectId, target: "cases" | "defects", confirm: boolean, repo?, branch? }`。
- 行为：`confirm=false` 只返回待推送清单（条数、标题、目标仓库/分支），不写入；`confirm=true` 才真正推送。
- 示例：
  1. `zhice_push_gitee({ projectId: "proj_1024", target: "defects", confirm: false })` → 贴清单给用户
  2. 用户明确同意后：`zhice_push_gitee({ projectId: "proj_1024", target: "defects", confirm: true })`
- 边界：一次只推一类（用例或缺陷）；用户沉默/含糊不算同意；推送后用返回的 issue/文件地址回报。

---

## 组合调用模板

```text
# 源码模式一口气跑通
zhice_list_projects()                                             → 选 projectId / mode=code
zhice_get_project_summary({projectId})                            → 看基线
zhice_scan_pages({projectId, mode:"code", scope:"<改动目录>"})     → 页面清单
zhice_probe_dom({projectId, pageUrl:"<route>"})                   → 选择器白名单
zhice_list_cases({projectId, pageId, onlyIncluded:true})          → 已有用例
zhice_run_review({projectId, caseIds:[...]})                      → 取证
zhice_build_report({projectId})                                   → HTML 报告
zhice_push_gitee({projectId, target:"defects", confirm:false})    → 待推送清单（等确认）

# 需求模式
zhice_list_projects() → zhice_scan_pages({mode:"prd"}) → AC 映射 → zhice_probe_dom
→ zhice_run_review → zhice_build_report（汇报 AC 覆盖率）

# 接口冒烟
zhice_scan_and_run_apis({projectId, runReadonly:true}) → 只读结论；写接口须另行确认
```
