import { readFileSync } from 'node:fs'
import { expect, test } from 'bun:test'

import { buildReportPdf, reportPlainText } from './report-pdf'

const font = new Uint8Array(readFileSync(new URL('./Roboto-Regular.ttf', import.meta.url)))

test('a tender report keeps the zakupki link and drops the in-app card link', () => {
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
  const source = [
    '**1. Поставка инструмента**',
    '',
    '[Открыть карточку](/app/procurements/32514584039)',
    '',
    '[Страница на zakupki.gov.ru](https://zakupki.gov.ru/epz/order/notice/ea20/view/common-info.html?regNumber=32514584039)',
    '',
    'Это все извещения по карточке.',
  ].join('\n')
  const plain = reportPlainText(source, 'https://aimods.site')
  expect(plain).not.toContain('Открыть карточку')
  expect(plain).toContain('Страница на zakupki.gov.ru')
  expect(pdf.startsWith('%PDF-1.4')).toBe(true)
  expect(pdf).not.toContain('/app/procurements/32514584039')
  expect(pdf).toContain('/URI (https://zakupki.gov.ru/epz/order/notice/ea20/view/common-info.html?regNumber=32514584039)')
  expect(pdf).not.toContain('seen:32514584039')
  expect(pdf).toContain('startxref')
})

test('a full archive report paints the accepted notice and keeps the rest', () => {
  const source = [
    '> **1. Поставка инструмента**',
    '>',
    '> Почему подходит: ключ',
    '>',
    '> [Страница на zakupki.gov.ru](https://zakupki.gov.ru/epz/order/notice/ea20/view/common-info.html?regNumber=32514584039)',
    '',
    '**2. Поставка газа**',
  ].join('\n')
  const plain = reportPlainText(source, 'https://aimods.site')
  const pdf = new TextDecoder('latin1').decode(buildReportPdf(source, 'https://aimods.site', font))
  expect(plain).toContain('Поставка инструмента')
  expect(plain).toContain('Поставка газа')
  expect(plain).not.toContain('>')
  expect(pdf).toContain('0.08 0.42 0.24 rg')
  const plainHeadings = new TextDecoder('latin1').decode(buildReportPdf('1. ABC\n\n2. DEF', 'https://aimods.site', font))
  const headed = new TextDecoder('latin1').decode(buildReportPdf('**1. ABC**\n\n---\n\n**2. DEF**', 'https://aimods.site', font))
  expect(headed.match(/Tj/g)?.length).toBe((plainHeadings.match(/Tj/g)?.length ?? 0) * 2)
  expect(pdf).toContain('/URI (https://zakupki.gov.ru/epz/order/notice/ea20/view/common-info.html?regNumber=32514584039)')
  const criteria = reportPlainText([
    'Просмотрено 81. Подходят 10.',
    '',
    '```nora-criteria',
    'Извещение попадает в список, если в его тексте есть хотя бы одно из этих слов: «ключ».',
    '```',
    '',
    '**1. Поставка инструмента**',
  ].join('\n'), 'https://aimods.site')
  expect(criteria).toContain('Критерии поиска')
  expect(criteria).toContain('«ключ»')
  expect(criteria).not.toContain('```')
  expect(criteria.indexOf('Критерии поиска')).toBeGreaterThan(criteria.indexOf('Подходят 10.'))
  expect(criteria.indexOf('Поставка инструмента')).toBeGreaterThan(criteria.indexOf('«ключ»'))
})
