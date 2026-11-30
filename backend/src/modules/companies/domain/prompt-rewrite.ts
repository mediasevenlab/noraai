import { COMPANY_PROMPT_MAX } from './company'

export const COMPANY_PROMPT_MODEL = 'gemini-4-carbon'

export const COMPANY_PROMPT_SYSTEM = [
  'Ты превращаешь свободный рассказ о компании в задание для поиска госзакупок.',
  'Верни только текст задания, без вступления и без кавычек.',
  'До первой строки «Не подходит» напиши только отличительные слова товара, технологии или марки. Архив ищет извещение, если в нём есть хотя бы одно из первых шестнадцати таких слов.',
  'Не ставь в эту часть общие слова: компания, поставка, работы, закупки, Россия, заказчик, материал, инструмент, если без них товар всё равно узнаётся.',
  'Со строки «Не подходит» перечисли, что нужно отбросить: чужой товар, соседнюю технологию, поставку не того назначения. Эти строки архив уже не ищет, их читает модель при отборе.',
  'Если в рассказе есть искробезопасный, взрывобезопасный, неискрящий, омеднённый инструмент или марка СПЕЦГАЗ, эти слова оставь в первой части.',
  'Не добавляй товары и запреты, которых нет в рассказе.',
  'Пиши задание по-русски и уложись в 4000 знаков.',
  'Верни только JSON {"prompt":"текст задания"}.',
].join(' ')

export function companyPromptUser(name: string, text: string) {
  const title = name.trim()
  return `${title ? `Название: ${title}\n` : ''}Рассказ:\n${text.trim()}`
}

export function readCompanyPrompt(text: string) {
  const raw = text.trim().replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/i, '').trim()
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  let prompt = raw
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1)) as { prompt?: unknown }
      if (typeof parsed.prompt === 'string') prompt = parsed.prompt
    } catch {
      prompt = raw
    }
  }
  const clean = prompt.replace(/\r\n/g, '\n').trim().slice(0, COMPANY_PROMPT_MAX)
  if (clean.length < 20) throw new Error('Модель не собрала задание для поиска')
  return clean
}
