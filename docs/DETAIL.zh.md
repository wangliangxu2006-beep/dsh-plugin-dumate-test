# 智测工坊 · 详细设计与实现

本文是智测工坊 2.0.0 的设计与实现说明，面向需要继续维护这个插件的人。界面文案、术语与状态口径以本文和附录 C 的约定为准。

## 1. 目标与术语

插件把一次测试拆成五步：配置项目、生成用例、可选的接口测试、真实浏览器评审、汇总报告。它只做三件事：读源码、调模型、在真实浏览器里执行；不伪造结果，不向被测项目写文件，不把外发操作做成静默行为。

统一叫法（代码、界面、文档一律用左列，不用右列的旧叫法）：

| 统一叫法 | 英文标识（代码里用） | 含义 | 不再使用 |
|---|---|---|---|
| 智测工坊 | `zhice` | 插件显示名 | 旧版插件名 |
| 项目 | `project` | 一个被测系统：源码 + 访问地址 + 测试账号 | 任务、job |
| 页面 | `page` | 被测系统里一个可访问的界面，有名称和路由 | 业务模块 |
| 用例 | `case` | 标题、前置条件、步骤、预期结果、优先级、类别 | 测试场景、TC |
| 执行步骤 | `steps` | 浏览器能执行的动作序列 | 测试代码、脚本 |
| 接口 | `endpoint` | 后端的一个 HTTP 接口（方法 + 路径） | 接口清单条目 |
| 接口测试 | `apitest` | 第 3 步：扫描接口并发请求验证 | 旧式接口扫描执行流水线 |
| 评审 | `review` | 第 4 步：在真实浏览器里执行用例并录屏 | 综合评审、旧式自动结论 |
| 报告 | `report` | 第 5 步：汇总结果生成可下载的报告 | 评审报告（作为步骤名时） |
| 运行 | `run` | 一次接口测试或一次评审的执行记录 | 批次 |
| 结果 | `result` | 一条用例或一个接口在一次运行中的结论 | — |
| 证据 | `evidence` | 截图、录屏、日志、接口响应 | — |
| 门禁 | `gate` | 接口测试结果对评审的放行规则 | 熔断 |
| 后台任务 | `task` | 需要较长时间的操作（扫描、生成、执行） | activeRun |
| 状态目录 | `stateDir` | 插件所有数据的存放位置 | runtime |
| 宿主 | `host` | DeepSeek Harness | 界面文案里不用缩写 |
| 宿主模型 | `host model` | 宿主里配置的默认模型 | 主模型 |
| 自配模型 | `custom model` | 用户在本插件里填写 Base URL + Key 的模型 | 自定义模型账号 |
| 模型池 | `model pool` | 当前启用、可被调度的模型集合 | — |
| 用量 | `usage` | 本插件记录的 token 消耗 | Token 统计 |
| 余额 | `balance` | 服务商账户里剩余的金额 | 额度（指金额时） |
| 用量上限 | `limit` | 用户给某个模型设置的 token 使用上限 | 额度上限、quota |

## 2. 目录结构

