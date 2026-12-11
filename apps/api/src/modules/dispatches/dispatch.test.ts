import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../app'
import type { Db } from '../../db/client'
import { engineers, ticketEvents, tickets } from '../../db/schema'
import { seedTickets } from '../../db/seed'
import { createTestDb, seedBasic, TEST_NOW } from '../../db/test-utils'

// เทสต์ API ตาม docs/specs/dispatch.md หัวข้อ 3, 4, 6, 7, 8
// TEST_NOW = 2026-12-03T07:00:00.000Z และ ND-2042 รับแจ้งมาแล้ว 95 นาที (เหลือ 25 นาที)

type SeedTicket = Parameters<typeof seedTickets>[1][number]
type Suggestion = {
  engineerId: string
  name: string
  distanceKm: number
  etaMinutes: number
  sameCustomer: boolean
  fitsSla: boolean
  lateByMinutes?: number
}
type Dispatch = {
  id: number
  ticketCode: string
  engineerId: string
  status: string
  etaMinutes: number
  assignedAt: string
  enRouteAt: string | null
  onsiteAt: string | null
  doneAt: string | null
}

const NOW = TEST_NOW.toISOString()
const T1 = '2026-12-03T07:05:00.000Z'
const T2 = '2026-12-03T07:20:00.000Z'
const T3 = '2026-12-03T08:10:00.000Z'

const INVALID_JSON = {
  error: { code: 'INVALID_JSON', message: 'อ่านข้อมูลไม่ได้ ตรวจว่าส่ง JSON ที่ถูกต้อง' }
}
const MISSING_ENGINEER = {
  error: { code: 'VALIDATION_ERROR', message: 'ข้อมูลไม่ถูกต้อง engineerId: ต้องเลือกช่าง' }
}
const TICKET_NOT_FOUND = {
  error: { code: 'NOT_FOUND', message: 'ไม่พบ Ticket ND-9999 ตรวจเลข Ticket อีกครั้ง' }
}
const TICKET_RESOLVED = {
  error: {
    code: 'TICKET_RESOLVED',
    message: 'Ticket นี้แก้ไขแล้ว ส่งช่างไม่ได้ ถ้าปัญหายังอยู่ให้รับแจ้งเหตุใหม่'
  }
}
const ONSITE_NOT_REQUIRED = {
  error: {
    code: 'ONSITE_NOT_REQUIRED',
    message: 'Ticket นี้ไม่ได้ระบุว่าต้องไปหน้างาน แก้ข้อมูล Ticket ก่อนส่งช่าง'
  }
}
const SITE_REQUIRED = {
  error: {
    code: 'SITE_REQUIRED',
    message: 'Ticket นี้ยังไม่ได้ระบุหน้างาน เพิ่มหน้างานก่อนส่งช่าง'
  }
}
const ENGINEER_NOT_FOUND = {
  error: { code: 'NOT_FOUND', message: 'ไม่พบช่างรหัส eng-x ตรวจรหัสช่างอีกครั้ง' }
}
const ENGINEER_UNAVAILABLE = {
  error: {
    code: 'ENGINEER_UNAVAILABLE',
    message: 'ช่างคนนี้ไม่ได้เข้างาน เลือกช่างคนอื่น'
  }
}
const ALREADY_ACTIVE = {
  error: {
    code: 'DISPATCH_ALREADY_ACTIVE',
    message: 'Ticket นี้มีการส่งช่างที่ยังไม่จบ ปิดงานเดิมก่อนส่งช่างใหม่'
  }
}

let db: Db
let app: ReturnType<typeof createApp>

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(TEST_NOW)
  db = createTestDb()
  await seedBasic(db)
  app = createApp({ db, now: () => new Date() })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const at = (iso: string) => vi.setSystemTime(new Date(iso))

const addTicket = async (overrides: Partial<SeedTicket> = {}) => {
  const ticket: SeedTicket = {
    code: 'ND-3001',
    customerId: 'cus-sriaksorn',
    contractId: 'ma-2569-021',
    siteId: 'site-sriaksorn-hq',
    title: 'Ticket สำหรับเทสต์การส่งช่าง',
    priority: 2,
    status: 'acknowledged',
    requiresOnsite: true,
    reportedAgo: 20,
    ackAfter: 10,
    ...overrides
  }
  await seedTickets(db, [ticket], TEST_NOW)
}

const BASIC = {
  customerId: 'cus-weerawat-law',
  contractId: 'ma-2569-027',
  siteId: 'site-weerawat-sathorn'
}

const PREMIUM = {
  customerId: 'cus-vejthara',
  contractId: 'ma-2569-014',
  siteId: 'site-vejthara-opd'
}

const send = (method: 'POST' | 'PATCH', path: string, body: string) =>
  app.request(path, { method, headers: { 'Content-Type': 'application/json' }, body })

const postDispatch = (code: string, engineerId: string) =>
  send('POST', `/api/tickets/${code}/dispatches`, JSON.stringify({ engineerId }))

const patchStatus = (id: number | string, status: string) =>
  send('PATCH', `/api/dispatches/${id}`, JSON.stringify({ status }))

