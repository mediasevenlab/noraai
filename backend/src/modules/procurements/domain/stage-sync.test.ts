import { expect, test } from 'bun:test'

import { finishedPurchaseStage, initialStagePlan, stageOfSearch, stagePageReady, stageSearchUrl, stageStatus, stoppedStageStatus } from './stage-sync'

const CARD = (number: string, status: string) => `
<div class="search-registry-entry-block">
  <div class="registry-entry__header-top__title">223-ФЗ</div>
  <div class="registry-entry__header-mid__number">
    <a href="/epz/order/notice/notice223/view/common-info.html?regNumber=${number}">№ ${number}</a>
  </div>
  <div class="registry-entry__header-mid__title">${status}</div>
  <div class="registry-entry__body-value">Поставка инструмента</div>
  <div class="registry-entry__body-href"><a href="/org">ГАЗПРОМ</a></div>
  <div class="price-block__value">1 245 071,00 &#8381;</div>
  <div class="data-block__title">Размещено</div>
  <div class="data-block__value">24.02.2026</div>
</div>`

test('a finished public stage closes the card and an open stage keeps it', () => {
  expect(finishedPurchaseStage('Закупка завершена')).toBe(true)
  expect(finishedPurchaseStage('Определение поставщика завершено')).toBe(true)
  expect(finishedPurchaseStage('Закупка отменена')).toBe(true)
  expect(finishedPurchaseStage('Подача заявок')).toBe(false)
  expect(finishedPurchaseStage('Работа комиссии')).toBe(false)
  expect(stageOfSearch(CARD('32615732540', 'Закупка завершена'), '32615732540')).toBe('closed')
  expect(stageOfSearch(CARD('32615732540', 'Подача заявок'), '32615732540')).toBe('open')
  expect(stageOfSearch('<h2>Результаты поиска</h2>', '32615732540')).toBe('missing')
  expect(stagePageReady('<h2>Результаты поиска</h2>')).toBe(true)
  expect(stagePageReady('<html>captcha</html>')).toBe(false)
  expect(stageSearchUrl('32615732540')).toContain('searchString=32615732540')
  expect(stageSearchUrl('abc')).toBe('')
})

test('the stage bar is checked notices against those still waiting', () => {
  const now = new Date('2026-12-07T04:00:00Z')
  const plan = {
    ...initialStagePlan(),
    current: '32615732540',
    checked: 20,
    removed: 6,
    kept: 10,
    missed: 4,
    startedAt: now.toISOString(),
    paceStartedAt: now.toISOString(),
  }
  const reading = stageStatus(plan, 80, now)
  expect(reading.phase).toBe('stage')
  expect(reading.done).toBe(20)
  expect(reading.total).toBe(100)
  expect(reading.day).toContain('32615732540')
  expect(reading.note).toBe('Скорость ещё считается')

  const done = stageStatus({ ...plan, checked: 100 }, 0, now)
  expect(done.phase).toBe('stage-done')
  expect(done.done).toBe(done.total)
  expect(done.note).toBe('Проверка закончена')
  expect(stageStatus(initialStagePlan(), 0, now).phase).toBe('stage-empty')
  const stopped = stoppedStageStatus()
  expect(stopped.phase).toBe('stage-stopped')
  expect(stopped.total).toBe(0)
  expect(stopped.note).toContain('не робот')
})
