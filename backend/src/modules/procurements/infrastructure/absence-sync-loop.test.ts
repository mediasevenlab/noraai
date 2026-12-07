import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from 'bun:test'

import { startAbsenceSync } from '../application/absence-sync-loop'
import { openNoticeStore } from './notice-store'

test('an absence document removes an undated notice and leaves a dated one', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nora-absence-'))
  const store = openNoticeStore(dir, () => new Date('2026-12-07T03:00:00Z'))
  const pack = store.packPlan()
  store.remember({
    number: '0319300228325000011', subsystem: 'PRIZ', law: '44-ФЗ', status: '', object: 'закупка',
    customer: 'больница', price: '', published: '2025-02-27', updated: '', deadline: '', url: '',
  })
  store.markSaved('0319300228325000011', 100)
  store.remember({
    number: '10000000001', subsystem: 'PRIZ', law: '44-ФЗ', status: '', object: 'инструмент',
    customer: 'заказчик', price: '', published: '2026-11-20', updated: '', deadline: '2026-12-20T10:00:00+03:00', url: '',
  })
  store.markSaved('10000000001', 80)
  let calls = 0
  const running = startAbsenceSync({
    store,
    now: () => new Date('2026-12-07T03:00:00Z'),
    sleep: (_ms, signal) => new Promise((resolve) => {
      const timer = setTimeout(resolve, 5)
      signal.addEventListener('abort', () => {
        clearTimeout(timer)
        resolve()
      }, { once: true })
    }),
    download: async (cell) => {
      calls += 1
      expect(cell.documentType).toBe('epNoticeApplicationsAbsence')
      if (calls > 1) return []
      return [{
        name: 'absence.xml',
        xml: '<purchaseNumber>0319300228325000011</purchaseNumber><purchaseNumber>10000000001</purchaseNumber>',
      }]
    },
  })
  const ready = Date.now() + 2_000
  while (store.counts().saved > 1 && Date.now() < ready) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  await running.stop()
  expect(store.noticeCard('0319300228325000011')).toBeNull()
  expect(store.noticeCard('10000000001')?.number).toBe('10000000001')
  expect(store.absencePlan().removed).toBeGreaterThanOrEqual(1)
  expect(store.packPlan()).toMatchObject({ mode: pack.mode, phase: pack.phase, day: pack.day, startedAt: pack.startedAt })
  store.close()
  await rm(dir, { recursive: true, force: true })
})
