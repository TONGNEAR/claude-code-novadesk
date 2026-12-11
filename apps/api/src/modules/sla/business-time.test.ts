import { describe, expect, it } from 'vitest'
import { addBusinessMinutes, businessMinutesBetween } from './business-time'

// เวลาไทย (UTC+7) พฤ. 3 ธ.ค. 2569, จ. 7 ธ.ค. เป็นวันหยุดชดเชย
const th = (value: string) => new Date(`${value}:00+07:00`)
const holidays = new Set(['2026-12-07', '2026-12-10'])

describe('businessMinutesBetween', () => {
  it('นับเฉพาะ 08:30-17:30', () => {
    const minutes = businessMinutesBetween(th('2026-12-03T07:00'), th('2026-12-03T19:00'), holidays)
    expect(minutes).toBe(540)
  })

  it('ข้ามคืน', () => {
    const minutes = businessMinutesBetween(th('2026-12-02T17:00'), th('2026-12-03T09:00'), holidays)
    expect(minutes).toBe(60)
  })

  it('ข้ามสุดสัปดาห์และวันหยุดชดเชย', () => {
    const minutes = businessMinutesBetween(th('2026-12-04T17:00'), th('2026-12-08T09:00'), holidays)
    expect(minutes).toBe(60)
  })

  it('ช่วงที่ย้อนเวลาได้ 0', () => {
    expect(businessMinutesBetween(th('2026-12-03T12:00'), th('2026-12-03T11:00'), holidays)).toBe(0)
  })
})

describe('addBusinessMinutes', () => {
  it('ภายในวันเดียวกัน', () => {
    expect(addBusinessMinutes(th('2026-12-03T10:00'), 30, holidays)).toEqual(th('2026-12-03T10:30'))
  })

  it('จบพอดีเวลาเลิกงาน', () => {
    expect(addBusinessMinutes(th('2026-12-03T17:00'), 30, holidays)).toEqual(th('2026-12-03T17:30'))
  })

  it('รับแจ้งวันหยุดเริ่มนับวันทำการถัดไป', () => {
    expect(addBusinessMinutes(th('2026-12-05T11:00'), 30, holidays)).toEqual(th('2026-12-08T09:00'))
  })
})
