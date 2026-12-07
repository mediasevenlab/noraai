import { expect, test } from 'bun:test'

import { advanceAbsence, absenceCell, absenceStatus, absenceToRun, initialAbsencePlan } from './absence-sync'
import { PACK_REGIONS } from './pack-sync'

const now = new Date('2026-12-07T03:00:00Z')

test('the absence backlog walks regions, then the previous day, and stops at the floor', () => {
  const first = initialAbsencePlan('2026-12-07')
  expect(absenceCell(first)).toMatchObject({
    day: '2026-12-07',
    region: '01',
    documentType: 'epNoticeApplicationsAbsence',
  })
  const nextRegion = advanceAbsence(first, now)
  expect(nextRegion.regionIndex).toBe(1)
  expect(nextRegion.day).toBe('2026-12-07')

  const endOfDay = advanceAbsence({ ...first, regionIndex: PACK_REGIONS.length - 1 }, now)
  expect(endOfDay.day).toBe('2026-12-06')
  expect(endOfDay.regionIndex).toBe(0)

  const floor = advanceAbsence({ ...first, day: '2025-01-01', regionIndex: PACK_REGIONS.length - 1 }, now)
  expect(floor.phase).toBe('done')
  expect(absenceToRun(floor, now)).toBeNull()
  expect(absenceToRun(first, now)?.day).toBe('2026-12-07')
})

test('the absence bar counts the backlog and stays full when the pass is done', () => {
  const start = { ...initialAbsencePlan('2026-12-07'), startedAt: now.toISOString(), paceStartedAt: now.toISOString() }
  const early = absenceStatus(start, now)
  expect(early.phase).toBe('absence')
  expect(early.cellsDone).toBe(0)
  expect(early.note).toBe('Скорость ещё считается')
  expect(early.total).toBeGreaterThan(PACK_REGIONS.length)

  const done = absenceStatus({ ...start, phase: 'done', removed: 12 }, now)
  expect(done.phase).toBe('absence-done')
  expect(done.done).toBe(done.total)
  expect(done.note).toBe('Первый проход закончен')
  expect(done.removed).toBe(12)
})
