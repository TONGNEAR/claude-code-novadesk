import { Check } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { TicketDetail } from '../lib/api'
import { formatDateTime, formatDuration } from '../lib/format'

const STAGE_TEXT = { ok: 'text-sla-ok', risk: 'text-sla-risk', breach: 'text-sla-breach' }
const STAGE_LINE = {
  ok: 'shadow-[inset_0_3px_0_var(--color-sla-ok)]',
  risk: 'shadow-[inset_0_3px_0_var(--color-sla-risk)]',
  breach: 'shadow-[inset_0_3px_0_var(--color-sla-breach)]',
  paused: 'shadow-[inset_0_3px_0_var(--color-sla-paused)]'
}

/** เวลาครบกำหนดของขั้นถัดไป = รับแจ้ง + เป้าหมาย (เป้าหมาย = เวลาที่ใช้ไป + เวลาที่เหลือจาก API) */
export const dueTime = ({ reportedAt, sla }: TicketDetail, fetchedAt: Date) => {
  const reported = new Date(reportedAt).getTime()
  const used = (fetchedAt.getTime() - reported) / 60_000
  return new Date(reported + Math.round(used + sla.remainingMinutes) * 60_000)
}

export const SlaSteps = ({ ticket, fetchedAt }: { ticket: TicketDetail; fetchedAt: Date }) => {
  const { sla } = ticket
  const hasOnsite = ticket.requiresOnsite && ticket.priority !== 4
  const steps = [
    { stage: 'report', name: 'รับแจ้ง', doneAt: ticket.reportedAt },
    { stage: 'ack', name: 'ตอบรับ', doneAt: ticket.acknowledgedAt },
    ...(hasOnsite ? [{ stage: 'onsite', name: 'ถึงหน้างาน', doneAt: ticket.onsiteAt }] : []),
    { stage: 'resolve', name: 'แก้ไขเสร็จ', doneAt: ticket.resolvedAt }
  ]

  const detail = () => {
    if (sla.state === 'paused') return `หยุดนับ ${sla.target}`
    const remaining = formatDuration(sla.remainingMinutes)
    const verdict = sla.remainingMinutes <= 0 ? `เกิน ${remaining}` : `เหลือ ${remaining}`
    return `ภายใน ${formatDateTime(dueTime(ticket, fetchedAt))} ${verdict}`
  }

  return (
    <ol
      aria-label="ขั้น SLA"
      className={`grid rounded-md border border-line bg-surface ${hasOnsite ? 'grid-cols-4' : 'grid-cols-3'}`}
    >
      {steps.map((step) => {
        const current = step.stage === sla.stage
        return (
          <li
            key={step.stage}
            aria-current={current ? 'step' : undefined}
            className={`border-r border-line px-4 py-3 last:border-r-0 ${current ? STAGE_LINE[sla.state] : ''}`}
          >
            <b className="flex items-center gap-1 font-semibold">
              {step.name}
              {step.doneAt && !current && (
                <>
                  {/* ไม่ใช้สีเขียว เพราะ API ไม่ได้บอกว่าขั้นที่ผ่านแล้วทันตาม SLA หรือไม่ */}
                  <Check aria-hidden="true" className="size-4 text-ink-2" />
                  <span className="sr-only">ผ่านแล้ว</span>
                </>
              )}
            </b>
            {current ? (
              <span
                className={`block text-sm font-semibold ${sla.state === 'paused' ? 'text-ink-2' : STAGE_TEXT[sla.state]}`}
              >
                {detail()}
              </span>
            ) : (
              <span className="block text-sm text-ink-2">
                {step.doneAt ? formatDateTime(step.doneAt) : 'ยังไม่ถึงขั้นนี้'}
              </span>
            )}
          </li>
        )
      })}
    </ol>
  )
}

export const SlaPanel = ({ ticket, fetchedAt }: { ticket: TicketDetail; fetchedAt: Date }) => {
  const { sla } = ticket
  if (!sla.stage) return null
  const color = sla.state === 'paused' ? 'text-ink' : STAGE_TEXT[sla.state]

  return (
    <section className="rounded-md border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="font-semibold">SLA ขั้นถัดไป</h2>
        {sla.state !== 'paused' && (
          <span className="text-sm text-ink-2">
            {sla.stageName}ภายใน {sla.target.replace('SLA ', '')}
          </span>
        )}
      </div>
      <div className="p-4">
        <p className={`mb-2 text-lg font-semibold ${color}`}>
          {sla.state === 'paused' ? `${sla.label}: ${sla.target}` : sla.label}
        </p>
        <div
          className="fuse"
          data-state={sla.state}
          style={{ '--used': sla.usedPercent } as CSSProperties}
        >
          <div className="fuse-track">
            <div className="fuse-fill" />
          </div>
          <div className="fuse-label">
            <span>รับแจ้ง {formatDateTime(ticket.reportedAt)}</span>
            {sla.state !== 'paused' && (
              <span>ครบกำหนด {formatDateTime(dueTime(ticket, fetchedAt))}</span>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
