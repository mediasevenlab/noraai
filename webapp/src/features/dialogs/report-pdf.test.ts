import { readFileSync } from 'node:fs'
import { expect, test } from 'bun:test'

import { buildReportPdf } from './report-pdf'

const font = new Uint8Array(readFileSync(new URL('./Roboto-Regular.ttf', import.meta.url)))

test('a tender report keeps the card link and the zakupki link clickable', () => {
  const pdf = new TextDecoder('latin1').decode(buildReportPdf([
    '**1. Поставка инструмента**',
    '',
    '[Открыть карточку](/app/procurements/32514584039)',
    '',
    '[Страница на zakupki.gov.ru](https://zakupki.gov.ru/epz/order/notice/ea20/view/common-info.html?regNumber=32514584039)',
    '',
    'Это все извещения по карточке.',
    '',
    '<!-- seen:32514584039 -->',
  ].join('\n'), 'https://aimods.site', font))
  expect(pdf.startsWith('%PDF-1.4')).toBe(true)
  expect(pdf).toContain('/URI (https://aimods.site/app/procurements/32514584039)')
  expect(pdf).toContain('/URI (https://zakupki.gov.ru/epz/order/notice/ea20/view/common-info.html?regNumber=32514584039)')
  expect(pdf).not.toContain('seen:32514584039')
  expect(pdf).toContain('startxref')
})