```
dsh-plugin-dumate-test/
├── package.json              # scripts: build / test / check，版本 2.0.0
├── cordis.patch.yml          # 服务端装配
├── host.mjs                  # 入口 apply(ctx)，只做装配与路由挂载
├── dsh-resolve.mjs           # 宿主依赖解析
├── source.mjs                # 只读源码访问
├── readonly-tools.mjs        # 只读工具注册
├── server/
│   ├── router.mjs            # action → 处理函数路由表、参数校验、统一响应
│   ├── errors.mjs            # AppError 与错误码
│   ├── log.mjs               # 日志（写 stateDir/logs/，脱敏）
│   ├── paths.mjs             # 状态目录与项目目录解析
│   ├── confirm.mjs           # 确认令牌
│   ├── sanitize.mjs          # 敏感字段脱敏
│   ├── gate.mjs              # 门禁判定
│   ├── process.mjs           # 唯一的子进程封装
│   ├── store/                # json-file / projects / stages / settings / secrets / upload
│   ├── tasks/queue.mjs       # 后台任务：排队、进度、取消、持久化、重启恢复
│   ├── python/runtime.mjs    # 解释器选择、一键安装、自检
│   ├── models/               # custom / call / pool / usage / balance / host-session
│   ├── login/                # 登录探测与登录接口识别
│   ├── design/               # 页面扫描 / 用例生成 / 用例增删改 / 模板 / 导出
│   ├── apitest/              # 扫描 / 用例 / 安全规则 / 执行 / 诊断
│   ├── review/               # 执行步骤生成 / 评审执行 / 判定
│   ├── report/               # 数据汇总 / HTML / 媒体与下载
│   └── integrations/         # 代码平台、缺陷推送、导出到源码目录
├── python/                   # recorder.py / dom_probe.py / case_template.py 等
├── client/
│   ├── manifest.json         # 前端源文件拼接顺序
│   └── src/                  # 前端源文件，每个不超过 500 行
├── client.js                 # 由 scripts/build-client.mjs 生成
├── scripts/                  # build-client.mjs / check.mjs / run-tests.mjs
├── test/                     # node:test 测试，不依赖宿主
├── locale/                   # zh.json / en.json
├── docs/DETAIL.zh.md
├── README.md
└── CHANGELOG.md
```

## 3. 后端分层

```
router.mjs ──调用──▶ 业务模块（design / apitest / review / report / models / integrations）
                       │
                       ├──▶ store/*      读写磁盘的唯一入口
                       ├──▶ tasks/queue  长任务
                       ├──▶ process.mjs  子进程
                       └──▶ models/call  调用模型
```

- `router.mjs` 不写业务逻辑：解析请求 → 参数校验 → 调业务函数 → 包装响应。错误统一转成 `{ code, message, hint }`，`message` 说清出了什么问题，`hint` 说下一步该做什么。
- 业务模块之间不直接读写对方的文件，只调用对方导出的函数；磁盘读写集中在 `store/`。
- 只有 `store/` 能直接用 `fs` 写文件；报告与证据文件通过 `paths.mjs` 拿到路径后由 `report/` 与 `review/` 写。
- Python 只通过 `process.mjs` 启动，参数固定带 `-I -X utf8`；解释器与脚本路径只从 `python/runtime.mjs` 的白名单取。

## 4. 数据模型

所有 JSON 文件顶层都带 `"schemaVersion": 2`，时间一律是 ISO 8601 字符串。ID 规则：项目 `p_` + 10 位小写字母数字；用例 `C-0001`（项目内递增，删除后不复用）；运行 `r_` + 时间戳 + 4 位随机；任务 `t_` + 同上；报告 `rp_` + 同上。

### 4.1 设置 `settings.json`

关键字段：

- `models.routing`：四个任务 `case_fast`、`case_deep`、`review_steps`、`diagnose`，每个有 `primary` 与 `fallback`；`"host"` 表示宿主模型，其他值是自配模型 ID。
- `models.hostLimit`：`{ tokens, reset }`，`reset` 为 `none` / `daily` / `monthly`。
- `models.hostBalanceConsent`：宿主密钥授权状态、授权时间与查询地址。
- `models.concurrency`：同时运行的模型请求数。
- `safety.allowWriteRequests`：`never` / `ask`（默认）/ `always`。
- `safety.blockedPathKeywords`、`safety.allowedHosts`：自定义拦截词与额外允许的主机。
- `gateDefault`：新建项目的默认门禁，`off` / `warn`（默认）/ `strict`。
- `review.concurrency`：评审同时执行的用例数，1～4，默认 2。
- `timezone`：用量按天/按月统计所用时区，空串表示跟随系统。

`settings.json` 不含任何密钥，密钥只在 `secrets.enc.json` 里。

### 4.2 项目 `project.json`

关键字段：`source`（`kind` 为 `dir` 或 `zip`，ZIP 项目解压到 `projects/<id>/source`）、`target`（前端地址、后端地址、登录方式与最近一次连接检查结果）、`policy`（门禁、用例生成模式、单条超时、重试次数、是否自动登录）、`stages`（五个阶段各自的状态与最近一次运行/报告 ID）。

