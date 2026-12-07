import { advanceAbsence, absenceCell, absenceToRun, type AbsencePlan } from '../domain/absence-sync'
import { closureNumbers } from '../domain/closure-sync'

const WIDTH = 3
const FAILURE_PAUSE_MS = 30_000
const STEP_PAUSE_MS = 1_000

type AbsenceFile = { name: string; xml: string }

type AbsenceStore = {
  absencePlan(): AbsencePlan
  saveAbsencePlan(plan: AbsencePlan): void
  dropUndated(number: string): boolean
}

export function startAbsenceSync(options: {
  store: AbsenceStore
  download: (cell: ReturnType<typeof absenceCell>, signal: AbortSignal) => Promise<AbsenceFile[]>
  now?: () => Date
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}) {
  const now = options.now ?? (() => new Date())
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
    let plan = options.store.absencePlan()
    while (!signal.aborted) {
      const reading = absenceToRun(plan, now())
      if (!reading) {
        await sleep(60_000, signal)
        continue
      }
      const batch: ReturnType<typeof absenceCell>[] = []
      let cursor = reading
      while (batch.length < WIDTH && cursor.phase === 'catalog') {
        batch.push(absenceCell(cursor))
        cursor = advanceAbsence(cursor, now())
      }
      let failed = false
      let removed = cursor.removed
      let failures = cursor.failed
      const results = await Promise.all(batch.map(async (cell) => {
        try {
          return { cell, files: await options.download(cell, signal), error: '' }
        } catch (error) {
          if (signal.aborted) throw error
          return { cell, files: [] as AbsenceFile[], error: error instanceof Error ? error.message : 'ЕИС не отдала архив.' }
        }
      }))
      for (const result of results) {
        if (result.error) {
          failed = true
          failures += 1
          console.error('Procurement absence pack was not read', result.cell.day, result.cell.region, result.error)
          continue
        }
        for (const file of result.files) {
          for (const number of closureNumbers(file.xml)) {
            if (options.store.dropUndated(number)) removed += 1
          }
        }
      }
      plan = { ...cursor, removed, failed: failures }
      options.store.saveAbsencePlan(plan)
      if (removed > cursor.removed) console.log('Procurement absence removed undated notices', removed - cursor.removed)
      await sleep(failed ? FAILURE_PAUSE_MS : STEP_PAUSE_MS, signal)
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
