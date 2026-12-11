import { describe, expect, it } from 'vitest'
import { evaluateSla, type SlaTicket } from './sla-engine'

const th = (value: string) => new Date(`${value}:00+07:00`)
const holidays = new Set(['2026-12-07', '2026-12-10'])

const ticket = (overrides: Partial<SlaTicket> = {}): SlaTicket => ({
  status: 'new',
  priority: 2,
  requiresOnsite: true,
  reportedAt: th('2026-12-03T10:00').toISOString(),
  acknowledgedAt: null,
  onsiteAt: null,
  pausedReason: null,
  ...overrides
})
const acknowledged = { status: 'acknowledged', acknowledgedAt: '2026-12-03T03:05:00.000Z' } as const

const run = (t: SlaTicket, tier: 'premium' | 'standard' | 'basic', now: string) =>
  evaluateSla(t, tier, th(now), holidays)

describe('เป้าหมายตามสัญญา', () => {
  it.each([
    ['premium', false, '2026-12-03T10:15', 'SLA 15 นาที'],
    ['premium', true, '2026-12-03T12:00', 'SLA 2 ชม.'],
    ['standard', false, '2026-12-03T10:30', 'SLA 30 นาที'],
    ['standard', true, '2026-12-03T14:00', 'SLA 4 ชม. ทำการ'],
    ['basic', false, '2026-12-03T12:00', 'SLA 2 ชม. ทำการ'],
    // รับ 10:00 + 9 ชม. ทำการ = 10:00 วันทำการถัดไป
    ['basic', true, '2026-12-04T10:00', 'SLA 1 วันทำการ']
  ] as const)('%s (ตอบรับแล้ว: %s)', (tier, ack, due, target) => {
    const sla = run(ticket(ack ? acknowledged : {}), tier, '2026-12-03T10:01')
    expect(sla?.stage).toBe(ack ? 'onsite' : 'ack')
    expect(sla?.dueAt).toBe(th(due).toISOString())
    expect(sla?.target).toBe(target)
  })

  it.each([
    ['premium', '2026-12-03T16:00', 'SLA 6 ชม.'],
    ['standard', '2026-12-04T10:00', 'SLA 1 วันทำการ'],
    // 3 วันทำการ: ข้าม 5-7 ธ.ค.
    ['basic', '2026-12-09T10:00', 'SLA 3 วันทำการ']
  ] as const)('แก้ไขเสร็จของ %s', (tier, due, target) => {
    const sla = run(ticket({ ...acknowledged, requiresOnsite: false }), tier, '2026-12-03T10:10')
    expect(sla?.stage).toBe('resolve')
    expect(sla?.dueAt).toBe(th(due).toISOString())
    expect(sla?.target).toBe(target)
  })

  it.each(['premium', 'standard', 'basic'] as const)(
    'P4 ของ %s แก้ไขเสร็จ 3 วันทำการ ไม่มีขั้นถึงหน้างาน',
    (tier) => {
      const sla = run(ticket({ ...acknowledged, priority: 4 }), tier, '2026-12-03T10:10')
      expect(sla?.stage).toBe('resolve')
      expect(sla?.dueAt).toBe(th('2026-12-09T10:00').toISOString())
    }
  )
})

