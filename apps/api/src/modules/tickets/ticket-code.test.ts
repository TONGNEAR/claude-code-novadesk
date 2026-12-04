import { describe, expect, it } from 'vitest'
import { ticketEvents, tickets } from '../../db/schema'
import { createTestDb, seedBasic, TEST_NOW } from '../../db/test-utils'
import { nextTicketCode } from './ticket-code'
import { createTicket } from './ticket-service'

const input = {
  customerId: 'cus-vejthara',
  contractId: 'ma-2569-014',
  title: 'เครื่องพิมพ์ห้องจ่ายยาไม่พิมพ์',
  priority: 3,
  channel: 'phone' as const,
  requiresOnsite: false
}

/** ฐานข้อมูลที่มี Ticket เฉพาะ ND-1 ถึง ND-1000 */
const dbWithThousandTickets = async () => {
  const db = createTestDb()
  await seedBasic(db)
  await db.delete(ticketEvents)
  await db.delete(tickets)
  await db.insert(tickets).values(
    Array.from({ length: 1000 }, (_, i) => ({
      code: `ND-${i + 1}`,
      customerId: input.customerId,
      contractId: input.contractId,
      title: `Ticket ${i + 1}`,
      description: '',
      priority: 3,
      channel: 'phone' as const,
      requiresOnsite: false,
      status: 'new' as const,
      reportedAt: TEST_NOW.toISOString()
    }))
  )
  return db
}

describe('เลข Ticket หลังมี ND-1 ถึง ND-1000', () => {
  it('nextTicketCode คืน ND-1001', async () => {
    const db = await dbWithThousandTickets()

    expect(await nextTicketCode(db)).toBe('ND-1001')
  })

  it('สร้าง Ticket ใหม่สำเร็จและได้เลข ND-1001', async () => {
    const db = await dbWithThousandTickets()

    const ticket = await createTicket(db, input, TEST_NOW)

    expect(ticket.code).toBe('ND-1001')
  })
})
