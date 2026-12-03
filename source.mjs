import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'

const sourceTypes = new Set(['.vue', '.js', '.jsx', '.ts', '.tsx', '.java', '.kt', '.py',
  '.go', '.rs', '.cs', '.html', '.css', '.sql', '.md', '.txt', '.json', '.xml'])
const excluded = new Set(['node_modules', 'dist', 'build', 'target', 'vendor', 'coverage',
  'test-results', 'runs', 'logs', 'session', 'secrets', 'backups'])
const visible = (name) => !name.startsWith('.') && !excluded.has(name.toLowerCase())
  && !/(secret|password|credential|(^|[-_.])token([-_.]|$)|private[-_]?key)/i.test(name)
const pathParts = (path) => path.split(/[\\/]/)
const inside = (root, target) => {
  const part = relative(root, target)
  return part !== '' && !isAbsolute(part) && !pathParts(part).includes('..')
}
const isSource = name => sourceTypes.has(extname(name).toLowerCase())

async function sourceRoot(source) {
  const canonical = await realpath(source)
  if (relative(source, canonical) !== '') throw new Error('项目位置已变化，请重新从工作台选择。')
  return canonical
}

export async function listSource(source, contains = '') {
  const root = await sourceRoot(source)
  const query = contains.toLowerCase().replaceAll('\\', '/')
  const results = []
  const pending = [root]
  let scanned = 0
  while (pending.length && results.length < 180 && scanned < 12_000) {
    const folder = pending.pop()
    const entries = await readdir(folder, { withFileTypes: true })
    for (const entry of entries) {
      if (++scanned > 12_000 || results.length >= 180) break
      if (!visible(entry.name)) continue
      const path = join(folder, entry.name)
      if (entry.isDirectory()) {
        if (inside(root, await realpath(path))) pending.push(path)
      } else if (entry.isFile() && isSource(entry.name)) {
        const name = relative(root, path).split(sep).join('/')
        if (name.toLowerCase().includes(query)) results.push(name)
      }
    }
  }
  return results.sort((a, b) => a.localeCompare(b))
}

export async function readSource(source, file, start = 1, count = 120) {
  if (typeof file !== 'string' || isAbsolute(file) || file.includes(':')
      || !pathParts(file).every(part => part.length > 0 && visible(part))
      || !isSource(file)) {
    throw new Error('请从项目文件列表选择一个相对源码路径。')
  }
  if (!Number.isSafeInteger(start) || start < 1 || !Number.isSafeInteger(count) || count < 1 || count > 200) {
    throw new Error('起始行必须为正整数，每次可读 1 至 200 行。')
  }
  const root = await sourceRoot(source)
  const path = await realpath(resolve(root, file))
  if (!inside(root, path) || !pathParts(relative(root, path)).every(visible)
      || !isSource(path) || !(await lstat(path)).isFile()) {
    throw new Error('文件超出只读项目范围，或属于已排除的文件。')
  }
  const handle = await open(path, 'r')
  try {
    const limit = 192 * 1024
    const buffer = Buffer.alloc(limit + 1)
    let used = 0
    while (used < buffer.length) {
      const { bytesRead } = await handle.read(buffer, used, buffer.length - used, null)
      if (!bytesRead) break
      used += bytesRead
    }
    const lines = buffer.subarray(0, Math.min(used, limit)).toString('utf8').split(/\r?\n/)
    if (used > limit) lines.pop()
    if (start > lines.length) throw new Error('起始行超出可读范围。')
    const excerpt = lines.slice(start - 1, start + count - 1)
      .map((line, index) => (start + index) + ': ' + line).join('\n')
    return file + '\n' + excerpt.slice(0, 24_000) + (used > limit ? '\n（仅索引文件开头）' : '')
  } finally {
    await handle.close()
  }
}
