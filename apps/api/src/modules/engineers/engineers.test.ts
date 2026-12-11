import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../app'
import { createTestDb, seedBasic } from '../../db/test-utils'

describe('GET /api/engineers', () => {
  let app: ReturnType<typeof createApp>

  beforeEach(async () => {
    const db = createTestDb()
    await seedBasic(db)
    app = createApp({ db })
  })

  const list = async (query = '') => {
    const res = await app.request(`/api/engineers${query}`)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { items: { id: string; team: string; status: string }[] }
    return body.items
  }

  it('คืนช่างทุกทีมที่สถานะไม่ใช่ off', async () => {
    const items = await list()
    const ids = items.map((item) => item.id)

    expect(items).toHaveLength(8)
    expect(items.every((item) => item.status !== 'off')).toBe(true)
    expect(ids).not.toContain('eng-kittipong')
    expect(ids).not.toContain('eng-narong')
  })

  it('กรองตามทีม และยังคงไม่รวมช่างที่ off', async () => {
    const ids = (await list('?team=server')).map((item) => item.id)

    expect(ids.sort()).toEqual(['eng-anan', 'eng-piyanuch'])
  })

  it('ตอบ 400 เมื่อทีมไม่ถูกต้อง', async () => {
    const res = await app.request('/api/engineers?team=sales')

    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error.code).toBe('VALIDATION_ERROR')
  })
})

describe('GET /api/engineers/:id', () => {
  let app: ReturnType<typeof createApp>

  beforeEach(async () => {
    const db = createTestDb()
    await seedBasic(db)
    app = createApp({ db })
  })

  it('คืนข้อมูลช่างพร้อมหน้างานที่กำลังไป', async () => {
    const res = await app.request('/api/engineers/eng-wichai')

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.team).toBe('network')
    expect(body.status).toBe('en_route')
    expect(body.currentSite.id).toBe('site-vejthara-opd')
  })

  it('ตอบ 404 เมื่อไม่พบช่าง', async () => {
    const res = await app.request('/api/engineers/eng-unknown')

    expect(res.status).toBe(404)
  })
})
