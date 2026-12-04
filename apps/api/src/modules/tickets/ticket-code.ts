import { desc, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { tickets } from '../../db/schema'

const PREFIX = 'ND-'

// เทียบเลขเป็นตัวเลข เพราะถ้าเทียบเป็นข้อความ ND-999 จะมากกว่า ND-1000
const codeNumber = sql`cast(substr(${tickets.code}, ${PREFIX.length + 1}) as integer)`

/** หาเลข Ticket ถัดไปจากเลขล่าสุดในระบบ เช่น ND-2044 → ND-2045 */
export const nextTicketCode = async (db: Db) => {
  const [last] = await db.select().from(tickets).orderBy(desc(codeNumber)).limit(1)
  if (!last) return `${PREFIX}1`
  const lastNumber = Number(last.code.slice(PREFIX.length))
  return `${PREFIX}${lastNumber + 1}`
}
