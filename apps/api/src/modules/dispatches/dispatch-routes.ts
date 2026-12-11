import { Hono } from 'hono'
import type { Db } from '../../db/client'
import { readJson } from '../../lib/read-json'
import { parseOrThrow } from '../../lib/validate'
import { dispatchIdParam, updateDispatchInput } from './dispatch-schema'
import { updateDispatchStatus } from './dispatch-service'

export const dispatchRoutes = (db: Db, now: () => Date) =>
  new Hono().patch('/:id', async (c) => {
    const { id } = parseOrThrow(dispatchIdParam, c.req.param())
    const input = parseOrThrow(updateDispatchInput, await readJson(c.req))
    return c.json(await updateDispatchStatus(db, id, input, now()))
  })
