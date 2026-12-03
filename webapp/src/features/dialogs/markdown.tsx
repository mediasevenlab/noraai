import {
  MarkdownTextPrimitive,
  type CodeHeaderProps,
} from '@assistant-ui/react-markdown'
import {
  Children,
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type JSX,
  type ReactElement,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import type { Options } from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import 'katex/dist/katex.min.css'

import { FileTypeIcon } from '@/components/file-type-icon'
import { CheckIcon, CopyIcon, Maximize2Icon, XIcon } from '@/components/icons'
import { useAuth } from '@/features/auth'
import { cn } from '@/lib/utils'

import { DiskTreeBlock } from './disk-tree'
import { SearchCriteriaBlock } from './search-criteria'
import { prepareDialogMarkdown } from './markdown-prepare'
import { bannerSpans, sheetColumnWidths, tableHeading } from './table-layout'

const remarkPlugins: Options['remarkPlugins'] = [
  remarkGfm,
  [remarkMath, { singleDollarTextMath: true }],
]
const rehypePlugins: Options['rehypePlugins'] = [
  [rehypeKatex, { throwOnError: false, strict: 'ignore' }],
]

type MarkdownTag<Tag extends keyof JSX.IntrinsicElements> = ComponentPropsWithoutRef<Tag> & {
  node?: unknown
}

function withoutNode<Tag extends keyof JSX.IntrinsicElements>({
  node: _node,
  ...props
}: MarkdownTag<Tag>) {
  return props
}

const cellClass = 'border-r border-b border-[var(--nora-border)] px-3 py-2 align-top'

const ModalCellClip = createContext(false)
const SchemeLayout = createContext<'single' | 'row'>('single')

function DialogCell({
  tag: Tag,
  className,
  children,
  ...props
}: {
  tag: 'th' | 'td'
  className: string
  children?: ReactNode
} & Omit<MarkdownTag<'td'>, 'children' | 'className'>) {
  const clip = useContext(ModalCellClip)
  if (!clip) return <Tag className={className} {...props}>{children}</Tag>
  const parts = Children.toArray(children)
  const handle = parts.filter(
    (part) => isValidElement(part) && (part.props as { 'data-col-resize'?: boolean })['data-col-resize'],
  )
  const body = parts.filter((part) => !handle.includes(part))
  return (
    <Tag className={`${className} relative min-w-0 overflow-hidden`} {...props}>
      <div className="max-w-full" style={{ overflowWrap: 'break-word' }}>
        {body}
      </div>
      {handle}
    </Tag>
  )
}

function nodeText(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeText).join('')
  if (isValidElement(node)) return nodeText((node.props as { children?: ReactNode }).children)
  return ''
}

function rowCells(row: ReactElement) {
  return Children.toArray((row.props as { children?: ReactNode }).children).filter(isValidElement)
}

const CHAT_TABLE_ROWS = 14

function clipTable(children: ReactNode, limit: number) {
  let seen = 0
  let hidden = 0
  const walk = (node: ReactNode): ReactNode =>
    Children.map(node, (child) => {
      if (!isValidElement(child)) return child
      if (child.type === 'tr') {
        seen += 1
        if (seen > limit) {
          hidden += 1
          return null
        }
        return child
      }
      const nested = (child.props as { children?: ReactNode }).children
      if (nested == null) return child
      return cloneElement(child as ReactElement<{ children?: ReactNode }>, {}, walk(nested))
    })
  const node = walk(children)
  return { node, hidden }
}

function tableRows(children: ReactNode) {
  const rows: ReactElement[] = []
  const visit = (node: ReactNode) => {
    Children.forEach(node, (child) => {
      if (!isValidElement(child)) return
      if (child.type === 'tr') rows.push(child)
      else visit((child.props as { children?: ReactNode }).children)
    })
  }
  visit(children)
  return rows
}

