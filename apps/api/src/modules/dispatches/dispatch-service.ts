import { and, eq, inArray, ne } from 'drizzle-orm'
import type { Db } from '../../db/client'
import {
  DISPATCH_STATUSES,
  contracts,
  dispatches,
  engineers,
  sites,
  ticketEvents,
  tickets,
  type ContractTier,
  type Dispatch,
  type DispatchStatus,
  type Site,
  type Ticket
} from '../../db/schema'
import { runInTransaction, type Tx } from '../../db/transaction'
import { calcSla } from '../../legacy/sla'
import { AppError, notFound } from '../../lib/errors'
import type { CreateDispatchInput, UpdateDispatchInput } from './dispatch-schema'
import { rankEngineers, type EngineerPosition } from './eta'

/** Ticket ที่ผ่านการตรวจแล้วว่าส่งช่างได้ */
const loadDispatchableTicket = async (db: Db | Tx, code: string) => {
  const [row] = await db
    .select({ ticket: tickets, contract: contracts, site: sites })
    .from(tickets)
    .innerJoin(contracts, eq(tickets.contractId, contracts.id))
    .leftJoin(sites, eq(tickets.siteId, sites.id))
    .where(eq(tickets.code, code))

  if (!row) throw notFound(`ไม่พบ Ticket ${code} ตรวจเลข Ticket อีกครั้ง`)
  if (row.ticket.status === 'resolved') {
    throw new AppError(409, 'TICKET_RESOLVED', 'Ticket นี้แก้ไขแล้ว ส่งช่างไม่ได้ ถ้าปัญหายังอยู่ให้รับแจ้งเหตุใหม่')
  }
  if (!row.ticket.requiresOnsite) {
    throw new AppError(
      422,
      'ONSITE_NOT_REQUIRED',
      'Ticket นี้ไม่ได้ระบุว่าต้องไปหน้างาน แก้ข้อมูล Ticket ก่อนส่งช่าง'
    )
  }
  if (!row.site) {
    throw new AppError(422, 'SITE_REQUIRED', 'Ticket นี้ยังไม่ได้ระบุหน้างาน เพิ่มหน้างานก่อนส่งช่าง')
  }
  return { ticket: row.ticket, tier: row.contract.tier, site: row.site }
}

const engineerRows = (db: Db | Tx) =>
  db
    .select({ engineer: engineers, currentSite: sites })
    .from(engineers)
    .leftJoin(sites, eq(engineers.currentSiteId, sites.id))

type EngineerRow = Awaited<ReturnType<typeof engineerRows>>[number]

const toPosition = ({ engineer, currentSite }: EngineerRow): EngineerPosition => ({
  ...engineer,
  currentSite
})

/** เวลาที่เหลือของขั้น "ถึงหน้างาน" หรือ null เมื่อไม่มีขั้นนี้แล้ว (P4 หรือถึงแล้ว) */
const onsiteRemainingMinutes = (ticket: Ticket, tier: ContractTier, now: Date): number | null => {
  if (ticket.priority === 4 || ticket.onsiteAt) return null
  // calcSla คืนขั้นถัดไป จึงส่งสำเนาที่ถือว่าตอบรับแล้ว เพื่อให้ได้ขั้นถึงหน้างาน
  const acknowledged = { ...ticket, acknowledgedAt: ticket.acknowledgedAt ?? ticket.reportedAt }
  return calcSla(acknowledged, tier, now).remainingMinutes
}

const rankForTicket = (
  rows: EngineerRow[],
  ticket: Ticket,
  site: Site,
  remainingMinutes: number | null
) =>
  rankEngineers({
    engineers: rows.map(toPosition),
    site,
    customerId: ticket.customerId,
    remainingMinutes
  })

