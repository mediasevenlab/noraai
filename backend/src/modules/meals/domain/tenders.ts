export const TENDER_RULE =
  ' Кнопка закупок включена. Блок «Наши закупки» — извещения из скачанного архива. Если в блоке указаны компании, подбирай извещения под их описание и ключевые слова, а не под общие слова просьбы. Число в начале блока — сколько карточек нашлось. Если в последней реплике есть номер извещения, это новый запрос: ответь про эту карточку, даже если раньше искали другое. Если просят следующие, ещё, дальше или новые, продолжай прошлый поиск и не повторяй уже названные номера. Новый предмет вместо номера — тоже новый поиск, не продолжение. Сначала напиши, сколько карточек нашлось. Затем выведи не больше 20. Если в блоке уже есть ссылка Markdown, перенеси её в ответ как есть. Не выдумывай извещения вне блока. Если блок говорит, что карточки нет, так и скажи.'

export type ArchiveTenderNotice = {
  number: string
  law: string
  object: string
  customer: string
  price: string
  parsed: boolean
  snippet: string
  url?: string
}

const CHAT_CARDS = 12
const COMPANY_REVIEW = 20
/** One company search may send this many notices to the model. A larger archive stays unread. */
export const COMPANY_MODEL_LIMIT = 100
/** How many found notices one walk reads and can skip afterwards. */
export const ARCHIVE_REMEMBER = 20_000
export const REVIEW_ASK_MARK = '<!-- review-ask -->'

function folded(text: string) {
  return text.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е')
}

function wordStem(word: string) {
  if (word.length <= 4) return word
  return word.slice(0, Math.max(4, word.length - 2))
}

/** Which company phrases are visible in the title, customer, or snippet. */
export function tenderMatchReason(notice: ArchiveTenderNotice, phrases: readonly string[]) {
  const hay = folded(`${notice.object}\n${notice.customer}\n${notice.snippet}`)
  const hits = phrases.filter((phrase) => {
    const foldedPhrase = folded(phrase)
    if (foldedPhrase.length >= 3 && hay.includes(foldedPhrase)) return true
    const words = foldedPhrase.split(/\s+/).filter((word) => word.length >= 4)
    return words.length > 0 && words.every((word) => hay.includes(wordStem(word)))
  })
  if (hits.length > 0) {
    return `Почему подходит: в названии или фрагменте есть «${hits.slice(0, 2).join('», «')}».`
  }
  if (phrases.length > 0) {
    return 'Почему подходит: совпадение есть в полном тексте извещения, в коротком названии его не видно.'
  }
  return ''
}

export function archiveTenderBlock(input: {
  total: number
  notices: readonly ArchiveTenderNotice[]
  phrases?: readonly string[]
}) {
  const notices = input.notices.slice(0, CHAT_CARDS)
  if (notices.length === 0) {
    return input.total === 0
      ? 'По словам из запроса в скачанном архиве карточек нет.'
      : `По словам нашлось ${input.total}, но эта порция уже показана. Следующих в этой выборке нет.`
  }
  const phrases = input.phrases ?? []
  const cards = notices.map((notice, index) => {
    const reason = tenderMatchReason(notice, phrases)
    return [
      `**${index + 1}. ${notice.object}**`,
      `${notice.law} № ${notice.number}`,
      notice.customer ? `Заказчик: ${notice.customer}` : '',
      notice.price ? `Цена: ${notice.price}` : '',
      reason,
      noticeCardLinks(notice),
    ].filter(Boolean).join('\n\n')
  })
  return `По словам нашлось ${input.total}. Ниже ${notices.length} ближайших.\n\n${cards.join('\n\n---\n\n')}`
}

function quoteFit(body: string) {
  return body.split('\n').map((line) => (line.length > 0 ? `> ${line}` : '>')).join('\n')
}

function noticeCardLinks(notice: { number: string; parsed: boolean; url?: string }) {
  if (!notice.parsed) return 'Текст ещё разбирается, полная карточка недоступна.'
  const card = `[Открыть карточку](/app/procurements/${notice.number})`
  const url = notice.url?.trim()
  return url ? `${card}\n\n[Страница на zakupki.gov.ru](${url})` : card
}

export function asksForMore(text: string) {
  if (/[?？]|почему|зачем|какой|какая|какие|какое|сколько|расскаж|поясн|сравни|подробн/i.test(text)) return false
  return /следующ|продолж|(?:^|[^\p{L}\p{N}])(?:ещё|еще|другие|дальше|новые)(?:$|[^\p{L}\p{N}])/iu.test(text)
}

/** A short yes after the archive count. «Дай подходящие» is the question, not the answer. */
export function asksToReview(text: string) {
  const value = folded(text).trim()
  if (/[?？]/.test(value)) return false
  if (/(?:^|[^\p{L}\p{N}])(?:нет|не надо|не нужно|отмена|не разбирай)(?:$|[^\p{L}\p{N}])/u.test(value)) return false
  return /^(?:да|давай(?:те)?|ок|окей|хорошо|конечно|угу|ага|начинай|начни|разбирай|разбери|выполни|поехали|запускай|запусти|подтверждаю|можно|надо|нужно)(?:$|[^\p{L}\p{N}])/u.test(value)
}

