# 智测工坊

从源码扫描页面、生成测试用例，在真实浏览器里执行并录屏，输出带证据的测试报告。

智测工坊是 DeepSeek Harness 的插件。它只读被测系统的源码找出页面，按页面生成用例，再由真实的 Chromium 逐条执行用例、逐步截图并录像，最后汇总成一份可以下载、可以追溯的报告。所有项目数据保存在本机的状态目录里，插件不向远端仓库写入任何内容。

## 它能做什么

整个流程分五个步骤，左侧步骤导航会按顺序引导：

1. **配置**：填写被测系统的源码目录（或上传 ZIP）、前端地址，按需填写后端地址与测试账号；建议先点"测试连接"，确认地址和登录都能用。
2. **用例**：只读扫描源码得到页面清单，再按页面生成用例（快速、深度、规则模板三种方式），编辑并勾选，确认定稿。
3. **接口（可选）**：扫描后端接口、生成接口用例并发请求验证，结果作为评审的门禁参考。**接口测试是可选步骤，不填后端地址可以直接去评审。**
4. **评审**：为每条用例生成浏览器能执行的步骤，然后在真实 Chromium 里逐条执行，逐步截图、录制视频。
5. **报告**：汇总本次评审的结果，生成可下载的报告（HTML 与证据包 ZIP），也可以导出到源码目录。

**评审只在真实浏览器里执行，没有执行的结果显示"未执行"，不会当成通过。**

## 四种形态与分支说明

本仓库采用**一套核心测试引擎（`server/` + `python/`）、四种交付形态**的架构，按分支隔离，方便按需接入：

| 形态 | 分支 | 核心目录 / 入口 | 适用场景 |
|---|---|---|---|
| **1. DeepSeek Harness 插件** | `v2` / `master` | `host.mjs`、`client.js` | 在 DeepSeek Harness 内使用完整图形化工作台 |
| **2. 独立桌面端软件（EXE）** | `exe` | `electron/main.cjs` | 双击即用的 Windows 便携桌面端，无需宿主 |
| **3. 测试领域 Agent Skill** | `skill` | `skills/zhice-testing/SKILL.md` | 给 Antigravity / Claude Code / Cursor 注入测试 SOP 与红线 |
| **4. 本地 stdio MCP Server** | `mcp` | `mcp/server.mjs` | 零公网依赖，让任意支持 MCP 的 AI 工具调用 9 大测试工具 |

### 本地接入方式速查

#### 1) DeepSeek Harness 插件（`v2` / `master` 分支）
在 DeepSeek Harness 插件管理中直接添加本仓库地址，或按下方「安装」章节本地打包安装。

#### 2) 独立桌面软件（`exe` 分支）
```bash
git clone -b exe --depth 1 git@github.com:wangliangxu2006-beep/dsh-plugin-dumate-test.git
cd dsh-plugin-dumate-test
npm install
npm run build
npx electron-builder --win
```
打包产物位于 `./release/` 目录，双击便携版 `.exe` 即可运行。

#### 3) 测试领域 Skill（`skill` 分支）
```bash
git clone -b skill --depth 1 git@github.com:wangliangxu2006-beep/dsh-plugin-dumate-test.git
```
将 `./skills/zhice-testing/` 目录复制到对应 AI 客户端的 Skills 目录（如 `~/.agents/skills/zhice-testing/`）即可生效。

#### 4) 本地 stdio MCP Server（`mcp` 分支）
```bash
git clone -b mcp --depth 1 git@github.com:wangliangxu2006-beep/dsh-plugin-dumate-test.git
cd dsh-plugin-dumate-test
npm install
```
在 Cursor（`~/.cursor/mcp.json`）、Claude Desktop 或 Antigravity 的 MCP 配置中添加：
```json
{
  "mcpServers": {
    "zhice": {
      "command": "node",
      "args": ["<仓库本地路径>/mcp/server.mjs"],
      "env": {
        "DUMATE_STATE_DIR": "<自定义状态目录，可选>"
      }
    }
  }
}
```
详细工具列表与验收命令见 `mcp` 分支的 `mcp/README.md`。

## 安装

插件随 DeepSeek Harness 的 profile 安装。`dsh plugin` 会把参数转发给 profile 目录里的 pnpm，因此安装前需要本机有 pnpm（`dsh` 找不到时会提示 `pnpm was not found; install pnpm and make it available on PATH.`）。

在插件目录（本仓库根目录）里依次执行：

