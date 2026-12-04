import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../app'
import type { Db } from '../../db/client'
import { seedTickets } from '../../db/seed'
import { createTestDb, seedBasic, TEST_NOW } from '../../db/test-utils'

// Ticket จาก seedBasic ที่ยังไม่ปิด เรียงตาม SLA ที่เหลือ
// ND-2038 เกิน, ND-2040, ND-2042, ND-2044 และ ND-2027 (หยุดนับ)
const ALL_OPEN = ['ND-2038', 'ND-2040', 'ND-2042', 'ND-2044', 'ND-2027']

const ticket = {
  customerId: 'cus-vejthara',
  contractId: 'ma-2569-014',
  priority: 2,
  reportedAgo: 10
}

describe('GET /api/tickets ค้นหาและกรอง', () => {
  let db: Db
  let app: ReturnType<typeof createApp>

  beforeEach(async () => {
    db = createTestDb()
    await seedBasic(db)
    app = createApp({ db, now: () => TEST_NOW })
  })

  const search = async (params: Record<string, string>) => {
    const res = await app.request(`/api/tickets?${new URLSearchParams(params)}`)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.total).toBe(body.items.length)
    return body.items.map((t: { code: string }) => t.code)
  }

  describe('คำค้น q', () => {
    it.each([
      ['เลข Ticket', '2042', ['ND-2042']],
      ['บางส่วนของเลข', 'ND-204', ['ND-2040', 'ND-2042', 'ND-2044']],
      ['เรื่อง', 'RAID', ['ND-2038']],
      ['ชื่อลูกค้า', 'เวชธารา', ['ND-2038', 'ND-2042']],
      ['เลขสัญญา', 'MA-2569-021', ['ND-2040']]
    ])('ค้นด้วย%s', async (_label, q, expected) => {
      expect(await search({ q })).toEqual(expected)
    })

    it.each([
      ['raid', ['ND-2038']],
      ['nd-2042', ['ND-2042']],
      ['ma-2569-021', ['ND-2040']]
    ])('ไม่สนตัวพิมพ์เล็กใหญ่: %s', async (q, expected) => {
      expect(await search({ q })).toEqual(expected)
    })

    it('ตัดช่องว่างหัวท้าย', async () => {
      expect(await search({ q: '  RAID  ' })).toEqual(['ND-2038'])
    })

    it.each(['%', '_'])('ถือ %s เป็นตัวอักษรธรรมดา', async (q) => {
      expect(await search({ q })).toEqual([])

      await seedTickets(
        db,
        [{ ...ticket, code: 'ND-2050', title: 'ดิสก์เหลือ 10% บน file_server' }],
        TEST_NOW
      )

      expect(await search({ q })).toEqual(['ND-2050'])
    })

    it('ไม่พบ คืนรายการว่าง', async () => {
      expect(await search({ q: 'ไม่มีคำนี้' })).toEqual([])
    })

    it('ไม่ค้นใบที่ปิดแล้วถ้าไม่ได้ระบุ status', async () => {
      expect(await search({ q: 'ND-2001' })).toEqual([])
      expect(await search({ q: 'ND-2001', status: 'resolved' })).toEqual(['ND-2001'])
    })
  })

  describe('ตัวกรอง', () => {
    it('ค่าว่างถือว่าไม่ส่ง', async () => {
      expect(await search({ q: '', status: '', tier: '', customerId: '' })).toEqual(ALL_OPEN)
      expect(await search({ q: '   ' })).toEqual(ALL_OPEN)
    })

    it('กรองตาม status', async () => {
      expect(await search({ status: 'waiting_customer' })).toEqual(['ND-2027'])
    })

    it('กรองตามระดับสัญญา', async () => {
      expect(await search({ tier: 'standard' })).toEqual(['ND-2040', 'ND-2027'])
    })

    it('กรองตามลูกค้า', async () => {
      expect(await search({ customerId: 'cus-napalai-logis' })).toEqual(['ND-2044'])
    })

    it('ใช้หลายตัวกรองพร้อมกัน', async () => {
      const filter = { q: 'wi-fi', tier: 'premium', customerId: 'cus-vejthara' }

      expect(await search({ ...filter, status: 'acknowledged' })).toEqual(['ND-2042'])
      expect(await search({ ...filter, status: 'en_route' })).toEqual([])
    })

    it.each([
      ['status', 'สถานะ'],
      ['tier', 'ระดับสัญญา']
    ])('%s ที่ไม่รู้จัก ตอบ 400 ข้อความไทย', async (field, word) => {
      const res = await app.request(`/api/tickets?${field}=gold`)

      expect(res.status).toBe(400)
      const { error } = await res.json()
      expect(error.code).toBe('VALIDATION_ERROR')
      expect(error.message).toContain(word)
    })
  })

  describe('ลำดับ', () => {
    it('เวลาเหลือน้อยไปมาก เกินเวลาอยู่บนสุด หยุดนับอยู่ท้าย', async () => {
      const res = await app.request('/api/tickets')
      const { items } = await res.json()

      expect(items.map((t: { code: string }) => t.code)).toEqual(ALL_OPEN)
      expect(items[0].sla.remainingMinutes).toBeLessThan(0)
      expect(items.at(-1).sla.state).toBe('paused')
    })

    it('เวลาเท่ากันเรียงตามเลขจากน้อยไปมาก (เทียบเป็นตัวเลข)', async () => {
      const same = { ...ticket, title: 'เวลาเท่ากัน' }
      await seedTickets(
        db,
        [
          { ...same, code: 'ND-10000' },
          { ...same, code: 'ND-9999' }
        ],
        TEST_NOW
      )

      expect(await search({ q: 'เวลาเท่ากัน' })).toEqual(['ND-9999', 'ND-10000'])
    })

    it('ใบที่ปิดแล้วเรียงเลขใหม่ไปเก่า (เทียบเป็นตัวเลข)', async () => {
      const closed = { ...ticket, title: 'ปิดแล้ว', status: 'resolved' as const }
      await seedTickets(
        db,
        [
          { ...closed, code: 'ND-999', resolvedAfter: 5 },
          { ...closed, code: 'ND-2002', resolvedAfter: 5 }
        ],
        TEST_NOW
      )

      expect(await search({ status: 'resolved' })).toEqual(['ND-2002', 'ND-2001', 'ND-999'])
    })
  })
})