export function asksToDecline(text: string) {
  const value = folded(text).trim()
  if (/[?？]/.test(value)) return false
  return /^(?:нет|не надо|не нужно|отмена|не разбирай)(?:$|[^\p{L}\p{N}])/u.test(value)
}

export function reviewPending(messages: readonly { role: string; text: string }[]) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (!message || message.role !== 'assistant') continue
    return /<!--\s*review-ask\s*-->/.test(message.text)
  }
  return false
}

/** The person wants every notice from the archive, not only the ones the model accepts. */
export function asksForAll(text: string) {
  const value = folded(text)
  if (/[?？]|почему|зачем|какой|какая|какие|какое|сколько|расскаж|поясн|сравни|подробн/.test(value)) return false
  if (/подходящ/.test(value) && !/найден/.test(value)) return false
  if (/все\s+найден|весь\s+архив|все\s+извещен|все\s+закупк|все\s+тендер|все\s+карточек|полн\w*\s+список|весь\s+список|все\s+что\s+нашл|все(?:\s+\d+)?\s+извещен/.test(value)) return true
  return /(?:дай|покаж|вывед|хочу|нужн)\w*\s+все(?:$|[^\p{L}\p{N}])/u.test(value)
}

/** Status line while the archive is reviewed one batch at a time. */
export function tenderProgress(done: number, total: number, elapsedMs = 0) {
  const safeDone = Math.max(0, Math.trunc(done))
  const safeTotal = Math.max(safeDone, Math.trunc(total))
  const percent = safeTotal === 0 ? 0 : Math.min(100, Math.round((safeDone / safeTotal) * 100))
  const left = Math.max(0, safeTotal - safeDone)
  const eta = safeDone > 0 && left > 0 && elapsedMs > 0
    ? `, примерно ${formatRemain((elapsedMs / safeDone) * left)}`
    : ''
  return `Проанализировала ${safeDone} из ${safeTotal} · ${percent}%${eta}`
}

function formatRemain(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds} с`
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} мин`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours} ч` : `${hours} ч ${rest} мин`
}

export type CompanySearchProfile = {
  name: string
  prompt: string
}

export type TenderJudge = {
  id: 'nora' | 'chatgpt' | 'gemini'
  name: string
  ready: boolean
  ask: (system: string, user: string, signal?: AbortSignal) => Promise<string>
}

function profileText(companies: readonly CompanySearchProfile[]) {
  return companies
    .map((company) => [company.name.trim(), company.prompt.trim()].filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n')
    .slice(0, 4000)
}

const SEARCH_LIMIT = 64

/** Short marks and spellings that must be searched as written when the card names them. */
const MARK_CODES = ['becu', 'alcu', 'брб2', 'бра7', 'кгд', 'кгну', 'вб-3', 'безыскров']

/** Ordinary words in a technology description. They do not open the archive. */
const NOISY_STEMS = [
  'химическ', 'полимерн', 'раствор', 'раство', 'основан', 'фундамент', 'усилен', 'закреплен',
  'давлени', 'минеральн', 'цементн', 'простран', 'трещин', 'скальн', 'песчан',
  'контакт', 'восстанов', 'снижен', 'заполн', 'выравнив', 'просадоч', 'карстов', 'водонасы',
  'напорн', 'нисходя', 'восходя', 'заполнит', 'однокомпон', 'двухкомпон', 'трехкомпон',
  'однораство', 'двухраство', 'техноген', 'водопрониц', 'стабилиз', 'просев',   'грунтов', 'уменьшен', 'масси', 'элемен', 'соста', 'колон', 'жидк', 'стек', 'метод',
]

const EXACT_NOISE = new Set(['заве', 'экра', 'сваи', 'подъ', 'плит', 'осад', 'крен', 'слаб', 'смол', 'пуст'])

/** Words that mean the company's own product, not the ordinary nouns in its catalog. */
const ANCHOR_HINTS = [
  'искробезопас',
  'взрывобезопас',
  'неискрящ',
  'безискров',
  'безыскров',
  'омеднен',
  'спредер',
  'спецгаз',
]

const STRONG_ANCHORS = [
  'искробезопас',
  'взрывобезопас',
  'неискрящ',
  'безискров',
  'безыскров',
  'омеднен',
]

/** Product stems the archive should recall. The model, not this list, decides which notices fit. */
const RECALL_HINTS = [
  ...ANCHOR_HINTS,
  'разгон',
  'фланц',
  'бронз',
  'плоскогуб',
  'длинногуб',
  'кусачк',
  'болторез',
  'зубил',
  'напильник',
  'наковальн',
  'кувалд',
  'серповид',
  'вентильн',
  'разводн',
  'крацов',
  'ножниц',
  'отверт',
  'клещ',
  'головк',
  'лопат',
  'молот',
  'топор',
  'щетк',
  'ключ',
  'ворот',
  'шила',
  'ножи',
  'ломы',
  'лом',
]

const RECALL_SKIP = new Set([
  'компан',
  'собствен',
  'линейк',
  'инструмен',
  'ручног',
  'заказч',
  'покупа',
  'заказыва',
  'изготовлен',
  'поставк',
  'описан',
  'номенклатур',
  'исполнен',
  'отдельн',
  'приспособлен',
  'механическ',
  'написа',
  'назван',
  'маркиров',
  'сертификац',
  'материа',
  'площадк',
  'количеств',
  'обязательн',
  'словам',
  'позиц',
  'котор',
])

function hintPresent(text: string, hint: string) {
  if (hint.length >= 6) return text.includes(hint)
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${hint}`, 'u').test(text)
}

