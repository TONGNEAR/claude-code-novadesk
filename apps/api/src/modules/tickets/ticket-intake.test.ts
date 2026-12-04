import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../app'
import type { Db } from '../../db/client'
import { contracts, ticketEvents, tickets } from '../../db/schema'
import { seedReference, seedTickets } from '../../db/seed'
import { createTestDb, seedBasic, TEST_NOW } from '../../db/test-utils'
import { nextTicketCode } from './ticket-code'
import { createTicket } from './ticket-service'

const validBody = {
  customerId: 'cus-vejthara',
  contractId: 'ma-2569-014',
  title: 'เครื่องพิมพ์ห้องจ่ายยาไม่พิมพ์',
  priority: 3,
  channel: 'phone',
  requiresOnsite: false
}

const napalaiBody = { ...validBody, customerId: 'cus-napalai-logis', contractId: 'ma-2569-003' }

const post = (db: Db, body: unknown, now = TEST_NOW) =>
  createApp({ db, now: () => now }).request('/api/tickets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  })

const countTickets = async (db: Db) => (await db.select().from(tickets)).length

/** ฐานข้อมูลที่มีเฉพาะข้อมูลอ้างอิงกับ Ticket ตามเลขที่ระบุ */
const dbWithCodes = async (numbers: number[]) => {
  const db = createTestDb()
  await seedReference(db)
  await seedTickets(
    db,
    numbers.map((n) => ({
      code: `ND-${n}`,
      customerId: 'cus-vejthara',
      contractId: 'ma-2569-014',
      title: `Ticket ${n}`,
      priority: 3,
      reportedAgo: 10
    })),
    TEST_NOW
  )
  return db
}

describe('POST /api/tickets', () => {
  let db: Db

  beforeEach(async () => {
    db = createTestDb()
    await seedBasic(db)
  })

  describe('รับแจ้งเหตุสำเร็จ', () => {
    it('ตอบ 201 พร้อมเลขถัดไป สถานะ new เวลารับแจ้ง และช่องทางแจ้ง', async () => {
      const res = await post(db, validBody)

      expect(res.status).toBe(201)
      const body = await res.json()
      expect(body.code).toBe('ND-2045')
      expect(body.status).toBe('new')
      expect(body.reportedAt).toBe(TEST_NOW.toISOString())
      expect(body.channel).toBe('phone')
      expect(body.contract.number).toBe('MA-2569-014')

      const [saved] = await db.select().from(tickets).where(eq(tickets.code, 'ND-2045'))
      expect(saved?.channel).toBe('phone')
    })

    it('บันทึกเหตุการณ์ "รับแจ้งเหตุ" ของระบบ', async () => {
      const body = await (await post(db, validBody)).json()

      const events = await db.select().from(ticketEvents).where(eq(ticketEvents.ticketId, body.id))
      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({ kind: 'system', body: 'รับแจ้งเหตุ ND-2045' })
    })

    it.each(['phone', 'email', 'line', 'portal'])('รับช่องทางแจ้ง %s', async (channel) => {
      const res = await post(db, { ...validBody, channel })

      expect(res.status).toBe(201)
      expect((await res.json()).channel).toBe(channel)
    })

    it.each([1, 4])('รับระดับความสำคัญ P%i', async (priority) => {
      const res = await post(db, { ...validBody, priority })

      expect(res.status).toBe(201)
      expect((await res.json()).priority).toBe(priority)
    })

    it('รับเรื่องยาว 200 ตัวอักษร', async () => {
      const res = await post(db, { ...validBody, title: 'ก'.repeat(200) })

      expect(res.status).toBe(201)
    })

    it('รับหน้างานของลูกค้ารายเดียวกัน', async () => {
      const res = await post(db, { ...validBody, siteId: 'site-vejthara-opd' })

      expect(res.status).toBe(201)
      expect((await res.json()).siteId).toBe('site-vejthara-opd')
    })
  })

  describe('ข้อมูลไม่ถูกต้อง ตอบ 400 ข้อความภาษาไทย', () => {
    const messages = {
      customerId: 'ต้องเลือกลูกค้า',
      contractId: 'ต้องเลือกสัญญา',
      title: 'ต้องระบุเรื่อง',
      priority: 'ต้องเลือกระดับความสำคัญ P1 ถึง P4',
      channel: 'ต้องเลือกช่องทางแจ้ง'
    }

    const expectInvalid = async (body: unknown, message: string) => {
      const before = await countTickets(db)
      const res = await post(db, body)

      expect(res.status).toBe(400)
      const { error } = await res.json()
      expect(error.code).toBe('VALIDATION_ERROR')
      expect(error.message).toContain(message)
      expect(error.message).not.toMatch(/Invalid|expected|received/i)
      expect(await countTickets(db)).toBe(before)
    }

    it.each(Object.entries(messages))('ไม่ส่ง %s', async (field, message) => {
      await expectInvalid({ ...validBody, [field]: undefined }, message)
    })

    it.each(Object.entries(messages))('%s ผิดชนิด', async (field, message) => {
      await expectInvalid({ ...validBody, [field]: { wrong: true } }, message)
    })

    it.each([0, 5, 1.5, '1'])('priority เป็น %j', async (priority) => {
      await expectInvalid({ ...validBody, priority }, messages.priority)
    })

    it('channel นอกรายการ', async () => {
      await expectInvalid({ ...validBody, channel: 'fax' }, messages.channel)
    })

    it('เรื่องมีแต่ช่องว่าง', async () => {
      await expectInvalid({ ...validBody, title: '   ' }, messages.title)
    })

    it('เรื่องยาว 201 ตัวอักษร', async () => {
      await expectInvalid({ ...validBody, title: 'ก'.repeat(201) }, 'เรื่องยาวเกิน 200 ตัวอักษร')
    })

    it('requiresOnsite ผิดชนิด', async () => {
      await expectInvalid({ ...validBody, requiresOnsite: 'yes' }, 'ต้องไปหน้างาน')
    })

    it('siteId ผิดชนิด', async () => {
      await expectInvalid({ ...validBody, siteId: 5 }, 'หน้างาน')
    })

    it('description ผิดชนิด', async () => {
      await expectInvalid({ ...validBody, description: 5 }, 'รายละเอียด')
    })

    it.each(['null', '[]', '"text"'])('body เป็น %s', async (body) => {
      await expectInvalid(body, 'ต้องส่งข้อมูลเป็น JSON object')
    })

    it('JSON เสีย ตอบ INVALID_JSON', async () => {
      const res = await post(db, '{"title":')

      expect(res.status).toBe(400)
      const { error } = await res.json()
      expect(error.code).toBe('INVALID_JSON')
      expect(error.message).toContain('JSON')
    })
  })

  describe('ตรวจสัญญา ตอบ 422 และไม่สร้าง Ticket', () => {
    const expectRejected = async (body: unknown, code: string, now = TEST_NOW) => {
      const before = await countTickets(db)
      const res = await post(db, body, now)

      expect(res.status).toBe(422)
      const { error } = await res.json()
      expect(error.code).toBe(code)
      expect(await countTickets(db)).toBe(before)
      return error.message as string
    }

    it('สัญญาหมดอายุ บอกเลขสัญญา วันสิ้นสุด และสิ่งที่ต้องทำต่อ', async () => {
      const message = await expectRejected(
        { ...validBody, customerId: 'cus-pruksa-foods', contractId: 'ma-2568-031' },
        'CONTRACT_EXPIRED'
      )

      expect(message).toBe(
        'บันทึกไม่ได้ สัญญา MA-2568-031 สิ้นสุดแล้วเมื่อ 30 ก.ย. 2569 เลือกสัญญาที่ยังใช้งานอยู่ หรือแจ้งผู้ดูแลลูกค้า'
      )
    })

    it('สัญญาของลูกค้ารายอื่น', async () => {
      const message = await expectRejected(
        { ...validBody, contractId: 'ma-2569-003' },
        'CONTRACT_MISMATCH'
      )

      expect(message).toContain('MA-2569-003')
    })

    it('ไม่มีสัญญาที่ระบุ', async () => {
      const message = await expectRejected(
        { ...validBody, contractId: 'ma-0000-000' },
        'CONTRACT_NOT_FOUND'
      )

      expect(message).toContain('ไม่พบสัญญา')
    })

    it('สัญญายังไม่ถึงวันเริ่ม', async () => {
      await db.insert(contracts).values({
        id: 'ma-2570-001',
        number: 'MA-2570-001',
        customerId: 'cus-vejthara',
        tier: 'premium',
        startDate: '2027-04-01',
        endDate: '2028-03-31'
      })

      const message = await expectRejected(
        { ...validBody, contractId: 'ma-2570-001' },
        'CONTRACT_NOT_STARTED'
      )

      expect(message).toContain('MA-2570-001')
      expect(message).toContain('1 เม.ย. 2570')
    })

    it.each(['site-pruksa-hq', 'site-unknown'])('หน้างาน %s ไม่ใช่ของลูกค้า', async (siteId) => {
      const message = await expectRejected({ ...validBody, siteId }, 'SITE_MISMATCH')

      expect(message).toContain('หน้างาน')
    })

    describe('ขอบวันที่ตามเวลาประเทศไทย (MA-2569-003: 1 ม.ค. ถึง 31 ธ.ค. 2569)', () => {
      it.each([
        ['วันเริ่ม 00:00', '2025-12-31T17:00:00.000Z'],
        ['วันสิ้นสุด 23:59', '2026-12-31T16:59:00.000Z']
      ])('%s ยังรับแจ้งได้', async (_label, now) => {
        const res = await post(db, napalaiBody, new Date(now))

        expect(res.status).toBe(201)
      })

      it('ก่อนวันเริ่ม 23:59 รับไม่ได้', async () => {
        await expectRejected(napalaiBody, 'CONTRACT_NOT_STARTED', new Date('2025-12-31T16:59:00Z'))
      })

      it('หลังวันสิ้นสุด 00:00 รับไม่ได้', async () => {
        await expectRejected(napalaiBody, 'CONTRACT_EXPIRED', new Date('2026-12-31T17:00:00Z'))
      })
    })
  })
})

describe('การออกเลข Ticket', () => {
  it('มี ND-1 ถึง ND-1000 เลขถัดไปคือ ND-1001 และบันทึกได้', async () => {
    const db = await dbWithCodes(Array.from({ length: 1000 }, (_, i) => i + 1))

    expect(await nextTicketCode(db)).toBe('ND-1001')
    const ticket = await createTicket(db, { ...validBody, priority: 3, channel: 'phone' }, TEST_NOW)
    expect(ticket.code).toBe('ND-1001')
  })

  it.each([
    [[9, 10], 'ND-11'],
    [[9999, 10000], 'ND-10001']
  ])('เทียบเลขเป็นตัวเลข %j ได้ %s', async (numbers, expected) => {
    expect(await nextTicketCode(await dbWithCodes(numbers))).toBe(expected)
  })

  it('รับแจ้งพร้อมกัน 2 คำขอได้คนละเลข', async () => {
    const db = createTestDb()
    await seedBasic(db)

    const responses = await Promise.all([post(db, validBody), post(db, validBody)])

    expect(responses.map((res) => res.status)).toEqual([201, 201])
    const codes = await Promise.all(responses.map(async (res) => (await res.json()).code))
    expect(codes.sort()).toEqual(['ND-2045', 'ND-2046'])
  })
})
