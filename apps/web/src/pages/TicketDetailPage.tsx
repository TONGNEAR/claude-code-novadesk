import { Building2, Calendar, CircleCheck, FileText, MapPin } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Conversation } from '../components/Conversation'
import { DispatchPanel } from '../components/DispatchPanel'
import { PriorityBars, TierBadge } from '../components/TicketBadges'
import { SlaPanel, SlaSteps } from '../components/TicketSla'
import { getJson, type ContractTier, type TicketDetail } from '../lib/api'
import { formatDate, formatDateTime } from '../lib/format'

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; ticket: TicketDetail; fetchedAt: Date }

const TIERS: Record<ContractTier, { label: string; hours: string }> = {
  premium: { label: 'Premium', hours: '24 ชม. ทุกวัน' },
  standard: { label: 'Standard', hours: 'จ.-ศ. 08:30-17:30' },
  basic: { label: 'Basic', hours: 'จ.-ศ. 08:30-17:30' }
}

const TicketDetailView = ({ code }: { code: string }) => {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [version, setVersion] = useState(0)
  const [toast, setToast] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    getJson<TicketDetail>(`/api/tickets/${code}`, controller.signal)
      .then((ticket) => setState({ kind: 'ready', ticket, fetchedAt: new Date() }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const message = error instanceof Error ? error.message : 'โหลด Ticket ไม่สำเร็จ'
        setState({ kind: 'error', message })
      })
    return () => controller.abort()
  }, [code, version])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 6000)
    return () => clearTimeout(timer)
  }, [toast])

  const onDispatched = useCallback((name: string) => {
    setToast(`ส่ง${name.split(' ')[0]}ไปหน้างานแล้ว`)
    setVersion((current) => current + 1)
  }, [])

  if (state.kind === 'loading') return <p className="text-ink-2">กำลังโหลด Ticket...</p>
  if (state.kind === 'error') {
    return (
      <p role="alert" className="rounded-md border border-line bg-surface px-4 py-3">
        {state.message}{' '}
        <Link to="/tickets" className="text-brand hover:underline">
          กลับไปคิวงาน
        </Link>
      </p>
    )
  }

  const { ticket, fetchedAt } = state
  const tier = TIERS[ticket.contract.tier]
  const details = [
    { label: 'ลูกค้า', icon: Building2, value: ticket.customer.name },
    {
      label: 'สัญญา',
      icon: FileText,
      value: (
        <>
          {ticket.contract.number} <TierBadge tier={ticket.contract.tier} label={tier.label} />
        </>
      )
    },
    { label: 'เวลาบริการ', icon: Calendar, value: tier.hours },
    { label: 'หน้างาน', icon: MapPin, value: ticket.site?.name ?? 'ยังไม่ระบุ' },
    { label: 'สิ้นสุดสัญญา', icon: Calendar, value: formatDate(ticket.contract.endDate) }
  ]

  return (
    <div>
      <nav aria-label="ตำแหน่งหน้า" className="mb-2 text-sm text-ink-2">
        <Link to="/tickets" className="text-brand hover:underline">
          คิวงาน
        </Link>{' '}
        / {ticket.code}
      </nav>

      <header className="mb-4">
        <h1 className="text-xl font-semibold">{ticket.title}</h1>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-ink-2">
          {ticket.customer.name}
          <TierBadge tier={ticket.contract.tier} label={tier.label} />
          <PriorityBars level={ticket.priority} showWord />
          <span className="inline-flex items-center gap-1">
            <Calendar aria-hidden="true" className="size-3.5" />
            รับแจ้ง {formatDateTime(ticket.reportedAt)}
          </span>
        </div>
      </header>

      <div className="mb-6">
        <SlaSteps ticket={ticket} fetchedAt={fetchedAt} />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_348px] items-start gap-6">
        <Conversation events={ticket.events} />
        <aside aria-label="รายละเอียด Ticket" className="grid gap-4">
          <SlaPanel ticket={ticket} fetchedAt={fetchedAt} />
          {ticket.requiresOnsite && ticket.status !== 'resolved' && (
            <DispatchPanel ticket={ticket} onDispatched={onDispatched} />
          )}
          <section className="rounded-md border border-line bg-surface">
            <h2 className="border-b border-line px-4 py-3 font-semibold">ลูกค้าและสัญญา</h2>
            <dl className="grid grid-cols-[112px_1fr] gap-x-3 gap-y-2 p-4 text-sm">
              {details.map(({ label, icon: Icon, value }) => (
                <div key={label} className="contents">
                  <dt className="flex items-center gap-1.5 text-ink-2">
                    <Icon aria-hidden="true" className="size-3.5" />
                    {label}
                  </dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </aside>
      </div>

      <div role="status" className="fixed right-6 bottom-6">
        {toast && (
          <p className="flex items-center gap-2 rounded-md bg-ink px-4 py-3 text-surface">
            <CircleCheck aria-hidden="true" className="size-4" />
            {toast}
          </p>
        )}
      </div>
    </div>
  )
}

export const TicketDetailPage = () => {
  const { code = '' } = useParams()
  // key ทำให้ State ทั้งหน้าเริ่มใหม่เมื่อเปลี่ยน Ticket
  return <TicketDetailView key={code} code={code} />
}