function codePresent(text: string, code: string) {
  if (code.length >= 4) return text.includes(code)
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${code}(?:$|[^\\p{L}\\p{N}])`, 'u').test(text)
}

function genericStem(stem: string) {
  if (EXACT_NOISE.has(stem)) return true
  return NOISY_STEMS.some((prefix) => stem.startsWith(prefix) || prefix.startsWith(stem))
}

function recallSource(companies: readonly CompanySearchProfile[]) {
  return companies
    .map((company) => {
      const prompt = company.prompt.trim()
      const cut = folded(prompt).search(/не подходит/)
      const kept = cut === -1 ? prompt : prompt.slice(0, cut)
      return kept.trim() || company.name.trim()
    })
    .filter(Boolean)
    .join('\n')
}

/** Tool words that match thousands of ordinary notices. They do not open the archive on their own. */
const BROAD_STEMS = new Set([
  'ключ',
  'молот',
  'лопат',
  'ножи',
  'нож',
  'щетк',
  'клещ',
  'инструмен',
  'фланц',
  'головк',
  'ножниц',
  'отверт',
  'топор',
  'ломы',
  'лом',
  'ворот',
])

/** Tool names the catalog list does not already contain. */
const EXTRA_TOOLS = [
  'труборез',
  'гвоздодер',
  'кирк',
  'вороток',
  'клупп',
  'метчик',
  'плашк',
  'шабер',
  'зенков',
  'разверт',
  'пассатиж',
  'стриппер',
  'трубогиб',
]

export type CompanySearchPlan = {
  properties: string[]
  products: string[]
  broad: string[]
}

function planText(text: string): CompanySearchPlan {
  if (!text) return { properties: [], products: [], broad: [] }
  const properties = ANCHOR_HINTS.filter((hint) => hintPresent(text, hint))
  if (properties.includes('безискров') && !properties.includes('безыскров')) properties.push('безыскров')
  const hinted = RECALL_HINTS.filter((hint) => hintPresent(text, hint) && !properties.includes(hint) && (properties.length === 0 || !BROAD_STEMS.has(hint)))
  const codes = MARK_CODES.filter((code) => codePresent(text, code) && !properties.includes(code))
  if (properties.length === 0) {
    const stems: string[] = []
    for (const word of text.split(/[^\p{L}\p{N}]+/u)) {
      const stem = wordStem(word)
      if (stem.length < 4 || STOP_WORDS.has(stem) || RECALL_SKIP.has(stem) || genericStem(stem)) continue
      if (hinted.includes(stem) || stems.includes(stem)) continue
      stems.push(stem)
      if (stems.length >= SEARCH_LIMIT) break
    }
    return { properties, products: [...new Set([...hinted, ...codes, ...stems])].slice(0, SEARCH_LIMIT), broad: [] }
  }
  const covered = [...properties, ...hinted, ...codes]
  const extras = EXTRA_TOOLS.filter((tool) => hintPresent(text, tool) && !covered.some((item) => tool.startsWith(item) || item.startsWith(tool)))
  const products = [...hinted, ...codes, ...extras].slice(0, Math.max(0, SEARCH_LIMIT - properties.length))
  const broad = [...BROAD_STEMS].filter((stem) => hintPresent(text, stem)).sort((left, right) => left.localeCompare(right, 'ru'))
  return { properties, products, broad }
}

/** How the archive is opened. Each company is planned on its own, then the words are joined. */
export function companySearchPlan(companies: readonly CompanySearchProfile[]): CompanySearchPlan {
  const properties: string[] = []
  const products: string[] = []
  const broad: string[] = []
  for (const company of companies) {
    const plan = planText(folded(recallSource([company])))
    for (const word of plan.properties) if (!properties.includes(word)) properties.push(word)
    for (const word of plan.products) if (!properties.includes(word) && !products.includes(word)) products.push(word)
    for (const word of plan.broad) if (!broad.includes(word)) broad.push(word)
  }
  return { properties, products: products.slice(0, Math.max(0, SEARCH_LIMIT - properties.length)), broad }
}

/** Short stems for the archive. A prose card is not searched as its first sentences. */
export function companyRecallTerms(companies: readonly CompanySearchProfile[]) {
  const plan = companySearchPlan(companies)
  const terms = [...plan.properties, ...plan.products]
  if (terms.length > 0) return terms
  const name = tenderSearchQuery(companies.map((company) => company.name).join(' '))
  return name ? [name.slice(0, 40)] : []
}

function quotedWords(words: readonly string[]) {
  return words.map((word) => `«${word}»`).join(', ')
}

/** Plain explanation of the archive filter, before the model reads any notice. */
export function companyCriteriaText(companies: readonly CompanySearchProfile[]) {
  const plan = companySearchPlan(companies)
  const lines = [
    'Этап 1. Весь скачанный архив, по полному тексту извещения.',
    'Берём извещения, которые уже скачаны. Слово ищется по всему разобранному тексту, не только по заголовку, и по началу слова: «искробезопас» находит «искробезопасный».',
  ]
  if (plan.properties.length === 0 && plan.products.length === 0) {
    lines.push('По карточке не собралось ни одного слова, поэтому архив по словам не отфильтрован.')
    return lines.join('\n\n')
  }
  const used = new Set(companyRecallTerms(companies))
  const groups = companies.flatMap((company) => {
    const own = companyRecallTerms([company]).filter((term) => used.has(term))
    const ownBroad = companySearchPlan([company]).broad
    if (own.length === 0 && ownBroad.length === 0) return []
    return [{ name: company.name.trim() || 'Компания', terms: own, broad: ownBroad }]
  })
  for (const group of groups) {
    if (group.terms.length === 0) continue
    const who = groups.length === 1 ? 'по этой компании' : `по компании ${group.name}`
    lines.push(`В поиске ${who} участвуют все эти слова: ${quotedWords(group.terms)}. Извещение остаётся, если в полном тексте есть хотя бы одно из них.`)
  }
  for (const group of groups) {
    if (group.broad.length === 0) continue
    const whose = groups.length === 1 ? 'карточки' : `карточки ${group.name}`
    lines.push(`Слова ${whose} ${quotedWords(group.broad)} в этот список не входят: без свойства они есть в тысячах обычных закупок.`)
  }
  lines.push('Число в строке «В архиве …» — это сколько извещений осталось после этого этапа.')
  lines.push('Этап 2. Модель читает карточку извещения.')
  lines.push('По каждому извещению она видит, как называется закупка, кто заказчик, какая цена, и фрагменты текста, в которых нашлись слова карточки.')
  lines.push('Этап 3. Подходящие.')
  lines.push('Модель оставляет извещения, где предмет поставки совпадает с заданием компании, и коротко пишет, почему.')
  return lines.join('\n\n')
}

export function companyCriteriaSection(companies: readonly CompanySearchProfile[] | undefined) {
  if (!companies || companies.length === 0) return ''
  const text = companyCriteriaText(companies).trim()
  if (!text) return ''
  return `\n\n\`\`\`nora-criteria\n${text}\n\`\`\`\n`
}