const createDispatch = async (code = 'ND-2042', engineerId = 'eng-wichai') => {
  const res = await postDispatch(code, engineerId)
  expect(res.status).toBe(201)
  return (await res.json()) as Dispatch
}

const moveTo = async (id: number, status: string) => {
  const res = await patchStatus(id, status)
  expect(res.status).toBe(200)
  return (await res.json()) as Dispatch
}

const suggest = async (code: string) => {
  const res = await app.request(`/api/tickets/${code}/engineer-suggestions`)
  expect(res.status).toBe(200)
  return (await res.json()) as { remainingMinutes: number | null; items: Suggestion[] }
}

const find = (items: Suggestion[], engineerId: string) =>
  items.find((item) => item.engineerId === engineerId)

const ticketOf = async (code: string) => {
  const [row] = await db.select().from(tickets).where(eq(tickets.code, code))
  if (!row) throw new Error(`ไม่พบ Ticket ${code} ในข้อมูลเทสต์`)
  return row
}

const engineerOf = async (id: string) => {
  const [row] = await db.select().from(engineers).where(eq(engineers.id, id))
  if (!row) throw new Error(`ไม่พบช่าง ${id} ในข้อมูลเทสต์`)
  return row
}

const eventsOf = async (code: string) => {
  const ticket = await ticketOf(code)
  return db
    .select()
    .from(ticketEvents)
    .where(eq(ticketEvents.ticketId, ticket.id))
    .orderBy(ticketEvents.id)
}

// อ่านด้วย Raw SQL ตามชื่อคอลัมน์ในหัวข้อ 6 เพราะยังไม่มีตาราง dispatches ใน schema.ts
const dispatchRows = async () => {
  const rows = await db.values<
    [number, number, string, string, number, string, string | null, string | null, string | null]
  >(sql`SELECT id, ticket_id, engineer_id, status, eta_minutes, assigned_at,
    en_route_at, onsite_at, done_at FROM dispatches ORDER BY id`)
  return rows.map(
    ([id, ticketId, engineerId, status, etaMinutes, assignedAt, enRouteAt, onsiteAt, doneAt]) => ({
      id,
      ticketId,
      engineerId,
      status,
      etaMinutes,
      assignedAt,
      enRouteAt,
      onsiteAt,
      doneAt
    })
  )
}

const snapshot = async () => ({
  tickets: await db.select().from(tickets).orderBy(tickets.id),
  engineers: await db.select().from(engineers).orderBy(engineers.id),
  events: await db.select().from(ticketEvents).orderBy(ticketEvents.id)
})

/** ทำให้การบันทึก ticket_events ล้มเหลว เพื่อพิสูจน์ว่าทุกอย่างอยู่ใน Transaction เดียว */
const breakEventInsert = async () => {
  await db.run(
    sql.raw(`CREATE TRIGGER fail_event BEFORE INSERT ON ticket_events
      BEGIN SELECT RAISE(ABORT, 'จำลองการบันทึกล้มเหลว'); END`)
  )
  vi.spyOn(console, 'error').mockImplementation(() => {})
}