登录字段只保存 `hasPassword: true` 与打码值，明文密码在 `secrets`。

### 4.3 页面 `design/pages.json`

`pages[]` 每项含 `id`、`name`、`route`、`routeSource`（`router` / `controller` / `guess` / `manual`）、`sourceFile`、`kind`、`controls`、`apis`、`selected`、`manual`。`routeSource` 为 `guess` 时界面必须显示"推测路由，请核对"。扫描不到页面时数组为空，不生成占位页面。

### 4.4 用例 `design/cases.json`

`cases[]` 每项含 `id`、`pageId`、`title`、`priority`、`category`、`precondition`、`steps`（字符串数组）、`expected`（字符串数组）、`negative`、`origin`（`model` / `rule` / `manual` / `import`）、`originDetail`、`edited`、`included`。

`version` 每次修改加 1；`confirmedVersion` 是最近一次定稿时的版本。`version > confirmedVersion` 时用例阶段为 `stale`，评审页提示"用例在定稿后有改动"。`included=false` 的用例不参与评审，结果记为 `skipped`。

### 4.5 执行步骤 `review/steps.json`

`items[caseId]` 含 `generatedAt`、`model`、`edited`、`validation`、`steps`。允许的 `op`：`goto`、`fill`、`click`、`press`、`select`、`wait_for`、`expect_visible`、`expect_hidden`、`expect_text`、`expect_url`、`expect_value`。

### 4.6 运行结果 `review/runs/<runId>/run.json`

含运行时间、`status`、目标地址与可达性、用例版本、`summary`、`results[caseId]`。每条结果含 `status`、`durationMs`、`steps[]`（`index`、`op`、`label`、`status`、`ms`、`screenshot`、`error`、`relax`）、`error`、`video`、`log`、`manualVerdict`。

步骤 `status` 只有 `ok` / `relaxed` / `failed` / `not_run`；`screenshot` 为空串表示该步没有截图，界面显示"无截图"；`manualVerdict` 保留原结论，界面同时显示两者。

### 4.7 任务 `tasks/<taskId>.json`

含 `id`、`projectId`、`kind`、`label`、`status`、`progress`（`done` / `total` / `current`）、时间字段、`resultRef`、`error`、`logTail`（最多 50 行）。`kind` 取值为 `design.scan`、`design.generate`、`apitest.scan`、`apitest.run`、`apitest.diagnose`、`review.steps`、`review.run`、`report.generate`、`runtime.install`。

### 4.8 报告 `reports/<reportId>/report.json`

含 `id`、`basedOnRunId`、`generatedAt`、项目信息快照（名称、源码类型、前端地址）、评审运行信息（时间、用例版本、目标地址）、`summary`（六种状态数量与通过率，另附含人工改判的 `adjusted`）、按页面统计、失败用例列表（原因、证据路径）、有条件通过列表（放宽规则与原因）、未执行列表（原因）、接口测试摘要与门禁结论、规则结论、可选的模型分析（带"以下内容由模型生成"标记），以及 `schemaVersion`。同目录的 `report.html` 是自包含的单文件报告，证据包 ZIP 由报告与证据文件打包生成。

## 5. 状态枚举与通过率

用例与接口的结果状态（`ResultStatus`）：

| 值 | 显示 | 含义 | 计入已执行 | 计入通过 |
|---|---|---|---|---|
| `not_run` | 未执行 | 没执行，或执行器没有交回结果 | 否 | 否 |
| `running` | 执行中 | 正在执行 | 否 | 否 |
| `passed` | 通过 | 所有步骤成功，所有断言严格通过 | 是 | 是 |
| `conditional` | 有条件通过 | 步骤都成功，但至少一个断言按放宽规则通过 | 是 | 否（单独统计） |
| `failed` | 失败 | 任一步骤报错、任一断言不通过，或正向用例出现真实错误 | 是 | 否 |
| `skipped` | 跳过 | 用户排除，或被安全规则拦截 | 否 | 否 |
| `blocked` | 阻塞 | 前置条件不满足，没有开始执行 | 否 | 否 |

