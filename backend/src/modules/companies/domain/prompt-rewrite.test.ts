import { expect, test } from 'bun:test'

import { COMPANY_PROMPT_SYSTEM, readCompanyPrompt } from './prompt-rewrite'

test('a rewritten company prompt keeps the searchable words ahead of the exclusions', () => {
  expect(COMPANY_PROMPT_SYSTEM).toContain('Не подходит')
  const prompt = readCompanyPrompt('{"prompt":"Цементация грунтов, силикатизация, манжетная колонна.\\nНе подходит ремонт асфальта."}')
  expect(prompt.startsWith('Цементация')).toBe(true)
  expect(prompt.indexOf('Не подходит')).toBeGreaterThan(prompt.indexOf('силикатизация'))
})

test('an empty model answer is not saved as a company prompt', () => {
  expect(() => readCompanyPrompt('   ')).toThrow('Модель не собрала задание')
})
