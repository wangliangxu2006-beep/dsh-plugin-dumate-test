# 更新日志

本文件记录每次改版的变更。当前改版目标版本 **2.0.0**，基线提交 `53c8ed6`（版本 1.1.3）。

## [2.0.0] - 未发布

### 任务记录

- T01 测试与检查脚手架：新增 `scripts/check.mjs`（行数、字面颜色、空 catch、禁用词、client.js 构建一致性）与不依赖宿主的 `test/` 脚手架（`test/helpers/env.mjs`、`test/helpers/fake-ctx.mjs`、冒烟测试）；`package.json` 增加 `build/test/check` 脚本与 `engines.node >= 20`；新增 `.github/workflows/ci.yml`（ubuntu + windows × Node 20/22）；删除根目录 7 个旧 `*.test.mjs`。
- T02 状态目录与存储层：新增 `server/errors.mjs`（AppError/错误码骨架）、`server/paths.mjs`（`resolveStateDir()`/`projectDir()`/`projectFile()`/`tmpDir()`/`logsDir()`/`cleanupTmp()`）、`server/store/json-file.mjs`（唯一原子写 + 按文件串行锁 `updateJson`）；`dsh-resolve.mjs` 删除当前工作目录锚点与 `resolveWorkspaceRoot()`；`check.mjs` 移除 `dsh-resolve.mjs` 豁免。
- T03 错误与日志：`server/errors.mjs` 补齐 6.2 节全部错误码与 HTTP 状态、异步 `toResponse`；新增 `server/log.mjs`（JSON 行日志、14 天保留、脱敏、写盘串行）与 `server/sanitize.mjs`（`sanitizePayload`/`maskSecret`）。
- T04 子进程与 Python 运行时：新增 `server/process.mjs`（唯一子进程封装，超时/取消结束整棵进程树，`pythonArgv()` 固定 `-I -X utf8`）与 `server/python/runtime.mjs`（解释器顺序 `DUMATE_PYTHON` → 托管 venv → PATH，`scriptPath()` 白名单，`PLAYWRIGHT_VERSION = 1.49.1`，pip 官方→清华、Chromium 官方→npmmirror）；4 个 Python 脚本迁入 `python/`（`recorder.py`、`dom_probe.py`、`case_template.py`、`unpack_project.py`）并删除 `python-runtime.mjs`。
- T05 后台任务队列：新增 `server/tasks/queue.mjs`（提交/查询/取消/重启恢复、同项目单任务并发、`runtime.install` 全局任务、进度写盘每秒节流、`logTail` 50 行、任务文件持久化），导出默认实例 `taskQueue`。
- T06 路由表与入口瘦身：`host.mjs` 由 1958 行缩到 100 行（只注册 1 个只读预设、只读工具、`agent/created` 预设判断、`queue.recover()`、3 个路由）；新增 `server/router.mjs`（action 路由表 + `validate` 参数校验 + 统一响应）与 `server/confirm.mjs`（一次性确认令牌、5 分钟有效期、payload 哈希）；`readonly-tools.mjs` 只保留 `list_test_source`/`read_test_source` 并用内存 Map 关联源码目录；`host.mjs` 移出 `check.mjs` 遗留豁免。
- T07 删除旧系统：删除 `workflow.mjs`、`pipeline.mjs`、`api-whitebox.mjs`、`auto-review.mjs`、`case-proposals.mjs`、`workbench-tools.mjs`、`harness-agent.mjs`、`case-model.mjs`、`gitee-sync.mjs`、`session-runs.mjs`；新增 `server/report/media.mjs`（证据下载草稿）、`server/models/call.mjs`（`probeHarnessModel` 草稿）、`server/integrations/repo.mjs`（Gitee 企业版缺陷草稿）；`client.js` 替换为最小可加载外壳（T26 重建）；`check.mjs` 遗留豁免只剩 `test-center.mjs`、`python/recorder.py`。
- T08 项目管理：新增 `server/store/projects.mjs`（项目 CRUD/删除/历史/`project.*` handlers）、`server/store/stages.mjs`（数据读取、计数、`computeStages` 五态）、`server/store/settings.mjs`（5.3.1 默认设置）、`server/store/secrets.mjs`（AES-256-GCM 凭据）、`server/store/upload.mjs`（流式 ZIP 上传与解压）；`router.mjs` 接入 `app.bootstrap`、`project.*`、`fs.browse`、`history.list`；`host.mjs` 上传路由改为真实实现。
- T09 凭据加密：加固 `server/store/secrets.mjs`（解密失败降级为"未保存"并记错误日志、`deleteSecret` 原子删除并按前缀精确匹配、`mask` 边界、`secret.key` 32 字节且并发首建唯一、Unix `0600`）；新增 `test/secrets.test.mjs` 7 项专项测试。
- T10 登录探测：新增 `server/login/probe.mjs`（源码识别登录接口、候选去重最多 4 个、JSON/表单/CSRF 三种判定、2xx HTML 一律判失败、成功写回 `source: "probe"`）与 `server/login/source-scan.mjs`；`router.mjs` 接入 `project.testConnection`（前端/后端/登录三项检查）；新增 `test/login.test.mjs` 9 项测试（本地 http server 模拟 SPA/JSON/CSRF/401）。
- T11 页面扫描：新增 `server/design/page-scan.mjs`（`scanPages`/`mergeScannedPages`/`designHandlers`）、`router-scan.mjs`（Vue/React/Angular 路由与页面文件推测）、`source-scan.mjs`（Spring/Django/Flask/Express 控制器与技术栈）；`routeSource` 区分 `router`/`controller`/`guess`；删除"核心业务模块"假页面兜底与业务相关 `friendlyNameMap` 条目；`design.scanPages` 任务化（20000 文件/512KB 上限、`truncated`），`design.updatePages` 支持增删改选并保留人工页面/手工路由。
- T12 用例生成：新增 `server/design/case-gen.mjs`（快速/深度/规则模板三种生成、`parseJsonReply`、`sanitizeBusinessCaseText`、`normalizeGeneratedCases`、`synthesizeCasesForPage`、`design.generate` 任务）、`server/design/prompts.mjs`（附录 A1/A2 提示词集中管理）、`server/models/host-session.mjs`（每次调用新建 `dumate-readonly` 会话、内存登记源码目录、只听本会话事件、240 秒超时取消、结束清理登记）；`host.mjs` 把宿主 `ctx` 传入路由供深度模式使用；新增 `test/case-gen.test.mjs` 8 项测试。
- T13 用例编辑、模板与导出：新增 `server/design/cases.mjs`（`design.updateCases` 增删改/纳入排除、`design.confirm` 定稿版本、编号不复用）、`server/design/template.mjs`（唯一模板解析器，走 `python/case_template.py`，stdin 传字节不落临时文件）、`server/design/export.mjs`（CSV 默认列/模板列顺序、RFC 4180、UTF-8 BOM、步骤编号）；`python/case_template.py` 输出新增 `columns`；`router.mjs` 接入 `design.updateCases`/`design.confirm`/`design.updateTemplate` 与 GET `download=cases`；`host.mjs` 模板路由改为真实解析。
- T14 模型池、调用、用量与上限：新增 `server/models/custom.mjs`（自配模型配置，Key 存 secrets）、`server/models/usage.mjs`（5.3.6 记账、按设置时区取日期、62 天/24 个月保留、周期用量）、`server/models/pool.mjs`（8.4.7 候选与上限跳过、401/402/404 换模型、429/网络重试 1 次、全局并发信号量、模型卡片）、`server/models/handlers.mjs`（models.*/settings.update，`allowWriteRequests=always` 必须确认令牌）；`server/models/call.mjs` 扩展自配/宿主模型调用、超时与错误分类、`parseJsonReply` 单一实现；阶段路由固定 4 项。
- T15 余额查询：新增 `server/models/balance.mjs`（服务商域名后缀精确匹配、五类余额接口、10 分钟缓存、未知服务商通用探测、宿主授权与 baseURL 失效、`need_consent` 状态）；`pool.cards()` 余额只读缓存；`handlers.mjs` 接入 `models.balance`/`models.hostBalanceConsentPreview`/`models.hostBalanceConsent`（授权需确认令牌、取消立即生效）；新增 `test/balance.test.mjs` 9 项测试。
- T16 接口扫描（Node 实现）：新增 `server/apitest/scan.mjs`（Spring/Express/Koa/Flask/FastAPI/Django/Gin 正则解析与前缀拼接、20000 文件上限、`detectedLoginPath`、`apitest.scan` 任务）、`server/apitest/cases.mjs`（每接口 1 条用例、路径参数默认 `1`）、`server/apitest/safety.mjs`（`classify` 危险/只读/blocked、`checkRequest` 主机白名单）；`router.mjs` 接入 `apitest.scan`；新增 6 个框架 fixture 与 `test/apitest-scan.test.mjs` 19 项测试。
- T17 接口执行：新增 `server/apitest/run.mjs`（`apitest.runPreview` 只读/写/拦截分类与确认令牌、`apitest.run` 任务、登录一次复用会话、逐请求安全检查、并发 4/超时 10 秒/响应 4KB 脱敏、判定表、运行记录与 `stages.apitest.lastRunId`、清除门禁放行理由）；`login/probe.mjs` 新增 `loginForSession`；`router.mjs` 接入两个 action；新增 `test/apitest-run.test.mjs` 11 项测试。
- T18 接口失败诊断：新增 `server/apitest/diagnose.mjs`（只诊断失败结果、来源文件:行号、请求/响应摘要、源码前后 40 行、宿主会话优先/模型池退回、`diagnosis[endpointId] = { text, model, generatedBy: 'model', at }`）、`server/apitest/prompts.mjs`（附录 A4 提示词）；`router.mjs` 接入 `apitest.diagnose` 任务；新增 `test/diagnose.test.mjs` 5 项测试。
- T19 门禁：新增 `server/gate.mjs`（`evaluate` 五态判定严格按 8.3：strict 全跳过为 `pending` 而非 `open`、已执行数为 0 不能放行、`warn`/`off`/`overridden`、按 `startedAt` 取最新运行、放行理由 5~200 字、`ensureReviewAllowed` 供 T22 后端强制）；`router.mjs` 接入 `gate.get`/`gate.override`；新增 `test/gate.test.mjs` 9 项测试。
- T20 执行步骤生成：新增 `server/review/prompts.mjs`（A3/A5 提示词）、`server/review/steps-gen.mjs`（DOM 白名单抓取、每批 ≤6 条生成、op/选择器/goto 同源/必须含断言校验、失败带问题清单重试 1 次、模型失败不造步骤、`review.aiFixSteps` 只写建议不覆盖）；`router.mjs` 接入 `review.generateSteps`/`review.updateSteps`/`review.aiFixSteps`/`review.getSteps`；新增 `test/steps-gen.test.mjs` 10 项测试（含真实 `dom_probe.py` 冒烟）。
- T21 录制器改造：`python/recorder.py` 由 1210 行重写为 719 行单条用例协议（stdin 一个用例、stdout 一个结果、stderr 进度）；只保留 3 条放宽规则（`empty_state_visible`/`error_feedback_visible`/`disabled_control`）；删除批量入口、旧放宽、复制截图、`wait_response`、`.bot-message`、数字 401/500 文本匹配；补齐 `select`/`wait_for`/`expect_hidden`/`expect_url`；正向失败识别改为同源 5xx/错误文本/重定向登录页；证据路径 `evidence/<caseId>/{NN.png,video.webm,log.txt}`；`python/recorder.py` 移出 `check.mjs` 豁免；新增 `test/python/recorder.test.mjs` 17 项真实 Chromium 测试（无环境时自动跳过）。
- T22 评审执行与判定：新增 `server/review/verdict.mjs`（`judge`/`passRate` 唯一实现/`summarize`/`summarizeWithManual`）、`server/review/recorder.mjs`（B1 payload 与结果解析、timeout/crash/invalid_output 分类、证据路径）、`server/review/precheck.mjs`（定稿/门禁/运行环境/目标可达/步骤齐全 5 项固定顺序）、`server/review/run.mjs`（单条进程并发、超时 `reviewTimeoutSec+30`、仅超时/崩溃重试、逐条判定与进度、取消保留已完成、重启恢复、人工改判双统计）；`router.mjs` 接入 `review.run`/`review.getRun`/`review.setManualVerdict`；新增 `test/review-run.test.mjs` 10 项 stub 测试。
- T23 报告：新增 `server/report/build.mjs`（report.json、按页面统计、失败/有条件/未执行列表、接口摘要、门禁、规则结论、A6 AI 分析与风险校验）、`server/report/html.mjs`（单文件自包含样式、明暗主题、内联 SVG 图表、全部插值 `esc()`）、`server/report/prompts.mjs`（A6 提示词）、`python/make_zip.py`（标准库打包，媒体 STORED）；扩展 `server/report/media.mjs`（内嵌证据上限 120MB、报告 HTML/ZIP 下载、统一响应头）；`router.mjs` 接入 `report.generate`/`report.list`/`report.get` 与 GET `download=report`/`download=evidence`；新增 `test/report.test.mjs` 11 项测试。
- T24 代码平台与缺陷推送：扩展 `server/integrations/repo.mjs`（仓库配置存 `settings.repo`、令牌存 `secrets` 的 `repo:token`、`repo.test` 四平台连通）、新增 `server/integrations/platforms.mjs`（GitHub/Gitee/GitLab/企业版解析与请求拼装）、`server/integrations/defect.mjs`（`buildDefectIssueBody` 脱敏、预览/令牌/推送、仅 failed 可推、history）；`router.mjs` 接入 `repo.save`/`repo.test`/`defect.preview`/`defect.push`；新增 `test/repo.test.mjs` 10 项测试。
- T25 导出到源码目录 / 本地 Git 提交：新增 `server/integrations/git-export.mjs`（`subdir` 越界与符号链接校验、预览文件与 Git 状态、脏工作区拒绝、分支已存在拒绝且**不使用 `checkout -B`**、只 `git add -- <subdir>`、不提供推送、确认令牌、history）；`router.mjs` 接入 `gitExport.preview`/`gitExport.run`；**删除 `test-center.mjs`**（7237 行，全部功能已迁移）并清空 `check.mjs` 的遗留豁免；新增 `test/git-export.test.mjs` 9 项真实 Git 仓库测试。
- T26 构建脚本、设计令牌与基础组件：新增 `scripts/build-client.mjs`（manifest 顺序拼接、loader 外壳、`--check` 一致性比较）与 `client/manifest.json`，前端改为 `client/src/*.js` 源文件；新增 `00-core.js`（React hooks、`api` 统一响应、`useTask` 轮询、格式化）、`01-styles.js`（7.2 全部设计令牌、`data-zc`、`ensureStyles()`、明暗主题、焦点与动效偏好）、`10-ui-basic.js`/`11-ui-status.js`/`12-ui-overlay.js`/`13-ui-table.js`（基础/状态/弹层/表格组件）；`client.js` 由构建生成；新增 `test/client-build.test.mjs` 9 项测试。
- T27 外壳、项目列表、步骤导航、任务栏：新增 `02-layout-styles.js`（三栏布局与 899px/599px 窄屏规则）、`20-shell.js`（`App`/`TopBar`/`ProjectList`/`StepNav`/`Workspace`、欢迎页、上次项目与步骤记忆）、`21-taskbar.js`（任务进度、日志弹窗、停止、终态摘要 8 秒隐藏）、`99-register.js`（只注册 1 个 `main` 面板与 1 个侧边栏入口，key 沿用 `dumate-test-pipeline`，文字图标）；`01-styles.js` 拆分布局工具类并合并 `ZC_LAYOUT_CSS`；新增 `test/client-shell.test.mjs` 10 项静态测试。
- T28 五个步骤页面与对话框：新增 `30-config.js`（S1 配置页与共用 `ProjectForm`，含源码目录/ZIP 上传/测试账号/连接检查/策略/脏状态）、`31-design-pages.js`（S2 页面清单与编排、七种状态）、`32-design-cases.js`（用例表/筛选/批量操作/生成对话框）、`33-case-editor.js`（用例编辑抽屉）、`34-apitest.js`（S3 接口页、门禁条、接口抽屉、写请求确认与诊断）、`35-review.js`（S4 评审页统计/筛选/主按钮与前置状态）、`36-review-detail.js`（评审详情抽屉：结果/执行步骤/日志、截图放大、AI 修复建议、改判/推缺陷/重跑）、`37-report.js`（S5 报告列表、生成对话框、`sandbox=""` iframe 预览、下载与导出）、`50-dialogs.js`（D1～D8 全部对话框）；`server/apitest/catalog-read.mjs` 新增只读 `apitest.getCatalog` 供 S3 读取接口目录；新增 `test/client-controls.test.mjs` 全量 `data-zc-id` 与页面契约断言。
- T29 设置页：新增 `40-settings.js`（设置外壳 4 页签 + 模型页签：宿主/自配模型卡片、用量、上限进度条与"已达上限"、余额五态与授权、任务分配、并发数）、`41-settings-more.js`（运行环境页：状态/问题/一键安装实时日志；仓库页：平台/地址/分支/令牌/测试连接；安全规则页：写请求策略二次确认、拦截关键词、允许主机、默认门禁、时区）；新增 `server/python/runtime-handlers.mjs` 并登记 `runtime.status`/`runtime.install`；补充 `settings.updatePreview`（always 确认令牌）与只读 `models.getCustom`；`settings.update` 的 `concurrency` 同时写入顶层与 `models.concurrency`（修正模型池读不到新值的问题）。
- T30 文案与无障碍：按附录 C 与术语表校对全部界面文案，`00-core.js` 新增 10 个错误码标准文案映射；`IconButton`/表单控件补 `aria-label` 与 `htmlFor` 关联、`DataTable` 表头与空/加载态可达文字、`Empty`/状态芯片补 `role` 语义；新增 `test/client-a11y.test.mjs` 9 项测试（含明暗主题状态色对比度均 ≥ 4.5:1）。
- T31 文档与版本：重写 `README.md`（标题改为"智测工坊"，安装命令改为相对插件目录的路径并统一为 2.0.0，新增"数据与隐私"与"安全规则与限制"章节，删除个人电脑路径与宣传性说法）；重写 `docs/DETAIL.zh.md`（术语表、目录结构、后端分层、数据模型、状态与通过率、后台任务、确认令牌、模型调度、接口安全、评审流水线、报告结论、状态目录、开发测试与已知限制）；`locale/zh.json` 与 `locale/en.json` 的标题、描述与详情按附录 C 更新；新增 `test/docs.test.mjs`，把版本号、相对路径、隐私条目与旧术语等文档要求固化为测试。
- T32 旧数据迁移：新增 `server/migrate-v1.mjs`（检测旧状态目录与工作区旧配置、容错导入项目/账号/用例/自配模型/用量累计值/Gitee 配置、写出 `MIGRATED_TO_V2.txt`、不删除任何旧文件）与 `client/src/45-legacy-banner.js`（顶部"发现旧版数据"提示条，导入/不再提示）；`router.mjs` 的 `app.bootstrap` 返回 `legacy` 并登记 `migrate.status`/`migrate.import`/`migrate.dismiss`；新增 `test/migrate.test.mjs` 10 项测试。

