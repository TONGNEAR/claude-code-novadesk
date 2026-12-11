import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EngineerStatus } from '../../db/schema'
import { etaMinutes, fitSla, haversineKm, rankEngineers } from './eta'

// ฟังก์ชันคำนวณล้วนตาม docs/specs/dispatch.md หัวข้อ 2 และ 7 (ไม่แตะฐานข้อมูล)

type Point = { lat: number; lng: number }
type EngineerInput = Point & {
  id: string
  name: string
  status: EngineerStatus
  currentSite: (Point & { customerId: string }) | null
}
type Suggestion = {
  engineerId: string
  name: string
  status: EngineerStatus
  distanceKm: number
  etaMinutes: number
  sameCustomer: boolean
  fitsSla: boolean
  lateByMinutes?: number
}

const CUSTOMER = 'cus-vejthara'
const SITE: Point = { lat: 13.7645, lng: 100.5312 }

/** จุดที่อยู่ห่างจากหน้างานไปทางเหนือ km กิโลเมตร (R = 6371) */
const north = (km: number): Point => ({
  lat: SITE.lat + ((km / 6371) * 180) / Math.PI,
  lng: SITE.lng
})

const engineer = (
  id: string,
  overrides: Partial<Omit<EngineerInput, 'id'>> = {}
): EngineerInput => ({
  id,
  name: id,
  status: 'available',
  ...SITE,
  currentSite: null,
  ...overrides
})

const rank = (engineers: EngineerInput[], remainingMinutes: number | null = 120): Suggestion[] =>
  rankEngineers({ engineers, site: SITE, customerId: CUSTOMER, remainingMinutes })

const ids = (items: Suggestion[]) => items.map((item: Suggestion) => item.engineerId)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-03T07:00:00.000Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('haversineKm', () => {
  it('AC-2 จุดเดียวกันมีระยะทาง 0 กม.', () => {
    expect(haversineKm(SITE, SITE)).toBe(0)
  })

  it('AC-2 ใช้รัศมีโลก 6371 กม. และไม่ปัดเศษ', () => {
    const km = haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })

    expect(km).toBeCloseTo((6371 * Math.PI) / 180, 8)
  })

  it('AC-2 ระยะจากคลังสินค้ารังสิตถึงอาคารผู้ป่วยนอกประมาณ 29.90 กม.', () => {
    expect(haversineKm({ lat: 14.0208, lng: 100.615 }, SITE)).toBeCloseTo(29.9, 2)
  })

  it('AC-2 สลับต้นทางกับปลายทางได้ระยะเท่าเดิม', () => {
    const other = { lat: 14.0208, lng: 100.615 }

    expect(haversineKm(SITE, other)).toBeCloseTo(haversineKm(other, SITE), 10)
  })
})

describe('etaMinutes', () => {
  it.each([
    [0, 10, 10],
    [0, 40, 40],
    [15, 10, 40],
    [15, 40, 70]
  ] as const)(
    'AC-2 ระยะ %d กม. เตรียมตัว %i นาที ได้ ETA %i นาที ที่ความเร็ว 30 กม./ชม.',
    (km, prep, expected) => {
      expect(etaMinutes(km, prep)).toBe(expected)
    }
  )

  it.each([
    [0.01, 11],
    [2.17, 15],
    [5.001, 21],
    [29.9, 70]
  ])('AC-2 เวลาเดินทางของระยะ %d กม. ปัดขึ้นเสมอ ได้ ETA %i นาที', (km, expected) => {
    expect(etaMinutes(km, 10)).toBe(expected)
  })
})

describe('fitSla', () => {
  it('AC-4 ETA น้อยกว่าเวลาที่เหลือถือว่าทัน และไม่ส่ง lateByMinutes', () => {
    expect(fitSla(10, 25)).toStrictEqual({ fitsSla: true })
  })

  it('AC-4 ETA เท่ากับเวลาที่เหลือพอดีถือว่าทัน', () => {
    expect(fitSla(25, 25)).toStrictEqual({ fitsSla: true })
  })

  it('AC-4 ETA เกินเวลาที่เหลือ 1 นาทีถือว่าไม่ทัน 1 นาที', () => {
    expect(fitSla(26, 25)).toStrictEqual({ fitsSla: false, lateByMinutes: 1 })
  })

  it('AC-4 เวลาที่เหลือเป็น 0 รายงานว่าช้าเท่ากับ ETA', () => {
    expect(fitSla(10, 0)).toStrictEqual({ fitsSla: false, lateByMinutes: 10 })
  })

  it('AC-4 เกิน SLA แล้ว lateByMinutes รวมเวลาที่เกินไปด้วย', () => {
    expect(fitSla(10, -30)).toStrictEqual({ fitsSla: false, lateByMinutes: 40 })
  })

  it('AC-4 ไม่มีขั้นถึงหน้างานแล้ว (null) ถือว่าทันเสมอ', () => {
    expect(fitSla(999, null)).toStrictEqual({ fitsSla: true })
  })
})

