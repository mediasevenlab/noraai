import { EisFailure } from '../domain/errors'
import { stageOfSearch, stagePageReady, type StagePlan } from '../domain/stage-sync'

const FAILURE_PAUSE_MS = 30_000
const STEP_PAUSE_MS = 1_000
const IDLE_PAUSE_MS = 60_000

type StageStore = {
  stagePlan(): StagePlan
  saveStagePlan(plan: StagePlan): void
  nextStageNumber(): string | null
  markStageSeen(number: string): void
  dropUndated(number: string): boolean
}

export function startStageSync(options: {
  store: StageStore
  download: (number: string, signal: AbortSignal) => Promise<string>
  now?: () => Date
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}) {
  const sleep = options.sleep ?? delay
  const controller = new AbortController()
  const task = run(controller.signal)
  return {
    stop() {
      controller.abort()
      return task.catch(() => undefined)
    },
  }

  async function run(signal: AbortSignal) {
    let plan = options.store.stagePlan()
    while (!signal.aborted) {
      const number = options.store.nextStageNumber()
      if (!number) {
        await sleep(IDLE_PAUSE_MS, signal)
        continue
      }
      plan = { ...plan, current: number }
      options.store.saveStagePlan(plan)
      try {
        const html = await options.download(number, signal)
        if (!stagePageReady(html)) throw new EisFailure('ЕИС сейчас не отвечает.')
        const outcome = stageOfSearch(html, number)
        if (outcome === 'closed' && options.store.dropUndated(number)) {
          plan = { ...plan, checked: plan.checked + 1, removed: plan.removed + 1 }
        } else if (outcome === 'closed') {
          options.store.markStageSeen(number)
          plan = { ...plan, checked: plan.checked + 1, missed: plan.missed + 1 }
        } else if (outcome === 'open') {
          options.store.markStageSeen(number)
          plan = { ...plan, checked: plan.checked + 1, kept: plan.kept + 1 }
        } else {
          options.store.markStageSeen(number)
          plan = { ...plan, checked: plan.checked + 1, missed: plan.missed + 1 }
        }
        options.store.saveStagePlan(plan)
        await sleep(STEP_PAUSE_MS, signal)
      } catch (error) {
        if (signal.aborted) return
        plan = { ...plan, failed: plan.failed + 1 }
        options.store.saveStagePlan(plan)
        console.error('Procurement stage was not read', number, error instanceof Error ? error.message : '')
        await sleep(FAILURE_PAUSE_MS, signal)
      }
    }
  }
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    }, { once: true })
  })
}