通过率全插件只有一处实现（`server/review/verdict.mjs` 的 `passRate()`）：

```
已执行数 = passed + conditional + failed
通过率   = passed / 已执行数          （已执行数为 0 时返回 null，界面显示"—"）
```

报告与界面必须同时给出通过数、有条件通过数、失败数、未执行数、跳过数、阻塞数，不只给一个百分比。

后台任务状态（`TaskStatus`）：`queued` 排队中 / `running` 运行中 / `succeeded` 已完成 / `partial` 部分完成 / `failed` 失败 / `cancelled` 已取消 / `interrupted` 已中断（服务重启导致）。

项目阶段状态（`StageStatus`，每个阶段一个）：`locked` 未解锁 / `todo` 待开始 / `in_progress` 进行中 / `done` 已完成 / `stale` 需更新。

## 6. 后台任务与并发规则

- 任何超过 2 秒的操作都提交成任务，接口立即返回 `taskId`，进度与日志通过 `task.get` 轮询。
- 同一个项目同一时间只允许 1 个运行中的任务；新任务提交时若已有运行中任务，返回 `TASK_BUSY`。`runtime.install` 是全局任务，与项目无关，不占项目并发额度。
- 任务状态变化时写 `tasks/<id>.json`，进度写盘最多每秒一次；`logTail` 只保留最近 50 行。
- 取消任务通过 `AbortController` 通知业务代码，并由 `process.mjs` 结束整棵子进程树；已完成的部分保留，未开始的标"未执行"。
- 插件启动时把遗留的 `queued` / `running` 任务改为 `interrupted`，对应运行记录里未完成的用例标 `not_run`。
- 评审的用例级并发由 `review.concurrency` 控制（1～4，默认 2），每条用例一个 Chromium 进程，过大会拖慢被测系统与本机。

## 7. 确认令牌机制

需要确认的操作分两步：先调 `xxx.preview` 拿到预览与 `confirmToken`，用户点确认后再调执行操作并带上令牌。

- 令牌是 32 字节随机十六进制，保存在内存 `Map` 里，有效期 5 分钟，且只能使用一次。
- `payloadHash` 是执行请求里除 `confirmToken` 外其余参数（键排序后）的 SHA-256；预览与执行的参数不一致即视为无效。
- 校验失败统一返回 `CONFIRM_REQUIRED`，提示"请重新打开确认框"。
- 适用操作：`project.delete`、`apitest.run`（含写请求时）、`defect.push`、`gitExport.run`、`models.hostBalanceConsent`（授权时）、`settings.update`（把写请求策略改为"总是允许"时）。
- 后端校验与前端确认框是两道独立关卡：即使绕过界面直接调接口，没有有效令牌也执行不了。

## 8. 模型池调度与用量上限

模型池把候选按"首选 → 备选 → 其他已启用模型"去重排队，逐个尝试：

1. 取下一个候选；若该模型的用量已达上限，记"已达上限"并跳过；
2. 调用（宿主模型走宿主的模型接口，自配模型走用户填写的服务地址）；
3. 成功则返回回复与模型名，并按实际 token 记账；失败也记账（有 usage 时）；
4. 401、403、404、402 或余额不足：直接换下一个候选；429、超时或网络错误：同一模型等待 2 秒重试 1 次，仍失败再换；
5. 用户取消时立即停止，不再切换。

所有可用模型都因上限被跳过时返回 `LIMIT_REACHED`；有其他失败原因时返回 `MODEL_UNAVAILABLE`，并附每个模型的失败原因。用量按设置里的时区记账，`daily` 保留最近 62 天，`monthly` 保留最近 24 个月；`prompt`、`completion`、`requests` 分开记。

余额查询是独立动作：打开模型页只读缓存，不发网络请求；用户点"刷新"才查。服务商按域名识别（DeepSeek、Moonshot、SiliconFlow、OpenRouter 等），结果缓存 10 分钟；识别不到的服务商走通用探测；失败不缓存，下次重新查，界面显示失败原因而不是编一个数字。