describe('rankEngineers', () => {
  it('AC-1 ไม่แนะนำช่างที่ไม่ได้เข้างาน แม้อยู่ที่หน้างานพอดี', () => {
    const items = rank([engineer('off', { status: 'off' }), engineer('ready', north(5))])

    expect(ids(items)).toEqual(['ready'])
  })

  it('AC-1 ไม่มีช่างเข้างานเลยได้รายการว่าง', () => {
    expect(rank([])).toEqual([])
    expect(rank([engineer('off', { status: 'off' })])).toEqual([])
  })

  it('AC-1 แนะนำช่างที่ไปถึงเร็วที่สุดก่อน', () => {
    const items = rank([
      engineer('far', north(10)),
      engineer('near', north(1)),
      engineer('middle', north(5))
    ])

    expect(ids(items)).toEqual(['near', 'middle', 'far'])
  })

  it('AC-1 ETA เท่ากันเรียงตามชื่อ ไม่ใช่ตามรหัสหรือลำดับที่ส่งเข้ามา', () => {
    const items = rank([engineer('a', { name: 'สมชาย' }), engineer('b', { name: 'พิมพ์ชนก' })])

    expect(ids(items)).toEqual(['b', 'a'])
  })

  it('AC-2 คืนข้อมูลครบทุกฟิลด์ และช่างที่ทันไม่มี lateByMinutes', () => {
    const [item] = rank([engineer('eng-a', { name: 'ช่างเอ' })])

    expect(item).toStrictEqual({
      engineerId: 'eng-a',
      name: 'ช่างเอ',
      status: 'available',
      distanceKm: 0,
      etaMinutes: 10,
      sameCustomer: false,
      fitsSla: true
    })
  })

  it('AC-2 ปัด distanceKm 2 ตำแหน่ง แต่คำนวณ ETA จากระยะที่ยังไม่ปัด', () => {
    const [item] = rank([engineer('a', north(5.001))])

    expect(item?.distanceKm).toBe(5)
    expect(item?.etaMinutes).toBe(21)
  })

  it('AC-2 ช่างว่างใช้เวลาเตรียมตัว 10 นาที', () => {
    const [item] = rank([engineer('a', north(4.9))])

    expect(item?.etaMinutes).toBe(20)
  })

  it.each(['busy', 'en_route', 'onsite'] as const)(
    'AC-2 ช่างสถานะ %s ของลูกค้ารายอื่นใช้เวลาเตรียมตัว 40 นาที',
    (status) => {
      const currentSite = { ...north(20), customerId: 'cus-other' }

      const [item] = rank([engineer('a', { status, ...north(4.9), currentSite })])

      expect(item).toMatchObject({ distanceKm: 4.9, etaMinutes: 50, sameCustomer: false })
    }
  )

  it.each(['en_route', 'onsite'] as const)(
    'AC-3 ช่างสถานะ %s ที่หน้างานของลูกค้าเดียวกัน เริ่มจากพิกัดหน้างานนั้นและเตรียมตัว 10 นาที',
    (status) => {
      const currentSite = { ...north(2.9), customerId: CUSTOMER }

      const [item] = rank([engineer('a', { status, ...north(50), currentSite })])

      expect(item).toMatchObject({ distanceKm: 2.9, etaMinutes: 16, sameCustomer: true })
    }
  )

  it.each(['available', 'busy'] as const)(
    'AC-3 ช่างสถานะ %s ไม่นับเป็นลูกค้าเดียวกัน แม้ current_site เป็นของลูกค้านั้น',
    (status) => {
      const currentSite = { ...SITE, customerId: CUSTOMER }

      const [item] = rank([engineer('a', { status, ...north(4.9), currentSite })])

      expect(item).toMatchObject({ sameCustomer: false, distanceKm: 4.9 })
    }
  )

  it('AC-3 ช่างที่กำลังเดินทางแต่ไม่มี current_site ใช้ตำแหน่งตัวเองและเตรียมตัว 40 นาที', () => {
    const [item] = rank([engineer('a', { status: 'en_route', ...north(4.9) })])

    expect(item).toMatchObject({ sameCustomer: false, distanceKm: 4.9, etaMinutes: 50 })
  })

  it('AC-3 ช่างลูกค้าเดียวกันที่ทัน SLA ขึ้นก่อน แม้ ETA มากกว่าคนอื่น', () => {
    const same = engineer('same', {
      status: 'onsite',
      currentSite: { ...north(30), customerId: CUSTOMER }
    })

    const items = rank([engineer('near'), same])

    expect(ids(items)).toEqual(['same', 'near'])
    expect(items[0]?.etaMinutes).toBe(70)
  })

  it('AC-3 ช่างลูกค้าเดียวกันที่ไม่ทัน SLA ไม่ได้สิทธิ์ขึ้นก่อน เรียงตาม ETA ปกติ', () => {
    const same = engineer('same', {
      status: 'onsite',
      currentSite: { ...north(30), customerId: CUSTOMER }
    })

    const items = rank([same, engineer('near')], 60)

    expect(ids(items)).toEqual(['near', 'same'])
    expect(items[1]).toMatchObject({ fitsSla: false, lateByMinutes: 10 })
  })

  it('AC-3 ช่างลูกค้าเดียวกันที่ทันหลายคน เรียงกันเองตาม ETA ในกลุ่มแรก', () => {
    const at = (id: string, km: number) =>
      engineer(id, { status: 'onsite', currentSite: { ...north(km), customerId: CUSTOMER } })

    const items = rank([at('same-far', 20), engineer('free'), at('same-near', 5)])

    expect(ids(items)).toEqual(['same-near', 'same-far', 'free'])
  })

  it('AC-4 ช่างที่ไม่ทันยังอยู่ในรายการ พร้อม lateByMinutes', () => {
    const items = rank([engineer('a', north(14.9))], 25)

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ etaMinutes: 40, fitsSla: false, lateByMinutes: 15 })
  })

  it('AC-4 ไม่มีขั้นถึงหน้างาน (null) ทุกคนทัน และช่างลูกค้าเดียวกันยังขึ้นก่อน', () => {
    const same = engineer('same', {
      status: 'en_route',
      currentSite: { ...north(200), customerId: CUSTOMER }
    })

    const items = rank([engineer('near'), same], null)

    expect(ids(items)).toEqual(['same', 'near'])
    expect(items.every((item: Suggestion) => item.fitsSla)).toBe(true)
    expect(items[0]).not.toHaveProperty('lateByMinutes')
  })
})
