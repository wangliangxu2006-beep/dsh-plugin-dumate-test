// 运行环境 action（说明书 6.4 / T04 / T29）：runtime.status 与 runtime.install。
// Python / Playwright 的探测与安装细节在 runtime.mjs；这里只整理返回结构与后台任务。
import { AppError } from '../errors.mjs'

function emptyStatus() {
  return {
    ready: false,
    python: { path: '', version: '', source: '' },
    playwright: { version: '' },
    chromium: { installed: false },
    problems: [],
  }
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 运行环境 action。
 * deps: { queueOf?, queue?, runtimeOf?, runtime?, stateDir?, log? }
 * queue 用于提交全局任务；runtime 可以注入假的运行时实现（测试用）。
 */
export function runtimeHandlers(deps = {}) {
  const queueOf = typeof deps.queueOf === 'function' ? deps.queueOf : async () => deps.queue
  const runtimeOf = typeof deps.runtimeOf === 'function'
    ? deps.runtimeOf
    : async () => deps.runtime ?? await import('./runtime.mjs')

  return {
    'runtime.status': {
      kind: 'sync',
      params: { refresh: { type: 'bool', optional: true } },
      async handler({ refresh }) {
        try {
          const runtime = await runtimeOf()
          const status = await runtime.status({ refresh: refresh === true, stateDir: deps.stateDir })
          const python = status && status.python ? status.python : {}
          const playwright = status && status.playwright ? status.playwright : {}
          const chromium = status && status.chromium ? status.chromium : {}
          return {
            ready: status?.ready === true,
            python: {
              path: textOf(python.path),
              version: textOf(python.version),
              source: textOf(python.source),
            },
            playwright: { version: textOf(playwright.version) },
            chromium: { installed: chromium.installed === true },
            problems: Array.isArray(status?.problems)
              ? status.problems.map(item => String(item)).filter(Boolean)
              : [],
          }
        } catch (error) {
          // 探测失败不抛：返回不可用状态，把原因写进 problems（用户可见）。
          const status = emptyStatus()
          status.problems.push(
            `运行环境检查失败：${describeError(error)}。请重试；如果反复出现，请查看插件日志。`,
          )
          return status
        }
      },
    },
    'runtime.install': {
      kind: 'task',
      params: { force: { type: 'bool', optional: true } },
      async handler({ force }) {
        const runtime = await runtimeOf()
        const queue = await queueOf()
        if (!queue || typeof queue.submit !== 'function') {
          throw new AppError('INTERNAL', '后台任务队列不可用，无法安装运行环境。', '请重启插件后重试。')
        }
        const task = await queue.submit({
          projectId: '',
          kind: 'runtime.install',
          label: '安装运行环境',
          total: 4,
          run: async ctl => {
            const result = await runtime.install({
              force: force === true,
              stateDir: deps.stateDir,
              signal: ctl.signal,
              onLog: line => {
                ctl.log(line)
                const step = /^\[(\d)\/4\]/.exec(String(line).trim())
                if (step) ctl.progress(Number(step[1]), `第 ${step[1]} 步，共 4 步`)
              },
            })
            ctl.progress(4, '运行环境安装完成')
            return result
          },
        })
        return { taskId: task.id }
      },
    },
  }
}