export const suggestEngineers = async (db: Db, code: string, now: Date) => {
  const { ticket, tier, site } = await loadDispatchableTicket(db, code)
  const rows = await engineerRows(db)
  const remainingMinutes = onsiteRemainingMinutes(ticket, tier, now)
  const byId = new Map(rows.map(({ engineer }) => [engineer.id, engineer]))

  const items = rankForTicket(rows, ticket, site, remainingMinutes).map((item) => {
    const engineer = byId.get(item.engineerId)
    return { ...item, initials: engineer?.initials, team: engineer?.team }
  })
  return { remainingMinutes, items }
}

const toResponse = (dispatch: Dispatch, ticketCode: string) => ({
  id: dispatch.id,
  ticketCode,
  engineerId: dispatch.engineerId,
  status: dispatch.status,
  etaMinutes: dispatch.etaMinutes,
  assignedAt: dispatch.assignedAt,
  enRouteAt: dispatch.enRouteAt,
  onsiteAt: dispatch.onsiteAt,
  doneAt: dispatch.doneAt
})

const addSystemEvent = (tx: Tx, ticketId: number, body: string, createdAt: string) =>
  tx.insert(ticketEvents).values({ ticketId, kind: 'system', author: 'ระบบ', body, createdAt })

const alreadyActive = () =>
  new AppError(409, 'DISPATCH_ALREADY_ACTIVE', 'Ticket นี้มีการส่งช่างที่ยังไม่จบ ปิดงานเดิมก่อนส่งช่างใหม่')

// Drizzle ห่อ Error ของ SQLite ไว้ใน cause
const isActiveTicketConflict = (error: unknown) =>
  error instanceof Error &&
  error.cause instanceof Error &&
  error.cause.message.includes('UNIQUE constraint failed: dispatches.ticket_id')

export const createDispatch = async (
  db: Db,
  code: string,
  { engineerId }: CreateDispatchInput,
  now: Date
) => {
  const assignedAt = now.toISOString()

  const insert = async (tx: Tx) => {
    const { ticket, tier, site } = await loadDispatchableTicket(tx, code)

    const [row] = await engineerRows(tx).where(eq(engineers.id, engineerId))
    if (!row) throw notFound(`ไม่พบช่างรหัส ${engineerId} ตรวจรหัสช่างอีกครั้ง`)

    const [ranked] = rankForTicket([row], ticket, site, onsiteRemainingMinutes(ticket, tier, now))
    // rankEngineers ตัดช่างสถานะ off ออก
    if (!ranked) {
      throw new AppError(422, 'ENGINEER_UNAVAILABLE', 'ช่างคนนี้ไม่ได้เข้างาน เลือกช่างคนอื่น')
    }

    const [active] = await tx
      .select({ id: dispatches.id })
      .from(dispatches)
      .where(and(eq(dispatches.ticketId, ticket.id), ne(dispatches.status, 'done')))
    if (active) throw alreadyActive()

    const [dispatch] = await tx
      .insert(dispatches)
      .values({ ticketId: ticket.id, engineerId, etaMinutes: ranked.etaMinutes, assignedAt })
      .returning()
    if (!dispatch) throw new Error('บันทึกการส่งช่างไม่สำเร็จ')

    await tx.update(tickets).set({ engineerId }).where(eq(tickets.id, ticket.id))
    await addSystemEvent(tx, ticket.id, `ส่งช่าง ${row.engineer.name} ไปหน้างาน`, assignedAt)

    return toResponse(dispatch, ticket.code)
  }

  try {
    return await runInTransaction(db, insert)
  } catch (error) {
    if (isActiveTicketConflict(error)) throw alreadyActive()
    throw error
  }
}

const assertNextStatus = (from: DispatchStatus, target: DispatchStatus) => {
  const next = DISPATCH_STATUSES[DISPATCH_STATUSES.indexOf(from) + 1]
  if (target === next) return
  throw new AppError(
    409,
    'INVALID_TRANSITION',
    next
      ? `เปลี่ยนจาก ${from} เป็น ${target} ไม่ได้ ขั้นถัดไปคือ ${next}`
      : 'การส่งช่างนี้จบแล้ว เปลี่ยนสถานะไม่ได้ ถ้าต้องไปหน้างานอีกให้ส่งช่างใหม่'
  )
}

