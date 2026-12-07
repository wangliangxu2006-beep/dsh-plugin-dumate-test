# 更新日志

本文件记录每次改版的变更。当前改版目标版本 **2.0.0**，基线提交 `53c8ed6`（版本 1.1.3）。

## [2.0.0] - 未发布

### 任务记录

- T01 测试与检查脚手架：新增 `scripts/check.mjs`（行数、字面颜色、空 catch、禁用词、client.js 构建一致性）与不依赖宿主的 `test/` 脚手架（`test/helpers/env.mjs`、`test/helpers/fake-ctx.mjs`、冒烟测试）；`package.json` 增加 `build/test/check` 脚本与 `engines.node >= 20`；新增 `.github/workflows/ci.yml`（ubuntu + windows × Node 20/22）；删除根目录 7 个旧 `*.test.mjs`。

### 移除

### 修复

### 待确认

- T01：`scripts/build-client.mjs` 在 T26 才创建，`check.mjs` 的"重新构建并比较 client.js"检查在 `client/manifest.json` 不存在时跳过；T26 创建后自动生效。
- T01：`check.mjs` 的遗留豁免列表在 T07 时清空大部分条目，但 `test-center.mjs` 需保留到 T25（T07 验收标准明确"test-center.mjs 仍在时，它的行数限制暂时豁免，到 T25 结束时删除该文件"），与 T07"清空豁免列表"的字面表述有冲突，按 R10 选择保守做法。

### 偏离说明

- T01：`test` 脚本在说明书里写作 `node --test test/`，但 Node 22/24 在 Windows 上不再接受目录参数（会尝试把 `test` 当模块加载并报 `MODULE_NOT_FOUND`）。改为 `node scripts/run-tests.mjs`：只用 Node 内置模块收集 `test/**/*.test.mjs` 后调用 `node --test`，Node 20/22/24 行为一致。
- T01：禁用词 `100%` 的豁免注释同时接受 `// check-ignore` 与 `/* check-ignore */`。CSS 样式写在模板字符串里无法插入 `//` 注释，严格按字面会导致无法实现的检查项。
