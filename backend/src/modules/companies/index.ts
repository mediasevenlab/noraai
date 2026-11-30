import type { MiddlewareHandler } from 'hono'

import type { DbClient } from '../../db'
import type { AuthHttpEnv } from '../auth'
import { COMPANY_PROMPT_MODEL, COMPANY_PROMPT_SYSTEM, companyPromptUser, readCompanyPrompt } from './domain/prompt-rewrite'
import { createCompaniesService } from './application/companies'
import { createPrismaCompanyStore } from './infrastructure/company-store'
import { createCompanyRoutes } from './transport/routes'

export function createCompaniesModule(options: {
  db: DbClient
  requireAuth: MiddlewareHandler<AuthHttpEnv>
  rewritePrompt: (system: string, user: string, signal?: AbortSignal) => Promise<string>
}) {
  const service = createCompaniesService(createPrismaCompanyStore(options.db))
  return {
    routes: createCompanyRoutes({
      requireAuth: options.requireAuth,
      service,
      rewritePrompt: async (name, text, signal) => readCompanyPrompt(
        await options.rewritePrompt(COMPANY_PROMPT_SYSTEM, companyPromptUser(name, text), signal),
      ),
    }),
    profilesForChat: (userId: string, ids: readonly string[]) => service.profilesForChat(userId, ids),
  }
}

export { COMPANY_PROMPT_MODEL }
