import { z } from 'zod'
import { ENGINEER_TEAMS } from '../../db/schema'

export const engineerListQuery = z.object({
  team: z.enum(ENGINEER_TEAMS, `ไม่รู้จักทีมนี้ เลือกจาก ${ENGINEER_TEAMS.join(', ')}`).optional()
})
export type EngineerListQuery = z.infer<typeof engineerListQuery>

export const engineerIdParam = z.object({
  id: z.string().min(1, 'ต้องระบุรหัสช่าง')
})
