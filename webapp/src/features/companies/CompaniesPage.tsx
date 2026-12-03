import { useEffect, useState } from 'react'
import type { UserDto } from '@web-app-demo/contracts'

import { Loader2Icon } from '@/components/icons'
import { SettingsCanvas, SettingsEntry } from '@/components/settings-canvas'
import { Switch } from '@/components/ui/switch'
import { useAuth } from '@/features/auth'

import { createCompany, deleteCompany, loadCompanies, rewriteCompanyPrompt, updateCompany, type Company } from './api'
import { notifyCompanyCatalog } from './selection'

export function CompaniesPage({ user }: { user: UserDto }) {
  const transport = useAuth().transport
  const [companies, setCompanies] = useState<Company[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    loadCompanies(transport)
      .then((result) => {
        if (!current) return
        setCompanies(result.companies)
        setLoaded(true)
      })
      .catch((reason: unknown) => {
        if (!current) return
        setLoaded(true)
        setError(reason instanceof Error ? reason.message : 'Не удалось открыть компании')
      })
    return () => {
      current = false
    }
  }, [transport])

  function replace(next: Company) {
    setCompanies((current) => current.map((company) => company.id === next.id ? next : company))
    notifyCompanyCatalog()
  }

  async function add() {
    setError('')
    setPending(true)
    try {
      const company = await createCompany(transport, 'Новая компания')
      setCompanies((current) => [...current, company])
      setOpenId(company.id)
      notifyCompanyCatalog()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось добавить компанию')
    } finally {
      setPending(false)
    }
  }

  const opened = companies.find((company) => company.id === openId) ?? null

  return (
    <SettingsCanvas
      actions={(
        <button
          className="inline-flex h-8 items-center rounded-full border border-border bg-card px-3 text-[13px] font-medium text-foreground disabled:opacity-60"
          disabled={pending}
          type="button"
          onClick={() => void add()}
        >
          Добавить
        </button>
      )}
      description="Описание и ключевые слова, по которым в диалоге ищутся подходящие закупки."
      eyebrow="Аккаунт"
      meta={user.email}
      phoneSheet
      showJumpLink={false}
      showMobileTitle
      title="Компании"
    >
      <SettingsEntry
        description="Включённая компания появляется в кнопке закупок. Нажмите карточку, чтобы переименовать её и записать описание."
        hideTitleOnMobile={false}
        controlsClassName="px-4 py-4"
        title="Карточки"
      >
        {error ? <p className="mb-3 text-[13px] text-[var(--nora-error)]">{error}</p> : null}
        {!loaded ? (
          <p className="font-[family-name:var(--nora-font)] text-[13px] leading-5 text-[var(--nora-text-secondary)]">
            Открываю компании…
          </p>
        ) : companies.length === 0 ? (
          <p className="font-[family-name:var(--nora-font)] text-[13px] leading-5 text-[var(--nora-text-secondary)]">
            Пока нет компаний.
          </p>
        ) : (
          <ul className="flex flex-col">
            {companies.map((company) => (
              <li key={company.id} className="flex items-center gap-4 border-t border-[var(--nora-divider)] py-3 first:border-t-0 first:pt-1 last:pb-1">
                <button
                  className="min-w-0 flex-1 py-1.5 text-left"
                  data-text-button=""
                  type="button"
                  onClick={() => setOpenId(company.id)}
                >
                  <div className="truncate font-[family-name:var(--nora-font)] text-[13px] font-medium leading-5 text-[var(--nora-text)]">
                    {company.name}
                  </div>
                  <div className="mt-1 truncate font-[family-name:var(--nora-font)] text-[12px] leading-5 text-[var(--nora-text-tertiary)]">
                    {company.prompt.trim() || 'Описание не заполнено'}
                  </div>
                </button>
                <Switch
                  aria-label={company.enabled ? `Выключить ${company.name}` : `Включить ${company.name}`}
                  checked={company.enabled}
                  onCheckedChange={(enabled) => {
                    const previous = company.enabled
                    replace({ ...company, enabled })
                    void updateCompany(transport, company.id, { enabled }).catch((reason: unknown) => {
                      replace({ ...company, enabled: previous })
                      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить')
                    })
                  }}
                />
              </li>
            ))}
          </ul>
        )}
      </SettingsEntry>
      {opened ? (
        <CompanyDialog
          company={opened}
          onClose={() => setOpenId(null)}
          onDelete={() => {
            const id = opened.id
            const snapshot = companies
            setCompanies((current) => current.filter((company) => company.id !== id))
            setOpenId(null)
            notifyCompanyCatalog()
            void deleteCompany(transport, id).catch((reason: unknown) => {
              setCompanies(snapshot)
              setError(reason instanceof Error ? reason.message : 'Не удалось удалить')
            })
          }}
          onRewrite={async (name, text) => {
            const result = await rewriteCompanyPrompt(transport, name, text)
            return result.prompt
          }}
          onSave={async (patch) => {
            const saved = await updateCompany(transport, opened.id, patch)
            replace(saved)
            setOpenId(null)
          }}
        />
      ) : null}
    </SettingsCanvas>
  )
}