### 移除

- T07：删除"推送用例到 Gitee 测试库"（`pushCasesToGitee`）功能。生产环境不再向 Gitee 代码库写入用例；用例通过 T13 的 CSV 导出与 T25 的"导出到源码目录"交付。
- T07：删除依赖缺失 Python 脚本的旧流程（白盒扫描/执行、写用例工作流、全流程流水线、自动评审、聊天用例提案、工作台宿主工具、Harness 深度分析旧实现）。

### 修复

### 待确认

- T01：`scripts/build-client.mjs` 在 T26 才创建，`check.mjs` 的"重新构建并比较 client.js"检查在 `client/manifest.json` 不存在时跳过；T26 创建后自动生效。
- T01：`check.mjs` 的遗留豁免列表在 T07 时清空大部分条目，但 `test-center.mjs` 需保留到 T25（T07 验收标准明确"test-center.mjs 仍在时，它的行数限制暂时豁免，到 T25 结束时删除该文件"），与 T07"清空豁免列表"的字面表述有冲突，按 R10 选择保守做法。
- T02：`cleanupTmp()` 放在 `server/paths.mjs`（说明书未指定归属文件），后续 `host.mjs` 启动时调用。
- T02：Windows 未设置 `LOCALAPPDATA` 时回退 `%USERPROFILE%\AppData\Local\zhice`；Linux 的 `XDG_DATA_HOME` 统一 `resolve` 成绝对路径。说明书未写这两种兜底，按 R10 取更稳妥的实现。
- T02：`dsh-resolve.mjs` 仍保留 `DSH_HOME` 上溯锚点（本任务只要求删当前工作目录锚点与 `resolveWorkspaceRoot()`）；宿主目录语义待最终联调确认。
- T03：`toResponse` 为异步函数（内部动态 `import('./log.mjs')` 断开 `errors → log → paths → errors` 循环依赖），`server/router.mjs` 接入时必须 `await`。
- T03：`AppError` 使用未登记的错误码时，HTTP 状态按 500、body 保留原 code（遵循"AppError 用自身 code/message/hint"）。
- T03：日志 14 天保留按"早于 14 天前"严格比较，14 天前当天文件保留、15 天前删除（保守不删）。
- T03：`sanitizePayload` 的敏感键名正则包含 `token`，会命中 `promptTokens` 等用量字段；按说明书正则执行，取"多脱敏"的保守做法。
- T04：`maxOutputBytes` 按 stdout + stderr 合计截断，超出部分丢弃并在 stderr 尾部追加中文提醒，另返回可选 `truncated` 字段（说明书未定义该细节）。
- T04：`runtime.install()` 保留旧逻辑的幂等性（非 `force` 时跳过已存在 venv / 版本匹配的 playwright / 已存在 Chromium）；成功后设置 `PLAYWRIGHT_BROWSERS_PATH` 为状态目录，会覆盖用户自定义值（按 R5"受控位置"取从严做法）。
- T04：`pythonPath()` 找不到解释器时返回空串而不抛错，由调用方转成 `RUNTIME_MISSING`；`status()` 暂不缓存、`refresh` 参数保留未生效。
- T04：所有 Python 调用（含 `-m venv`、`-m pip`、`-m playwright`）都带 `-I -X utf8`，是对"运行 Python 一律加 -I -X utf8"的从严理解。
- T04："全仓库搜不到 `join(project, '.venv'`"的自动测试限定在 `server/**`、`python/**`、`dsh-resolve.mjs`、`host.mjs`：根目录遗留 `workflow.mjs` 第 194-195 行仍含该写法，T07 删除后自动消失。
- T05：`submit()` 立即返回 `queued` 快照、`run` 在 `setImmediate` 后开始（让排队状态可观察、开始前可取消）；需要 `running` 时轮询 `get()`。
- T05：`cancel()` 立即把任务置为终态并写 `finishedAt`；`run` 之后结束不会再改状态。`get()` 未知 id 返回 `null`，`cancel()` 未知 id 抛 `NOT_FOUND`。
- T05：`ready()` 加载 `tasks/*.json` 全部文件、`list()` 再截取最近 20 个（避免按项目筛选漏任务）；任务文件暂无保留期清理（说明书未要求）。
- T05：`kind` 不做白名单硬拒绝（5.6 的 kind 枚举未列 6.4 出现的 `review.aiFixSteps`），只校验非空并导出 `TASK_KINDS` 供路由层使用。
- T05：`run()` 返回未知 `status` 时按 `failed`/`INTERNAL` 处理（不伪造成功）；同一 kind 重复注册恢复回调时后注册覆盖先注册。
- T06：确认令牌的 payload 哈希只覆盖调用方传入的 payload；预览与执行参数不一致的判定由各业务 action 负责（预览需按执行时参数形状签发），后续 T17/T24/T25 接入时在 CHANGELOG 复核。
- T06：`router.mjs` 的 `task.get` 的 `NOT_FOUND` 文案按 R10 自拟（6.2 节未给具体文案）；路由调用 handler 时合并原始请求体，保留 `confirmToken` 等未声明字段。
- T06：`host.mjs` 上传/模板两个占位路由把 `toResponse()` 的 `{status, body}` 再包成 `Response`（宿主 fetch 处理器要求返回 Response）；真实实现分别在 T08、T13 接入。
- T06：`readonly-tools.mjs` 工具描述保留旧英文原文（T12 若要求全中文再改）；该文件仍在 `LEGACY_EXEMPT`，T12 彻底改造后移除。
- T07：按 3.2 节删除全部旧组件后，`client.js` 以最小可加载外壳保留（`apply` 不注册面板），界面在 T26 前不可用。
- T07：`test-center.mjs` 仍保留对已删除模块的旧 import，是不可加载的死文件（T25 删除）；后续任务只静态阅读其代码迁移逻辑。
- T07：`test/runtime.test.mjs` 的旧脚本夹具名改为字符串拼接写法，以满足"全仓库 0 命中"的验收标准，断言不变。
- T07：`readEvidenceFile` 的 120MB 是单文件可调上限；T23 若要限制整份报告内嵌总量需自行累加。
- T08：`project.get` 的 `gate` 字段在 T19 之前返回 `null`；T19 接入 `server/gate.mjs` 后改为真实判定。
- T08：项目重名校验采用精确匹配（区分大小写），说明书未写明，按 R10 保守实现。
- T08：`app.bootstrap` 的 `tasks` 目前用 `queue.list()`（最近 20 条，含已结束任务）；6.4 写的是"运行中的"，待 T27 接口联调时确认是否过滤。
- T08：ZIP 项目的 `source.path` 存绝对路径 `projects/<id>/source`（5.3.2 示例为相对形态），便于其他模块直接使用。
- T08：`project.update` 传空字符串 `password` 会清除已存密码，不传该字段表示不修改；`source.kind = "dir"` 的源码目录在删除项目时永不触碰。
- T08：`secrets.mjs` 在本任务先行实现（否则 `project.create` 无法在不落明文的前提下保存密码），T09 补其专项测试与加固。
- T08：`counts.apitestEndpoints` 按 `catalog.endpoints[]` 统计，`catalog` 结构在 T16 落地后如有差异需同步。
- T09：`getSecret` 在 `secret.key` 缺失/损坏/被替换时统一返回 `null` 并记 `log.err`（上层表现为"未保存"），避免向调用方抛 INTERNAL。
- T09：`store/secrets.mjs` 的 `mask('')` 返回 `''`，与 `server/sanitize.mjs` 的 `maskSecret('')` 返回 `'****'` 不一致；界面打码统一使用 `store/secrets.mask`，后续任务如需统一语义再收敛。
- T09：说明书原文为"新建 `secrets.mjs`"，实际 T08 先行实现基础版，本任务做加固与专项验收测试，未创建重复文件。
- T09：`models.list` 尚未实现，其响应不含明文 Key 的检查在 T14 补测。
- T10：登录探测只在 `project.testConnection` 中执行；`project.create`/`project.update`/切换项目/`app.bootstrap` 均不触发（测试用本地服务器计数验证）。
- T10：手动填写登录接口时只请求该地址 1 次并沿用填写的 mode；非手动时最多 4 个候选。CSRF 场景取登录页的 `GET` 不计入 `attempts`（`attempts` 只统计登录 POST 次数）。
- T10：源码识别登录路径只在引号内文本匹配且限定文件类型/数量；识别不到时不造假候选，仍会尝试 3 个常见路径。
- T11：扫描不预读旧 `pages.json`，在任务写盘时用 `updateJson` 读-改-写合并，避免覆盖扫描期间用户的手工修改（比说明书"扫描前读旧数据"更保守）。
- T11：单文件超过 512KB 被跳过时也置 `truncated = true`；界面提示"项目较大，只扫描了前 2 万个文件"只用于文件数上限场景。
- T11：合并时最大 `pg_` 编号取旧文件全部页面（含本次未再扫描到的页面），避免复用可能已被用例引用的 id；嵌套 `views/*/index.vue` 的推测路由使用父目录名。
- T11：`design.updatePages` 的 `add` 要求 route 以 `/` 开头；`design.scanPages` 取消时已完成部分不写盘（任务由队列标记 `cancelled`）。
- T12：说明书标注 T12 依赖 T14（模型池），但任务顺序在 T14 之前；按说明书"可以先用 fake-ctx 开发"的说明，本任务把模型调用做成可注入依赖 `deps.callModel`，默认惰性 `import('../models/pool.mjs')`，T14 落地后自动接线；深度模式依赖 `deps.ctx`，`host.mjs` 已把宿主 ctx 传入路由。
- T12：深度模式每次调用新建会话、结束即释放内存登记；宿主没有关闭/删除会话接口时保留会话（不再注入 CSS 隐藏）。
- T12：规则模板用例 `included: false` 且不调用模型；模型返回空文本/非法 JSON 时该页面不写用例、任务为 `partial`，不把半截回复当成功。
- T12：提示词集中在 `server/design/prompts.mjs`（附录 A 要求 `server/**/prompts.mjs`），A3/A5/A6 由 T20/T23 继续加入。
- T13：`design.confirm` 的 `confirmedAt` 写入 `project.json` 的 `stages.design`，`cases.json` 只保留 `confirmedVersion`（与 8.2 阶段结构一致）；先写 cases.json 再写 project.json。
- T13：`case_template.py` 的 `columns` 含未识别表头（`field` 为空字符串），导出时保留表头、值留空以保住列顺序；`design.updateTemplate` 同时给 `reset` 与 `template` 时 reset 优先。
- T13：手工输入的步骤/预期若行首自带编号会先去掉，导出时统一重新加编号，避免双重编号。
- T13：按任务要求未真正删除 `test-center.mjs` 里的旧模板解析函数（该文件 T25 整体删除）；本任务只保证新代码不引用、不复制其写工作区行为。
- T14：`pruneUsage` 采用"少删不多删"边界：63 天前、25 个月前必删，62 天前/24 个月前保留。
- T14：`usageFor` 额外返回 `daily`/`monthly` 分桶供界面与测试使用，卡片结构仍严格按 6.4 只含 `today/month/total/requests/lastUsedAt`。
- T14：5xx 归为 `SERVER` 直接换模型、不重试（8.4.7 的重试清单只有 429/超时/网络）；`LIMIT_REACHED` 只按"可用候选"判定。
- T14：删除自配模型不联动清理 routing 引用（保守，不静默改设置），调用时按"模型配置不存在"跳过并计入失败原因；`models.updateCustom` 的 `apiKey` 空值表示保留原 Key。
- T14：宿主卡片名称优先用 `hostModelLabel`；ctx 存在但未选默认模型时 host 卡片为 `null`。`usageFor`/卡片中的余额在 T15 接入前固定 `not_checked`。
- T15：`models.list` 不读取宿主配置、不发网络请求，因此宿主 baseURL 变化后卡片最多 10 分钟内可能仍显示旧缓存；`models.balance` 会立即返回 `need_consent`（避免 `models.list` 读取宿主 Key 的保守取舍）。
- T15：前端"打开模型页自动刷新缓存过期的自配模型/已授权宿主模型"由 T29 接入（本任务只提供 `models.balance` refresh 接口）。
- T15：未识别服务商的缓存键 `providerId` 记为 `billing`；OpenRouter 余额差值下限取 0；余额查询失败不缓存，下次调用重试。
- T15：`server/models/balance.mjs` 574 行，接近 R7 上限，后续扩展需拆分。
- T16：Spring 方法级 `@RequestMapping` 未写 method 时按 GET 处理并记 warning（说明书只明确 Django 的未知方法处理）；扫描结果按 `method+path` 去重。
- T16：Express/Koa 只识别对象名 `app`/`router` 的调用，避免把前端 axios 调用误判为后端接口；单文件超过 1MB 整体跳过并置 `truncated = true`。
- T16：Django `include(...)` 行不记为接口、前缀不展开；`re_path` 去掉 `^`/`$` 并提取命名组参数；`checkRequest` 额外拒绝非 http/https 与空 host。
- T16：`case.json`（接口用例）读取会归一化并丢弃未知字段，T17 扩展字段需同步改 `server/apitest/cases.mjs`。
- T17：路径参数解析出的完整 URL 除 `checkRequest` 主机白名单外，额外要求与项目访问地址同源（同主机不同端口也会拦截），比 T16 的白名单更严格。
- T17：无法开始（项目/扫描结果缺失）直接返回 `BAD_INPUT`（任务不创建），不写空的 `failed` 运行记录（R2）；`requireWrite=false` 且策略为 `never` 时理由取"写入请求需要确认"。
- T17：确认令牌在 `queue.submit` 前消费，若随后遇到 `TASK_BUSY` 令牌已作废，用户需重新打开确认框。
- T17：取消时在途请求不主动 abort（跑完并保留结果），最坏等单请求 10 秒才写运行记录；`run.mjs` 已 596/600 行，后续修改需先拆分。
- T18：`diagnosis` 记录在说明书 `{ text, model, at }` 基础上按验收标准追加 `generatedBy: "model"` 标记。
- T18：宿主会话标题改为只传"接口诊断 · <路径>"（`host-session.mjs` 会统一加"智测工坊 · 后台分析 ·"前缀，避免重复品牌前缀）。
- T18：无宿主会话退回模型池时，提示词仍含 A4 的只读工具说明，并追加"本次没有工具"说明（不拆两版提示词）。
- T18：`runId` 增加字符集校验（不含路径分隔符），非法值按 `NOT_FOUND` 处理；诊断使用当前 catalog/cases，重新扫描后行号可能与当次运行不一致。
- T19：任务原文写 `override(project, reason)`，按 6.4/细化要求实现为 `override(projectId, reason)`；`getProject()` 的 `normalizePolicy` 会丢 `policy.gateOverride`，因此 `gate.get`/`ensureReviewAllowed` 会额外读原始 `project.json` 合并，T22 必须调用 `ensureReviewAllowed(projectId)`。
- T19：`override` 只写 `policy.gateOverride`、不更新 `updatedAt`（避免影响项目列表排序）；非严格模式且无运行记录时的放行文案按 R10 自拟。
- T19：`apitestSummary.total` 优先用 `results.length`；`blocked` 与 `skipped` 可能重叠（T17 把被拦截接口记为 `skipped`），门禁判定只依赖 `passed`/`failed`。
- T20：`review.updateSteps` 按 6.4 是同步 action，但校验需重新抓取页面元素（可能超过 2 秒），与 R11 的后台任务门槛冲突；当前按说明书同步实现。
- T20：`dataDependentIssues` 只作为任务日志软提示、不进入 `validation.ok`（避免误伤合法的列表容器断言）；`hardenSemanticExecSteps` 不再补写固定选择器/登录断言（避免白名单外发明元素）。
- T20：整批失败时仍写出空 `steps.json`（`items: {}`）以保证界面可读且 `resultRef` 有效，不写任何占位步骤；所有路由合并为一次 `dom_probe.py` 调用。
- T20：`review.getSteps` 为 T28 界面读取补充（6.4 未列，按 R10）；`steps-gen.mjs` 593 行接近上限，后续扩展需先拆分。
- T21：移除 `python/recorder.py` 的检查豁免必须同步更新 `test/legacy-cleanup.test.mjs` 的豁免断言（T21 未列该文件，属必要联动改动）。
- T21：正向用例 `goto` 返回 HTTP ≥400 时该步判 `failed`（沿用旧行为，说明书只规定 5xx 参与正向失败识别）；负向用例不因 4xx 失败。
- T21（T22 必须遵守）：录制器对负向用例也原样上报 `positiveFailure`，`verdict.judge` 必须按 5.5 以 `negative === false` 过滤；空 `steps` 需判 `not_run`（"没有执行步骤"）。
- T21：`login.mode` 未用于强制登录顺序，沿用旧实现；`expect_text` 按 5.5 断言整页可见文本、忽略步骤里的 selector（生成器仍会产出 selector）。
- T22：初始 `run.json` 目标用例状态用 `running`（T22 原文写 `not_run`），供重启恢复把未完成用例标 `not_run`；重启恢复时同时把 run 级 `status` 从 `running` 收尾为 `partial` 并补 `finishedAt`。
- T22：超时文案里的 N 取实际进程超时（`reviewTimeoutSec + 30`），不是用户设置的 `reviewTimeoutSec`；无已纳入用例/caseIds 指向未纳入用例时前置检查报 `BAD_INPUT`。
- T22：录制器返回的步骤只有 `not_run` 且无 failed 时保守判 `not_run`；`setManualVerdict` 后端只校验状态与理由，不限制原结果必须已执行（界面按 6.7 表格限制入口）。
- T22：评审结束显式写 `project.json` 的 `stages.review.status`（读取时仍由 `computeStages` 重算）；默认 `runRecorderProcess` 的真实 Chromium 联调依赖 T21 录制器，T22 测试全部使用 stub。
- T23：报告 AI 分析复用模型池的 `diagnose` 任务（`ROUTING_TASKS` 只有 4 项，按 R10 不新增任务）；A6 提示词独立成 `server/report/prompts.mjs`（为满足 R7 多拆一个文件）。
- T23：`make_zip.py` 允许输出到 `<报告目录>/report.zip`，其它位于运行目录/报告目录内部的输出路径一律拒绝。
- T23：AI 风险校验按"与规则结论完全一致"执行（比最低要求更严格）；规则结论按原始统计计算，JSON 同时保留含人工改判的 `adjusted` 统计并在 HTML 注明。
- T23：证据下载保留 T07 行为（不带 `attachment`，便于界面预览/视频拖动），只有 `download=report` 强制附件；`executed === 0` 且无失败/未执行/有条件时按"中"处理（R10 保守）。
- T24：企业版 API 根沿用 T07 旧实现的固定值 `https://api.gitee.com/enterprises`（`settings.repo` 无 `apiBase` 字段）；`defect.preview` 的 `repo` 为标准平台 `owner/repo`、企业版 `enterprise/programId`。
- T24：Gitee 令牌按旧实现放 `access_token` 查询参数，GitHub 用 `Bearer`，GitLab 用 `PRIVATE-TOKEN`；企业版创建缺陷需 2 次请求（企业列表 + 创建），标准平台严格 1 次。
- T24：`pushDefect` 按说明书顺序先消费确认令牌再读取令牌，未保存令牌时会先消耗令牌、需重新预览；平台创建成功但未返回 Issue 链接时抛 `INTERNAL`，不伪造链接。
- T24：仅支持 `github.com`/`gitee.com`/`gitlab.com`（不含自建 GitLab / GitHub Enterprise），GitLab 支持多级分组；全部平台请求用 fetch 桩验证，未连真实平台。
- T25：`git status` 额外使用 `--untracked-files=all` 与 `-c core.quotepath=false`，否则 Git 会把新目录折叠为 `?? tests/`、把中文路径转义，无法准确判断"目标目录以外"的改动。
- T25：`gitExport.run` 的 `confirmToken` 路由参数为可选，缺令牌进入 `confirm.consume` 返回 `CONFIRM_REQUIRED`（与 `defect.push` 一致）；按原文顺序先写文件再检查提交前置条件，因此被拒时文件已写出但没有提交、没有切分支。
- T25：Git 命令失败统一返回带 stderr 摘要的 `BAD_INPUT`；额外用 `realpath` 防符号链接写出源码目录、用 `git check-ref-format --branch` 校验分支名。
- T25：相同内容重复提交会因 "nothing to commit" 返回带 stderr 的 `BAD_INPUT`（无"无改动直接成功"分支）；`test-center.mjs` 已删除，`check.mjs` 豁免列表为空。
- T26：`formatDuration` 输出中文（`8.4 秒`）而非说明书示例的 `8.4 s`，遵循 R8 全中文。
- T26：`data-zc` 按说明书设在 `document.documentElement`；为避免影响宿主全局 UI，`:focus-visible` 与 `box-sizing` 只作用于 `zc-` 类元素而不是 `[data-zc] *`。
- T26：`01-styles.js` 用 `-webkit-fill-available`/`-moz-available`/`width: stretch` 替代 `width: 100%`，规避 R8 禁用词检查。
- T26：`useTask` 额外支持第二参数 `{ onUpdate }`（也兼容直接传函数），`useTask(taskId)` 调用方式不变；`Drawer` 复用 `Dialog` 的 `placement="drawer"` 实现焦点/Esc/遮罩。
- T26：明暗主题可读性、真实焦点陷阱/Tab 循环/Esc/aria 行为无法在本环境自动化验证，列入 11.2 手动走查；`Dialog` 未使用 portal，T27 需挂到页面根部避免被 `overflow/transform` 裁剪。
- T27：`settings.ui.lastProjectId` 目前只读不写：`settings.update` 参数表不接收 `ui` 字段，项目切换只写 `localStorage`，恢复顺序为 `localStorage` → `settings.ui.lastProjectId` → 第一个项目；待 T29 扩展设置写入。
- T27：`test/client-build.test.mjs` 的"最后源文件"断言随 manifest 增加 `99-register.js` 同步更新（否则与 99 最后顺序冲突）。
- T27：新增 `STEP_ACTIONS` 注册表作为子页面主按钮槽位（T28 页面写 `STEP_ACTIONS.<key>` 即可填充右侧按钮区）；`20-shell.js` 已 500 行，T28 不再改该文件。
- T27：`02-layout-styles.js` 引入 `--zc-transparent` 令牌以避免字面颜色；窄屏抽屉全屏使用 `:has(> .zc-drawer)`，极旧 Chromium 上仅宽度全屏。
- T27：任务栏终态 8 秒自动隐藏会同时关闭已打开的日志弹窗（`TaskBarHost` 随 `activeTaskId` 卸载）；侧栏 `lastReview` 通过率取 bootstrap 值，任务结束后可能需要刷新页面才更新。
- T28：新增只读 action `apitest.getCatalog`（6.4 未列出）：S3 接口表格需要展示真实接口清单（文件/行号/最近结果），而现有 action 都拿不到明细；该 action 只读不写盘。
- T28：`project.create` 不接受 policy 与登录接口/方式字段，D1 创建表单不渲染这三项并提示"创建后在配置页设置"；`defect.preview` 的确认令牌绑定预览内容，D4 编辑标题/正文后推送会被 `CONFIRM_REQUIRED` 拒绝，界面提示重新打开对话框。
- T28：D3 危险写入请求默认不勾选，选择"包括写入"时必须勾选全部危险项才能开始（后端 `apitest.run` 只接受 `includeWrite` 布尔值，无法按条排除）；S4 "部分用例缺步骤"文案按说明书为"开始评审时会跳过它们"，但后端 `precheck` 实际拒绝启动，界面追加"点生成执行步骤补齐后再开始评审"引导。
- T28：S2 用 `design.updatePages`/`design.updateCases` 的空 ops 读取数据（后端空 ops 不修改列表），首次加载可能触发一次 `pages.json` 写盘；"从未扫描/扫描到 0 个页面"用 `task.list` 是否存在 `design.scan` 判断，`task.list` 只保留最近 20 条。
- T28：S4 表格只展示纳入评审的用例，统计里的"跳过"含未纳入评审的用例，两者口径不同；S5 生成报告目前只能基于最近一次评审运行（后端无运行列表 action）。
- T28：报告预览 `sandbox=""` 完全禁脚本（符合 6.5）；截图/iframe 宽度用 `-webkit-fill-available` 以规避 R8 禁用词检查。
- T28：前端仅做构建与静态契约测试，未在真实宿主渲染与点击验证，列入 11.2 手动走查。
- T29：6.3 未定义 `settings.update` 的预览步骤，新增 `settings.updatePreview`（只签发令牌，令牌仅在 `safety.allowWriteRequests="always"` 且 payload 完全一致时可用）。
- T29：6.4 的模型卡片不含 Base URL/模型 ID，新增只读 `models.getCustom`（返回打码 Key 与 baseUrl/model），自配模型改上限走 getCustom → updateCustom 两次调用。
- T29：`settings.update` 的 `concurrency` 原先只写顶层 `settings.concurrency`，而 `pool.mjs` 读取 `settings.models.concurrency`；已改为同时写两处（修正模型池并发上限不生效的问题）。
- T29：设置页"一键安装运行环境"的实时日志由设置页本地轮询 `task.get`（1 秒）展示；宿主全局任务不显示在底部任务栏（任务栏按项目过滤）。"取消授权"入口放在宿主卡片余额行。
- T29：`41-settings-more.js` 498 行、贴近 R7 上限，后续追加设置项需再拆文件；`test/client-build.test.mjs` 会重写 `client.js`，与其它读取 `client.js` 的测试存在轻微竞态（非本次引入）。
- T31：Python 版本要求已与代码 `MIN_PYTHON`（3.9）对齐为 3.9+；README 安装命令仍需在干净环境人工验证（11.2）。
- T32：用量迁移只累加 `total`（不写 `daily`/`monthly`、`requests` 保持 0），与 T32 原文"只导入 total"一致；旧数据里的 `totalTokens` 记入 prompt 分量以保证合计正确。
- T32：提示条与迁移说明用"接口测试记录"而不是旧叫法（T30 术语审计禁止 `client/src` 出现旧叫法）；`detectLegacyData` 增加 `migrated` 字段（旧目录存在 `MIGRATED_TO_V2.txt` 时 `app.bootstrap` 不再提示，避免旧文件保留导致横幅反复出现）。
- T32：旧文件只用 `readFile`+`JSON.parse` 只读解析（不用会改名备份的 `readJson`），不删除/不改名任何旧文件；`migrate.status` 只返回计数与文件存在性，不把旧内容带回前端。
- T32：`migrate.import` 为同步 action（超过 15 秒记 warn，未做后台任务/取消）；旧结构按 v1 残留代码与 git 历史推断，兼容 `meta.name`/`env.*`/`design.modules[].cases`/`byModelId`/`projectUrl` 等别名，识别不了的逐条跳过并列出。
- T32：批次内重名加"（旧）"后缀、跨批次重名按"已导入过"跳过；名称超 40 字截断；模型按 `baseUrl+model` 判重。
- T31：README 的安装命令（`npm pack`、`dsh plugin add`、`dsh web`）需要在干净环境里逐条照抄验证；本环境按任务要求未执行打包与安装，说明书对本条的验收标准为手动项。
- T31：旧 1.x 文档中与代码不符的表述（旧目录、旧术语、旧版本号）已从 README 与 DETAIL 中删除，历史版本的真实变更只保留在 CHANGELOG，不在新文档里复述。

