import { CATALOG_FLOOR, moscowDate, shiftDay } from './open-sync'
import { PACK_REGIONS, remainingLabel } from './pack-sync'

/** One closing document. The daily queue reads new days; this pass reads the backlog. */
export const ABSENCE_KIND = {
  subsystem: 'PRIZ',
  documentType: 'epNoticeApplicationsAbsence',
  label: 'заявок не было',
} as const

export type AbsencePlan = {
  mode: 'absence'
  phase: 'catalog' | 'done'
  day: string
  regionIndex: number
  removed: number
  failed: number
  startedAt: string
  paceBaseDone: number
  paceStartedAt: string
}

export function initialAbsencePlan(today: string): AbsencePlan {
  return {
    mode: 'absence',
    phase: 'catalog',
    day: today,
    regionIndex: 0,
    removed: 0,
    failed: 0,
    startedAt: '',
    paceBaseDone: 0,
    paceStartedAt: '',
  }
}

export function absenceCell(plan: AbsencePlan) {
  const region = PACK_REGIONS[plan.regionIndex] ?? PACK_REGIONS[0]!
  return { day: plan.day, region, ...ABSENCE_KIND }
}

/** The cell just finished. History walks backward through regions and stops at the floor. */
export function advanceAbsence(plan: AbsencePlan, now: Date): AbsencePlan {
  if (plan.phase === 'done') return plan
  const regionIndex = plan.regionIndex + 1
  if (regionIndex < PACK_REGIONS.length) return { ...plan, regionIndex }
  const previous = shiftDay(plan.day, -1)
  if (previous < CATALOG_FLOOR) {
    return { ...plan, phase: 'done', regionIndex: PACK_REGIONS.length - 1 }
  }
  return { ...plan, day: previous, regionIndex: 0 }
}

/** Null means the backlog was read and the loop should wait. */
export function absenceToRun(plan: AbsencePlan, now: Date): AbsencePlan | null {
  void now
  if (plan.phase === 'done') return null
  return plan
}

function daysInclusive(from: string, to: string) {
  const start = Date.parse(`${from}T00:00:00Z`)
  const end = Date.parse(`${to}T00:00:00Z`)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 1
  return Math.round((end - start) / 86_400_000) + 1
}

export function absenceCellsTotal(today: string) {
  return daysInclusive(CATALOG_FLOOR, today) * PACK_REGIONS.length
}

export function absenceCellsDone(plan: AbsencePlan, today: string) {
  const total = absenceCellsTotal(today)
  if (plan.phase === 'done') return total
  const finishedDays = daysInclusive(plan.day, today) - 1
  const done = finishedDays * PACK_REGIONS.length + plan.regionIndex
  return Math.max(0, Math.min(total, done))
}

export function absenceStatus(plan: AbsencePlan, now: Date) {
  const today = moscowDate(now)
  const total = absenceCellsTotal(today)
  const done = absenceCellsDone(plan, today)
  const cell = absenceCell(plan)
  const finished = plan.phase === 'done'
  return {
    phase: finished ? 'absence-done' : 'absence',
    day: `${plan.day}, регион ${cell.region}, ${cell.label}`,
    done,
    total,
    note: finished ? 'Первый проход закончен' : absenceEta(plan, done, now),
    removed: plan.removed,
    cellsDone: done,
    cellsTotal: total,
  }
}

function absenceEta(plan: AbsencePlan, done: number, now: Date) {
  const paceStart = plan.paceStartedAt ? Date.parse(plan.paceStartedAt) : (plan.startedAt ? Date.parse(plan.startedAt) : 0)
  const base = plan.paceStartedAt ? plan.paceBaseDone : 0
  const gained = done - base
  const elapsed = paceStart ? now.getTime() - paceStart : 0
  if (!paceStart || gained < 30 || elapsed < 2 * 60 * 1000) return 'Скорость ещё считается'
  const remaining = Math.max(0, absenceCellsTotal(moscowDate(now)) - done) * (elapsed / gained)
  return `около ${remainingLabel(remaining)}`
}