describe('GET /api/tickets/:code/engineer-suggestions', () => {
  it('AC-1 AC-2 แนะนำช่าง 8 คนของ ND-2042 ตามลำดับ ระยะ ETA และผล SLA ในตารางหัวข้อ 7', async () => {
    const { remainingMinutes, items } = await suggest('ND-2042')

    expect(remainingMinutes).toBe(25)
    expect(
      items.map((item) => [
        item.engineerId,
        item.distanceKm,
        item.etaMinutes,
        item.sameCustomer,
        item.fitsSla,
        item.lateByMinutes
      ])
    ).toEqual([
      ['eng-wichai', 0, 10, true, true, undefined],
      ['eng-pimchanok', 2.17, 15, false, true, undefined],
      ['eng-somchai', 2.17, 15, false, true, undefined],
      ['eng-sukanya', 4.84, 20, false, true, undefined],
      ['eng-piyanuch', 2.17, 45, false, false, 20],
      ['eng-anan', 2.17, 45, false, false, 20],
      ['eng-malee', 18.32, 77, false, false, 52],
      ['eng-thanakorn', 29.9, 100, false, false, 75]
    ])
  })

  it('AC-1 แต่ละรายการมีฟิลด์ครบตามสเปก และช่างที่ทันไม่มี lateByMinutes', async () => {
    const { items } = await suggest('ND-2042')

    expect(find(items, 'eng-wichai')).toStrictEqual({
      engineerId: 'eng-wichai',
      name: 'วิชัย สายทอง',
      initials: 'วส',
      team: 'network',
      status: 'en_route',
      distanceKm: 0,
      etaMinutes: 10,
      sameCustomer: true,
      fitsSla: true
    })
    expect(find(items, 'eng-thanakorn')).toStrictEqual({
      engineerId: 'eng-thanakorn',
      name: 'ธนกร รุ่งเรือง',
      initials: 'ธร',
      team: 'network',
      status: 'onsite',
      distanceKm: 29.9,
      etaMinutes: 100,
      sameCustomer: false,
      fitsSla: false,
      lateByMinutes: 75
    })
  })

  it('AC-1 ไม่มีช่างที่ไม่ได้เข้างานในรายการ', async () => {
    const { items } = await suggest('ND-2042')
    const ids = items.map((item) => item.engineerId)

    expect(ids).not.toContain('eng-kittipong')
    expect(ids).not.toContain('eng-narong')
  })

  it('AC-1 การขอรายชื่อแนะนำไม่เปลี่ยนข้อมูลใด', async () => {
    const before = await snapshot()

    await suggest('ND-2042')

    expect(await snapshot()).toEqual(before)
  })

  it('AC-1 ตอบ 400 เมื่อเลข Ticket ผิดรูปแบบ', async () => {
    const res = await app.request('/api/tickets/2042/engineer-suggestions')

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'ข้อมูลไม่ถูกต้อง code: เลข Ticket ต้องอยู่ในรูปแบบ ND-1234'
      }
    })
  })

  it('AC-1 ตอบ 404 เมื่อไม่พบ Ticket', async () => {
    const res = await app.request('/api/tickets/ND-9999/engineer-suggestions')

    expect(res.status).toBe(404)
    expect(await res.json()).toEqual(TICKET_NOT_FOUND)
  })

  it('AC-1 ตอบ 409 เมื่อ Ticket ปิดแล้ว', async () => {
    const res = await app.request('/api/tickets/ND-2001/engineer-suggestions')

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual(TICKET_RESOLVED)
  })

  it('AC-1 ตอบ 422 เมื่อ Ticket ไม่ต้องไปหน้างาน', async () => {
    const res = await app.request('/api/tickets/ND-2027/engineer-suggestions')

    expect(res.status).toBe(422)
    expect(await res.json()).toEqual(ONSITE_NOT_REQUIRED)
  })

  it('AC-1 ตอบ 422 เมื่อ Ticket ยังไม่ระบุหน้างาน', async () => {
    await addTicket({ siteId: null })

    const res = await app.request('/api/tickets/ND-3001/engineer-suggestions')

    expect(res.status).toBe(422)
    expect(await res.json()).toEqual(SITE_REQUIRED)
  })

  it('AC-3 ช่างลูกค้าเดียวกันที่ทัน SLA ขึ้นก่อน แม้อยู่ไกลกว่าคนอื่น', async () => {
    await db
      .update(engineers)
      .set({ currentSiteId: 'site-sriaksorn-chonburi' })
      .where(eq(engineers.id, 'eng-wichai'))
    await addTicket()

    const { remainingMinutes, items } = await suggest('ND-3001')

    expect(remainingMinutes).toBe(220)
    expect(items[0]).toMatchObject({
      engineerId: 'eng-wichai',
      distanceKm: 70.04,
      etaMinutes: 151,
      sameCustomer: true,
      fitsSla: true
    })
    expect(items[1]).toMatchObject({ engineerId: 'eng-pimchanok', etaMinutes: 25 })
  })

  it('AC-3 ช่างลูกค้าเดียวกันที่ไม่ทัน SLA ไม่ขึ้นก่อน', async () => {
    await db
      .update(engineers)
      .set({ currentSiteId: 'site-sriaksorn-chonburi' })
      .where(eq(engineers.id, 'eng-wichai'))
    await addTicket({ reportedAgo: 200 })

    const { items } = await suggest('ND-3001')

    expect(items[0]?.engineerId).toBe('eng-pimchanok')
    expect(items.at(-1)).toMatchObject({
      engineerId: 'eng-wichai',
      sameCustomer: true,
      fitsSla: false,
      lateByMinutes: 111
    })
  })

  it('AC-3 ช่างว่างที่ current_site เป็นของลูกค้าเดียวกันไม่นับเป็น sameCustomer', async () => {
    await db
      .update(engineers)
      .set({ currentSiteId: 'site-vejthara-opd' })
      .where(eq(engineers.id, 'eng-sukanya'))

    const { items } = await suggest('ND-2042')

    expect(find(items, 'eng-sukanya')).toMatchObject({
      sameCustomer: false,
      distanceKm: 4.84,
      etaMinutes: 20
    })
  })

  it.each([
    ['Premium', PREMIUM, 10, 110],
    ['Standard', {}, 24, 216],
    ['Basic', BASIC, 30, 1410]
  ])(
    'AC-4 Ticket %s ที่ยังไม่ตอบรับ ใช้เวลาที่เหลือของขั้นถึงหน้างาน ไม่ใช่ขั้นตอบรับ',
    async (_tier, contract, reportedAgo, expected) => {
      await addTicket({ ...contract, reportedAgo, status: 'new', ackAfter: undefined })

      const { remainingMinutes } = await suggest('ND-3001')

      expect(remainingMinutes).toBe(expected)
      expect((await ticketOf('ND-3001')).acknowledgedAt).toBeNull()
    }
  )

  it('AC-4 สัญญา Premium เหลือเวลา 15 นาที ช่างที่ ETA 15 นาทีพอดีถือว่าทัน', async () => {
    await addTicket({ ...PREMIUM, reportedAgo: 105 })

    const { remainingMinutes, items } = await suggest('ND-3001')

    expect(remainingMinutes).toBe(15)
    expect(find(items, 'eng-pimchanok')).toMatchObject({ etaMinutes: 15, fitsSla: true })
    expect(find(items, 'eng-sukanya')).toMatchObject({ fitsSla: false, lateByMinutes: 5 })
  })

  it('AC-4 สัญญา Standard คิดเป้าหมายถึงหน้างาน 4 ชม. (นับเวลานาฬิกาตาม Logic เดิม)', async () => {
    await addTicket({ reportedAgo: 220 })

    const { remainingMinutes, items } = await suggest('ND-3001')

    expect(remainingMinutes).toBe(20)
    expect(find(items, 'eng-pimchanok')).toMatchObject({
      etaMinutes: 25,
      fitsSla: false,
      lateByMinutes: 5
    })
  })

  it('AC-4 สัญญา Basic คิดเป้าหมายถึงหน้างาน 24 ชม. (นับเวลานาฬิกาตาม Logic เดิม)', async () => {
    await addTicket({ ...BASIC, reportedAgo: 1430 })

    const { remainingMinutes, items } = await suggest('ND-3001')

    expect(remainingMinutes).toBe(10)
    expect(find(items, 'eng-sukanya')).toMatchObject({ etaMinutes: 10, fitsSla: true })
    expect(find(items, 'eng-pimchanok')).toMatchObject({
      etaMinutes: 17,
      fitsSla: false,
      lateByMinutes: 7
    })
  })

  it('AC-4 เกิน SLA แล้ว เวลาที่เหลือติดลบ และ lateByMinutes รวมเวลาที่เกิน', async () => {
    await addTicket({ ...PREMIUM, reportedAgo: 150 })

    const { remainingMinutes, items } = await suggest('ND-3001')

    expect(remainingMinutes).toBe(-30)
    expect(items.every((item) => !item.fitsSla)).toBe(true)
    expect(items[0]).toMatchObject({
      engineerId: 'eng-wichai',
      etaMinutes: 10,
      lateByMinutes: 40
    })
  })

  it.each([
    ['เป็นคำขอบริการ P4', { priority: 4 }],
    ['มีช่างถึงหน้างานแล้ว', { onsiteAfter: 60 }]
  ])(
    'AC-4 Ticket ที่%s ไม่มีขั้นถึงหน้างาน ได้ remainingMinutes เป็น null และทันทุกคน',
    async (_case, overrides) => {
      await addTicket({ ...PREMIUM, reportedAgo: 500, ...overrides })

      const { remainingMinutes, items } = await suggest('ND-3001')

      expect(remainingMinutes).toBeNull()
      expect(items).toHaveLength(8)
      expect(items.every((item) => item.fitsSla && item.lateByMinutes === undefined)).toBe(true)
    }
  )
})

