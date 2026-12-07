import type { MiddlewareHandler } from 'hono'

import type { AuthHttpEnv } from '../auth'
import { startAbsenceSync } from './application/absence-sync-loop'
import { startClosureSync } from './application/closure-sync-loop'
import { startPackSync } from './application/pack-sync-loop'
import { startStageSync } from './application/stage-sync-loop'
import { createProcurementListService } from './application/list-service'
import { createProcurementSampleService } from './application/sample-service'
import { EisFailure } from './domain/errors'
import { absenceStatus } from './domain/absence-sync'
import { closureStatus } from './domain/closure-sync'
import { stageSearchUrl, stageStatus } from './domain/stage-sync'
import { packActivity, packEta, PACK_KINDS, PACK_REGIONS } from './domain/pack-sync'
import { downloadRegionPack, downloadSampleNotice } from './infrastructure/eis-archive'
import { downloadOpenNotices, readPublicPage } from './infrastructure/eis-open-list'
import { openNoticeStore, startNoticeExpiry, startNoticeTextIndex } from './infrastructure/notice-store'
import { createProcurementRoutes } from './transport/routes'

const IDLE_SYNC = {
  running: false,
  phase: 'off',
  day: '',
  page: 0,
  queued: 0,
  saved: 0,
  failed: 0,
  zipBytes: 0,
  truncated: 0,
  dropped: 0,
  cellsDone: 0,
  cellsTotal: 0,
  eta: '',
  indexed: 0,
  sweepDone: 0,
  sweepTotal: 0,
  sweepNote: '',
  closure: {
    phase: 'off',
    day: '',
    done: 0,
    total: 0,
    note: '',
    removed: 0,
    cellsDone: 0,
    cellsTotal: 0,
  },
  absence: {
    phase: 'off',
    day: '',
    done: 0,
    total: 0,
    note: '',
    removed: 0,
    cellsDone: 0,
    cellsTotal: 0,
  },
  stage: {
    phase: 'off',
    day: '',
    done: 0,
    total: 0,
    note: '',
    removed: 0,
    kept: 0,
    missed: 0,
    cellsDone: 0,
    cellsTotal: 0,
  },
}

export function createProcurementsModule(options: {
  requireAuth: MiddlewareHandler<AuthHttpEnv>
  token?: string
  sync?: boolean
  dir?: string
}) {
  const service = createProcurementSampleService((signal) => {
    if (!options.token) throw new EisFailure('В backend/.env нет токена ЕИС.')
    return downloadSampleNotice(options.token, signal)
  })
  const list = createProcurementListService((signal) => downloadOpenNotices(signal))
  const store = options.sync && options.token ? openNoticeStore(options.dir || 'data/procurements') : null
  const running = store && options.token
    ? startPackSync({
        store,
        download: (cell, signal) => downloadRegionPack(options.token!, cell, signal),
      })
    : null
  const closing = store && options.token
    ? startClosureSync({
        store,
        download: (cell, signal) => downloadRegionPack(options.token!, cell, signal),
      })
    : null
  const absence = store && options.token
    ? startAbsenceSync({
        store,
        download: (cell, signal) => downloadRegionPack(options.token!, cell, signal),
      })
    : null
  const staging = store
    ? startStageSync({
        store,
        download: (number, signal) => {
          const url = stageSearchUrl(number)
          if (!url) throw new EisFailure('ЕИС сейчас не отвечает.')
          return readPublicPage(url, signal)
        },
      })
    : null
  const indexing = store ? startNoticeTextIndex(store) : null
  const expiry = store ? startNoticeExpiry(store) : null
  if (running) console.log('Procurement pack sync started')
  if (closing) console.log('Procurement closure sync started')
  if (absence) console.log('Procurement absence sync started')
  if (staging) console.log('Procurement stage sync started')
  const routes = createProcurementRoutes({
    requireAuth: options.requireAuth,
    service,
    list,
    sync: () => {
      if (!store) return IDLE_SYNC
      const plan = store.packPlan()
      const counts = store.counts()
      const progress = packEta(plan, new Date())
      const activity = packActivity(plan, new Date())
      return {
        running: true,
        phase: plan.phase === 'catalog' ? 'packs' : 'packs-daily',
        day: `${plan.day}, регион ${PACK_REGIONS[plan.regionIndex] ?? ''}, ${PACK_KINDS[plan.kindIndex]?.label ?? ''}`,
        page: plan.regionIndex,
        queued: counts.queued,
        saved: counts.saved,
        failed: plan.failed,
        zipBytes: counts.zipBytes,
        truncated: 0,
        dropped: plan.dropped,
        cellsDone: progress.done,
        cellsTotal: progress.total,
        eta: progress.eta,
        indexed: counts.indexed,
        sweepDone: activity.done,
        sweepTotal: activity.total,
        sweepNote: activity.note,
        closure: closureStatus(store.closurePlan(), new Date()),
        absence: absenceStatus(store.absencePlan(), new Date()),
        stage: stageStatus(store.stagePlan(), store.stageRemaining(), new Date()),
      }
    },
    saved: (page: number, raw: { text?: string; phrases?: readonly string[]; laws?: readonly string[]; rank?: boolean }) => store?.savedPage(page, raw) ?? { total: 0, page: 1, pageCount: 1, notices: [] },
    card: (number: string) => store?.noticeCard(number) ?? null,
  })
  return {
    ...routes,
    searchForChat: (phrases: readonly string[], skip: readonly string[], take?: number, required?: readonly string[]) => store?.chatMatches(phrases, skip, take, required) ?? { total: 0, notices: [] },
    dispose: async () => {
      await running?.stop()
      await closing?.stop()
      await absence?.stop()
      await staging?.stop()
      await indexing?.stop()
      await expiry?.stop()
      store?.close()
    },
  }
}
