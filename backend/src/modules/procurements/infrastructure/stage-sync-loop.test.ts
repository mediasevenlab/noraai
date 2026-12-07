import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from 'bun:test'

import { startStageSync } from '../application/stage-sync-loop'
import { openNoticeStore } from './notice-store'

const CARD = (number: string, status: string) => `
<h2>Результаты поиска</h2>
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

test('the site stage removes a finished undated notice and keeps an open one', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nora-stage-'))
  const store = openNoticeStore(dir, () => new Date('2026-12-07T03:00:00Z'))
  store.remember({
    number: '32615732540', subsystem: 'RI223', law: '223-ФЗ', status: '', object: 'инструмент',
    customer: 'газпром', price: '', published: '2026-02-24', updated: '', deadline: '', url: '',
  })
  store.markSaved('32615732540', 100)
  store.remember({
    number: '32515514270', subsystem: 'RI223', law: '223-ФЗ', status: '', object: 'инструмент',
    customer: 'гипрогазцентр', price: '', published: '2025-12-10', updated: '', deadline: '', url: '',
  })
  store.markSaved('32515514270', 80)
  store.remember({
    number: '10000000001', subsystem: 'PRIZ', law: '44-ФЗ', status: '', object: 'открытая',
    customer: 'заказчик', price: '', published: '2026-12-01', updated: '', deadline: '2026-12-20T10:00:00+03:00', url: '',
  })
  store.markSaved('10000000001', 40)
  const running = startStageSync({
    store,
    sleep: (_ms, signal) => new Promise((resolve) => {
      const timer = setTimeout(resolve, 5)
      signal.addEventListener('abort', () => {
        clearTimeout(timer)
        resolve()
      }, { once: true })
    }),
    download: async (number) => number === '32615732540'
      ? CARD(number, 'Закупка завершена')
      : CARD(number, 'Подача заявок'),
  })
  const ready = Date.now() + 2_000
  while (store.stageRemaining() > 0 && Date.now() < ready) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  await running.stop()
  expect(store.noticeCard('32615732540')).toBeNull()
  expect(store.noticeCard('32515514270')?.number).toBe('32515514270')
  expect(store.noticeCard('10000000001')?.number).toBe('10000000001')
  expect(store.nextStageNumber()).toBeNull()
  const plan = store.stagePlan()
  expect(plan.removed).toBe(1)
  expect(plan.kept).toBe(1)
  expect(plan.checked).toBe(2)
  store.close()
  await rm(dir, { recursive: true, force: true })
})

test('a page that is not the search results stays queued', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nora-stage-retry-'))
  const store = openNoticeStore(dir, () => new Date('2026-12-07T03:00:00Z'))
  store.remember({
    number: '32615732540', subsystem: 'RI223', law: '223-ФЗ', status: '', object: 'инструмент',
    customer: 'газпром', price: '', published: '2026-02-24', updated: '', deadline: '', url: '',
  })
  store.markSaved('32615732540', 100)
  let calls = 0
  const running = startStageSync({
    store,
    sleep: (_ms, signal) => new Promise((resolve) => {
      const timer = setTimeout(resolve, 5)
      signal.addEventListener('abort', () => {
        clearTimeout(timer)
        resolve()
      }, { once: true })
    }),
    download: async () => {
      calls += 1
      return '<html>captcha</html>'
    },
  })
  const ready = Date.now() + 1_500
  while (calls < 2 && Date.now() < ready) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  await running.stop()
  expect(calls).toBeGreaterThanOrEqual(2)
  expect(store.noticeCard('32615732540')?.number).toBe('32615732540')
  expect(store.nextStageNumber()).toBe('32615732540')
  expect(store.stagePlan().checked).toBe(0)
  store.close()
  await rm(dir, { recursive: true, force: true })
})