function withSpans(children: ReactNode, columns: number): ReactNode {
  const visit = (node: ReactNode): ReactNode =>
    Children.map(node, (child) => {
      if (!isValidElement(child)) return child
      if (child.type !== 'tr') {
        const nested = (child.props as { children?: ReactNode }).children
        return nested ? cloneElement(child, {}, visit(nested)) : child
      }
      const cells = rowCells(child)
      const texts = cells.map((cell) => nodeText((cell.props as { children?: ReactNode }).children))
      const spans = bannerSpans(texts, columns)
      if (!spans) return child
      const kept = cells.slice(0, spans.length).map((cell, index) => {
        const span = spans[index] ?? 1
        return span > 1
          ? cloneElement(cell as ReactElement<{ colSpan?: number }>, { colSpan: span })
          : cell
      })
      return cloneElement(child, {}, kept)
    })
  return visit(children)
}

function withResizeHandles(
  children: ReactNode,
  beginResize: (column: number, clientX: number) => void,
): ReactNode {
  const visit = (node: ReactNode): ReactNode =>
    Children.map(node, (child) => {
      if (!isValidElement(child)) return child
      if (child.type !== 'tr') {
        const nested = (child.props as { children?: ReactNode }).children
        return nested ? cloneElement(child, {}, visit(nested)) : child
      }
      let column = 0
      const cells = rowCells(child).map((cell) => {
        const span = Number((cell.props as { colSpan?: number }).colSpan ?? 1)
        const index = column
        column += span
        if (span !== 1) return cell
        const props = cell.props as { children?: ReactNode }
        return cloneElement(
          cell,
          {},
          props.children,
          <span
            aria-hidden
            data-col-resize
            className="absolute top-0 right-0 z-10 h-full w-2 cursor-col-resize"
            onMouseDown={(event) => {
              event.preventDefault()
              event.stopPropagation()
              beginResize(index, event.clientX)
            }}
          />,
        )
      })
      return cloneElement(child, {}, cells)
    })
  return visit(children)
}

