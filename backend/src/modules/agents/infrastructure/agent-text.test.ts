import { expect, test } from 'bun:test'

import { geminiGeneration } from './agent-text'

test('a company prompt rewrite can skip thinking while the judge keeps it', () => {
  expect(geminiGeneration('gemini-4-carbon').thinkingConfig.thinkingBudget).toBe(4096)
  expect(geminiGeneration('gemini-4-carbon').maxOutputTokens).toBe(8192)
  expect(geminiGeneration('gemini-2.5-flash').thinkingConfig.thinkingBudget).toBe(0)
  const rewrite = geminiGeneration('gemini-4-carbon', { thinkingBudget: 0, maxOutputTokens: 2048 })
  expect(rewrite.thinkingConfig.thinkingBudget).toBe(0)
  expect(rewrite.maxOutputTokens).toBe(2048)
})
