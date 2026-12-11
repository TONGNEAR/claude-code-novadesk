import { User } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router'
import { getJson, type SlaToday, type SlaTodayItem } from '../lib/api'
import { TierBadge } from '../components/TicketBadges'
import { formatTime } from '../lib/format'

const REFRESH_MS = 60_000

const ROW_LINE = {
  breach: 'shadow-[inset_3px_0_0_var(--color-sla-breach)]',
  risk: 'shadow-[inset_3px_0_0_var(--color-sla-risk)]'
}

const SummaryCard = ({
  title,
  count,
  color = '',
  note
}: {
  title: string
  count: number
  color?: string
  note?: ReactNode
}) => (
  <section className="rounded-md border border-line bg-surface px-4 py-4">
    <h2 className="text-sm text-ink-2">{title}</h2>
    <p className="mt-1">
      <b className={`text-2xl font-semibold tabular-nums ${count ? color : ''}`}>{count}</b>{' '}
      <span className="text-ink-2">Ticket</span>
    </p>
    <p className="mt-1 min-h-5 text-sm text-ink-2">{note}</p>
  </section>
)

const Assignee = ({ item }: { item: SlaTodayItem }) => {
  if (item.engineer) {
    return (
      <span className="flex items-center gap-2">
        <span className="grid size-6 place-items-center rounded-full bg-avatar text-2xs font-semibold">
          {item.engineer.initials}
        </span>
        {item.engineer.name.split(' ')[0]}
      </span>
    )
  }
  return (
    <span className="flex items-center gap-2">
      <span className="grid size-6 place-items-center rounded-full border border-dashed border-ink-3">
        <User aria-hidden="true" className="size-3.5 text-ink-2" />
      </span>
      {item.requiresOnsite ? (
        <Link to={`/tickets/${item.code}`} className="text-brand hover:underline">
          ส่งช่าง
        </Link>
      ) : (
        <span className="text-ink-2">ยังไม่มีช่าง</span>
      )}
    </span>
  )
}

export const SlaDashboardPage = () => {
  const [data, setData] = useState<SlaToday | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const load = () =>
      getJson<SlaToday>('/api/sla/today', controller.signal)
        .then((next) => {
          setData(next)
          setError(null)
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted) return
          setError(cause instanceof Error ? cause.message : 'โหลดข้อมูล SLA ไม่สำเร็จ')
        })
    void load()
    const timer = setInterval(load, REFRESH_MS)
    return () => {
      clearInterval(timer)
      controller.abort()
    }
  }, [])

  return (
    <section className="grid gap-5">
      <header>
        <h1 className="text-xl font-semibold">SLA วันนี้</h1>
        <p className="text-ink-2">
          ลูกค้าทุกสัญญา
          {data && ` ข้อมูล ณ ${formatTime(data.asOf)} อัปเดตทุก 1 นาที`}
        </p>
      </header>

      {error && (
        <p role="alert" className="rounded-md border border-line bg-surface px-4 py-3">
          {error} ตรวจว่า API ทำงานอยู่ (npm run dev) ระบบจะลองใหม่ใน 1 นาที
        </p>
      )}
      {!data && !error && <p className="text-ink-2">กำลังโหลดข้อมูล SLA...</p>}

      {data && (
        <>
          <div className="grid grid-cols-3 gap-4">
            <SummaryCard
              title="เกิน SLA ตอนนี้"
              count={data.summary.breach.count}
              color="text-sla-breach"
              note={data.summary.breach.longest && `เกินนานที่สุด ${data.summary.breach.longest}`}
            />
            <SummaryCard
              title="จะเกินภายใน 1 ชม."
              count={data.summary.dueWithinHour.count}
              color="text-sla-risk"
              note={
                data.summary.dueWithinHour.unassigned > 0 &&
                `ยังไม่มีช่าง ${data.summary.dueWithinHour.unassigned} รายการ`
              }
            />
            <SummaryCard title="หยุดนับ (รอลูกค้า)" count={data.summary.paused.count} />
          </div>

          <section className="overflow-hidden rounded-md border border-line bg-surface">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="font-semibold">ต้องจัดการก่อน</h2>
              <Link to="/tickets" className="text-brand hover:underline">
                ดูในคิวงาน
              </Link>
            </div>
            {data.items.length === 0 ? (
              <p className="px-4 py-6 text-ink-2">
                ไม่มี Ticket ที่ใกล้เกิน SLA{' '}
                <Link to="/tickets" className="text-brand hover:underline">
                  ดูคิวงาน
                </Link>
              </p>
            ) : (
              <table className="w-full border-collapse text-left">
                <thead className="sr-only">
                  <tr>
                    <th>Ticket</th>
                    <th>เรื่องและลูกค้า</th>
                    <th>สัญญา</th>
                    <th>ช่าง</th>
                    <th>SLA ขั้นถัดไป</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={item.code} className="border-b border-line last:border-b-0">
                      <td
                        className={`px-4 py-3 text-sm whitespace-nowrap ${
                          item.sla.state === 'breach' ? ROW_LINE.breach : ROW_LINE.risk
                        }`}
                      >
                        <Link to={`/tickets/${item.code}`} className="text-ink-2 hover:underline">
                          {item.code}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <div>{item.title}</div>
                        <div className="text-sm text-ink-2">
                          {item.customer.name}, P{item.priority}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <TierBadge tier={item.contract.tier} label={item.contract.tierLabel} />
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Assignee item={item} />
                      </td>
                      <td className="w-80 px-4 py-3">
                        <div
                          className="fuse"
                          data-state={item.sla.state}
                          style={{ '--used': item.sla.usedPercent } as CSSProperties}
                        >
                          <div className="fuse-track">
                            <div className="fuse-fill" />
                          </div>
                          <div className="fuse-label">
                            <strong>{item.sla.label}</strong>
                            <span>{item.sla.target}</span>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </section>
  )
}
