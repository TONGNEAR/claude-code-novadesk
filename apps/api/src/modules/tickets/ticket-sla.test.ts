import { describe, expect, it } from 'vitest'
import { createApp } from '../../app'
import type { ContractTier } from '../../db/schema'
import { seedReference, seedTickets } from '../../db/seed'
import { createTestDb, TEST_NOW } from '../../db/test-utils'

// SLA ที่หน้าคิวงานแสดง (AC-6) ตรวจผ่าน API
// ปัจจุบันยังคำนวณด้วย legacy/sla ซึ่งนับเวลาแบบนาฬิกาธรรมดาทุกสัญญา
// เทสต์ชุดนี้จึงยืนยันพฤติกรรมปัจจุบัน ยังไม่ครอบคลุมเวลาทำการและวันหยุด

const CONTRACT_OF: Record<ContractTier, { customerId: string; contractId: string }> = {
  premium: { customerId: 'cus-vejthara', contractId: 'ma-2569-014' },
  standard: { customerId: 'cus-sriaksorn', contractId: 'ma-2569-021' },
  basic: { customerId: 'cus-weerawat-law', contractId: 'ma-2569-027' }
}

type Stage = 'ack' | 'onsite' | 'resolve'

type Case = {
  tier: ContractTier
  stage: Stage
  priority?: number
  /** เป้าหมายของขั้นนี้ (นาที) */
  target: number
  /** เวลาที่เหลือค่าแรกที่ถือว่าใกล้เกิน (ไม่เกิน 25% ของเป้าหมาย) */
  riskAt: number
  targetText: string
}

const CASES: Case[] = [
  { tier: 'premium', stage: 'ack', target: 15, riskAt: 3, targetText: 'SLA 15 นาที' },
  { tier: 'premium', stage: 'onsite', target: 120, riskAt: 30, targetText: 'SLA 2 ชม.' },
  { tier: 'premium', stage: 'resolve', target: 360, riskAt: 90, targetText: 'SLA 6 ชม.' },
  { tier: 'standard', stage: 'ack', target: 30, riskAt: 7, targetText: 'SLA 30 นาที' },
  { tier: 'standard', stage: 'onsite', target: 240, riskAt: 60, targetText: 'SLA 4 ชม.' },
  { tier: 'standard', stage: 'resolve', target: 1440, riskAt: 360, targetText: 'SLA 1 วัน' },
  { tier: 'basic', stage: 'ack', target: 120, riskAt: 30, targetText: 'SLA 2 ชม.' },
  { tier: 'basic', stage: 'onsite', target: 1440, riskAt: 360, targetText: 'SLA 1 วัน' },
  { tier: 'basic', stage: 'resolve', target: 4320, riskAt: 1080, targetText: 'SLA 3 วัน' },
  ...(['premium', 'standard', 'basic'] as const).map((tier) => ({
    tier,
    stage: 'resolve' as const,
    priority: 4,
    target: 4320,
    riskAt: 1080,
    targetText: 'SLA 3 วัน'
  }))
]

const STAGE_NAMES: Record<Stage, string> = {
  ack: 'ตอบรับ',
  onsite: 'ถึงหน้างาน',
  resolve: 'แก้ไขเสร็จ'
}

/** สร้าง Ticket หนึ่งใบที่อยู่ขั้นที่ระบุและเหลือเวลาตามที่กำหนด แล้วอ่าน SLA จากรายการ */
const slaOf = async (
  { tier, stage, priority = 2, target }: Case,
  remaining: number,
  paused = false
) => {
  const db = createTestDb()
  await seedReference(db)
  await seedTickets(
    db,
    [
      {
        ...CONTRACT_OF[tier],
        code: 'ND-3001',
        title: 'ตรวจ SLA',
        priority,
        // P4 ไม่มีขั้นถึงหน้างาน จึงตั้งให้ต้องไปหน้างานเพื่อยืนยันว่าข้ามขั้นนี้
        requiresOnsite: stage === 'onsite' || priority === 4,
        status: paused ? 'waiting_customer' : stage === 'ack' ? 'new' : 'acknowledged',
        pausedReason: paused ? 'รออนุมัติ Downtime' : null,
        reportedAgo: target - remaining,
        ackAfter: stage === 'ack' ? undefined : 1
      }
    ],
    TEST_NOW
  )
  const res = await createApp({ db, now: () => TEST_NOW }).request('/api/tickets')
  const { items } = await res.json()
  return items[0].sla
}

describe('SLA ขั้นถัดไปในรายการ Ticket', () => {
  describe.each(CASES)('$tier $stage (เป้าหมาย $target นาที, P$priority)', (item) => {
    const name = STAGE_NAMES[item.stage]

    it('เหลือมากกว่า 25% เป็น ok', async () => {
      const sla = await slaOf(item, item.riskAt + 1)

      expect(sla).toMatchObject({ stage: item.stage, state: 'ok', target: item.targetText })
      expect(sla.label).toContain(`${name} เหลือ`)
    })

    it('เหลือไม่เกิน 25% เป็น risk', async () => {
      expect((await slaOf(item, item.riskAt)).state).toBe('risk')
      expect((await slaOf(item, 1)).state).toBe('risk')
    })

    it('เหลือศูนย์หรือติดลบเป็น breach', async () => {
      expect((await slaOf(item, 0)).state).toBe('breach')

      const sla = await slaOf(item, -5)
      expect(sla).toMatchObject({ state: 'breach', usedPercent: 100 })
      expect(sla.label).toBe(`${name} เกิน 5 นาที`)
    })

    it('สถานะรอลูกค้าเป็น paused พร้อมเหตุผล', async () => {
      const sla = await slaOf(item, -5, true)

      expect(sla).toMatchObject({
        state: 'paused',
        label: 'หยุดนับ',
        target: 'รออนุมัติ Downtime'
      })
    })
  })
})