```bash
# 1) 打包到上一级目录的 _dist/
npm pack . --pack-destination ../_dist

# 2) 装进 web profile（会自动登记 dsh.profile.bundles）
dsh plugin --profile web add ./_dist/dumate-harness-test-workbench-2.0.0.tgz

# 3) 正常启动
dsh web
```

卸载：

```bash
dsh plugin --profile web remove @dumate/harness-test-workbench
```

调试时可以不安装，直接以 patch 方式临时挂载：

```bash
dsh web --patch ./cordis.patch.yml
```

说明：

- 打包产物在 `../_dist`，安装命令里的路径与打包命令一致，都是相对插件目录的路径，照抄即可。
- `dsh plugin add` 与 `remove` 是原子对账：声明了 `dsh.bundle.patch` 的依赖会自动加入/移出 profile `package.json` 的 `dsh.profile.bundles`，不需要手工编辑。
- 插件清单在 `package.json`：`dsh.bundle.patch` 是服务端装配文件，`dsh.client.inject` 声明浏览器端依赖，`engines.dsh` 是要求的最低宿主版本（不满足时需 `dsh plugin allow-version` 显式放行）。

## 第一次使用

1. **新建项目**：选择被测系统的源码目录（或上传 ZIP），填写前端地址；需要登录时填测试账号，需要测接口时再填后端地址。填完点"测试连接"，按提示处理不通的项。
2. **扫描页面**：在第 2 步点"扫描页面"，插件只读源码，列出识别到的页面与路由；按文件名推测出来的路由会标"推测路由，请核对"。
3. **生成用例**：勾选要覆盖的页面，选择快速生成、深度生成或规则模板；生成结果可以逐条编辑，也可以手动新增。
4. **定稿**：确认用例内容后点"确认定稿"。定稿后再改用例，评审阶段会提示"用例在定稿后有改动"。
5. **生成执行步骤**：为纳入评审的用例生成浏览器执行步骤，生成时先用真实浏览器抓取页面的元素清单，再让模型从清单里选选择器。
6. **开始评审**：点"开始评审"，可以看进度、随时停止；停止后已完成的结果保留，未开始的显示"未执行"。
7. **生成报告**：评审结束后生成报告，在页面里预览、下载 HTML 或证据包 ZIP；需要归档到项目里时再走"导出到源码目录"。

## 运行环境

评审要在真实浏览器里跑，因此需要 Python 3.9+、Playwright（版本由插件固定安装）和 Chromium。

- 打开 **设置 → 运行环境**，点"一键安装运行环境"。安装会建虚拟环境、装 Playwright 与 Chromium，并真实启动一次浏览器自检；按网络情况大约需要 3～10 分钟，过程有实时日志，可以取消。
- 解释器只按这个顺序选择：环境变量 `DUMATE_PYTHON` → 插件托管的虚拟环境 → PATH 上的 `python3`/`python`。
- 解释器与浏览器目录成套使用：托管解释器配托管 Chromium，避免版本不一致导致启动失败。
- Python 脚本只从插件自身的 `python/` 目录加载，不会去找被测项目目录或上级目录里的虚拟环境。
- 安装产物都在状态目录下：托管虚拟环境在 `python/.venv`，Chromium 在 `python/browsers`。
- 评审开始前会检查运行环境，缺失时直接提示去"设置 → 运行环境"安装，不会让录制器跳过。

## 数据与隐私

### 数据存放在哪里

状态目录按以下顺序解析，命中即止：

1. 环境变量 `DUMATE_STATE_DIR`（显式指定，优先级最高）；
2. 设置了 `DSH_HOME` 时：`<DSH_HOME>/plugins/zhice`；
3. 否则按操作系统：
   - Windows：`%LOCALAPPDATA%\zhice`（未设置该变量时用 `%USERPROFILE%\AppData\Local\zhice`）；
   - macOS：`~/Library/Application Support/zhice`；
   - Linux：`$XDG_DATA_HOME/zhice`，未设置时 `~/.local/share/zhice`。

一个项目的全部数据都在 `<状态目录>/projects/<项目 ID>/` 下：项目配置、页面清单、用例、执行步骤、评审运行记录、截图与录屏、报告。删除项目只删这一个目录，不碰源码目录。插件不在被测项目的工作目录里写文件，唯一例外是用户在确认框里同意后的"导出到源码目录"。

### 凭据

- 登录密码、自配模型的 API Key、代码平台访问令牌，都用 AES-256-GCM 加密后保存在状态目录的 `secrets.enc.json` 里；主密钥是本机的 `secret.key`，首次保存时生成，Unix 上权限为 0600。
- 界面与接口只返回打码值（前 4 后 4）和"是否已保存"，任何接口都不会把明文返回给前端。
- 本机加密能防止明文泄露，不能防止本机其他程序读取：能读到你用户目录的程序，也能读到 `secret.key`。请把状态目录放在只有你能访问的位置。