宿主密钥只在"设置 → 模型"里明确授权后，才用于查询宿主模型的余额；授权与取消都记入设置，取消立即生效。

## 9. 接口测试安全规则

接口按方法与路径分三类：

- `DELETE` 一律 `blocked`，不会发出请求，也不能放开；
- 命中用户自定义拦截关键词（任何方法）→ `blocked`；
- `GET`、`HEAD`、`OPTIONS` → 只读；其余方法 → 写请求，其中路径命中 `cancel|disable|destroy|remove|delete|drop|truncate|purge|reset|clear|revoke|ban|freeze` 的再标 `dangerous`，在确认框里单独列出且默认不勾选。

执行时：

- `safety.allowWriteRequests = never` 时写请求一律 `skipped`；`ask` 时需要用户在确认框里勾选并带确认令牌；
- 每个请求发出前再检查一次主机：必须是项目填写的前端/后端地址主机，或设置里额外允许的主机；不在白名单的请求被拦截；
- 请求并发 4，单请求超时 10 秒，响应体最多保存 4 KB 并脱敏；登录只做一次并复用会话；
- 判定：网络错误或超时、5xx、登录后仍 401/403 → `failed`；404 且路径含路径参数 → `skipped`（提示填写真实参数）；写请求返回 400/422 视为接口正确拒绝空请求体 → `passed`；其余 2xx/3xx/4xx → `passed`。

门禁在后端强制：评审开始前必须通过 `gate.evaluate()`，严格模式下有失败接口且没有放行理由时返回 `GATE_BLOCKED`，不放行。已执行数为 0 不能判为通过；放行理由在新的接口测试运行后自动失效。

## 10. 评审执行流水线

1. **前置检查**（固定顺序，任一不满足直接报错，不创建任务）：用例已定稿 → 门禁允许 → 运行环境可用 → 前端地址可达 → 目标用例都有校验通过的执行步骤。
2. **生成执行步骤**：先用 `python/dom_probe.py` 抓取目标页面的真实元素清单，把清单作为选择器白名单交给模型；模型返回的步骤要过校验（`op` 合法、选择器来自白名单、同源 `goto`、必须含断言），不通过时带着问题清单重试 1 次；模型失败不造步骤。
3. **逐条执行**：每条用例启动一个 `python/recorder.py` 进程，走单条用例协议——stdin 传一个用例（含证据目录、目标地址、登录信息、超时、是否录制），stdout 返回一条结果，stderr 写进度。
4. **录制器行为**：某一步 `failed` 后，后续步骤一律 `not_run` 且不再执行；截图、录屏、日志都落在 `evidence/<caseId>/` 下；步骤里的 `{{password}}` 由录制器替换，日志与文件名里不出现密码；录制器只交回步骤结果与 `positiveFailure`，**不输出用例结论**。
5. **判定**：Node 侧 `verdict.judge()` 按规则给结论。录制器没有交回结果 → `not_run`；任一步骤 `failed` → `failed`；正向用例（`negative=false`）命中服务器错误提示文本、同源接口 5xx、被重定向到登录页 → `failed`；全部 `ok` → `passed`；全部 `ok` 或 `relaxed` 且至少一个 `relaxed` → `conditional`。
6. **回填与留证**：结果写 `run.json`，更新项目阶段；超时或崩溃的记录明确写原因，不补截图、不复制其他步骤的证据。

允许的放宽规则只有三条，其余一律不放宽：

| 规则 | 适用断言 | 条件 | 记录 |
|---|---|---|---|
| `empty_state_visible` | `expect_visible` 的列表类元素 | 目标元素不存在，且页面可见文本包含"暂无""无数据""没有记录""No data"之一 | 匹配到的空状态文本 |
| `error_feedback_visible` | 负向用例的 `expect_text` | 期望文案找不到，但 URL 没变，且出现可见的错误反馈元素并有文本 | 错误反馈文本 |
| `disabled_control` | 负向用例的 `click` | 目标按钮处于 disabled 状态 | 按钮的可访问名称 |

## 11. 报告结论规则

