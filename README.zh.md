# 统一测试中心（DeepSeek Harness 插件）

在 DeepSeek Harness 中提供一整套可用的测试工作台：**页面扫描 → 用例设计 → 白盒接口测试 → 真实浏览器评审录屏**。

## 安装

`dsh plugin` 是「把参数转发给 profile 目录里的 pnpm」，因此安装前需要本机有 pnpm
（`dsh` 找不到会提示 `pnpm was not found; install pnpm and make it available on PATH.`）。

```bash
# 1) 打包（本目录内执行，产物在 E:/文件/code/_dist/）
npm pack . --pack-destination ../_dist

# 2) 装进默认的 web profile（会自动登记 dsh.profile.bundles）
dsh plugin --profile web add ./_dist/dumate-harness-test-workbench-1.0.0.tgz

# 3) 正常启动即可，不再需要 --patch
dsh web
```

卸载：

```bash
dsh plugin --profile web remove @dumate/harness-test-workbench
```

安装和卸载都是**原子对账**：`dsh` 会在 pnpm 前后各读一次 profile 清单，凡声明了
`dsh.bundle.patch` 的依赖会自动加入/移出 `package.json` 的 `dsh.profile.bundles`，
不需要手工编辑。

也可以不安装、直接以 patch 方式临时挂载（调试用）：

```bash
dsh web --patch /path/to/dsh-plugin-dumate-test/cordis.patch.yml
```

插件清单在 `package.json`：

- `dsh.bundle.patch` —— 服务端装配（把工作台挂进宿主）
- `dsh.client.inject` —— 浏览器端依赖声明（宿主据此注入 `client.js`）
- `engines.dsh` —— 要求的最低宿主版本（不满足时需 `dsh plugin allow-version` 显式放行）

## 目录结构

```
dsh-plugin-dumate-test/
├── package.json          # 插件清单（包名 / exports / dsh.bundle / dsh.client）
├── cordis.patch.yml      # 服务端装配文件
├── host.mjs              # 插件入口：export async function apply(ctx)
├── client.js             # 浏览器端工作台（由宿主按包名注入）
├── test-center.mjs       # 测试中心核心（配置 / 设计 / 白盒 / 评审）
├── model-store.mjs       # 模型账号与用量
├── case-model.mjs        # 用例级模型调用（走宿主 ctx.llm）
├── dsh-resolve.mjs       # 宿主依赖解析（从 dsh 运行时取 dsh-tools / dsh-llm）
├── workflow.mjs ...      # 其余工作台模块
├── tc_review_recorder.py # Playwright 真实执行与录制
├── tc_dom_probe.py       # 真实 DOM 元素清单抓取（选择器白名单来源）
├── locale/               # zh.json / en.json：标题与描述
└── docs/DETAIL.zh.md     # 详细介绍
```

## 数据在哪里

插件**不含任何数据**。所有内容都落在本机：

| 内容 | 位置 |
|---|---|
| 项目配置、凭据、模型账号与用量 | `DSH_HOME`（默认 `<dsh根>/runtime/harness-home`） |
| 评审产物（截图 / 视频 / 报告 / 证据包） | 工作区 `runs/auto-review-runs/` |

环境变量：

- `DSH_HOME` —— 状态目录；未设置时回退到 `<工作区>/runtime/harness-home`
- `DUMATE_WORKSPACE` —— 工作区根；未设置时取进程当前目录

## 模型配置（双轨，二选一或并存）

插件本身不要求你填任何 API Key。模型池里同时支持两类来源，各自独立启用：

| 来源 | 怎么来 | 调用方式 |
|---|---|---|
| **Harness 模型** | 你在 DeepSeek Harness 里配的模型（默认主模型自动出现在池里） | 走宿主的 `ctx.llm`，鉴权/配额/重试都由 Harness 负责 |
| **自配模型** | 你在「模型与设置」里自己填的 Base URL + API Key | 直连 OpenAI 兼容接口，用你自己的 Key |

两者都启用时，按「阶段路由 → 其余条目」的顺序依次尝试，一个失败自动换下一个；
只配一个模型时，轮转自然退化为单模型，多智能体流程（生成 / 质检分角色）仍可用不同的模型。

## 开发与测试注意

- 运行单元测试**不要设置 `DSH_HOME`**：它会把测试夹具写进你的真实数据目录。
  需要用宿主依赖时，改设 `DSH_RESOLVE_ANCHOR` 指向宿主的 `runtime/package.json`：

  ```bash
  DSH_RESOLVE_ANCHOR="<dsh根>/runtime/package.json" node --test *.test.mjs
  ```

- 测试文件里的临时目录会优先用 `<仓库>/../runtime`，该目录不存在时自动回退到系统临时目录。

## 运行环境（Python + Playwright + Chromium）

真实浏览器评审需要 Python 3.9+、Playwright 和 Chromium。插件**不打包**这些，
但提供一键安装：打开 **测试设置 → 运行环境**，点「一键安装运行环境」，或直接调接口：

```json
POST {"action":"tcSetupRuntime"}     // 202，后台安装
POST {"action":"tcRuntimeStatus"}    // 查状态与实时日志
```

安装会做四件事：建虚拟环境 → `pip install playwright` → `playwright install chromium` → 真实启动一次 Chromium 自检。
产物都在状态目录，**不写进项目目录、不写系统盘**：

| 内容 | 位置 |
|---|---|
| 虚拟环境 | `<DSH_HOME>/python/.venv` |
| Chromium | `<DSH_HOME>/python/browsers`（通过 `PLAYWRIGHT_BROWSERS_PATH` 指定） |

解释器选择顺序：`DUMATE_PYTHON`（显式）> 托管运行时 > 工作区 `.venv` > PATH 上的 python。
解释器与浏览器目录**成套使用**——托管解释器配托管 Chromium，避免版本不匹配导致启动失败。

评审前会做一次运行时自检：找不到可用解释器时**直接报错并指出去点哪个按钮**，
而不是让录制器静默跳过（那样会留下不可信的"通过"状态）。

## 依赖

- **DeepSeek Harness**（提供宿主运行时与模型服务 `ctx.llm`）
- **Python 3.9+**（可用上面的一键安装；也可用 `DUMATE_PYTHON` 指定既有解释器）

## 与原项目的差异

本包由原「DUMate 测试智能体」抽出，做了四处适配：

1. 状态目录改为优先读 `DSH_HOME`（原先写死 `runtime/harness-home`）。
2. 宿主依赖（`dsh-tools` / `dsh-llm`）改由 `dsh-resolve.mjs` 从宿主解析，插件包不再依赖固定的 `runtime/` 相对路径。
3. Python 脚本路径改为相对插件自身目录。
4. 工作区根改为宿主工作目录（原为固定仓库根）。

其余逻辑与原项目保持一致。