function DialogTable({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [widths, setWidths] = useState<number[]>([])
  const closeRef = useRef<HTMLButtonElement>(null)
  const drag = useRef<{ column: number; x: number; width: number } | null>(null)

  const rows = tableRows(children)
  const columns = Math.max(1, ...rows.map((row) => rowCells(row).length))
  const preview = clipTable(children, CHAT_TABLE_ROWS)
  const chatBody = withSpans(preview.node, columns)
  const matrix = rows.map((row) => rowCells(row).map((cell) => nodeText(cell)))
  const title = tableHeading(matrix)

  const openViewer = () => {
    setWidths(sheetColumnWidths(matrix))
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    const onMove = (event: MouseEvent) => {
      const active = drag.current
      if (!active) return
      const next = Math.max(36, active.width + event.clientX - active.x)
      setWidths((current) => current.map((value, index) => (index === active.column ? next : value)))
    }
    const onUp = () => {
      drag.current = null
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [open])

  const beginResize = (column: number, clientX: number) => {
    drag.current = { column, x: clientX, width: widths[column] ?? 80 }
  }
  const tableWidth = widths.reduce((sum, width) => sum + width, 0)

  return (
    <div className="my-3 max-w-full">
      <div className="mb-1.5 flex justify-end">
        <button
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 font-[family-name:var(--nora-font)] text-[13px] leading-none text-[var(--nora-text-secondary)] transition-colors hover:bg-[var(--nora-input-bg)] hover:text-[var(--nora-text)]"
          type="button"
          onClick={openViewer}
        >
          <Maximize2Icon className="size-3.5" />
          Открыть
        </button>
      </div>
      <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--nora-border)]">
        <table className="w-max min-w-full border-separate border-spacing-0 text-left text-[13px] leading-5 [&_td]:min-w-[4.5rem] [&_td]:whitespace-nowrap [&_th]:min-w-[4.5rem] [&_th]:whitespace-nowrap [&_tbody_tr:last-child>*]:border-b-0 [&_tr>*:last-child]:border-r-0">
          {chatBody}
        </table>
      </div>
      {preview.hidden > 0 ? (
        <p className="mt-1 font-[family-name:var(--nora-font)] text-[12px] leading-4 font-normal text-[var(--nora-text-secondary)]">
          В чате первые строки. Весь лист открывается кнопкой выше.
        </p>
      ) : null}
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div className="fixed inset-0 z-[70] bg-black/40 p-3 md:p-5" role="presentation">
              <div
                aria-label={title}
                aria-modal="true"
                className="flex h-full min-h-0 w-full flex-col overflow-hidden rounded-lg bg-[var(--nora-modal)] text-[var(--nora-text)] shadow-[var(--nora-shadow-modal)]"
                role="dialog"
              >
                <div className="flex shrink-0 items-center gap-2 border-b border-[var(--nora-border)] px-3 py-2.5">
                  <FileTypeIcon name="sheet.xlsx" />
                  <span className="min-w-0 flex-1 truncate font-[family-name:var(--nora-font)] text-[12px] leading-4 font-normal">
                    {title}
                  </span>
                  <button
                    ref={closeRef}
                    aria-label="Закрыть"
                    className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-[var(--nora-surface)] text-[var(--nora-text-secondary)] hover:text-[var(--nora-text)]"
                    type="button"
                    onClick={() => setOpen(false)}
                  >
                    <XIcon className="size-4" />
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-auto bg-[#ececec]">
                  <div className="mx-auto my-4 w-max min-w-[calc(100%-32px)] bg-white px-6 py-6 shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
                  <table
                    className="border-separate border-spacing-0 text-left text-[13px] leading-5 [&_tr:first-child>*]:border-t [&_tr>*:first-child]:border-l"
                    style={{ width: tableWidth || undefined, tableLayout: 'fixed' }}
                  >
                    <ModalCellClip.Provider value={true}>
                      <colgroup>
                        {widths.map((width, index) => (
                          <col
                            key={index}
                            style={{ width }}
                          />
                        ))}
                      </colgroup>
                      {withResizeHandles(withSpans(children, columns), beginResize)}
                    </ModalCellClip.Provider>
                  </table>
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}

function DialogCodeHeader({ language, code }: CodeHeaderProps) {
  const [copied, setCopied] = useState(false)

  return (
    <div className="flex items-center justify-between gap-3 border-b border-[var(--nora-border)] px-3 py-1.5 text-[12px] leading-4 text-[var(--nora-text-secondary)]">
      <span>{language || 'код'}</span>
      <button
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-[var(--nora-input-bg)] hover:text-[var(--nora-text)]"
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(code).then(() => {
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1500)
          })
        }}
      >
        {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
        {copied ? 'Скопировано' : 'Копировать'}
      </button>
    </div>
  )
}

function schemeSource(node: ReactNode) {
  if (!isValidElement(node)) return ''
  const src = (node.props as { src?: unknown }).src
  return typeof src === 'string' && src.startsWith('/api/users/me/knowledge-schemes/') ? src : ''
}

function SchemeBlock({ children }: { children?: ReactNode }) {
  const parts = Children.toArray(children).filter((child) => typeof child !== 'string' || child.trim())
  const schemes = parts.filter((child) => schemeSource(child))
  if (schemes.length === 0 || schemes.length !== parts.length) return <p>{children}</p>
  if (schemes.length === 1) {
    return (
      <SchemeLayout.Provider value="single">
        <div className="mb-3 max-w-full">{schemes}</div>
      </SchemeLayout.Provider>
    )
  }
  return (
    <SchemeLayout.Provider value="row">
      <div className="mb-3 flex w-full min-w-0 max-w-full items-stretch gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain pb-1">
        {schemes}
      </div>
    </SchemeLayout.Provider>
  )
}

