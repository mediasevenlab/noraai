type FontFace = {
  unitsPerEm: number
  ascent: number
  descent: number
  bbox: [number, number, number, number]
  glyph: (code: number) => number
  width: (glyph: number) => number
}

type Run = { text: string; href: string; fit?: boolean; bold?: boolean; gap?: boolean }

const FIT_COLOR = '0.08 0.42 0.24'
type Line = { runs: Run[]; y: number }
type Page = { lines: Line[]; links: Array<{ href: string; x: number; y: number; w: number }> }

const PAGE_WIDTH = 595
const PAGE_HEIGHT = 842
const MARGIN = 48
const FONT_SIZE = 11
const LINE_HEIGHT = 16

export function buildReportPdf(markdown: string, origin: string, fontBytes: Uint8Array) {
  const font = readFont(fontBytes)
  const pages = layout(markdown, origin, font)
  return writePdf(pages, font, fontBytes)
}

export function reportPlainText(markdown: string, origin: string) {
  return reportParagraphs(markdown, origin).map((runs) => runs.map((run) => run.text).join('')).join('\n')
}

function layout(markdown: string, origin: string, font: FontFace): Page[] {
  const maxWidth = PAGE_WIDTH - MARGIN * 2
  const pages: Page[] = []
  let page: Page = { lines: [], links: [] }
  let y = PAGE_HEIGHT - MARGIN - FONT_SIZE
  const paragraphs = reportParagraphs(markdown, origin)
  for (const paragraph of paragraphs) {
    const wrapped = wrapParagraph(paragraph, font, maxWidth)
    if (paragraph.some((run) => run.gap)) {
      y -= 16
      continue
    }
    for (const runs of wrapped) {
      if (y < MARGIN) {
        pages.push(page)
        page = { lines: [], links: [] }
        y = PAGE_HEIGHT - MARGIN - FONT_SIZE
      }
      let x = MARGIN
      page.lines.push({ runs, y })
      for (const run of runs) {
        const width = measure(run.text, font)
        if (run.href && run.text.trim()) page.links.push({ href: run.href, x, y, w: width })
        x += width
      }
      y -= LINE_HEIGHT
    }
    y -= 6
  }
  pages.push(page)
  return pages.length > 0 ? pages : [{ lines: [], links: [] }]
}

function revealCriteria(markdown: string) {
  return markdown.replace(/```nora-criteria\n([\s\S]*?)```/g, (_match, body: string) => `**Критерии поиска**\n\n${body.trim()}`)
}

function reportParagraphs(markdown: string, origin: string): Run[][] {
  const clean = revealCriteria(markdown).replace(/\n*<!--\s*seen:[0-9,]+\s*-->/g, '').replace(/\n*<!--\s*review-ask\s*-->/g, '').replace(/\r/g, '')
  return clean.split(/\n{2,}/).flatMap((block) => {
    const text = block.trim()
    if (text === '---') return [[{ text: '', href: '', gap: true }]]
    if (!text) return []
    return text.split('\n').flatMap((line) => {
      const runs = lineRuns(line.trim(), origin)
      return runs.some((run) => run.text.trim()) ? [runs] : []
    })
  })
}

function lineRuns(line: string, origin: string): Run[] {
  const fit = /^>\s?/.test(line)
  const source = fit ? line.replace(/^>\s?/, '') : line
  const bold = /^\*\*.+\*\*$/.test(source.trim())
  const plain = source.replace(/\*\*/g, '')
  const runs: Run[] = []
  const pattern = /\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s)]+)/g
  let cursor = 0
  let skippedCard = false
  for (const match of plain.matchAll(pattern)) {
    const index = match.index ?? 0
    if (index > cursor) runs.push({ text: plain.slice(cursor, index), href: '', fit, bold })
    if (match[1] && match[2]) {
      if (match[1].trim() === 'Открыть карточку') skippedCard = true
      else runs.push({ text: match[1], href: absoluteUrl(match[2], origin), fit, bold })
    } else if (match[3]) runs.push({ text: match[3], href: match[3], fit, bold })
    cursor = index + match[0].length
  }
  if (cursor < plain.length) runs.push({ text: plain.slice(cursor), href: '', fit, bold })
  if (runs.some((run) => run.text.trim())) return runs
  return skippedCard || fit ? [] : [{ text: plain, href: '' }]
}

