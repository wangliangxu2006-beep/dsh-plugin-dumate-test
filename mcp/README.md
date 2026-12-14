# 智测工坊 MCP Server（纯本地 / stdio）

把智测工坊已有的页面扫描、用例查询、浏览器评审、接口探活、报告构建与研发平台推送能力，包装成 9 个标准 MCP Tool。
Cursor、Claude Desktop、Antigravity、DeepSeek Harness 等任意支持 MCP 的客户端都能直接调用；运行期完全本地，不依赖公网服务。

## 一、目录与分层

| 文件 | 职责 |
| --- | --- |
| mcp/server.mjs | 入口：stdio 传输、tools/list 与 tools/call 注册、进程级异常兜底 |
| mcp/tools.mjs | 工具注册表、inputSchema 参数校验、异常翻译成 isError 结果 |
| mcp/definitions.mjs | 9 个 Tool 的名称、中文描述与严格 JSON Schema |
| mcp/handlers.mjs | 7 个只读/执行类 Tool 的实现：只做参数整理与结果摘要 |
| mcp/push.mjs | zhice_push_gitee 的实现：confirm 闸门、用例推送、缺陷 Issue |
| mcp/support.mjs | 共用支撑：stdout 守卫、就地队列、确认令牌、脱敏输出 |

设计原则：业务逻辑一律从 ../server 直接 import，mcp 目录里没有第二份扫描、评审或报告实现。

## 二、环境要求

1. Node.js 20 及以上（与 package.json 的 engines 一致）。
2. 状态目录统一由环境变量 DUMATE_STATE_DIR 决定，建议固定为 E:\zhice-data；未设置时才按系统默认目录回落。
   所有项目数据、报告、日志都写在状态目录下，不会写到 C 盘。
3. 只有 zhice_probe_dom 与 zhice_run_review 需要本机运行环境（Python + Chromium/Playwright）。
   缺环境时这两个工具返回中文错误（例如 RUNTIME_MISSING），其他工具不受影响。
4. 只有 zhice_build_report 的 withAi=true 需要本地已配置模型；没有模型时自动跳过模型分析并在 aiSkipped 里说明原因，报告照常生成。

## 三、启动

```powershell
cd E:\文件\code\dsh-plugin-dumate-test
$env:DUMATE_STATE_DIR = "E:\zhice-data"
npm run mcp
```

等价的直接命令：node mcp/server.mjs

运行期约定：
- stdout 只输出合法 MCP JSON-RPC 消息；
- 所有诊断信息写到 stderr（前缀 [zhice-mcp]）；
- 业务日志继续写 E:\zhice-data\logs\zhice-YYYY-MM-DD.log。

## 四、客户端配置

三个客户端都使用 mcpServers 结构，命令路径请按本机实际位置调整，反斜杠在 JSON 里要写成两个。

### 1. Cursor

配置文件：Windows 用户级 ~/.cursor/mcp.json，或项目内 .cursor/mcp.json。

```json
{
  "mcpServers": {
    "zhice": {
      "command": "node",
      "args": ["E:\\文件\\code\\dsh-plugin-dumate-test\\mcp\\server.mjs"],
      "env": { "DUMATE_STATE_DIR": "E:\\zhice-data" }
    }
  }
}
```

### 2. Claude Desktop

配置文件：Windows 下 %APPDATA%\Claude\claude_desktop_config.json（改动后需要重启 Claude Desktop）。

```json
{
  "mcpServers": {
    "zhice": {
      "command": "node",
      "args": ["E:\\文件\\code\\dsh-plugin-dumate-test\\mcp\\server.mjs"],
      "env": { "DUMATE_STATE_DIR": "E:\\zhice-data" }
    }
  }
}
```

### 3. Antigravity

在 IDE 设置里打开 MCP 配置（mcp_config.json），写入同样的结构；具体文件位置以 IDE 设置页显示的路径为准。

```json
{
  "mcpServers": {
    "zhice": {
      "command": "node",
      "args": ["E:\\文件\\code\\dsh-plugin-dumate-test\\mcp\\server.mjs"],
      "env": { "DUMATE_STATE_DIR": "E:\\zhice-data" }
    }
  }
}
```

提示：如果客户端的工作目录不确定，args 里请用绝对路径，不要用相对路径。