/** Anchors a company card insists on. Ordinary catalog nouns do not open the pool by themselves. */
export function companyRequiredPhrases(companies: readonly CompanySearchProfile[]) {
  const text = folded(recallSource(companies))
  if (!text) return []
  const required = ANCHOR_HINTS.filter((hint) => hintPresent(text, hint))
  if (hintPresent(text, 'разгон') && hintPresent(text, 'фланц')) required.push('разгон фланц')
  return required
}

const TOOL_NOUNS = RECALL_HINTS.filter((hint) => !ANCHOR_HINTS.includes(hint) && hint !== 'разгон' && hint !== 'фланц' && hint !== 'бронз')

/** Put notices whose own text names the product ahead of a passing mention. */
export function rankCompanyNotices<T extends { object: string; snippet: string }>(
  notices: readonly T[],
  companies: readonly CompanySearchProfile[],
) {
  const source = folded(recallSource(companies))
  if (!ANCHOR_HINTS.some((hint) => hintPresent(source, hint))) return [...notices]
  const nouns = TOOL_NOUNS.filter((hint) => hintPresent(source, hint))
  return [...notices].sort((left, right) => companyNoticeScore(right, nouns) - companyNoticeScore(left, nouns))
}

function companyNoticeScore(notice: { object: string; snippet: string }, nouns: readonly string[]) {
  const text = folded(`${notice.object}\n${notice.snippet}`)
  const strong = STRONG_ANCHORS.some((hint) => text.includes(hint))
  const noun = text.includes('инструмент') || nouns.some((hint) => text.includes(hint))
  const brand = text.includes('спецгаз') && !text.includes('спецгазов') && !text.includes('газового оборудован')
  let score = 0
  if (strong && noun) score += 10
  else if (strong) score += 2
  if (brand && noun) score += 6
  else if (brand) score += 1
  if (text.includes('разгон') && text.includes('фланц')) score += 8
  return score
}

export const COMPANY_JUDGE_SYSTEM = [
  'Ты отбираешь извещения госзакупок по заданию компании.',
  'Верни только JSON {"picks":[{"number":"номер извещения","reason":"одна короткая фраза"}]}',
  'Бери извещение, если предмет поставки подходит заданию по смыслу, даже другими словами.',
  'Не бери то, что задание прямо исключает, и то, где нужный товар лишь упомянут среди чужого.',
  'Если извещение не подходит, не включай его в picks. Причина объясняет, почему извещение подходит, а не почему его надо отбросить.',
  'Не выдумывай номера. Если ничего не подходит, верни {"picks":[]}. Верни все подходящие, не больше 100.',
].join(' ')

export function companyJudgeUser(
  companies: readonly CompanySearchProfile[],
  notices: readonly ArchiveTenderNotice[],
  snippetLimit = 420,
) {
  const brief = companies
    .map((company) => [company.name.trim(), company.prompt.trim()].filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 4000)
  const lines = notices.slice(0, COMPANY_MODEL_LIMIT).map((notice, index) => {
    const snippet = notice.snippet.replace(/\s+/g, ' ').trim().slice(0, snippetLimit)
    return `${index + 1}. ${notice.number} | ${notice.object.slice(0, 140)} | ${notice.customer.slice(0, 80)} | ${snippet}`
  })
  return `Задание компании:\n${brief}\n\nИзвещения:\n${lines.join('\n')}`
}

