import fontUrl from './Roboto-Regular.ttf?url'

import { buildReportPdf } from './report-pdf'

export function tenderReportSource(text: string) {
  if (!text.includes('Открыть карточку') && !text.includes('zakupki.gov.ru')) return ''
  return text.replace(/\n*<!--\s*seen:[0-9,]+\s*-->/g, '').replace(/\n*<!--\s*review-ask\s*-->/g, '').trim()
}

export async function downloadTenderReport(markdown: string) {
  const bytes = await fetch(fontUrl).then((response) => response.arrayBuffer())
  const font = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : Uint8Array.from(bytes)
  const pdf = buildReportPdf(markdown, window.location.origin, font)
  const blob = new Blob([pdf], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'Отчет.pdf'
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