describe('POST /api/tickets/:code/dispatches', () => {
  /** ตรวจ Error พร้อมยืนยันว่าไม่มีข้อมูลเปลี่ยน */
  const expectRejected = async (code: string, body: string, status: number, expected: object) => {
    const before = await snapshot()

    const res = await send('POST', `/api/tickets/${code}/dispatches`, body)

    expect(res.status).toBe(status)
    expect(await res.json()).toEqual(expected)
    expect(await snapshot()).toEqual(before)
  }

  const engineerBody = (engineerId: string) => JSON.stringify({ engineerId })

  it('AC-5 ส่งช่างสำเร็จตอบ 201 พร้อมสถานะ assigned และ ETA ณ เวลาที่สร้าง', async () => {
    const res = await postDispatch('ND-2042', 'eng-wichai')

    expect(res.status).toBe(201)
    expect(await res.json()).toStrictEqual({
      id: expect.any(Number),
      ticketCode: 'ND-2042',
      engineerId: 'eng-wichai',
      status: 'assigned',
      etaMinutes: 10,
      assignedAt: NOW,
      enRouteAt: null,
      onsiteAt: null,
      doneAt: null
    })
  })

  it('AC-5 บันทึก dispatch ลงฐานข้อมูล', async () => {
    const dispatch = await createDispatch()

    expect(await dispatchRows()).toEqual([
      {
        id: dispatch.id,
        ticketId: (await ticketOf('ND-2042')).id,
        engineerId: 'eng-wichai',
        status: 'assigned',
        etaMinutes: 10,
        assignedAt: NOW,
        enRouteAt: null,
        onsiteAt: null,
        doneAt: null
      }
    ])
  })

  it('AC-5 ผูกช่างกับ Ticket และบันทึกเหตุการณ์ โดยไม่เปลี่ยนสถานะ Ticket และข้อมูลช่าง', async () => {
    const ticket = await ticketOf('ND-2042')
    const engineer = await engineerOf('eng-pimchanok')
    const eventCount = (await eventsOf('ND-2042')).length

    await createDispatch('ND-2042', 'eng-pimchanok')

    expect(await ticketOf('ND-2042')).toEqual({ ...ticket, engineerId: 'eng-pimchanok' })
    expect(await engineerOf('eng-pimchanok')).toEqual(engineer)
    const events = await eventsOf('ND-2042')
    expect(events).toHaveLength(eventCount + 1)
    expect(events.at(-1)).toMatchObject({
      kind: 'system',
      author: 'ระบบ',
      body: 'ส่งช่าง พิมพ์ชนก วงศ์ใหญ่ ไปหน้างาน',
      createdAt: NOW
    })
  })

  it('AC-5 ส่งช่างที่ไม่ทัน SLA ได้', async () => {
    const dispatch = await createDispatch('ND-2042', 'eng-thanakorn')

    expect(dispatch.etaMinutes).toBe(100)
  })

  it('AC-5 ช่างหนึ่งคนมี dispatch ได้หลาย Ticket', async () => {
    await createDispatch('ND-2042', 'eng-wichai')
    await createDispatch('ND-2038', 'eng-wichai')

    expect(await dispatchRows()).toHaveLength(2)
  })

  it('AC-5 ตอบ 400 INVALID_JSON เมื่อ Body ไม่ใช่ JSON', async () => {
    await expectRejected('ND-2042', '{engineerId', 400, INVALID_JSON)
  })

  it.each([
    ['ไม่มี engineerId', '{}'],
    ['engineerId เป็นข้อความว่าง', '{"engineerId":""}'],
    ['engineerId ไม่ใช่ข้อความ', '{"engineerId":5}']
  ])('AC-5 ตอบ 400 VALIDATION_ERROR เมื่อ%s', async (_case, body) => {
    await expectRejected('ND-2042', body, 400, MISSING_ENGINEER)
  })

  it('AC-5 ตอบ 400 VALIDATION_ERROR เมื่อเลข Ticket ผิดรูปแบบ', async () => {
    const res = await postDispatch('2042', 'eng-wichai')

    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error.code).toBe('VALIDATION_ERROR')
    expect(body.error.message).toContain('เลข Ticket ต้องอยู่ในรูปแบบ ND-1234')
  })

  it('AC-5 ตอบ 404 เมื่อไม่พบ Ticket', async () => {
    await expectRejected('ND-9999', engineerBody('eng-wichai'), 404, TICKET_NOT_FOUND)
  })

  it('AC-5 ตอบ 409 TICKET_RESOLVED เมื่อ Ticket ปิดแล้ว', async () => {
    await addTicket({ status: 'resolved', resolvedAfter: 15 })

    await expectRejected('ND-3001', engineerBody('eng-wichai'), 409, TICKET_RESOLVED)
  })

  it('AC-5 ตอบ 422 ONSITE_NOT_REQUIRED เมื่อ Ticket ไม่ต้องไปหน้างาน', async () => {
    await expectRejected('ND-2027', engineerBody('eng-wichai'), 422, ONSITE_NOT_REQUIRED)
  })

  it('AC-5 ตอบ 422 SITE_REQUIRED เมื่อ Ticket ยังไม่ระบุหน้างาน', async () => {
    await addTicket({ siteId: null })

    await expectRejected('ND-3001', engineerBody('eng-wichai'), 422, SITE_REQUIRED)
  })

  it('AC-5 ตอบ 404 เมื่อไม่พบช่าง', async () => {
    await expectRejected('ND-2042', engineerBody('eng-x'), 404, ENGINEER_NOT_FOUND)
  })

  it('AC-5 ตอบ 422 ENGINEER_UNAVAILABLE เมื่อช่างไม่ได้เข้างาน', async () => {
    await expectRejected('ND-2042', engineerBody('eng-kittipong'), 422, ENGINEER_UNAVAILABLE)
  })

  it.each(['assigned', 'en_route', 'onsite'])(
    'AC-5 ตอบ 409 DISPATCH_ALREADY_ACTIVE เมื่อ dispatch เดิมยังเป็น %s',
    async (target) => {
      const { id } = await createDispatch()
      if (target !== 'assigned') await moveTo(id, 'en_route')
      if (target === 'onsite') await moveTo(id, 'onsite')

      await expectRejected('ND-2042', engineerBody('eng-pimchanok'), 409, ALREADY_ACTIVE)
      expect(await dispatchRows()).toHaveLength(1)
    }
  )

  it('AC-5 ส่งช่างใหม่ได้หลังงานเดิมเป็น done', async () => {
    const first = await createDispatch()
    await moveTo(first.id, 'en_route')
    await moveTo(first.id, 'onsite')
    await moveTo(first.id, 'done')

    const second = await createDispatch('ND-2042', 'eng-pimchanok')

    expect(second.id).not.toBe(first.id)
    expect((await dispatchRows()).map((row) => row.status)).toEqual(['done', 'assigned'])
    expect((await ticketOf('ND-2042')).engineerId).toBe('eng-pimchanok')
  })

  it('AC-5 สองคำขอพร้อมกันสำเร็จเพียงหนึ่ง อีกคำขอตอบ DISPATCH_ALREADY_ACTIVE ไม่ใช่ 500', async () => {
    const responses = await Promise.all([
      postDispatch('ND-2042', 'eng-wichai'),
      postDispatch('ND-2042', 'eng-pimchanok')
    ])

    expect(responses.map((res) => res.status).sort()).toEqual([201, 409])
    const rejected = responses.find((res) => res.status === 409)
    expect(await rejected?.json()).toEqual(ALREADY_ACTIVE)
    expect(await dispatchRows()).toHaveLength(1)
  })

  it('AC-5 ฐานข้อมูลมี Unique Index กัน dispatch ที่ยังไม่จบซ้ำต่อ Ticket', async () => {
    const { id: ticketId } = await ticketOf('ND-2042')
    const insert = async (status: string) =>
      db.run(sql`INSERT INTO dispatches (ticket_id, engineer_id, status, eta_minutes, assigned_at)
        VALUES (${ticketId}, 'eng-wichai', ${status}, 10, ${NOW})`)

    await insert('done')
    await insert('done')
    await insert('assigned')

    await expect(insert('en_route')).rejects.toThrow()
  })

  it('AC-5 บันทึกเหตุการณ์ไม่สำเร็จ ต้องไม่มี dispatch และ Ticket ไม่เปลี่ยน', async () => {
    await breakEventInsert()
    const before = await snapshot()

    const res = await postDispatch('ND-2042', 'eng-wichai')

    expect(res.status).toBe(500)
    expect(await snapshot()).toEqual(before)
    expect(await dispatchRows()).toEqual([])
  })

  describe('ลำดับการตรวจตามตารางหัวข้อ 3.2', () => {
    it('AC-5 Body เสียมาก่อนเลข Ticket ผิดรูปแบบ', async () => {
      await expectRejected('2042', '{', 400, INVALID_JSON)
    })

    it('AC-5 ข้อมูลไม่ครบมาก่อนไม่พบ Ticket', async () => {
      await expectRejected('ND-9999', '{}', 400, MISSING_ENGINEER)
    })

    it('AC-5 ไม่พบ Ticket มาก่อนไม่พบช่าง', async () => {
      await expectRejected('ND-9999', engineerBody('eng-x'), 404, TICKET_NOT_FOUND)
    })

    it('AC-5 Ticket ปิดแล้วมาก่อนไม่ต้องไปหน้างาน', async () => {
      await expectRejected('ND-2001', engineerBody('eng-x'), 409, TICKET_RESOLVED)
    })

    it('AC-5 ไม่ต้องไปหน้างานมาก่อนไม่ระบุหน้างาน', async () => {
      await addTicket({ requiresOnsite: false, siteId: null })

      await expectRejected('ND-3001', engineerBody('eng-x'), 422, ONSITE_NOT_REQUIRED)
    })

    it('AC-5 ไม่ระบุหน้างานมาก่อนไม่พบช่าง', async () => {
      await addTicket({ siteId: null })

      await expectRejected('ND-3001', engineerBody('eng-x'), 422, SITE_REQUIRED)
    })

    it('AC-5 ไม่พบช่างมาก่อนมีการส่งช่างที่ยังไม่จบ', async () => {
      await createDispatch()

      await expectRejected('ND-2042', engineerBody('eng-x'), 404, ENGINEER_NOT_FOUND)
    })

    it('AC-5 ช่างไม่ได้เข้างานมาก่อนมีการส่งช่างที่ยังไม่จบ', async () => {
      await createDispatch()

      await expectRejected('ND-2042', engineerBody('eng-narong'), 422, ENGINEER_UNAVAILABLE)
    })
  })
})

