import { useState } from 'react'

import { ChevronDownIcon, ChevronUpIcon } from '@/components/icons'

/** The archive filter, folded until the person opens it. */
export function SearchCriteriaBlock({ code }: { code: string }) {
  const [open, setOpen] = useState(false)
  const text = code.trim()
  return (
    <div className={open ? 'my-2 border-l-2 border-[#1d4ed8] bg-[#e8f1ff] px-3 py-1 text-[#1d4ed8]' : 'my-2'}>
      <button
        aria-expanded={open}
        className="inline-flex items-center gap-1 py-1 text-left text-[14px] leading-5 font-medium text-[#1d4ed8]"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <span>Критерии поиска</span>
        {open ? <ChevronUpIcon className="size-4 shrink-0" /> : <ChevronDownIcon className="size-4 shrink-0" />}
      </button>
      {open ? (
        <div className="flex flex-col gap-2 pb-1 text-[14px] leading-5">
          {text.split(/\n{2,}/).map((part) => (
            <p key={part}>{part}</p>
          ))}
        </div>
      ) : null}
    </div>
  )
}
