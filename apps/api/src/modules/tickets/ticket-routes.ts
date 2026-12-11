import { Hono } from 'hono'
import type { Db } from '../../db/client'
import { readJson } from '../../lib/read-json'
import { parseOrThrow } from '../../lib/validate'
import { createDispatchInput } from '../dispatches/dispatch-schema'
import { createDispatch, suggestEngineers } from '../dispatches/dispatch-service'
import { ticketCodeParam } from './ticket-schema'
import { getTicketByCode, listTickets } from './ticket-service'

export const ticketRoutes = (db: Db, now: () => Date) =>
  new Hono()
    .get('/', async (c) => {
      const items = await listTickets(db, now())
      return c.json({ items, total: items.length })
    })
    .get('/:code', async (c) => {
      const { code } = parseOrThrow(ticketCodeParam, c.req.param())
      return c.json(await getTicketByCode(db, code, now()))
    })
    .get('/:code/engineer-suggestions', async (c) => {
      const { code } = parseOrThrow(ticketCodeParam, c.req.param())
      return c.json(await suggestEngineers(db, code, now()))
    })
    .post('/:code/dispatches', async (c) => {
      // อ่าน Body ก่อน เพื่อให้ INVALID_JSON มาเป็นลำดับแรกตามสเปก
      const body = await readJson(c.req)
      const { code } = parseOrThrow(ticketCodeParam, c.req.param())
      const input = parseOrThrow(createDispatchInput, body)
      return c.json(await createDispatch(db, code, input, now()), 201)
    })
