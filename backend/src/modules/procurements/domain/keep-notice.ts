const NUMBER = /<(?:[\w]+:)?(?:purchaseNumber|registrationNumber)>(\d+)</
const DEADLINE = /<(?:[\w]+:)?(?:endDT|submissionCloseDateTime|applSubmisionEndDate)>([^<]+)</

export function readPackNotice(xml: string) {
  return {
    number: xml.match(NUMBER)?.[1] ?? '',
    deadline: xml.match(DEADLINE)?.[1]?.trim() ?? '',
  }
}

/** Days an undated notice can stay in chat before it is treated as finished. */
export const UNDATED_OPEN_DAYS = 90

/** Milliseconds of a deadline. Empty or unreadable values stay, so they come back as 0 and -1. */
export function deadlineMillis(deadline: string) {
  if (!deadline) return 0
  const russian = deadline.match(/^(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{2}):(\d{2}))?/)
  const parsed = russian
    ? Date.parse(`${russian[3]}-${russian[2]}-${russian[1]}T${russian[4] ?? '00'}:${russian[5] ?? '00'}:00+03:00`)
    : Date.parse(deadline)
  return Number.isFinite(parsed) ? parsed : -1
}

/** Chat keeps a future deadline, or an undated notice published inside the open window. */
export function chatStillOpen(now: Date) {
  const fresh = new Date(now.getTime() - UNDATED_OPEN_DAYS * 86_400_000)
  return {
    sql: `(
      (deadline_ms <= 0 OR deadline_ms >= $openMs)
      AND NOT (
        substr(deadline, 3, 1) = '.' AND substr(deadline, 6, 1) = '.'
        AND substr(deadline, 7, 4) || substr(deadline, 4, 2) || substr(deadline, 1, 2) < $openKey
      )
      AND NOT (deadline = '' AND published != '' AND published < $openDay)
    )`,
    params: {
      $openMs: now.getTime(),
      $openKey: now.toISOString().slice(0, 10).replace(/-/g, ''),
      $openDay: fresh.toISOString().slice(0, 10),
    },
  }
}

/** A notice without a readable deadline stays. A passed deadline is the closed one. */
export function keepOpen(deadline: string, now: Date) {
  const stamp = deadlineMillis(deadline)
  if (stamp <= 0) return true
  return stamp >= now.getTime()
}