function CompanyDialog({
  company,
  onClose,
  onDelete,
  onRewrite,
  onSave,
}: {
  company: Company
  onClose: () => void
  onDelete: () => void
  onRewrite: (name: string, text: string) => Promise<string>
  onSave: (patch: { name: string; prompt: string }) => Promise<void>
}) {
  const [name, setName] = useState(company.name)
  const [prompt, setPrompt] = useState(company.prompt)
  const [pending, setPending] = useState(false)
  const [rewriting, setRewriting] = useState(false)
  const [waited, setWaited] = useState(0)
  const [error, setError] = useState('')

  async function save() {
    setError('')
    setPending(true)
    try {
      await onSave({ name, prompt })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить')
      setPending(false)
    }
  }

  useEffect(() => {
    if (!rewriting) return
    const timer = window.setInterval(() => setWaited((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [rewriting])

  async function rewrite() {
    setWaited(0)
    setError('')
    setRewriting(true)
    try {
      setPrompt(await onRewrite(name, prompt))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось преобразовать описание')
    } finally {
      setRewriting(false)
    }
  }

  const busy = pending || rewriting

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center" onMouseDown={onClose}>
      <div
        className="flex h-[min(88vh,48rem)] w-full max-w-lg flex-col rounded-2xl bg-[var(--nora-panel)] p-4 shadow-lg"
        role="dialog"
        aria-modal="true"
        aria-busy={rewriting}
        aria-labelledby="company-dialog-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id="company-dialog-title" className="font-heading text-[20px] font-bold tracking-[-0.02em]">Компания</h2>
        <label className="mt-4 block font-[family-name:var(--nora-font)] text-[13px] font-medium" htmlFor="company-name">
          Название
        </label>
        <input
          id="company-name"
          className="mt-1 h-10 w-full rounded-xl bg-[var(--nora-inset)] px-3 text-[16px] outline-none lg:text-[13px]"
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <label className="mt-3 block font-[family-name:var(--nora-font)] text-[13px] font-medium" htmlFor="company-prompt">
          Описание и ключевые слова
        </label>
        <textarea
          id="company-prompt"
          className="mt-1 min-h-0 w-full flex-1 resize-none rounded-xl bg-[var(--nora-inset)] px-3 py-2 text-[16px] leading-5 outline-none lg:text-[13px]"
          maxLength={4000}
          placeholder="Расскажите о компании своими словами. Кнопка «Преобразовать» соберёт из этого задание для поиска."
          value={prompt}
          readOnly={rewriting}
          onChange={(event) => setPrompt(event.target.value)}
        />
        {rewriting ? (
          <p className="mt-2 text-[13px] text-[var(--nora-text-secondary)]">Собираю задание для поиска · {waited} с</p>
        ) : null}
        {error ? <p className="mt-2 text-[13px] text-[var(--nora-error)]">{error}</p> : null}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <button className="text-[13px] text-[var(--nora-error)]" disabled={busy} type="button" onClick={onDelete}>
            Удалить
          </button>
          <div className="flex flex-wrap gap-2">
            <button
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-[13px] disabled:opacity-60"
              disabled={busy || prompt.trim().length === 0}
              type="button"
              onClick={() => void rewrite()}
            >
              {rewriting ? <Loader2Icon className="size-3.5 animate-spin" /> : null}
              {rewriting ? 'Преобразую…' : 'Преобразовать'}
            </button>
            <button className="h-8 rounded-full px-3 text-[13px]" type="button" onClick={onClose}>Закрыть</button>
            <button
              className="h-8 rounded-full bg-[var(--nora-text)] px-3 text-[13px] text-[var(--nora-panel)] disabled:opacity-60"
              disabled={busy || name.trim().length === 0}
              type="button"
              onClick={() => void save()}
            >
              Сохранить
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
