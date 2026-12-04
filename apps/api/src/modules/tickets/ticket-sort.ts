type QueueRow = {
  code: string
  sla: { stage: string | null; state: string; remainingMinutes: number }
}

const codeNumber = (code: string) => Number(code.slice(code.indexOf('-') + 1))

// กลุ่มในคิว: กำลังนับเวลา, หยุดนับ, ปิดแล้ว
const queueGroup = ({ sla }: QueueRow) => {
  if (!sla.stage) return 2
  return sla.state === 'paused' ? 1 : 0
}

const compareQueue = (a: QueueRow, b: QueueRow) => {
  const group = queueGroup(a) - queueGroup(b)
  if (group !== 0) return group
  if (!a.sla.stage) return codeNumber(b.code) - codeNumber(a.code)
  return a.sla.remainingMinutes - b.sla.remainingMinutes || codeNumber(a.code) - codeNumber(b.code)
}

/**
 * เรียงคิวงานตามเวลาที่เหลือของ SLA ขั้นถัดไป น้อยไปมาก Ticket ที่หยุดนับอยู่ท้าย
 * เวลาเท่ากันเรียงตามเลข ส่วน Ticket ที่ปิดแล้วเรียงเลขใหม่ไปเก่า
 */
export const sortQueue = <T extends QueueRow>(rows: T[]) => [...rows].sort(compareQueue)