export type TenderPick = { number: string; reason: string }

export function parseTenderPicks(text: string, allowed: ReadonlySet<string>) {
  const fromJson = readJsonPicks(text, allowed)
  if (fromJson) return fromJson
  const picks: TenderPick[] = []
  const add = (number: string, reason: string) => {
    if (!allowed.has(number) || picks.some((item) => item.number === number)) return
    picks.push({ number, reason: cleanReason(reason) || 'подходит по заданию компании' })
  }
  for (const match of text.matchAll(/"number"\s*:\s*"(\d{8,30})"\s*,\s*"reason"\s*:\s*"([^"\n]{3,200})"/g)) {
    add(match[1] ?? '', match[2] ?? '')
    if (picks.length === COMPANY_MODEL_LIMIT) break
  }
  if (picks.length > 0) return { ok: true as const, picks }
  for (const match of text.matchAll(/(\d{8,30})\s*[—–\-:]\s*([^\n]{3,200})/g)) {
    add(match[1] ?? '', match[2] ?? '')
    if (picks.length === COMPANY_MODEL_LIMIT) break
  }
  if (picks.length > 0) return { ok: true as const, picks }
  if (/подходящих нет|ничего не подход|не нашлось подходящих/i.test(text)) return { ok: true as const, picks }
  return { ok: false as const, picks }
}

function readJsonPicks(text: string, allowed: ReadonlySet<string>) {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as { picks?: unknown }
    if (!parsed || !Array.isArray(parsed.picks)) return null
    const picks: TenderPick[] = []
    for (const item of parsed.picks) {
      if (!item || typeof item !== 'object') continue
      const record = item as { number?: unknown; n?: unknown; reason?: unknown; why?: unknown }
      const number = String(record.number ?? record.n ?? '').replace(/\D/g, '')
      if (!allowed.has(number) || picks.some((pick) => pick.number === number)) continue
      picks.push({
        number,
        reason: cleanReason(String(record.reason ?? record.why ?? '')) || 'подходит по заданию компании',
      })
      if (picks.length === COMPANY_MODEL_LIMIT) break
    }
    return { ok: true as const, picks }
  } catch {
    return null
  }
}