## 五、工具清单

| 工具 | 读写 | 作用 | 主要参数 |
| --- | --- | --- | --- |
| zhice_list_projects | 只读 | 列出项目、ID、名称、当前模式（code/prd）、各阶段状态与数据量 | 无 |
| zhice_get_project_summary | 只读 | 页面数、用例数、定稿版本、最近评审通过率、最近接口测试、报告路径 | projectId |
| zhice_scan_pages | 写入项目 | code 模式扫源码路由，prd 模式走查线上页面，返回页面清单 | projectId, mode? |
| zhice_probe_dom | 只读（抓取） | 真实浏览器探测路由的 DOM 白名单、子路由与禁用选择器 | projectId, routes |
| zhice_list_cases | 只读 | 按 pageId / priority / onlyIncluded 过滤用例 | projectId, pageId?, priority?, onlyIncluded? |
| zhice_run_review | 写入运行记录 | 真实 Chromium 执行与录屏，返回 runId、汇总、失败步骤与证据目录 | projectId, caseIds? |
| zhice_scan_and_run_apis | 写入项目（只读请求） | 扫描后端接口并只对安全方法探活 | projectId, runReadonly? |
| zhice_build_report | 写入报告 | 生成单文件离线 HTML 报告，返回绝对路径与摘要 | projectId, withAi? |
| zhice_push_gitee | 外部写入 | 推送测试用例到 Gitee 企业版，或创建缺陷 Issue | projectId, kind, caseIds?, runId?, caseId?, targetUrl?, confirm |

所有成功结果都是 JSON 文本，形如 { ok: true, ... }；失败结果带 isError: true，正文是
{ ok: false, error: { code, message, hint } }，message 与 hint 均为中文可读文案。

## 六、安全设计

1. 绝对脱敏：每个工具的返回值都先过 server/sanitize.mjs 的 sanitizePayload，敏感键名（password / token / secret / credential 等）整值替换，字符串里的 Bearer、sk-、password= 片段也会被替换。日志同样走脱敏。
2. 协议纯净：启动时把 console.log / info / debug / trace 全部改道 stderr，配合子进程测试逐行校验 stdout 只含 JSON-RPC。
3. 错误不致命：工具内所有异常都转成 isError 结果；进程级 uncaughtException / unhandledRejection 只记录日志，不退出。
4. 外部写入闸门：zhice_push_gitee 只有在 confirm === true 时才调用外部接口；confirm 不是 true（含省略）只返回待推送预览清单。
5. 接口安全：zhice_scan_and_run_apis 调用 runApitest 时 includeWrite 恒为 false，DELETE 与写请求只统计不发送；runReadonly=false 时连只读请求也不发。
6. 数据落点：全部路径来自 server/paths.mjs 的 resolveStateDir()，默认跟随 DUMATE_STATE_DIR。

## 七、本地验收

```powershell
cd E:\文件\code\dsh-plugin-dumate-test

# 1) MCP 专项验收（含子进程 stdio 协议校验）
$env:DUMATE_STATE_DIR = $null
node --test test/mcp-server.test.mjs

# 2) 仓库既有规则检查与全量测试
npm run check
npm test
```

说明：当前仓库存在 5 项与本改动无关的历史失败（client 文案快照 3 项、Gitee 仓库地址解析 2 项），
MCP 改动不新增失败；详见交付说明。

手动联调建议：

```powershell
$env:DUMATE_STATE_DIR = "E:\zhice-data"
node mcp/server.mjs
```

然后在客户端里先调 zhice_list_projects，再用返回的 projectId 调其他工具。

## 八、已知边界

- zhice_run_review 依赖用例定稿、执行步骤已生成、运行环境就绪、前端可达；任一不满足都会返回对应中文错误码，不会创建半成品运行记录。
- zhice_probe_dom 一次最多探测 20 个路由；返回的 whitelist 最多保留 120 条选择器。
- MCP 采用就地执行（inlineQueue），不写桌面端的任务快照文件，避免与桌面端任务栏争抢同一项目的任务锁；因此 MCP 里发起的执行在桌面端任务栏不可见，进度请在客户端终端或 stderr 查看。
- 明细列表统一最多返回 50 条，超出时 limited=true，可按条件再查。