describe('PATCH /api/dispatches/:id', () => {
  it('AC-6 เดินสถานะครบ assigned, en_route, onsite, done พร้อมเวลาของแต่ละขั้น', async () => {
    const created = await createDispatch()

    at(T1)
    expect(await moveTo(created.id, 'en_route')).toStrictEqual({
      ...created,
      status: 'en_route',
      enRouteAt: T1
    })
    at(T2)
    expect(await moveTo(created.id, 'onsite')).toStrictEqual({
      ...created,
      status: 'onsite',
      enRouteAt: T1,
      onsiteAt: T2
    })
    at(T3)
    expect(await moveTo(created.id, 'done')).toStrictEqual({
      ...created,
      status: 'done',
      enRouteAt: T1,
      onsiteAt: T2,
      doneAt: T3
    })
    expect(await dispatchRows()).toMatchObject([
      { status: 'done', assignedAt: NOW, enRouteAt: T1, onsiteAt: T2, doneAt: T3 }
    ])
  })

  it('AC-6 en_route เปลี่ยน Ticket และช่างเป็นกำลังเดินทางไปหน้างานของ Ticket', async () => {
    const { id } = await createDispatch('ND-2042', 'eng-pimchanok')
    const engineer = await engineerOf('eng-pimchanok')

    await moveTo(id, 'en_route')

    expect((await ticketOf('ND-2042')).status).toBe('en_route')
    expect(await engineerOf('eng-pimchanok')).toEqual({
      ...engineer,
      status: 'en_route',
      currentSiteId: 'site-vejthara-opd'
    })
  })

  it('AC-6 onsite บันทึก onsiteAt ของ Ticket และย้ายตำแหน่งช่างไปที่หน้างาน', async () => {
    const { id } = await createDispatch('ND-2042', 'eng-pimchanok')
    await moveTo(id, 'en_route')

    at(T2)
    await moveTo(id, 'onsite')

    expect(await ticketOf('ND-2042')).toMatchObject({ status: 'in_progress', onsiteAt: T2 })
    expect(await engineerOf('eng-pimchanok')).toMatchObject({
      status: 'onsite',
      lat: 13.7645,
      lng: 100.5312,
      currentSiteId: 'site-vejthara-opd'
    })
  })

  it('AC-6 onsite ครั้งที่สองไม่เขียนทับ onsiteAt เดิมของ Ticket', async () => {
    const first = await createDispatch()
    await moveTo(first.id, 'en_route')
    at(T1)
    await moveTo(first.id, 'onsite')
    await moveTo(first.id, 'done')

    const second = await createDispatch('ND-2042', 'eng-pimchanok')
    await moveTo(second.id, 'en_route')
    at(T2)
    const result = await moveTo(second.id, 'onsite')

    expect(result.onsiteAt).toBe(T2)
    expect((await ticketOf('ND-2042')).onsiteAt).toBe(T1)
  })

  it('AC-6 done ไม่ปิด Ticket และคืนช่างเป็นว่าง', async () => {
    const { id } = await createDispatch()
    await moveTo(id, 'en_route')
    await moveTo(id, 'onsite')
    const ticket = await ticketOf('ND-2042')

    at(T3)
    await moveTo(id, 'done')

    expect(await ticketOf('ND-2042')).toEqual(ticket)
    expect(await engineerOf('eng-wichai')).toMatchObject({
      status: 'available',
      currentSiteId: null,
      lat: 13.7645,
      lng: 100.5312
    })
  })

  it.each([
    ['en_route', 'site-vejthara-admin'],
    ['onsite', 'site-vejthara-admin']
  ])(
    'AC-6 done ขณะช่างมีงานอื่นสถานะ %s ให้สถานะและหน้างานของช่างตามงานนั้น',
    async (otherStatus, otherSite) => {
      const first = await createDispatch('ND-2042', 'eng-wichai')
      await moveTo(first.id, 'en_route')
      await moveTo(first.id, 'onsite')
      const other = await createDispatch('ND-2038', 'eng-wichai')
      await moveTo(other.id, 'en_route')
      if (otherStatus === 'onsite') await moveTo(other.id, 'onsite')

      await moveTo(first.id, 'done')

      expect(await engineerOf('eng-wichai')).toMatchObject({
        status: otherStatus,
        currentSiteId: otherSite
      })
    }
  )

  it('AC-6 done ขณะช่างมีงานอื่นเพียง assigned คืนช่างเป็นว่าง', async () => {
    const first = await createDispatch('ND-2042', 'eng-wichai')
    await createDispatch('ND-2038', 'eng-wichai')
    await moveTo(first.id, 'en_route')
    await moveTo(first.id, 'onsite')

    await moveTo(first.id, 'done')

    expect(await engineerOf('eng-wichai')).toMatchObject({
      status: 'available',
      currentSiteId: null
    })
  })

  it('AC-6 บันทึก ticket_events แบบ system ทุกครั้งที่เปลี่ยนสถานะ', async () => {
    const eventCount = (await eventsOf('ND-2042')).length
    const { id } = await createDispatch()
    at(T1)
    await moveTo(id, 'en_route')
    at(T2)
    await moveTo(id, 'onsite')
    at(T3)
    await moveTo(id, 'done')

    const added = (await eventsOf('ND-2042')).slice(eventCount)

    expect(
      added.map(({ kind, author, body, createdAt }) => [kind, author, body, createdAt])
    ).toEqual([
      ['system', 'ระบบ', 'ส่งช่าง วิชัย สายทอง ไปหน้างาน', NOW],
      ['system', 'ระบบ', 'วิชัย สายทอง กำลังเดินทางไปหน้างาน', T1],
      ['system', 'ระบบ', 'วิชัย สายทอง ถึงหน้างานแล้ว', T2],
      ['system', 'ระบบ', 'วิชัย สายทอง จบงานที่หน้างาน', T3]
    ])
  })

  it('AC-6 Ticket ที่รอลูกค้าไม่เปลี่ยนสถานะ แต่ฟิลด์อื่นยังบันทึก', async () => {
    await addTicket({
      ...PREMIUM,
      status: 'waiting_customer',
      pausedReason: 'รอลูกค้าเปิดห้อง Server'
    })
    const { id } = await createDispatch('ND-3001', 'eng-pimchanok')
    expect(await ticketOf('ND-3001')).toMatchObject({
      status: 'waiting_customer',
      engineerId: 'eng-pimchanok'
    })

    await moveTo(id, 'en_route')
    expect((await ticketOf('ND-3001')).status).toBe('waiting_customer')
    expect((await engineerOf('eng-pimchanok')).status).toBe('en_route')

    at(T2)
    await moveTo(id, 'onsite')
    expect(await ticketOf('ND-3001')).toMatchObject({
      status: 'waiting_customer',
      pausedReason: 'รอลูกค้าเปิดห้อง Server',
      onsiteAt: T2
    })
    expect((await engineerOf('eng-pimchanok')).status).toBe('onsite')
    expect((await eventsOf('ND-3001')).at(-1)?.body).toBe('พิมพ์ชนก วงศ์ใหญ่ ถึงหน้างานแล้ว')
  })

  it.each([
    ['ข้ามขั้นจาก assigned เป็น onsite', [], 'onsite', 'assigned', 'en_route'],
    ['ข้ามขั้นจาก assigned เป็น done', [], 'done', 'assigned', 'en_route'],
    ['ข้ามขั้นจาก en_route เป็น done', ['en_route'], 'done', 'en_route', 'onsite'],
    ['ย้อนจาก en_route เป็น assigned', ['en_route'], 'assigned', 'en_route', 'onsite'],
    ['ย้อนจาก onsite เป็น en_route', ['en_route', 'onsite'], 'en_route', 'onsite', 'done'],
    ['ส่ง assigned ซ้ำ', [], 'assigned', 'assigned', 'en_route'],
    ['ส่ง en_route ซ้ำ', ['en_route'], 'en_route', 'en_route', 'onsite'],
    ['ส่ง onsite ซ้ำ', ['en_route', 'onsite'], 'onsite', 'onsite', 'done']
  ])(
    'AC-6 ตอบ 409 INVALID_TRANSITION เมื่อ%s และไม่มีข้อมูลเปลี่ยน',
    async (_case, steps, target, from, next) => {
      const { id } = await createDispatch()
      for (const step of steps) await moveTo(id, step)
      const before = await snapshot()
      const rows = await dispatchRows()

      at(T3)
      const res = await patchStatus(id, target)

      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({
        error: {
          code: 'INVALID_TRANSITION',
          message: `เปลี่ยนจาก ${from} เป็น ${target} ไม่ได้ ขั้นถัดไปคือ ${next}`
        }
      })
      expect(await snapshot()).toEqual(before)
      expect(await dispatchRows()).toEqual(rows)
    }
  )

  it.each(['assigned', 'en_route', 'onsite', 'done'])(
    'AC-6 งานที่ done แล้ว ส่ง %s ตอบ INVALID_TRANSITION ว่างานจบแล้ว',
    async (target) => {
      const { id } = await createDispatch()
      for (const step of ['en_route', 'onsite', 'done']) await moveTo(id, step)
      const before = await snapshot()

      const res = await patchStatus(id, target)

      expect(res.status).toBe(409)
      const body = await res.json()
      expect(body.error.code).toBe('INVALID_TRANSITION')
      expect(body.error.message).toContain('จบแล้ว')
      expect(await snapshot()).toEqual(before)
    }
  )

  it('AC-6 ตอบ 400 INVALID_JSON เมื่อ Body ไม่ใช่ JSON', async () => {
    const res = await send('PATCH', '/api/dispatches/1', '{status')

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual(INVALID_JSON)
  })

  it.each([
    ['สถานะที่ไม่รู้จัก', '{"status":"cancelled"}'],
    ['ไม่มี status', '{}']
  ])('AC-6 ตอบ 400 VALIDATION_ERROR เมื่อส่ง%s', async (_case, body) => {
    const res = await send('PATCH', '/api/dispatches/1', body)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'ข้อมูลไม่ถูกต้อง status: เลือกจาก assigned, en_route, onsite, done'
      }
    })
  })

  it.each(['abc', '0', '-1', '1.5'])('AC-6 ตอบ 400 VALIDATION_ERROR เมื่อ id เป็น %s', async (id) => {
    const res = await patchStatus(id, 'en_route')

    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error.code).toBe('VALIDATION_ERROR')
  })

  it('AC-6 ตอบ 404 เมื่อไม่พบการส่งช่าง', async () => {
    const res = await patchStatus(99, 'en_route')

    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'ไม่พบการส่งช่างรหัส 99 ตรวจรหัสอีกครั้ง' }
    })
  })

  it.each([
    ['en_route', []],
    ['onsite', ['en_route']],
    ['done', ['en_route', 'onsite']]
  ])('AC-6 เปลี่ยนเป็น %s แล้วบันทึกเหตุการณ์ไม่สำเร็จ ต้องไม่มีข้อมูลใดเปลี่ยน', async (target, steps) => {
    const { id } = await createDispatch()
    for (const step of steps) await moveTo(id, step)
    await breakEventInsert()
    const before = await snapshot()
    const rows = await dispatchRows()

    at(T3)
    const res = await patchStatus(id, target)

    expect(res.status).toBe(500)
    expect(await snapshot()).toEqual(before)
    expect(await dispatchRows()).toEqual(rows)
  })
})
