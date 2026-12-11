import { ChevronDown, ChevronUp, Truck, User } from 'lucide-react'
import { useEffect, useId, useState, type KeyboardEvent } from 'react'
import {
  getJson,
  postJson,
  type EngineerSuggestion,
  type Suggestions,
  type TicketDetail
} from '../lib/api'
import { formatDuration } from '../lib/format'

const situationOf = (item: EngineerSuggestion, customer: string) => {
  if (item.sameCustomer) {
    return item.status === 'onsite' ? `อยู่ที่ ${customer}` : `กำลังไป ${customer}`
  }
  return {
    available: 'ว่าง',
    busy: 'กำลังทำงานอื่น',
    en_route: 'กำลังเดินทางไปงานอื่น',
    onsite: 'อยู่หน้างานของงานอื่น'
  }[item.status]
}

const Avatar = ({ initials }: { initials: string }) => (
  <span
    aria-hidden="true"
    className="inline-grid size-7 shrink-0 place-items-center rounded-full bg-avatar text-2xs font-semibold text-ink"
  >
    {initials}
  </span>
)

export const DispatchPanel = ({
  ticket,
  onDispatched
}: {
  ticket: TicketDetail
  onDispatched: (engineerName: string) => void
}) => {
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [selected, setSelected] = useState<EngineerSuggestion | null>(null)
  const [sending, setSending] = useState(false)
  const [dispatched, setDispatched] = useState(false)
  const id = useId()
  const listId = `${id}-list`
  const labelId = `${id}-label`
  const optionId = (index: number) => `${id}-option-${index}`

  useEffect(() => {
    const controller = new AbortController()
    getJson<Suggestions>(`/api/tickets/${ticket.code}/engineer-suggestions`, controller.signal)
      .then(setSuggestions)
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        setError(reason instanceof Error ? reason.message : 'โหลดรายชื่อช่างไม่สำเร็จ')
      })
    return () => controller.abort()
  }, [ticket.code])

  useEffect(() => {
    if (open)
      document.getElementById(`${id}-option-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [open, active, id])

  const items = suggestions?.items ?? []
  // ขณะเปิดรายการ ปุ่มแสดงชื่อช่างที่ชี้อยู่ (ตาม Mockup) เมื่อปิดแสดงช่างที่เลือกแล้ว
  const candidate = open ? items[active] : selected

  const openList = () => {
    const index = items.findIndex((item) => item.engineerId === selected?.engineerId)
    setActive(Math.max(index, 0))
    setOpen(true)
  }
  const choose = (item: EngineerSuggestion | undefined) => {
    if (item) setSelected(item)
    setOpen(false)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const { key } = event
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) {
        event.preventDefault()
        openList()
      }
      return
    }
    if (key === 'Escape') {
      event.preventDefault()
      setOpen(false)
    } else if (key === 'Enter' || key === ' ') {
      event.preventDefault()
      choose(items[active])
    } else if (key === 'Tab') {
      choose(items[active])
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
      event.preventDefault()
      const last = items.length - 1
      if (key === 'Home') setActive(0)
      else if (key === 'End') setActive(last)
      else setActive(Math.min(Math.max(active + (key === 'ArrowDown' ? 1 : -1), 0), last))
    }
  }

  const send = async () => {
    if (!candidate) return
    setSending(true)
    setError('')
    try {
      await postJson(`/api/tickets/${ticket.code}/dispatches`, {
        engineerId: candidate.engineerId
      })
      setSelected(candidate)
      setOpen(false)
      setDispatched(true)
      onDispatched(candidate.name)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ส่งช่างไม่สำเร็จ ลองใหม่อีกครั้ง')
    } finally {
      setSending(false)
    }
  }

  const shown = selected ?? ticket.engineer
  const Chevron = open ? ChevronUp : ChevronDown

  return (
    <section className="rounded-md border border-line bg-surface">
      <div className="border-b border-line px-4 py-3">
        <h2 className="font-semibold">ส่งช่างไปหน้างาน</h2>
      </div>
      <div className="p-4">
        <div id={labelId} className="mb-1 text-sm text-ink-2">
          ช่างผู้รับผิดชอบ
        </div>
        <button
          type="button"
          role="combobox"
          aria-labelledby={`${labelId} ${id}-value`}
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open ? optionId(active) : undefined}
          disabled={!items.length || dispatched}
          onClick={() => (open ? setOpen(false) : openList())}
          onKeyDown={onKeyDown}
          onBlur={() => setOpen(false)}
          className="flex w-full items-center justify-between rounded-sm border border-line-strong bg-surface px-2.5 py-1 text-left aria-expanded:border-brand"
        >
          <span id={`${id}-value`} className="inline-flex items-center gap-2">
            {shown ? (
              <Avatar initials={shown.initials} />
            ) : (
              <span className="inline-grid size-7 place-items-center rounded-full border border-dashed border-line-strong text-ink-3">
                <User aria-hidden="true" className="size-3.5" />
              </span>
            )}
            {shown?.name ?? 'ยังไม่มีช่าง'}
          </span>
          <Chevron aria-hidden="true" className="size-4 text-ink-2" />
        </button>

        {open && (
          // กด Mouse ในรายการต้องไม่ทำให้ปุ่มเสีย Focus จนรายการปิดก่อนเลือกได้
          <div
            onMouseDown={(event) => event.preventDefault()}
            className="mt-2 rounded-md border border-line-strong bg-surface"
          >
            <div className="px-3 pt-2 text-xs text-ink-2">เรียงตามเวลาเดินทางถึงหน้างานโดยประมาณ</div>
            <ul
              id={listId}
              role="listbox"
              aria-label="เลือกช่าง"
              className="max-h-64 overflow-y-auto p-1"
            >
              {items.map((item, index) => (
                <li
                  key={item.engineerId}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  onClick={() => choose(item)}
                  onMouseEnter={() => setActive(index)}
                  className="grid cursor-pointer grid-cols-[28px_1fr_auto] items-center gap-2 rounded-sm px-2 py-1.5 aria-selected:bg-brand-soft"
                >
                  <Avatar initials={item.initials} />
                  <span>
                    {item.name}
                    <small className="block text-xs text-ink-2">
                      {situationOf(item, ticket.customer.name)}
                    </small>
                  </span>
                  <span
                    className={`text-right text-sm font-semibold ${item.fitsSla ? 'text-ink' : 'text-sla-breach'}`}
                  >
                    {formatDuration(item.etaMinutes)}
                    {suggestions?.remainingMinutes !== null && (
                      <small
                        className={`block text-xs font-medium ${item.fitsSla ? 'text-ink-2' : ''}`}
                      >
                        {item.fitsSla
                          ? 'ทัน SLA'
                          : `ไม่ทัน ${formatDuration(item.lateByMinutes ?? 0)}`}
                      </small>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <div className="border-t border-line px-3 py-2 text-xs text-ink-2">
              กด Enter เพื่อเลือก, Esc เพื่อปิด
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-2 text-sm">
            {error}
          </p>
        )}

        {!dispatched && (
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setSelected(null)
                setOpen(false)
                setError('')
              }}
              className="rounded-sm border border-line-strong bg-surface px-3.5 py-1.5 font-medium hover:bg-paper"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={!candidate || sending}
              onMouseDown={(event) => event.preventDefault()}
              onClick={send}
              className="inline-flex items-center gap-1.5 rounded-sm border border-brand bg-brand px-3.5 py-1.5 font-medium text-surface hover:bg-brand-hover disabled:opacity-50"
            >
              <Truck aria-hidden="true" className="size-4" />
              ส่ง{candidate ? candidate.name.split(' ')[0] : 'ช่าง'}ไปหน้างาน
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
