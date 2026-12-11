// PRD 文档解析：把 md / txt / docx 读成纯文本，再抽成“验收标准草稿”。
// 为什么纯 Node：exe 场景不能要求用户装 python 包；docx 本质是 zip+xml，zlib 就够。
// pdf 暂不支持：需要额外依赖，宁可明确报错也不假装解析成功。
import { inflateRawSync } from 'node:zlib'

import { AppError } from '../errors.mjs'

export const DOC_TEXT_LIMIT = 20000
export const MAX_ACS = 200

const TEXT_EXTS = new Set(['.md', '.markdown', '.txt'])
const AC_HINT = /验收|验收标准|AC[-_\s]?\d+|Given|当.+时|应该|必须|不得|期望|允许|不允许|提示/
const HEADING = /^#{1,4}\s+|^第[一二三四五六七八九十]+[章节条]|^\d+[.、)]\s*|^(需求|功能|故事|场景|流程|模块)[:：\s]/

function bad(message, hint) { return new AppError('BAD_INPUT', message, hint) }

function decodeEntities(text) {
  return text
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/&#(\d{1,6});/g, (all, code) => String.fromCharCode(Number(code)))
}

/** docx 是 zip：按本地文件头顺序扫描，取 word/document.xml 解压。支持存储与 deflate 两种。 */
function readZipEntry(buffer, target) {
  let offset = 0
  while (offset + 30 <= buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) { offset += 1; continue }
    const method = buffer.readUInt16LE(offset + 8)
    const compressedSize = buffer.readUInt32LE(offset + 18)
    const nameLength = buffer.readUInt16LE(offset + 26)
    const extraLength = buffer.readUInt16LE(offset + 28)
    const nameStart = offset + 30
    const name = buffer.subarray(nameStart, nameStart + nameLength).toString('utf8')
    const dataStart = nameStart + nameLength + extraLength
    if (name === target && compressedSize > 0) {
      const data = buffer.subarray(dataStart, dataStart + compressedSize)
      if (method === 0) return data.toString('utf8')
      if (method === 8) return inflateRawSync(data).toString('utf8')
      throw bad('这个 docx 用了不支持的压缩方式。', '请用 Word 另存为 docx 后重试，或直接粘贴正文。')
    }
    if (compressedSize > 0) { offset = dataStart + compressedSize; continue }
    // 无压缩长度（数据描述符形式）时只能放弃逐个跳过，交给调用方报错。
    break
  }
  return ''
}

/** 从 Word 文档 XML 里取正文：段落换行，表格单元格之间加空格。 */
function docxXmlToText(xml) {
  return decodeEntities(
    String(xml || '')
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<w:br\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<\/w:tc>/g, ' ')
      .replace(/<[^>]+>/g, ''),
  ).replace(/\n{3,}/g, '\n\n').trim()
}

/** 读取文档为纯文本；不支持的格式给出明确原因，不返回空串糊过去。 */
export function extractText(buffer, fileName) {
  const name = String(fileName || '').trim()
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')).toLowerCase() : ''
  if (ext === '.docx') {
    const xml = readZipEntry(buffer, 'word/document.xml')
    if (!xml) throw bad('这个 docx 读不出正文。', '请确认文件没有加密，或在 Word 里另存为 docx 后重试。')
    return docxXmlToText(xml)
  }
  if (TEXT_EXTS.has(ext)) return buffer.toString('utf8').replace(/^\uFEFF/, '')
  if (ext === '.pdf') throw bad('暂时不支持直接解析 PDF。', '请把 PDF 里的需求正文复制粘贴进来，或上传 docx/md/txt。')
  if (ext === '.doc') throw bad('不支持旧版 .doc。', '请用 Word 另存为 .docx 后重试。')
  throw bad('只支持 docx、md、markdown、txt。', '请转换格式后重试；PDF 请粘贴正文。')
}

/**
 * 从正文抽验收标准草稿：标题行作为需求线索，含“应该/必须/验收/提示”等词的句子作为 AC。
 * 只出草稿，不落盘；人工确认后再 requirements.save。
 */
export function draftRequirements(text, fileName = '') {
  const raw = String(text || '').replace(/\r\n?/g, '\n')
  const lines = raw.split('\n').map(line => line.trim())
  const acs = []
  const seen = new Set()
  let heading = ''
  for (const line of lines) {
    if (!line) continue
    if (HEADING.test(line) && !AC_HINT.test(line)) { heading = line.replace(/^#+\s*/, '').slice(0, 60); continue }
    const hit = AC_HINT.test(line)
    if (!hit) continue
    const body = line.replace(/^[-*+\s]+/, '').replace(/^\d+[.、)]\s*/, '').slice(0, 500)
    if (!body || seen.has(body)) continue
    seen.add(body)
    acs.push({
      id: 'AC-' + String(acs.length + 1).padStart(2, '0'),
      text: heading && !body.startsWith(heading) ? body : body,
      checked: true,
      source: heading,
    })
    if (acs.length >= MAX_ACS) break
  }
  return {
    sourceName: String(fileName || '').slice(0, 200),
    sourceText: raw.slice(0, DOC_TEXT_LIMIT),
    acs: acs.map(({ id, text, checked }) => ({ id, text, checked })),
    dropped: Math.max(0, acs.length - MAX_ACS),
  }
}
