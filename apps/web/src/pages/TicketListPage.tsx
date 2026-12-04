import { Plus, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NewTicketDialog } from '../components/NewTicketDialog'
import { TicketFilters, type TicketFilterValue } from '../components/TicketFilters'
import { TicketTable } from '../components/TicketTable'
import { getJson, type TicketListItem } from '../lib/api'

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; items: TicketListItem[]; filtered: boolean }

const SEARCH_DELAY_MS = 300

// ไม่รวม select: ถ้าปล่อย / ให้ select เบราว์เซอร์อาจเปลี่ยนค่าตัวกรองเองโดยผู้ใช้ไม่รู้ตัว
const isTypingTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea'))

// หน้าคิวงาน: ค้นหา กรอง และรับแจ้งเหตุ (แท็บกรองและตัวกรองทีมกับช่างยังไม่ทำ)
export const TicketListPage = () => {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<TicketFilterValue>({ customerId: '', tier: '' })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [createdCode, setCreatedCode] = useState('')
  const [reloadCount, setReloadCount] = useState(0)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    // ยกเลิกคำขอเก่าเมื่อเงื่อนไขเปลี่ยน ผลที่มาช้าจะไม่ทับผลล่าสุด
    const controller = new AbortController()
    const params = new URLSearchParams({ q: query, ...filters })
    const filtered = Boolean(query || filters.customerId || filters.tier)
    getJson<{ items: TicketListItem[] }>(`/api/tickets?${params}`, controller.signal)
      .then((data) => setState({ kind: 'ready', items: data.items, filtered }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const message = error instanceof Error ? error.message : 'โหลดรายการ Ticket ไม่สำเร็จ'
        setState({ kind: 'error', message })
      })
    return () => controller.abort()
  }, [query, filters, reloadCount])

  // กด / เพื่อเริ่มค้นหา
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.altKey || event.metaKey) return
      if (dialogOpen || isTypingTarget(event.target)) return
      event.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [dialogOpen])

  const openDialog = () => {
    setCreatedCode('')
    setDialogOpen(true)
  }

  const onCreated = (code: string) => {
    setCreatedCode(code)
    setReloadCount((count) => count + 1)
  }

  const summary = () => {
    if (state.kind !== 'ready') return 'Ticket ที่ยังไม่ปิด เรียงตามเวลาที่เหลือของ SLA ขั้นถัดไป'
    const contractCount = new Set(state.items.map((ticket) => ticket.contract.id)).size
    const scope = state.filtered ? 'ที่ตรงกับการค้นหา ' : ''
    return `Ticket ที่ยังไม่ปิด ${scope}${state.items.length} รายการ จากลูกค้า ${contractCount} สัญญา เรียงตามเวลาที่เหลือของ SLA ขั้นถัดไป`
  }

  return (
    <>
      <div className="flex items-center gap-4 border-b border-line bg-surface px-8 py-3">
        <div
          role="search"
          className="flex max-w-[480px] flex-1 items-center gap-2 rounded-sm border border-line-strong bg-paper px-3 py-1.5 focus-within:ring-3 focus-within:ring-brand/35"
        >
          <Search aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
          <input
            ref={searchRef}
            type="search"
            aria-label="ค้นหา Ticket"
            aria-keyshortcuts="/"
            maxLength={200}
            placeholder="ค้นหาเลข Ticket, เรื่อง, ลูกค้า หรือเลขสัญญา"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="min-w-0 flex-1 bg-transparent placeholder:text-ink-3 focus-visible:ring-0"
          />
          <kbd
            aria-hidden="true"
            className="rounded-sm border border-line-strong bg-surface px-1.5 font-sans text-xs text-ink-2"
          >
            /
          </kbd>
        </div>
        <button
          type="button"
          onClick={openDialog}
          className="inline-flex items-center gap-1.5 rounded-sm border border-brand bg-brand px-3.5 py-1.5 font-medium text-surface hover:bg-brand-hover"
        >
          <Plus aria-hidden="true" className="size-4" />
          รับแจ้งเหตุ
        </button>
      </div>

      <section className="grid gap-3 px-8 pt-6 pb-8">
        <header className="mb-1">
          <h1 className="text-xl font-semibold">คิวงาน</h1>
          <p className="mt-0.5 text-sm text-ink-2">{summary()}</p>
        </header>

        {/* คง element ไว้เสมอ โปรแกรมอ่านหน้าจอจึงประกาศข้อความที่เพิ่มเข้ามา */}
        <div role="status">
          {createdCode && (
            <p className="rounded-md border border-line bg-surface px-4 py-3">
              รับแจ้งเหตุแล้ว {createdCode}
            </p>
          )}
        </div>

        <TicketFilters value={filters} onChange={setFilters} />

        {state.kind === 'loading' && <p className="text-ink-2">กำลังโหลดรายการ Ticket...</p>}

        {state.kind === 'error' && (
          <p role="alert" className="rounded-md border border-line bg-surface px-4 py-3">
            {state.message}
          </p>
        )}

        {state.kind === 'ready' && state.items.length > 0 && <TicketTable items={state.items} />}

        {state.kind === 'ready' && state.items.length === 0 && (
          <p className="rounded-md border border-line bg-surface px-4 py-6 text-center text-ink-2">
            {state.filtered
              ? 'ไม่พบ Ticket ที่ตรงกับการค้นหา ลองคำค้นอื่นหรือล้างตัวกรอง'
              : 'ไม่มี Ticket ที่ยังไม่ปิด กด "รับแจ้งเหตุ" เมื่อมีลูกค้าแจ้งเข้ามา'}
          </p>
        )}
      </section>

      {dialogOpen && <NewTicketDialog onClose={() => setDialogOpen(false)} onCreated={onCreated} />}
    </>
  )
}
