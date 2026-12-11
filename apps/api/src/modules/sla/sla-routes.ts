import { Hono } from 'hono'
import type { Db } from '../../db/client'
import { getSlaToday } from './sla-service'

export const slaRoutes = (db: Db, now: () => Date) =>
  new Hono().get('/today', async (c) => c.json(await getSlaToday(db, now())))
