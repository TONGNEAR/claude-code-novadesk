import type { ContractTier, TicketStatus } from '../../db/schema'
import { addBusinessMinutes, BUSINESS_DAY_MINUTES, businessMinutesBetween } from './business-time'

// กติกาตาม docs/design/design.md หัวข้อ 5

export type SlaStage = 'ack' | 'onsite' | 'resolve'
export type SlaState = 'ok' | 'risk' | 'breach' | 'paused'

export type SlaTicket = {
  status: TicketStatus
  priority: number
  requiresOnsite: boolean
  reportedAt: string
  acknowledgedAt: string | null
  onsiteAt: string | null
  pausedReason: string | null
}

const MINUTE = 60_000
const RISK_RATIO = 0.25

// เป้าหมายเป็นนาที Premium นับนาฬิกา สัญญาอื่นนับนาทีทำการ
const TARGETS: Record<ContractTier, Record<SlaStage, number>> = {
  premium: { ack: 15, onsite: 120, resolve: 360 },
  standard: { ack: 30, onsite: 240, resolve: BUSINESS_DAY_MINUTES },
  basic: { ack: 120, onsite: BUSINESS_DAY_MINUTES, resolve: 3 * BUSINESS_DAY_MINUTES }
}
// คำขอบริการ (P4) ทุกสัญญา
const SERVICE_REQUEST_RESOLVE = 3 * BUSINESS_DAY_MINUTES

const STAGE_NAMES: Record<SlaStage, string> = {
  ack: 'ตอบรับ',
  onsite: 'ถึงหน้างาน',
  resolve: 'แก้ไขเสร็จ'
}

const nextStage = (ticket: SlaTicket): SlaStage | null => {
  if (ticket.status === 'resolved') return null
  if (!ticket.acknowledgedAt) return 'ack'
  if (ticket.priority !== 4 && ticket.requiresOnsite && !ticket.onsiteAt) return 'onsite'
  return 'resolve'
}

/** แสดงไม่เกิน 2 หน่วย และระบุ "ทำการ" เมื่อนับเวลาทำการตั้งแต่หน่วยชั่วโมงขึ้นไป */
export const formatSlaDuration = (totalMinutes: number, business: boolean) => {
  const minutes = Math.abs(totalMinutes)
  const dayLength = business ? BUSINESS_DAY_MINUTES : 24 * 60
  const suffix = business ? 'ทำการ' : ''
  const days = Math.floor(minutes / dayLength)
  const hours = Math.floor((minutes % dayLength) / 60)
  const rest = minutes % 60

  if (days) return [`${days} วัน${suffix}`, hours ? `${hours} ชม.` : ''].join(' ').trim()
  if (hours) return [`${hours} ชม.`, rest ? `${rest} นาที` : '', suffix].filter(Boolean).join(' ')
  return `${minutes} นาที`
}

/** SLA ของขั้นถัดไป คืน null เมื่อ Ticket แก้ไขแล้ว */
export const evaluateSla = (
  ticket: SlaTicket,
  tier: ContractTier,
  now: Date,
  holidays: ReadonlySet<string>
) => {
  const stage = nextStage(ticket)
  if (!stage) return null

  const serviceRequest = ticket.priority === 4 && stage === 'resolve'
  const business = serviceRequest || tier !== 'premium'
  const targetMinutes = serviceRequest ? SERVICE_REQUEST_RESOLVE : TARGETS[tier][stage]
  const reported = new Date(ticket.reportedAt)
  const due = business
    ? addBusinessMinutes(reported, targetMinutes, holidays)
    : new Date(reported.getTime() + targetMinutes * MINUTE)

  // เวลาที่เหลือ (ติดลบ = เกินมาแล้ว) นับด้วยนาฬิกาชนิดเดียวกับเป้าหมาย
  const between = (from: Date, to: Date) =>
    business ? businessMinutesBetween(from, to, holidays) : (to.getTime() - from.getTime()) / MINUTE
  // `|| 0` กัน -0
  const remainingMinutes = Math.round(now <= due ? between(now, due) : -between(due, now)) || 0
  const usedPercent = Math.min(
    100,
    Math.max(0, Math.round(((targetMinutes - remainingMinutes) / targetMinutes) * 100))
  )
  const base = {
    stage,
    stageName: STAGE_NAMES[stage],
    dueAt: due.toISOString(),
    remainingMinutes,
    usedPercent
  }

  if (ticket.status === 'waiting_customer') {
    return {
      ...base,
      state: 'paused' as SlaState,
      label: 'หยุดนับ',
      target: ticket.pausedReason ?? 'รอลูกค้า'
    }
  }

  const state: SlaState =
    remainingMinutes <= 0
      ? 'breach'
      : remainingMinutes <= targetMinutes * RISK_RATIO
        ? 'risk'
        : 'ok'
  const verb = state === 'breach' ? 'เกิน' : 'เหลือ'

  return {
    ...base,
    state,
    label: `${STAGE_NAMES[stage]} ${verb} ${formatSlaDuration(remainingMinutes, business)}`,
    target: `SLA ${formatSlaDuration(targetMinutes, business)}`
  }
}
