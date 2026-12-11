// จัดรูปแบบข้อความบนหน้าจอ (ไม่คำนวณ SLA ค่า SLA มาจาก API ทั้งหมด)

const TIME_ZONE = 'Asia/Bangkok'

const timeFormat = new Intl.DateTimeFormat('th-TH', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
})
const dateFormat = new Intl.DateTimeFormat('th-TH', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric'
})

export const formatTime = (value: string | Date) => timeFormat.format(new Date(value))
export const formatDate = (value: string | Date) => dateFormat.format(new Date(value))

/** เวลา ถ้าไม่ใช่วันนี้จะนำหน้าด้วยวันที่ */
export const formatDateTime = (value: string | Date) => {
  const date = formatDate(value)
  const time = formatTime(value)
  return date === formatDate(new Date()) ? time : `${date} ${time}`
}

/** ระยะเวลาแสดงไม่เกิน 2 หน่วย เช่น "1 ชม. 15 นาที" (design.md หัวข้อ 5) */
export const formatDuration = (totalMinutes: number) => {
  const minutes = Math.abs(totalMinutes)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const rest = minutes % 60
  if (days) return hours ? `${days} วัน ${hours} ชม.` : `${days} วัน`
  if (hours) return rest ? `${hours} ชม. ${rest} นาที` : `${hours} ชม.`
  return `${rest} นาที`
}

/** อักษรย่อ 2 ตัวจากพยัญชนะแรกของชื่อและนามสกุล */
export const initialsOf = (name: string) =>
  name
    .split(' ')
    .slice(0, 2)
    .map((word) => /[ก-ฮA-Za-z]/.exec(word)?.[0] ?? '')
    .join('')
