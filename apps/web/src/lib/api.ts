// ชนิดข้อมูลและตัวช่วยเรียก NovaDesk API (Vite ส่งต่อ /api ไปที่พอร์ต 3000)

export type ContractTier = 'premium' | 'standard' | 'basic'
export type TicketStatus =
  'new' | 'acknowledged' | 'in_progress' | 'en_route' | 'waiting_customer' | 'resolved'
export type SlaState = 'ok' | 'risk' | 'breach' | 'paused'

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

export type TicketEvent = {
  id: number
  kind: 'customer_message' | 'reply' | 'internal_note' | 'system'
  author: string
  body: string
  createdAt: string
}

export type TicketDetail = {
  code: string
  title: string
  priority: 1 | 2 | 3 | 4
  status: TicketStatus
  requiresOnsite: boolean
  reportedAt: string
  acknowledgedAt: string | null
  onsiteAt: string | null
  resolvedAt: string | null
  customer: { id: string; name: string }
  contract: { number: string; tier: ContractTier; endDate: string }
  site: { name: string } | null
  engineer: { id: string; name: string; initials: string } | null
  sla: {
    stage: 'ack' | 'onsite' | 'resolve' | null
    stageName: string
    state: SlaState
    remainingMinutes: number
    usedPercent: number
    label: string
    target: string
  }
  events: TicketEvent[]
}

export type EngineerSuggestion = {
  engineerId: string
  name: string
  initials: string
  status: 'available' | 'busy' | 'en_route' | 'onsite'
  etaMinutes: number
  sameCustomer: boolean
  fitsSla: boolean
  lateByMinutes?: number
}

export type Suggestions = { remainingMinutes: number | null; items: EngineerSuggestion[] }

type ApiError = { error: { code: string; message: string } }

const request = async <T>(path: string, init: RequestInit): Promise<T> => {
  const res = await fetch(path, init)
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiError | null
    throw new Error(body?.error.message ?? `เรียก ${path} ไม่สำเร็จ (${res.status})`)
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

export type SlaTodayItem = {
  code: string
  title: string
  priority: 1 | 2 | 3 | 4
  requiresOnsite: boolean
  customer: { name: string }
  contract: { tier: ContractTier; tierLabel: string }
  engineer: { name: string; initials: string } | null
  sla: { state: SlaState; label: string; target: string; usedPercent: number }
}

export type SlaToday = {
  asOf: string
  summary: {
    breach: { count: number; longest: string | null }
    dueWithinHour: { count: number; unassigned: number }
    paused: { count: number }
  }
  items: SlaTodayItem[]
}
