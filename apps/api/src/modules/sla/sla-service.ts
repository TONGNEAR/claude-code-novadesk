import { eq, ne } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { contracts, customers, engineers, holidays, tickets } from '../../db/schema'
import { evaluateSla, formatSlaDuration } from './sla-engine'

const HOUR = 60 * 60_000
const TIER_LABELS = { premium: 'Premium', standard: 'Standard', basic: 'Basic' }

/** ภาพรวม SLA ของ Ticket ที่ยังไม่ปิด พร้อมรายการที่ต้องจัดการก่อน (เกินและใกล้เกิน) */
export const getSlaToday = async (db: Db, now: Date) => {
  const holidayRows = await db.select({ date: holidays.date }).from(holidays)
  const holidayDates = new Set(holidayRows.map((row) => row.date))
  const rows = await db
    .select({ ticket: tickets, customer: customers, contract: contracts, engineer: engineers })
    .from(tickets)
    .innerJoin(customers, eq(tickets.customerId, customers.id))
    .innerJoin(contracts, eq(tickets.contractId, contracts.id))
    .leftJoin(engineers, eq(tickets.engineerId, engineers.id))
    .where(ne(tickets.status, 'resolved'))

  const evaluated = rows.flatMap(({ ticket, customer, contract, engineer }) => {
    const sla = evaluateSla(ticket, contract.tier, now, holidayDates)
    if (!sla) return []
    return [
      {
        code: ticket.code,
        title: ticket.title,
        priority: ticket.priority,
        requiresOnsite: ticket.requiresOnsite,
        customer: { name: customer.name },
        contract: { tier: contract.tier, tierLabel: TIER_LABELS[contract.tier] },
        engineer: engineer ? { name: engineer.name, initials: engineer.initials } : null,
        sla
      }
    ]
  })

  const items = evaluated
    .filter(({ sla }) => sla.state === 'breach' || sla.state === 'risk')
    .sort(
      (a, b) =>
        a.sla.remainingMinutes - b.sla.remainingMinutes || a.sla.dueAt.localeCompare(b.sla.dueAt)
    )
  const breached = items.filter(({ sla }) => sla.state === 'breach')
  // ภายใน 1 ชม. คิดตามเวลาจริง ไม่ใช่เวลาทำการ
  const dueWithinHour = evaluated.filter(
    ({ sla }) =>
      (sla.state === 'ok' || sla.state === 'risk') &&
      new Date(sla.dueAt).getTime() - now.getTime() <= HOUR
  )
  const longest = breached[0]

  return {
    asOf: now.toISOString(),
    summary: {
      breach: {
        count: breached.length,
        longest: longest
          ? formatSlaDuration(
              longest.sla.remainingMinutes,
              longest.contract.tier !== 'premium' ||
                (longest.priority === 4 && longest.sla.stage === 'resolve')
            )
          : null
      },
      dueWithinHour: {
        count: dueWithinHour.length,
        unassigned: dueWithinHour.filter(({ engineer }) => !engineer).length
      },
      paused: { count: evaluated.filter(({ sla }) => sla.state === 'paused').length }
    },
    items
  }
}
