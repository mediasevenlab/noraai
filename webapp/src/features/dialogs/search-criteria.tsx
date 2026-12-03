import { useState } from 'react'

import { ChevronDownIcon, ChevronRightIcon } from '@/components/icons'

/** The archive filter, folded until the person opens it. */
export function SearchCriteriaBlock({ code }: { code: string }) {
  const [open, setOpen] = useState(false)
  const text = code.trim()
  return (
    <div className="my-3 border-y border-[var(--nora-border)]">
      <button
        aria-expanded={open}
        className="flex w-full items-center gap-3 py-2.5 text-left text-[14px] leading-5 font-medium text-[var(--nora-text)]"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <span className="min-w-0 flex-1">Критерии поиска</span>
        {open ? (
          <ChevronDownIcon className="size-4 shrink-0 text-[var(--nora-text-secondary)]" />
        ) : (
          <ChevronRightIcon className="size-4 shrink-0 text-[var(--nora-text-secondary)]" />
        )}
      </button>
      {open ? (
        <div className="flex flex-col gap-2 pb-3 text-[14px] leading-5 text-[var(--nora-text)]">
          {text.split(/\n{2,}/).map((part) => (
            <p key={part}>{part}</p>
          ))}
        </div>
      ) : null}
    </div>
  )
}
