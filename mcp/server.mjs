#!/usr/bin/env node
// 智测工坊 MCP Server 入口：纯本地 stdio 传输，零公网依赖。
// 启动约定：stdout 只输出 MCP JSON-RPC 消息；所有诊断信息走 stderr，
// 业务日志继续写 DUMATE_STATE_DIR/logs。
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

import { log } from '../server/log.mjs'
import { resolveStateDir } from '../server/paths.mjs'
import { TOOLS, callTool } from './tools.mjs'
import { guardStdout, stderrLine } from './support.mjs'

export const SERVER_NAME = 'zhice-workbench'
export const SERVER_VERSION = '1.0.0'

/** 建好 Server 并注册 tools/list 与 tools/call。导出给单测做内存联调。 */
export function createServer(options = {}) {
  const server = new Server(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: {} } },
  )

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }))

  server.setRequestHandler(CallToolRequestSchema, async request => {
    const name = request?.params?.name
    const args = request?.params?.arguments
    const result = await callTool(name, args)
    if (options.onCall && typeof options.onCall === 'function') {
      options.onCall({ name, args, isError: result.isError === true })
    }
    return result
  })

  return server
}

/** 进程级兜底：异常只记录，不退出，避免客户端连接被无故断开。 */
function installCrashGuards() {
  process.on('uncaughtException', error => {
    stderrLine('crash', '未捕获异常：' + (error instanceof Error ? error.stack || error.message : String(error)))
    log.err('mcp', '未捕获异常', { error: error instanceof Error ? error.message : String(error) })
  })
  process.on('unhandledRejection', reason => {
    stderrLine('crash', '未处理的 Promise 拒绝：' + (reason instanceof Error ? reason.message : String(reason)))
    log.err('mcp', '未处理的 Promise 拒绝', { error: reason instanceof Error ? reason.message : String(reason) })
  })
}

/** 启动 stdio 服务（被直接执行时调用）。 */
export async function main() {
  guardStdout()
  installCrashGuards()
  const stateDir = resolveStateDir()
  stderrLine('boot', '智测工坊 MCP Server ' + SERVER_VERSION + ' 启动，状态目录：' + stateDir)
  await log.info('mcp', 'MCP Server 启动', { version: SERVER_VERSION, stateDir, tools: TOOLS.length })
  const server = createServer()
  const transport = new StdioServerTransport()
  await server.connect(transport)
  stderrLine('boot', '已连接 stdio，注册工具 ' + TOOLS.length + ' 个')
}

const invokedDirectly = process.argv[1] && /server\.mjs$/i.test(process.argv[1])
if (invokedDirectly) {
  main().catch(error => {
    stderrLine('boot', '启动失败：' + (error instanceof Error ? error.message : String(error)))
    process.exitCode = 1
  })
}
