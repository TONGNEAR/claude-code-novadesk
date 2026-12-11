import type { HonoRequest } from 'hono'
import { AppError } from './errors'

/** อ่าน Body แบบ JSON ถ้าอ่านไม่ได้จะโยน AppError 400 INVALID_JSON (c.req.json() เองจะทำให้ตอบ 500) */
export const readJson = async (req: HonoRequest): Promise<unknown> => {
  try {
    return await req.json()
  } catch {
    throw new AppError(400, 'INVALID_JSON', 'อ่านข้อมูลไม่ได้ ตรวจว่าส่ง JSON ที่ถูกต้อง')
  }
}
