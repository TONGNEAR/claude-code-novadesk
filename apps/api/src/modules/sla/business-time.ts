// เวลาทำการ: จ.-ศ. 08:30-17:30 เวลาประเทศไทย (UTC+7 ไม่มี DST) ไม่นับวันหยุด

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const OFFSET = 7 * 60 * MINUTE
const OPEN = (8 * 60 + 30) * MINUTE
const CLOSE = (17 * 60 + 30) * MINUTE

export const BUSINESS_DAY_MINUTES = (CLOSE - OPEN) / MINUTE

// ทำงานกับ "เวลาไทยที่เขียนเป็น epoch" เพื่อให้ตัดวันที่ตามเที่ยงคืนของไทย
const startOfDay = (local: number) => Math.floor(local / DAY) * DAY

const isWorkday = (dayStart: number, holidays: ReadonlySet<string>) => {
  const date = new Date(dayStart)
  const weekday = date.getUTCDay()
  return weekday !== 0 && weekday !== 6 && !holidays.has(date.toISOString().slice(0, 10))
}

/** นาทีทำการระหว่างสองเวลา ถ้า to ไม่เกิน from ได้ 0 */
export const businessMinutesBetween = (from: Date, to: Date, holidays: ReadonlySet<string>) => {
  const start = from.getTime() + OFFSET
  const end = to.getTime() + OFFSET
  let total = 0
  for (let day = startOfDay(start); day < end; day += DAY) {
    if (!isWorkday(day, holidays)) continue
    total += Math.max(0, Math.min(end, day + CLOSE) - Math.max(start, day + OPEN))
  }
  return total / MINUTE
}

/** เวลาที่ครบจำนวนนาทีทำการ นับจาก from */
export const addBusinessMinutes = (from: Date, minutes: number, holidays: ReadonlySet<string>) => {
  const start = from.getTime() + OFFSET
  let left = minutes * MINUTE
  for (let day = startOfDay(start); ; day += DAY) {
    if (!isWorkday(day, holidays)) continue
    const begin = Math.max(start, day + OPEN)
    const available = day + CLOSE - begin
    if (available <= 0) continue
    if (left <= available) return new Date(begin + left - OFFSET)
    left -= available
  }
}
