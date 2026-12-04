// ชนิดข้อมูลและตัวช่วยเรียก NovaDesk API (Vite ส่งต่อ /api ไปที่พอร์ต 3000)

export type ContractTier = 'premium' | 'standard' | 'basic'
export type TicketStatus =
  'new' | 'acknowledged' | 'in_progress' | 'en_route' | 'waiting_customer' | 'resolved'
export type SlaState = 'ok' | 'risk' | 'breach' | 'paused'
export type TicketChannel = 'phone' | 'email' | 'line' | 'portal'

export type Customer = { id: string; name: string }

export type Contract = {
  id: string
  number: string
  customerId: string
  tier: ContractTier
  startDate: string
  endDate: string
}

export type TicketListItem = {
  id: number
  code: string
  title: string
  priority: 1 | 2 | 3 | 4
  status: TicketStatus
  statusLabel: string
  requiresOnsite: boolean
  customer: { id: string; name: string }
  contract: { id: string; number: string; tier: ContractTier; tierLabel: string }
  engineer: { id: string; name: string; initials: string } | null
  sla: { state: SlaState; label: string; target: string; usedPercent: number }
}

type ApiError = { error: { code: string; message: string } }

const CHECK_API = 'ตรวจว่า API ทำงานอยู่ (npm run dev) แล้วลองอีกครั้ง'

/** เรียก API และแปลงความล้มเหลวทุกแบบเป็น Error ข้อความภาษาไทย */
const request = async <T>(path: string, init: RequestInit): Promise<T> => {
  const res = await fetch(path, init).catch((error: unknown) => {
    if (init.signal?.aborted) throw error
    throw new Error(`เชื่อมต่อ API ไม่ได้ ${CHECK_API}`)
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as Partial<ApiError> | null
    throw new Error(body?.error?.message ?? `API ตอบกลับผิดพลาด (${res.status}) ${CHECK_API}`)
  }
  return (await res.json()) as T
}

export const getJson = <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal })

export const postJson = <T>(path: string, body: unknown) =>
  request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