### 会把哪些内容发给模型

- 页面源码片段、页面元素清单与用例内容；
- 接口响应摘要（已脱敏，正文最多保留 4 KB）；
- 执行失败时的错误信息与相关源码片段。

密码、API Key、访问令牌不会发给模型。使用宿主模型时，调用由宿主负责；使用自配模型时，请求直接发到你自己填写的模型服务地址，由对应服务商处理。

### 插件会访问哪些网络地址

- 被测系统的前端与后端地址（例如 `127.0.0.1:5173`）：测试连接、登录探测、接口测试、评审执行；
- 用户配置的模型服务地址（自配模型），以及宿主模型对应的服务；
- 余额查询接口：DeepSeek、Moonshot、SiliconFlow、OpenRouter 等服务商的余额接口，只在用户点击查询时访问；
- 代码平台 API：GitHub、Gitee、GitLab，只在用户点"测试连接"或推送缺陷时访问；
- 安装运行环境时的下载源：pip（PyPI 官方源，失败时用清华镜像）与 Chromium（Playwright 官方源，失败时用 npmmirror）。

除此之外不会主动外发数据。

### 宿主密钥

只有在"设置 → 模型"里明确授权后，插件才会用宿主里配置的 API Key 去查余额，授权前会显示这条 Key 会发到哪个地址。授权可以随时取消，取消后立即生效。查询失败或服务商不支持余额接口时，界面显示原因，不会填一个数字。

### 需要确认的外部写入

推送缺陷到代码平台、Git 提交、导出到源码目录、发送写类接口请求，都会先弹确认框，用户点确认后才执行；后端同时校验确认令牌。插件不会推送到远端仓库。

## 安全规则与限制

- **删除请求永不执行**：接口扫描会把 `DELETE` 标为已拦截，这类接口不会被请求。
- **写请求默认逐次确认**：`POST`、`PUT`、`PATCH` 归为写请求，默认每次运行接口测试前都要确认；也可以在设置里改成"从不"或"总是允许"，后者需要二次确认。
- **统一的安全检查**：每个请求发出前都会再检查一次主机，只允许项目里填写的前端/后端地址主机，以及设置里额外允许的主机。
- **确认令牌**：写请求、推送缺陷、导出到源码目录、删除项目等操作都走"预览 → 确认 → 执行"两步，令牌 5 分钟有效且只能用一次，参数变了就要重新确认。
- **结果状态的含义**：未执行、跳过、阻塞都不计入通过率；只有真的执行完且断言通过才算通过。有条件通过单独统计，不算通过。
- **报告结论**：有未执行用例时，结论会注明"仅基于已执行的部分"；有失败时不写"可发布"。

如实说明：页面选择器来自真实页面抓取，但模型仍可能生成不合适的执行步骤，正式使用前请人工检查步骤表。

## 从 1.x 升级

- 版本统一为 2.0.0。状态目录改用本机应用数据目录（见"数据与隐私"），不再使用旧的宿主目录与启动目录下的旧数据文件。
- 旧数据不会自动删除。启动后按界面提示可以一次性导入；导入只复制项目配置、用例与接口目录，不导入旧的评审记录（旧记录的结构与新版本不同，导进来也无法对应）。
- 旧版本里的接口扫描执行流水线、一键跑完全部步骤、以及由模型直接给出评审结论的功能都已移除：新版本把接口测试、评审、报告拆成独立步骤，结论只由真实执行结果和规则计算。

## 开发

只需要 Node.js 20 及以上，**不安装任何 npm 依赖**：没有 `node_modules`，前端只用宿主注入的 React，后端只用 Node 内置模块与宿主提供的模块。

```bash
npm run build   # 按 client/manifest.json 的顺序拼接 client/src，生成 client.js
npm run check   # 规则检查：文件行数、字面颜色、空 catch、禁用词、client.js 与源文件一致
npm test        # Node 自带测试运行器，不依赖宿主
```

- `client.js` 是构建产物，随仓库提交；改了 `client/src` 下的文件后要重新 `npm run build`。
- 测试用 Node 内置的 `node:test`；需要真实 Chromium 的用例在没有运行环境时自动跳过。
- 详细设计与实现说明见 [docs/DETAIL.zh.md](docs/DETAIL.zh.md)。

## 更新日志

版本变更与每个任务的记录见 [CHANGELOG.md](CHANGELOG.md)。
