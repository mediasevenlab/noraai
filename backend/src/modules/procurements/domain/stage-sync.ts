import { remainingLabel } from './pack-sync'
import { parseProcurementSearch } from './read-search'

const FINISHED_STAGES = [
  'закупка завершена',
  'определение поставщика завершено',
  'закупка отменена',
  'определение поставщика отменено',
]

export type StagePlan = {
  mode: 'stage'
  current: string
  checked: number
  removed: number
  kept: number
  missed: number
  failed: number
  startedAt: string
  paceBaseDone: number
  paceStartedAt: string
}

export function initialStagePlan(): StagePlan {
  return {
    mode: 'stage',
    current: '',
    checked: 0,
    removed: 0,
    kept: 0,
    missed: 0,
    failed: 0,
    startedAt: '',
    paceBaseDone: 0,
    paceStartedAt: '',
  }
}

/** The public card stage means the purchase is over. An open stage stays. */
export function finishedPurchaseStage(status: string) {
  const folded = status.trim().toLocaleLowerCase('ru-RU').replace(/ё/g, 'е').replace(/\s+/g, ' ')
  return FINISHED_STAGES.some((stage) => folded === stage || folded.startsWith(`${stage} `))
}

/** A real results page, including an empty one. A block page is not ready. */
export function stagePageReady(html: string) {
  return html.includes('search-registry-entry-block') || html.includes('Результаты поиска')
}

export function stageOfSearch(html: string, number: string): 'closed' | 'open' | 'missing' {
  const card = parseProcurementSearch(html, 10).find((item) => item.number === number)
  if (!card) return 'missing'
  return finishedPurchaseStage(card.status) ? 'closed' : 'open'
}

export function stageSearchUrl(number: string) {
  if (!/^\d{8,30}$/.test(number)) return ''
  return `https://zakupki.gov.ru/epz/order/extendedsearch/results.html?searchString=${number}&morphology=on&pageNumber=1&sortDirection=false&recordsPerPage=_10&showLotsInfoHidden=false&sortBy=UPDATE_DATE&fz44=on&fz223=on&ppRf615=on&af=on&currencyIdGeneral=-1`
}

export function stoppedStageStatus() {
  return {
    phase: 'stage-stopped',
    day: '',
    done: 0,
    total: 0,
    note: 'Сайт закупок просит подтвердить, что это не робот',
    removed: 0,
    kept: 0,
    missed: 0,
    cellsDone: 0,
    cellsTotal: 0,
  }
}

export function stageStatus(plan: StagePlan, remaining: number, now: Date) {
  const done = plan.checked
  const total = done + remaining
  const phase = remaining > 0 ? 'stage' : done > 0 ? 'stage-done' : 'stage-empty'
  const note = phase === 'stage'
    ? stageEta(plan, remaining, now)
    : phase === 'stage-done'
      ? 'Проверка закончена'
      : 'Карточек без срока нет'
  return {
    phase,
    day: plan.current ? `извещение ${plan.current}` : 'ещё не начато',
    done,
    total,
    note,
    removed: plan.removed,
    kept: plan.kept,
    missed: plan.missed,
    cellsDone: done,
    cellsTotal: total,
  }
}

function stageEta(plan: StagePlan, remaining: number, now: Date) {
  const paceStart = plan.paceStartedAt ? Date.parse(plan.paceStartedAt) : (plan.startedAt ? Date.parse(plan.startedAt) : 0)
  const base = plan.paceStartedAt ? plan.paceBaseDone : 0
  const gained = plan.checked - base
  const elapsed = paceStart ? now.getTime() - paceStart : 0
  if (!paceStart || gained < 30 || elapsed < 2 * 60 * 1000) return 'Скорость ещё считается'
  return `около ${remainingLabel(remaining * (elapsed / gained))}`
}