describe('สถานะ SLA', () => {
  // Standard ถึงหน้างาน 240 นาที ครบกำหนด 14:00, 25% = 60 นาที
  it.each([
    ['2026-12-03T12:59', 'ok', 'ถึงหน้างาน เหลือ 1 ชม. 1 นาที ทำการ'],
    ['2026-12-03T13:00', 'risk', 'ถึงหน้างาน เหลือ 1 ชม. ทำการ'],
    ['2026-12-03T14:00', 'breach', 'ถึงหน้างาน เกิน 0 นาที'],
    ['2026-12-03T14:25', 'breach', 'ถึงหน้างาน เกิน 25 นาที']
  ])('%s เป็น %s', (now, state, label) => {
    const sla = run(ticket(acknowledged), 'standard', now)
    expect(sla).toMatchObject({ state, label })
  })

  it('นอกเวลาทำการเวลาที่เหลือไม่ลด', () => {
    const t = ticket({ ...acknowledged, reportedAt: th('2026-12-04T16:30').toISOString() })
    const evening = run(t, 'standard', '2026-12-04T18:00')
    const holiday = run(t, 'standard', '2026-12-07T12:00')
    expect(evening?.remainingMinutes).toBe(180)
    expect(holiday?.remainingMinutes).toBe(180)
  })

  it('Premium นับทุกวันทุกเวลา', () => {
    const t = ticket({ reportedAt: th('2026-12-05T23:00').toISOString() })
    expect(run(t, 'premium', '2026-12-05T23:20')).toMatchObject({
      state: 'breach',
      remainingMinutes: -5
    })
  })

  it('รอลูกค้า หยุดนับ พร้อมเหตุผล', () => {
    const t = ticket({
      ...acknowledged,
      status: 'waiting_customer',
      pausedReason: 'รออนุมัติ Downtime'
    })
    expect(run(t, 'standard', '2026-12-03T16:00')).toMatchObject({
      state: 'paused',
      label: 'หยุดนับ',
      target: 'รออนุมัติ Downtime'
    })
  })

  it('แก้ไขแล้วไม่มีขั้นถัดไป', () => {
    expect(run(ticket({ status: 'resolved' }), 'premium', '2026-12-03T11:00')).toBeNull()
  })
})

// design.md ข้อ 9.5: เกณฑ์ใกล้เกิน การหยุดนับ และเวลาทำการ ต้องครอบคลุมทุกระดับสัญญา
describe('ครบทุกระดับสัญญา', () => {
  it.each([
    // Premium ตอบรับ 15 นาที ขอบใกล้เกิน 3.75 นาที
    ['premium', false, '2026-12-03T10:11', 'ok'],
    ['premium', false, '2026-12-03T10:12', 'risk'],
    ['premium', false, '2026-12-03T10:15', 'breach'],
    // Basic ถึงหน้างาน 540 นาทีทำการ ครบกำหนด 4 ธ.ค. 10:00 ขอบใกล้เกิน 135 นาที
    ['basic', true, '2026-12-03T16:44', 'ok'],
    ['basic', true, '2026-12-03T16:45', 'risk'],
    ['basic', true, '2026-12-04T10:00', 'breach']
  ] as const)('%s (ตอบรับแล้ว: %s) ณ %s เป็น %s', (tier, ack, now, state) => {
    expect(run(ticket(ack ? acknowledged : {}), tier, now)?.state).toBe(state)
  })

  it.each(['premium', 'standard', 'basic'] as const)('%s หยุดนับเมื่อรอลูกค้า', (tier) => {
    const t = ticket({
      ...acknowledged,
      status: 'waiting_customer',
      pausedReason: 'รอเปิดห้อง Server'
    })
    expect(run(t, tier, '2026-12-04T16:00')).toMatchObject({
      state: 'paused',
      target: 'รอเปิดห้อง Server'
    })
  })

  // รับแจ้งศุกร์ 16:30: Premium นับต่อ สัญญาอื่นไม่ลดหลังเลิกงานและวันหยุด
  it.each([
    ['premium', 30, -90],
    ['standard', 180, 180],
    ['basic', 480, 480]
  ] as const)('%s เวลาที่เหลือนอกเวลาทำการ', (tier, at18, at20) => {
    const t = ticket({ ...acknowledged, reportedAt: th('2026-12-04T16:30').toISOString() })
    expect(run(t, tier, '2026-12-04T18:00')?.remainingMinutes).toBe(at18)
    expect(run(t, tier, '2026-12-04T20:00')?.remainingMinutes).toBe(at20)
  })
})