/** Ticket ที่รอลูกค้าหรือปิดแล้วไม่เปลี่ยนสถานะ เพื่อไม่ให้ SLA กลับมานับหรือ Ticket ถูกเปิดใหม่เอง */
const keepsTicketStatus = (ticket: Ticket) =>
  ticket.status === 'waiting_customer' || ticket.status === 'resolved'

/** สถานะช่างหลังจบงาน: ถ้ายังมีงานอื่นที่เดินทางหรืออยู่หน้างาน ให้ตามงานนั้น (onsite มาก่อน) */
const engineerAfterDone = async (tx: Tx, engineerId: string, doneId: number) => {
  const others = await tx
    .select({ status: dispatches.status, siteId: tickets.siteId })
    .from(dispatches)
    .innerJoin(tickets, eq(dispatches.ticketId, tickets.id))
    .where(
      and(
        eq(dispatches.engineerId, engineerId),
        ne(dispatches.id, doneId),
        inArray(dispatches.status, ['en_route', 'onsite'])
      )
    )
  const current = others.find((other) => other.status === 'onsite') ?? others[0]
  if (!current) return { status: 'available' as const, currentSiteId: null }
  return {
    status: current.status === 'onsite' ? ('onsite' as const) : ('en_route' as const),
    currentSiteId: current.siteId
  }
}

export const updateDispatchStatus = async (
  db: Db,
  id: number,
  { status }: UpdateDispatchInput,
  now: Date
) =>
  runInTransaction(db, async (tx) => {
    const [row] = await tx
      .select({ dispatch: dispatches, ticket: tickets, engineer: engineers, site: sites })
      .from(dispatches)
      .innerJoin(tickets, eq(dispatches.ticketId, tickets.id))
      .innerJoin(engineers, eq(dispatches.engineerId, engineers.id))
      .leftJoin(sites, eq(tickets.siteId, sites.id))
      .where(eq(dispatches.id, id))
    if (!row) throw notFound(`ไม่พบการส่งช่างรหัส ${id} ตรวจรหัสอีกครั้ง`)

    const { dispatch, ticket, engineer, site } = row
    assertNextStatus(dispatch.status, status)

    const at = now.toISOString()
    const timestamps = {
      assigned: {},
      en_route: { enRouteAt: at },
      onsite: { onsiteAt: at },
      done: { doneAt: at }
    }[status]
    const [updated] = await tx
      .update(dispatches)
      .set({ status, ...timestamps })
      .where(eq(dispatches.id, id))
      .returning()
    if (!updated) throw new Error('บันทึกสถานะการส่งช่างไม่สำเร็จ')

    const updateEngineer = (values: Partial<typeof engineers.$inferInsert>) =>
      tx.update(engineers).set(values).where(eq(engineers.id, engineer.id))
    const updateTicket = (values: Partial<typeof tickets.$inferInsert>) =>
      tx.update(tickets).set(values).where(eq(tickets.id, ticket.id))

    let message = ''
    if (status === 'en_route') {
      if (!keepsTicketStatus(ticket)) await updateTicket({ status: 'en_route' })
      await updateEngineer({ status: 'en_route', currentSiteId: ticket.siteId })
      message = `${engineer.name} กำลังเดินทางไปหน้างาน`
    } else if (status === 'onsite') {
      await updateTicket({
        status: keepsTicketStatus(ticket) ? ticket.status : 'in_progress',
        onsiteAt: ticket.onsiteAt ?? at
      })
      await updateEngineer({
        status: 'onsite',
        currentSiteId: ticket.siteId,
        ...(site ? { lat: site.lat, lng: site.lng } : {})
      })
      message = `${engineer.name} ถึงหน้างานแล้ว`
    } else if (status === 'done') {
      await updateEngineer(await engineerAfterDone(tx, engineer.id, id))
      message = `${engineer.name} จบงานที่หน้างาน`
    }
    await addSystemEvent(tx, ticket.id, message, at)

    return toResponse(updated, ticket.code)
  })
