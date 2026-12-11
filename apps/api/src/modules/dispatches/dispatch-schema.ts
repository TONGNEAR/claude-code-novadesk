import { z } from 'zod'
import { DISPATCH_STATUSES } from '../../db/schema'

export const createDispatchInput = z.object(
  { engineerId: z.string('ต้องเลือกช่าง').min(1, 'ต้องเลือกช่าง') },
  'ต้องเลือกช่าง'
)
export type CreateDispatchInput = z.infer<typeof createDispatchInput>

const INVALID_ID = 'รหัสการส่งช่างต้องเป็นจำนวนเต็มบวก'

export const dispatchIdParam = z.object({
  id: z.coerce.number(INVALID_ID).int(INVALID_ID).positive(INVALID_ID)
})

export const updateDispatchInput = z.object(
  {
    status: z.enum(DISPATCH_STATUSES, `เลือกจาก ${DISPATCH_STATUSES.join(', ')}`)
  },
  `ต้องระบุ status เลือกจาก ${DISPATCH_STATUSES.join(', ')}`
)
export type UpdateDispatchInput = z.infer<typeof updateDispatchInput>