报告固定包含：项目信息、评审运行信息、六种状态的数量与通过率、按页面的统计、失败用例（含原因与截图）、有条件通过用例（含放宽原因）、未执行用例（含原因）、接口测试摘要（如有）、可选的模型分析（标明"以下内容由模型生成"）。

- 有未执行用例时，结论段第一句写"本次有 N 条用例未执行，结论仅基于已执行的 M 条"；
- 有失败时不得出现"可发布"字样；
- 模型给出的评分与风险等级必须与统计一致（失败数大于 0 时风险不能是"低"），不一致时丢弃模型评分，用规则结果；
- 人工改判不覆盖原结论，报告同时给出原始统计与含改判的统计，并注明差别。

报告是单个自包含 HTML，所有插值都做转义；证据包 ZIP 打包报告与本次运行的证据文件，媒体文件用 STORED 存储，先写临时文件再改名。

## 12. 状态目录、数据与隐私

状态目录解析顺序：

1. `DUMATE_STATE_DIR`（显式指定，最高优先）；
2. 设置了 `DSH_HOME` 时：`<DSH_HOME>/plugins/zhice`；
3. 按操作系统：Windows 用 `%LOCALAPPDATA%\zhice`（缺失时用 `%USERPROFILE%\AppData\Local\zhice`）；macOS 用 `~/Library/Application Support/zhice`；Linux 用 `$XDG_DATA_HOME/zhice`，未设置时用 `~/.local/share/zhice`。

目录布局：`settings.json`、`models.json`、`usage.json`、`secrets.enc.json`、`secret.key`、`logs/`、`python/`（托管虚拟环境与浏览器）、`tasks/`、`tmp/`（启动时清理 24 小时前的内容）、`projects/<projectId>/`。一个项目的全部数据都在自己的项目目录下，删除项目就是删这一个目录。

凭据用 AES-256-GCM 加密保存在 `secrets.enc.json`，主密钥是本机的 `secret.key`；界面与接口只返回打码值；日志、报告、任务记录里的敏感字段统一脱敏。本机加密防止明文泄露，但不能防止本机其他程序读取主密钥，这一点在设置页明确提示。

旧数据迁移只做一次性导入：检测旧目录下的旧数据文件，复制项目配置、用例与接口目录，旧文件不删除也不覆盖新数据；旧评审记录的结构与新版本不同，不导入。迁移结果写操作历史，失败时保留原文件并提示原因。

## 13. 开发与测试

只需要 Node.js 20 及以上，不安装任何 npm 依赖：

- `npm run build`：按 `client/manifest.json` 的顺序拼接 `client/src` 生成 `client.js`，`--check` 只比较不写盘；
- `npm run check`：文件行数上限、字面颜色、空 catch、禁用词、`client.js` 与源文件一致性；
- `npm test`：用 Node 内置的 `node:test` 运行 `test/**/*.test.mjs`，不依赖宿主；需要真实 Chromium 的用例在没有运行环境时自动跳过。

新增测试放在 `test/` 下，命名为 `*.test.mjs`，只用 Node 内置模块；测试里的临时状态目录放在系统临时目录，结束后删除。

## 14. 已知限制

- 页面选择器来自真实页面抓取，但模型仍可能生成不合适的执行步骤，正式使用前需要人工检查步骤表。
- 页面扫描是启发式的：识别 Vue、React、Angular 路由与常见后端控制器写法，非常规写法或动态生成的路由可能漏识别；推测出来的路由会在界面标注"推测路由，请核对"。
- 接口扫描基于正则，目前覆盖 Spring、Express/Koa、Flask/FastAPI、Django、Gin 的常见写法，其他框架或跨文件拼装的前缀可能识别不到。
- 放宽规则只有三条，宁可判失败也不放宽；因此部分"页面显示空状态"的场景仍需人工确认。
- 报告里的截图与录屏大小取决于用例数量与录制时长，证据包可能很大；下载前请留意磁盘空间。
- 安装运行环境需要访问 pip 与 Chromium 下载源，网络受限时可能失败，失败原因会显示在设置页，可重试。
- 前端只做构建与静态契约测试，焦点顺序、明暗主题对比度、窄屏布局等需要人工走查。
