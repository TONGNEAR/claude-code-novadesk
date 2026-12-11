import type { EngineerStatus } from '../../db/schema'

// ฟังก์ชันคำนวณล้วนตาม docs/specs/dispatch.md หัวข้อ 2 (ไม่แตะฐานข้อมูล)

const EARTH_RADIUS_KM = 6371
const SPEED_KMH = 30
const PREP_SHORT = 10
const PREP_LONG = 40

export type Point = { lat: number; lng: number }

export type EngineerPosition = Point & {
  id: string
  name: string
  status: EngineerStatus
  currentSite: (Point & { customerId: string }) | null
}

export type SlaFit = { fitsSla: true } | { fitsSla: false; lateByMinutes: number }

export type RankedEngineer = {
  engineerId: string
  name: string
  status: EngineerStatus
  distanceKm: number
  etaMinutes: number
  sameCustomer: boolean
  fitsSla: boolean
  lateByMinutes?: number
}

const toRadians = (degrees: number) => (degrees * Math.PI) / 180

export const haversineKm = (from: Point, to: Point) => {
  const dLat = toRadians(to.lat - from.lat)
  const dLng = toRadians(to.lng - from.lng)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a))
}

export const etaMinutes = (km: number, prepMinutes: typeof PREP_SHORT | typeof PREP_LONG) => {
  const travel = (km / SPEED_KMH) * 60
  // หักค่าคลาดเคลื่อนของทศนิยมก่อนปัดขึ้น ไม่ให้ 60.0000000001 กลายเป็น 61
  return Math.ceil(travel - 1e-9) + prepMinutes
}

/** remainingMinutes เป็น null เมื่อ Ticket ไม่มีขั้นถึงหน้างานแล้ว */
export const fitSla = (eta: number, remainingMinutes: number | null): SlaFit =>
  remainingMinutes === null || eta <= remainingMinutes
    ? { fitsSla: true }
    : { fitsSla: false, lateByMinutes: eta - remainingMinutes }

const evaluate = (
  engineer: EngineerPosition,
  site: Point,
  customerId: string,
  remainingMinutes: number | null
): RankedEngineer => {
  const { currentSite, status } = engineer
  const sameCustomerSite =
    (status === 'en_route' || status === 'onsite') && currentSite?.customerId === customerId
      ? currentSite
      : null
  const km = haversineKm(sameCustomerSite ?? engineer, site)
  const prep = sameCustomerSite || status === 'available' ? PREP_SHORT : PREP_LONG
  const eta = etaMinutes(km, prep)
  return {
    engineerId: engineer.id,
    name: engineer.name,
    status,
    distanceKm: Math.round(km * 100) / 100,
    etaMinutes: eta,
    sameCustomer: sameCustomerSite !== null,
    ...fitSla(eta, remainingMinutes)
  }
}

const goesFirst = (item: RankedEngineer) => item.sameCustomer && item.fitsSla

export const rankEngineers = ({
  engineers,
  site,
  customerId,
  remainingMinutes
}: {
  engineers: EngineerPosition[]
  site: Point
  customerId: string
  remainingMinutes: number | null
}) =>
  engineers
    .filter((engineer) => engineer.status !== 'off')
    .map((engineer) => evaluate(engineer, site, customerId, remainingMinutes))
    .sort(
      (a, b) =>
        Number(goesFirst(b)) - Number(goesFirst(a)) ||
        a.etaMinutes - b.etaMinutes ||
        a.name.localeCompare(b.name, 'th')
    )