function SchemeImage({ src, alt }: { src: string; alt: string }) {
  const auth = useAuth()
  const row = useContext(SchemeLayout) === 'row'
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    let objectUrl = ''
    void (async () => {
      try {
        const response = await auth.transport.raw(src)
        if (cancelled) return
        const blob = await response.blob()
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [auth.transport, src])
  if (!url) {
    if (failed) return null
    return (
      <span
        className={
          row
            ? 'inline-flex h-64 shrink-0 items-center px-3 text-[13px] text-[var(--nora-text-secondary)]'
            : 'my-2 block text-[13px] text-[var(--nora-text-secondary)]'
        }
      >
        Открываем схему…
      </span>
    )
  }
  return (
    <img
      alt={alt}
      className={
        row
          ? 'h-64 w-auto max-w-none shrink-0 rounded-lg border border-[var(--nora-border)] bg-white'
          : 'max-h-[28rem] max-w-full rounded-lg border border-[var(--nora-border)] bg-white'
      }
      src={url}
    />
  )
}

export function DialogMarkdown() {
  return (
    <MarkdownTextPrimitive
      className={cn(
        'dialog-markdown min-w-0 max-w-full',
        '[&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0',
        '[&_h1]:mt-3 [&_h1]:mb-2 [&_h1]:text-[16px] [&_h1]:leading-6 [&_h1]:font-medium',
        '[&_h2]:mt-3 [&_h2]:mb-2 [&_h2]:text-[15px] [&_h2]:leading-6 [&_h2]:font-medium',
        '[&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:text-[14px] [&_h3]:leading-5 [&_h3]:font-medium',
        '[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5',
        '[&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5',
        '[&_li]:my-0.5',
        '[&_a]:underline [&_a]:underline-offset-2',
        '[&_hr]:my-3 [&_hr]:border-[var(--nora-border)]',
        '[&_:not(pre)>code]:rounded-md [&_:not(pre)>code]:bg-[var(--nora-input-bg)] [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0.5',
        '[&_.katex-display]:my-3 [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden',
      )}
      components={{
        a: ({ node: _node, ...props }: MarkdownTag<'a'>) => (
          <a {...props} rel="noreferrer" target="_blank" />
        ),
        blockquote: ({ children }: { children?: ReactNode }) => {
          const fit = nodeText(children).includes('Почему подходит')
          return (
            <blockquote
              className={
                fit
                  ? 'my-2 border-l-2 border-[#146c43] bg-[#e7f6ee] px-3 py-1 text-[#146c43]'
                  : 'my-2 border-l-2 border-[var(--nora-border)] pl-3 text-[var(--nora-text-secondary)]'
              }
            >
              {children}
            </blockquote>
          )
        },
        p: ({ children }: { children?: ReactNode }) => <SchemeBlock>{children}</SchemeBlock>,
        img: ({ node: _node, src, alt }: MarkdownTag<'img'>) => {
          const source = typeof src === 'string' ? src : ''
          if (!source.startsWith('/api/users/me/knowledge-schemes/')) return null
          return <SchemeImage alt={typeof alt === 'string' ? alt : 'Схема'} src={source} />
        },
        table: ({ node: _node, children }: MarkdownTag<'table'>) => (
          <DialogTable>{children}</DialogTable>
        ),
        thead: (props: MarkdownTag<'thead'>) => (
          <thead className="bg-[var(--nora-input-bg)]" {...withoutNode(props)} />
        ),
        th: (props: MarkdownTag<'th'>) => (
          <DialogCell tag="th" className={`${cellClass} font-medium`} {...withoutNode(props)} />
        ),
        td: (props: MarkdownTag<'td'>) => (
          <DialogCell tag="td" className={cellClass} {...withoutNode(props)} />
        ),
        pre: ({ node: _node, ...props }: MarkdownTag<'pre'>) => (
          <pre
            {...props}
            className="my-3 overflow-x-auto rounded-b-xl bg-[var(--nora-input-bg)] px-3 py-2.5 text-[13px] leading-5"
          />
        ),
        CodeHeader: DialogCodeHeader,
      }}
      componentsByLanguage={{
        'nora-disk': {
          CodeHeader: () => null,
          SyntaxHighlighter: ({ code }) => <DiskTreeBlock code={code} />,
        },
        'nora-criteria': {
          CodeHeader: () => null,
          SyntaxHighlighter: ({ code }) => <SearchCriteriaBlock code={code} />,
        },
      }}
      preprocess={prepareDialogMarkdown}
      rehypePlugins={rehypePlugins}
      remarkPlugins={remarkPlugins}
      smooth={false}
    />
  )
}
