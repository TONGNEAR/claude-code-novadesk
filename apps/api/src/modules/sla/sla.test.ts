import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../app'
import { createTestDb, seedBasic, TEST_NOW } from '../../db/test-utils'

type Body = {
  asOf: string
  summary: {
    breach: { count: number; longest: string | null }
    dueWithinHour: { count: number; unassigned: number }
    paused: { count: number }
  }
  items: { code: string; sla: { state: string; remainingMinutes: number } }[]
}

let app: ReturnType<typeof createApp>

beforeEach(async () => {
  const db = createTestDb()
  await seedBasic(db)
  app = createApp({ db, now: () => TEST_NOW })
})

describe('GET /api/sla/today', () => {
  it('สรุปจำนวนและเรียงงานที่ต้องจัดการตามเวลาที่เหลือ', async () => {
    const res = await app.request('/api/sla/today')
    expect(res.status).toBe(200)
    const body = (await res.json()) as Body

    expect(body.asOf).toBe(TEST_NOW.toISOString())
    // ND-2038 Premium รับแจ้ง 130 นาที เกิน 10 นาที
    expect(body.summary.breach).toEqual({ count: 1, longest: '10 นาที' })
    // ND-2040 เหลือ 6 นาที, ND-2042 เหลือ 25 นาที (ยังไม่มีช่างทั้งคู่)
    expect(body.summary.dueWithinHour).toEqual({ count: 2, unassigned: 2 })
    expect(body.summary.paused).toEqual({ count: 1 })
    expect(body.items.map((item) => item.code)).toEqual(['ND-2038', 'ND-2040', 'ND-2042'])
  })
})