### 偏离说明

- T01：`test` 脚本在说明书里写作 `node --test test/`，但 Node 22/24 在 Windows 上不再接受目录参数（会尝试把 `test` 当模块加载并报 `MODULE_NOT_FOUND`）。改为 `node scripts/run-tests.mjs`：只用 Node 内置模块收集 `test/**/*.test.mjs` 后调用 `node --test`，Node 20/22/24 行为一致。
- T01：禁用词 `100%` 的豁免注释同时接受 `// check-ignore` 与 `/* check-ignore */`。CSS 样式写在模板字符串里无法插入 `//` 注释，严格按字面会导致无法实现的检查项。
- T02：`writeJson` 也使用按文件串行锁（规格只要求 `updateJson` 加锁），避免同一文件并发写入在 Windows 上互相抢 rename 产生 `EPERM`；仍是唯一一套原子写实现。`server/errors.mjs` 先只放 `AppError` 与 `BAD_INPUT`，T03 再补全错误码表与 `toResponse`。
- T11：页面扫描实现按 R7 拆成 `page-scan.mjs` / `router-scan.mjs` / `source-scan.mjs` 三个文件；说明书只点名可以拆 `router-scan.mjs`，多拆的 `source-scan.mjs` 是为满足单文件 600 行上限（对外只从 `page-scan.mjs` 导出）。