function cleanReason(value: string) {
  return value.replace(/[«»"“”]/g, '').replace(/\s+/g, ' ').trim().slice(0, 180)
}

/** A reason that explains a rejection is not a fit, even if the model returned the number. */
export function acceptCompanyReason(reason: string) {
  const value = folded(reason)
  if (/не подходит|не является предметом|лишь упомянут/.test(value)) return false
  if (/спецгаз/.test(value) && !/спецгазов|газового оборудован/.test(value)) return true
  return !/обычн\p{L}* инструмент|не искробезопас|не взрывобезопас/u.test(value)
}

export function companyModelAllowance(alreadySeen: number) {
  const seen = Number.isFinite(alreadySeen) ? Math.max(0, Math.trunc(alreadySeen)) : 0
  return Math.max(0, COMPANY_MODEL_LIMIT - seen)
}

export function seenNoticeTrailer(numbers: readonly string[]) {
  const unique = [...new Set(numbers.filter((number) => /^\d{8,30}$/.test(number)))].slice(0, ARCHIVE_REMEMBER)
  if (unique.length === 0) return ''
  return `\n\n<!-- seen:${unique.join(',')} -->`
}

export function reviewOffer(input: {
  names: string
  found: number
  agent: 'nora' | 'gemini' | 'chatgpt'
  companies?: readonly CompanySearchProfile[]
}) {
  const head = input.names ? `Компании: ${input.names}.\n` : ''
  if (input.found <= 0) return `${head}По заданию компании в скачанном архиве извещений не нашлось.`
  const pace = input.agent === 'nora'
    ? 'Нора пройдёт весь список пачками по 20.'
    : input.agent === 'gemini'
      ? input.found > COMPANY_MODEL_LIMIT
        ? `Gemini за один раз смотрит не больше ${COMPANY_MODEL_LIMIT} извещений, чтобы при сбое не потратить токены на весь список. Дальше можно написать «продолжить».`
        : 'Gemini разберёт их за один раз.'
      : input.found > 20
        ? 'ChatGPT за один раз смотрит не больше 20 извещений. Дальше можно написать «продолжить».'
        : 'ChatGPT разберёт их за один раз.'
  return `${head}В архиве ${input.found} извещений по карточке. Разобрать их и оставить только подходящие? ${pace}\n\n${REVIEW_ASK_MARK}`
}

export function rememberedPicks(messages: readonly { role: string; text: string }[]) {
  const picks: TenderPick[] = []
  const seen = new Set<string>()
  for (const message of messages) {
    if (message.role !== 'assistant') continue
    for (const block of message.text.split(/\n---\n/)) {
      const number = block.match(/(?:№\s*|\/app\/procurements\/)(\d{8,30})/)?.[1]
      const reason = block.match(/Почему подходит:\s*([^\n]+)/)?.[1]?.trim()
      if (!number || !reason || seen.has(number)) continue
      seen.add(number)
      picks.push({ number, reason: cleanReason(reason) })
    }
  }
  return picks
}

export function missingAgentReply(agent: { id: string; name: string }) {
  if (agent.id === 'nora') return 'Локальная модель Нора сейчас не настроена, поэтому отобрать закупки по карточке не получится.'
  return `${agent.name} ещё не подключён: нет ключа API. Отбор закупок по карточке заработает после ключа. Пока можно включить Нору в разделе «ИИ агенты».`
}

export function companyTenderReply(input: {
  names: string
  found?: number
  left?: number
  reviewed: readonly ArchiveTenderNotice[]
  picks: readonly TenderPick[]
  unreadable?: boolean
  seenBefore?: number
  showAll?: boolean
  foundOnly?: boolean
  stepped?: boolean
  companies?: readonly CompanySearchProfile[]
}) {
  const head = input.names ? `Компании: ${input.names}.\n` : ''
  const criteria = companyCriteriaSection(input.companies)
  const found = input.found ?? 0
  const archiveLeft = input.left ?? 0
  const seenCount = (input.seenBefore ?? 0) + input.reviewed.length
  const modelLeft = Math.max(0, Math.min(archiveLeft, COMPANY_MODEL_LIMIT - seenCount))
  const held = Math.max(0, archiveLeft - modelLeft)
  const seen = seenNoticeTrailer(input.reviewed.map((notice) => notice.number))
  const byNumber = new Map(input.reviewed.map((notice) => [notice.number, notice]))
  const chosen = input.picks.flatMap((pick) => {
    const notice = byNumber.get(pick.number)
    return notice && acceptCompanyReason(pick.reason) ? [{ notice, reason: pick.reason }] : []
  })
  if (input.foundOnly && input.reviewed.length === 0) {
    if (found === 0) return `${head}По заданию компании в скачанном архиве подходящих извещений не нашлось.${criteria}`
    return `${head}В архиве ${found} извещений по карточке, но вывести их сейчас не получилось.${criteria}`
  }
  if (input.reviewed.length === 0) {
    if (found === 0) return `${head}По заданию компании в скачанном архиве подходящих извещений не нашлось.${criteria}`
    if (held > 0) {
      return `${head}В архиве ${found} извещений по карточке. Модель посмотрела ${seenCount} и остановилась: за один поиск ей отдаётся не больше ${COMPANY_MODEL_LIMIT}. Остальные ${held} ей не отправлялись.${criteria}`
    }
    return `${head}В архиве ${found} извещений по карточке. Все они уже просмотрены, дальше смотреть нечего.${criteria}`
  }
  const fit = input.unreadable
    ? 'Агент не смог разобрать выборку.'
    : input.foundOnly
      ? chosen.length === 0
        ? 'Ниже все найденные. Разбор ещё не запускался, поэтому зелёных карточек нет.'
        : `Ниже все найденные. Подходящие по уже сделанному разбору выделены: ${chosen.length}.`
      : input.showAll
        ? chosen.length === 0
          ? 'Подходящих нет. Ниже все просмотренные.'
          : `Подходят ${chosen.length}. Ниже все просмотренные, подходящие выделены.`
        : chosen.length === 0
          ? 'В этой пачке подходящих нет.'
          : `Подходят ${chosen.length}.`
  const opening = input.foundOnly
    ? [`В архиве ${found} извещений по карточке.`, fit].filter(Boolean).join(' ')
    : [
      found > 0 ? `В архиве ${found} извещений по карточке.` : '',
      input.seenBefore ? `Просмотрено ${input.reviewed.length}, всего за поиск ${seenCount}.` : `Просмотрено ${input.reviewed.length}.`,
      fit,
    ].filter(Boolean).join(' ')
  const closing = input.foundOnly
    ? archiveLeft > 0
      ? `Показаны первые ${input.reviewed.length}. Ещё ${archiveLeft} в этот ответ не поместились.`
      : ''
    : input.stepped && archiveLeft > 0
      ? `Ещё ${archiveLeft}. Напишите «продолжить», и разбор пойдёт дальше.`
      : modelLeft > 0
        ? held > 0
          ? `Модели можно отдать ещё ${modelLeft}. Остальные ${held} ей не отправляются, чтобы не тратить токены. Можно написать «продолжить».`
          : `Ещё не просмотрено ${modelLeft}. Можно написать «продолжить».`
        : held > 0
          ? `Модель смотрит не больше ${COMPANY_MODEL_LIMIT} извещений за поиск. Остальные ${held} ей не отправлялись.`
          : 'Это все извещения по карточке, дальше смотреть нечего.'
  const reasons = new Map(chosen.map((item) => [item.notice.number, item.reason]))
  const listed = input.showAll || input.foundOnly ? input.reviewed : chosen.map((item) => item.notice)
  const cards = listed.map((notice, index) => {
    const reason = reasons.get(notice.number) ?? ''
    const body = [
      `**${index + 1}. ${notice.object}**`,
      `${notice.law} № ${notice.number}`,
      notice.customer ? `Заказчик: ${notice.customer}` : '',
      notice.price ? `Цена: ${notice.price}` : '',
      reason ? `Почему подходит: ${reason}` : '',
      noticeCardLinks(notice),
    ].filter(Boolean).join('\n\n')
    return (input.showAll || input.foundOnly) && reason ? quoteFit(body) : body
  })
  const body = cards.length > 0 ? `\n\n${cards.join('\n\n---\n\n')}${closing ? `\n\n${closing}` : ''}` : closing ? `\n\n${closing}` : ''
  return `${head}${opening}${criteria}${body}${seen}`
}

export const COMPANY_TALK_SYSTEM = [
  'Ты ведёшь диалог о уже показанных закупках.',
  'Отвечай по карточкам и заданию компании из переписки. Не выдумывай номера, цены и заказчиков.',
  'Если спрашивают про карточку, отвечай по ней. Если просят следующую пачку, предложи написать «продолжить».',
  'Пиши коротко по-русски.',
].join(' ')

export function companyTalkBrief(
  companies: readonly CompanySearchProfile[],
  messages: readonly { role: string; text: string }[],
  question: string,
) {
  const brief = companies
    .map((company) => [company.name.trim(), company.prompt.trim()].filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 4000)
  const earlier = messages.slice(0, -1).slice(-8).map((message) => {
    const text = message.text.replace(/\n*<!--\s*seen:[0-9,]+\s*-->/g, '').replace(/\n*<!--\s*review-ask\s*-->/g, '').trim().slice(0, 2500)
    const who = message.role === 'assistant' ? 'Нора' : 'Пользователь'
    return text ? `${who}: ${text}` : ''
  }).filter(Boolean)
  return `Задание компании:\n${brief}\n\nПереписка:\n${earlier.join('\n\n')}\n\nНовый вопрос:\n${question.trim().slice(0, 1000)}`
}

export function shownNoticeNumbers(messages: readonly { role: string; text: string }[]) {
  const numbers = new Set<string>()
  for (const message of messages) {
    if (message.role !== 'assistant') continue
    for (const match of message.text.matchAll(/(?:№\s*|\/app\/procurements\/)(\d{10,})/g)) {
      const number = match[1]
      if (number) numbers.add(number)
    }
    for (const match of message.text.matchAll(/<!--\s*seen:([0-9,]+)\s*-->/g)) {
      for (const number of (match[1] ?? '').split(',')) {
        if (/^\d{8,30}$/.test(number)) numbers.add(number)
      }
    }
  }
  return [...numbers].slice(0, ARCHIVE_REMEMBER)
}

export function noticeNumbers(text: string) {
  return [...new Set([...text.matchAll(/\d{8,30}/g)].map((match) => match[0]))].slice(0, 8)
}

function asksForList(text: string) {
  return /тендер|закупк|извещен|подходящ/i.test(text)
    && /дай|найд|подбер|покаж|нужн|ищ|список|актуальн/i.test(text)
}

function hasShownList(messages: readonly { role: string; text: string }[]) {
  return messages.some((message) => message.role === 'assistant' && (/<!--\s*seen:/.test(message.text) || /\/app\/procurements\/\d{8,}/.test(message.text)))
}

/** A number starts a new lookup. «Следующие» keeps the earlier request and skips cards already shown. */
export function tenderTurn(
  messages: readonly { role: string; text: string }[],
  companies: readonly CompanySearchProfile[] = [],
) {
  const users = messages.filter((message) => message.role === 'user' && message.text.trim())
  const last = users.at(-1)?.text ?? ''
  const numbers = noticeNumbers(last)
  if (numbers.length > 0) return { terms: numbers, skip: [] as string[], source: last, exact: true, mode: 'exact' as const }
  const profile = profileText(companies)
  if (asksForAll(last)) {
    return {
      terms: profile ? companyRecallTerms(companies) : wordsOf(last),
      skip: [] as string[],
      source: profile ? `${profile}\n${last}`.slice(0, 4000) : last,
      exact: false,
      mode: 'all' as const,
    }
  }
  if (profile && reviewPending(messages) && asksToDecline(last)) {
    return { terms: [] as string[], skip: [] as string[], source: last, exact: false, mode: 'decline' as const }
  }
  if (profile && reviewPending(messages) && asksToReview(last)) {
    return {
      terms: companyRecallTerms(companies),
      skip: shownNoticeNumbers(messages),
      source: `${profile}\n${last}`.slice(0, 4000),
      exact: false,
      mode: 'review' as const,
    }
  }
  if (asksForMore(last)) {
    const earlier = [...users].reverse().find((message) => message.text !== last && !asksForMore(message.text))
    const earlierText = earlier?.text ?? ''
    const source = [profile, earlierText].filter(Boolean).join('\n') || last
    const terms = profile ? companyRecallTerms(companies) : wordsOf(source)
    return { terms, skip: shownNoticeNumbers(messages), source, exact: false, mode: 'more' as const }
  }
  if (profile && (reviewPending(messages) || hasShownList(messages)) && !asksForList(last)) {
    return { terms: [] as string[], skip: [] as string[], source: last, exact: false, mode: 'talk' as const }
  }
  if (profile) {
    return {
      terms: companyRecallTerms(companies),
      skip: [] as string[],
      source: `${profile}\n${last}`.slice(0, 4000),
      exact: false,
      mode: (asksForList(last) ? 'count' : 'search') as 'count' | 'search',
    }
  }
  return { terms: wordsOf(last), skip: [] as string[], source: last, exact: false, mode: 'search' as const }
}

function wordsOf(text: string) {
  return tenderSearchQuery(text).split(/\s+/).filter((word) => word.length >= 3).slice(0, 8)
}

export function fallbackTenderTerms(messages: readonly { role: string; text: string }[]) {
  const users = messages.filter((message) => message.role === 'user' && message.text.trim())
  const last = users.at(-1)?.text ?? ''
  const earlier = [...users].reverse().find((message) => !asksForMore(message.text))
  const source = asksForMore(last) ? earlier?.text || last : last
  return tenderSearchQuery(source).split(/\s+/).filter((word) => word.length >= 3).slice(0, 8)
}

const STOP_STEMS = [
  'найд',
  'показ',
  'тендер',
  'закупк',
  'повтор',
  'поиск',
  'иска',
  'ищи',
  'хоч',
  'нужн',
  'актуальн',
  'пожалуйст',
  'скаж',
  'откро',
  'подбер',
  'отбер',
  'подходящ',
  'список',
  'как',
  'есть',
  'сейчас',
  'ещ',
  'снова',
]

const STOP_WORDS = new Set([
  'мне',
  'на',
  'по',
  'для',
  'про',
  'о',
  'об',
  'от',
  'из',
  'с',
  'со',
  'к',
  'ко',
  'и',
  'или',
  'а',
  'же',
  'ли',
  'то',
  'это',
  'там',
  'тут',
  'в',
  'во',
  'у',
  'за',
  'до',
  'при',
  'над',
  'под',
  'без',
  'не',
  'ни',
  'да',
  'дай',
  'нет',
  'сайт',
  'сайта',
  'еис',
])

export type TenderNotice = {
  law: string
  status: string
  number: string
  object: string
  customer: string
  price: string
  deadline: string
  url: string
}

/** Words the public EIS search can use. Command chatter stays out of the query. */
export function tenderSearchQuery(text: string) {
  const words = text
    .replace(/[«»"“”]/g, ' ')
    .split(/[^\p{L}\p{N}-]+/u)
    .map((word) => word.trim())
    .filter((word) => {
      if (!word) return false
      const lower = word.toLocaleLowerCase('ru')
      if (STOP_WORDS.has(lower)) return false
      return !STOP_STEMS.some((stem) => lower.startsWith(stem) && lower.length <= stem.length + 6)
    })
  return words.join(' ').slice(0, 180)
}

function decodeHtml(value: string) {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, code: string) => {
      const value = Number(code)
      return Number.isFinite(value) ? String.fromCodePoint(value) : ''
    })
    .replace(/\s+/g, ' ')
    .trim()
}

function field(html: string, className: string) {
  const match = html.match(new RegExp(`<div class="[^"]*\\b${className}\\b[^"]*"[^>]*>([\\s\\S]*?)</div>`, 'i'))
  return match ? decodeHtml(match[1] ?? '') : ''
}

function afterTitle(html: string, title: string) {
  const match = html.match(new RegExp(`${title}[\\s\\S]{0,240}?data-block__value">([^<]+)`, 'i'))
  return match ? decodeHtml(match[1] ?? '') : ''
}

export function parseTenderSearch(html: string): TenderNotice[] {
  return html
    .split('search-registry-entry-block')
    .slice(1)
    .map((part): TenderNotice | null => {
      const href = part.match(/href="([^"]*common-info\.html\?regNumber=\d+)"/i)?.[1] ?? ''
      const number = href.match(/regNumber=(\d+)/)?.[1] ?? ''
      const object = field(part, 'registry-entry__body-value')
      if (!number || !object) return null
      const path = href.startsWith('http') ? href : `https://zakupki.gov.ru${href}`
      return {
        law: field(part, 'registry-entry__header-top__title'),
        status: field(part, 'registry-entry__header-mid__title'),
        number,
        object: object.slice(0, 300),
        customer: field(part, 'registry-entry__body-href'),
        price: field(part, 'price-block__value'),
        deadline: afterTitle(part, 'Окончание подачи заявок'),
        url: path,
      }
    })
    .filter((notice): notice is TenderNotice => notice !== null)
    .slice(0, 8)
}

export function formatTenderNotices(notices: readonly TenderNotice[], query: string) {
  const head = 'Только извещения ЕИС: 44-ФЗ, 223-ФЗ и ПП-615. Коммерческих площадок здесь нет.'
  if (notices.length === 0) {
    return `${head}\nПо запросу «${query}» на zakupki.gov.ru сейчас нет открытых извещений.`
  }
  const cards = notices.map((notice, index) => {
    const lines = [
      `${index + 1}. ${notice.object}`,
      [notice.law, notice.status].filter(Boolean).join(' · '),
      `№ ${notice.number}`,
      notice.customer ? `Заказчик: ${notice.customer}` : '',
      notice.price ? `Начальная цена: ${notice.price}` : '',
      notice.deadline ? `Окончание подачи: ${notice.deadline}` : '',
      notice.url ? `[Страница на zakupki.gov.ru](${notice.url})` : '',
    ]
    return lines.filter(Boolean).join('\n')
  })
  return `${head}\nПо запросу «${query}»:\n\n${cards.join('\n\n')}`
}