function absoluteUrl(href: string, origin: string) {
  if (/^https?:\/\//i.test(href)) return href
  const root = origin.replace(/\/$/, '')
  return `${root}${href.startsWith('/') ? href : `/${href}`}`
}

function wrapParagraph(runs: Run[], font: FontFace, maxWidth: number): Run[][] {
  const tokens = runs.flatMap((run) => run.text.split(/(\s+)/).filter(Boolean).flatMap((text) => splitWide({ text, href: run.href, fit: run.fit, bold: run.bold }, font, maxWidth)))
  const lines: Run[][] = []
  let current: Run[] = []
  let width = 0
  for (const token of tokens) {
    const tokenWidth = measure(token.text, font)
    if (width + tokenWidth > maxWidth && current.length > 0) {
      lines.push(trimLine(current))
      current = []
      width = 0
      if (/^\s+$/.test(token.text)) continue
    }
    current.push(token)
    width += tokenWidth
  }
  if (current.length > 0) lines.push(trimLine(current))
  return lines
}

function splitWide(token: Run, font: FontFace, maxWidth: number): Run[] {
  if (/^\s+$/.test(token.text) || measure(token.text, font) <= maxWidth) return [token]
  const parts: Run[] = []
  let buf = ''
  for (const char of token.text) {
    if (buf && measure(buf + char, font) > maxWidth) {
      parts.push({ text: buf, href: token.href, fit: token.fit, bold: token.bold })
      buf = char
    } else {
      buf += char
    }
  }
  if (buf) parts.push({ text: buf, href: token.href, fit: token.fit, bold: token.bold })
  return parts
}

function trimLine(runs: Run[]) {
  const copy = runs.map((run) => ({ ...run }))
  const first = copy[0]
  const last = copy[copy.length - 1]
  if (first) first.text = first.text.replace(/^\s+/, '')
  if (last) last.text = last.text.replace(/\s+$/, '')
  return copy.filter((run) => run.text.length > 0)
}

function measure(text: string, font: FontFace) {
  let width = 0
  for (const code of text) width += font.width(font.glyph(code.codePointAt(0) ?? 0))
  return width * FONT_SIZE / 1000
}

function readFont(bytes: Uint8Array): FontFace {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tables = readTables(view)
  const head = tables.get('head')
  const hhea = tables.get('hhea')
  const hmtx = tables.get('hmtx')
  const cmap = tables.get('cmap')
  if (!head || !hhea || !hmtx || !cmap) throw new Error('В шрифте отчёта нет нужных таблиц')
  const unitsPerEm = view.getUint16(head.offset + 18)
  const bbox: [number, number, number, number] = [
    view.getInt16(head.offset + 36),
    view.getInt16(head.offset + 38),
    view.getInt16(head.offset + 40),
    view.getInt16(head.offset + 42),
  ]
  const ascent = view.getInt16(hhea.offset + 4)
  const descent = view.getInt16(hhea.offset + 6)
  const metrics = view.getUint16(hhea.offset + 34)
  const glyphOf = readCmap(view, cmap.offset)
  const widthOf = (glyph: number) => {
    const index = glyph < metrics ? glyph : metrics - 1
    const advance = view.getUint16(hmtx.offset + index * 4)
    return Math.round(advance * 1000 / unitsPerEm)
  }
  return { unitsPerEm, ascent, descent, bbox, glyph: glyphOf, width: widthOf }
}

function readTables(view: DataView) {
  const count = view.getUint16(4)
  const tables = new Map<string, { offset: number; length: number }>()
  for (let index = 0; index < count; index += 1) {
    const start = 12 + index * 16
    const tag = String.fromCharCode(view.getUint8(start), view.getUint8(start + 1), view.getUint8(start + 2), view.getUint8(start + 3))
    tables.set(tag, { offset: view.getUint32(start + 8), length: view.getUint32(start + 12) })
  }
  return tables
}

function readCmap(view: DataView, offset: number) {
  const count = view.getUint16(offset + 2)
  let chosen = 0
  for (let index = 0; index < count; index += 1) {
    const platform = view.getUint16(offset + 4 + index * 8)
    const encoding = view.getUint16(offset + 6 + index * 8)
    const sub = offset + view.getUint32(offset + 8 + index * 8)
    if ((platform === 3 && encoding === 1) || (platform === 0 && (encoding === 3 || encoding === 4))) chosen = sub
  }
  if (chosen === 0) throw new Error('В шрифте отчёта нет таблицы символов')
  if (view.getUint16(chosen) === 12) return readCmap12(view, chosen)
  return readCmap4(view, chosen)
}

function readCmap4(view: DataView, offset: number) {
  const segments = view.getUint16(offset + 6) / 2
  const endsAt = offset + 14
  const startsAt = endsAt + segments * 2 + 2
  const deltasAt = startsAt + segments * 2
  const offsetsAt = deltasAt + segments * 2
  return (code: number) => {
    for (let index = 0; index < segments; index += 1) {
      const end = view.getUint16(endsAt + index * 2)
      if (code > end) continue
      const start = view.getUint16(startsAt + index * 2)
      if (code < start) return 0
      const delta = view.getInt16(deltasAt + index * 2)
      const range = view.getUint16(offsetsAt + index * 2)
      if (range === 0) return (code + delta) & 0xffff
      const glyphAt = offsetsAt + index * 2 + range + (code - start) * 2
      const glyph = view.getUint16(glyphAt)
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff
    }
    return 0
  }
}

function readCmap12(view: DataView, offset: number) {
  const groups = view.getUint32(offset + 12)
  return (code: number) => {
    let low = 0
    let high = groups - 1
    while (low <= high) {
      const mid = (low + high) >> 1
      const at = offset + 16 + mid * 12
      const start = view.getUint32(at)
      const end = view.getUint32(at + 4)
      if (code < start) high = mid - 1
      else if (code > end) low = mid + 1
      else return (view.getUint32(at + 8) + code - start) & 0xffff
    }
    return 0
  }
}

function writePdf(pages: Page[], font: FontFace, fontBytes: Uint8Array) {
  const objects: Uint8Array[] = []
  const pageIds: number[] = []
  let next = 3
  const plan = pages.map((page) => {
    const pageId = next
    next += 1
    const contentId = next
    next += 1
    const annotIds = page.links.map(() => {
      const id = next
      next += 1
      return id
    })
    pageIds.push(pageId)
    return { page, pageId, contentId, annotIds }
  })
  const fontId = next
  const cidId = next + 1
  const descriptorId = next + 2
  const fileId = next + 3
  const unicodeId = next + 4
  const total = unicodeId
  objects[1] = pdfObject(1, `<< /Type /Catalog /Pages 2 0 R >>`)
  objects[2] = pdfObject(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`)
  const used = new Map<number, GlyphUse>()
  for (const item of plan) {
    const content = pageContent(item.page, font, used)
    objects[item.contentId] = pdfStream(item.contentId, content)
    item.annotIds.forEach((id, index) => {
      const link = item.page.links[index]
      if (!link) return
      const x2 = link.x + Math.max(link.w, 4)
      const y1 = link.y - 2
      const y2 = link.y + FONT_SIZE
      objects[id] = pdfObject(id, `<< /Type /Annot /Subtype /Link /Rect [${link.x.toFixed(2)} ${y1.toFixed(2)} ${x2.toFixed(2)} ${y2.toFixed(2)}] /Border [0 0 0] /A << /S /URI /URI ${pdfLiteral(link.href)} >> >>`)
    })
    const annots = item.annotIds.length > 0 ? ` /Annots [${item.annotIds.map((id) => `${id} 0 R`).join(' ')}]` : ''
    objects[item.pageId] = pdfObject(item.pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Contents ${item.contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >>${annots} >>`)
  }
  objects[fontId] = pdfObject(fontId, `<< /Type /Font /Subtype /Type0 /BaseFont /Roboto /Encoding /Identity-H /DescendantFonts [${cidId} 0 R] /ToUnicode ${unicodeId} 0 R >>`)
  const widths = [...used.entries()].sort((left, right) => left[0] - right[0]).map(([glyph, item]) => `${glyph} [${item.width}]`).join(' ')
  objects[cidId] = pdfObject(cidId, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Roboto /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptorId} 0 R /DW 500 /W [${widths}] /CIDToGIDMap /Identity >>`)
  objects[descriptorId] = pdfObject(descriptorId, `<< /Type /FontDescriptor /FontName /Roboto /Flags 32 /FontBBox [${font.bbox.join(' ')}] /ItalicAngle 0 /Ascent ${font.ascent} /Descent ${font.descent} /CapHeight ${font.ascent} /StemV 80 /FontFile2 ${fileId} 0 R >>`)
  objects[fileId] = pdfStream(fileId, fontBytes, `/Length1 ${fontBytes.length}`)
  objects[unicodeId] = pdfStream(unicodeId, new TextEncoder().encode(toUnicode(used)))
  return assemble(objects, total)
}

function pageContent(page: Page, font: FontFace, used: Map<number, GlyphUse>) {
  const lines = ['BT', `/F1 ${FONT_SIZE} Tf`]
  for (const line of page.lines) {
    let x = MARGIN
    for (const run of line.runs) {
      const hex = glyphs(run.text, font, used)
      if (!hex) {
        x += measure(run.text, font)
        continue
      }
      lines.push(`${run.href ? '0 0 0.75' : run.fit ? FIT_COLOR : '0 0 0'} rg`)
      lines.push(`1 0 0 1 ${x.toFixed(2)} ${line.y.toFixed(2)} Tm`)
      lines.push(`<${hex}> Tj`)
      if (run.bold) {
        lines.push(`1 0 0 1 ${(x + 0.35).toFixed(2)} ${line.y.toFixed(2)} Tm`)
        lines.push(`<${hex}> Tj`)
      }
      x += measure(run.text, font)
    }
  }
  lines.push('ET')
  return new TextEncoder().encode(lines.join('\n'))
}

type GlyphUse = { width: number; code: number }

function glyphs(text: string, font: FontFace, used: Map<number, GlyphUse>) {
  let hex = ''
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    const glyph = font.glyph(code)
    if (glyph === 0) continue
    if (!used.has(glyph)) used.set(glyph, { width: font.width(glyph), code })
    hex += glyph.toString(16).padStart(4, '0')
  }
  return hex
}

function toUnicode(used: Map<number, GlyphUse>) {
  const rows = [...used.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([glyph, item]) => `<${glyph.toString(16).padStart(4, '0')}> <${item.code.toString(16).padStart(4, '0')}>`)
  const blocks: string[] = []
  const pairs = rows.length > 0 ? rows : ['<0001> <0020>']
  for (let index = 0; index < pairs.length; index += 100) {
    const chunk = pairs.slice(index, index + 100)
    blocks.push(`${chunk.length} beginbfchar`, ...chunk, 'endbfchar')
  }
  return [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
    ...blocks,
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n')
}

function pdfLiteral(value: string) {
  return `(${value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')})`
}

function pdfObject(id: number, body: string) {
  return new TextEncoder().encode(`${id} 0 obj\n${body}\nendobj\n`)
}

function pdfStream(id: number, bytes: Uint8Array, extra = '') {
  const head = new TextEncoder().encode(`${id} 0 obj\n<< /Length ${bytes.length}${extra ? ` ${extra}` : ''} >>\nstream\n`)
  const tail = new TextEncoder().encode('\nendstream\nendobj\n')
  const out = new Uint8Array(head.length + bytes.length + tail.length)
  out.set(head, 0)
  out.set(bytes, head.length)
  out.set(tail, head.length + bytes.length)
  return out
}

function assemble(objects: Uint8Array[], total: number) {
  const header = new TextEncoder().encode('%PDF-1.4\n')
  const offsets = [0]
  let size = header.length
  for (let id = 1; id <= total; id += 1) {
    offsets[id] = size
    size += objects[id]?.length ?? 0
  }
  const rows = ['xref', `0 ${total + 1}`, '0000000000 65535 f ']
  for (let id = 1; id <= total; id += 1) rows.push(`${String(offsets[id]).padStart(10, '0')} 00000 n `)
  rows.push('trailer', `<< /Size ${total + 1} /Root 1 0 R >>`, 'startxref', String(size), '%%EOF')
  const trailer = new TextEncoder().encode(`${rows.join('\n')}\n`)
  const out = new Uint8Array(size + trailer.length)
  out.set(header, 0)
  let cursor = header.length
  for (let id = 1; id <= total; id += 1) {
    const object = objects[id]
    if (!object) continue
    out.set(object, cursor)
    cursor += object.length
  }
  out.set(trailer, cursor)
  return out
}
