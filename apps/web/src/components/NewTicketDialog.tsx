import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  getJson,
  postJson,
  type Contract,
  type ContractTier,
  type Customer,
  type TicketChannel
} from '../lib/api'

const TIER_LABELS: Record<ContractTier, string> = {
  premium: 'Premium',
  standard: 'Standard',
  basic: 'Basic'
}

const PRIORITY_LABELS = ['P1 วิกฤต', 'P2 สูง', 'P3 ปานกลาง', 'P4 คำขอบริการ']

const CHANNEL_LABELS: Record<TicketChannel, string> = {
  phone: 'โทรศัพท์',
  email: 'อีเมล',
  line: 'LINE',
  portal: 'Portal'
}

// วันที่แบบ YYYY-MM-DD เป็นวันที่ไทย เช่น 30 ก.ย. 2569
const thaiDate = new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC'
})

const contractLabel = (contract: Contract) =>
  `${contract.number} · ${TIER_LABELS[contract.tier]} · สิ้นสุด ${thaiDate.format(new Date(contract.endDate))}`

const CONTROL =
  'w-full rounded-sm border border-line-strong bg-surface px-3 py-1.5 disabled:bg-paper disabled:text-ink-2'

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="grid gap-1">
    <span className="text-sm text-ink-2">{label}</span>
    {children}
  </label>
)

const EMPTY_FORM = {
  customerId: '',
  contractId: '',
  title: '',
  priority: '',
  channel: '',
  requiresOnsite: false
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ ลองอีกครั้ง'

type Props = { onClose: () => void; onCreated: (code: string) => void }

export const NewTicketDialog = ({ onClose, onCreated }: Props) => {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [customers, setCustomers] = useState<Customer[]>([])
  const [loaded, setLoaded] = useState<{ customerId: string; items: Contract[] } | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  // สัญญาที่โหลดไว้ใช้ได้เฉพาะเมื่อเป็นของลูกค้าที่เลือกอยู่
  const contracts = loaded?.customerId === form.customerId ? loaded.items : null

  const update = (patch: Partial<typeof EMPTY_FORM>) =>
    setForm((current) => ({ ...current, ...patch }))

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    getJson<{ items: Customer[] }>('/api/customers', controller.signal)
      .then((data) => setCustomers(data.items))
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(messageOf(cause))
      })
    return () => controller.abort()
  }, [])

  const { customerId } = form

  useEffect(() => {
    if (!customerId) return
    const controller = new AbortController()
    const query = new URLSearchParams({ customerId })
    getJson<{ items: Contract[] }>(`/api/contracts?${query}`, controller.signal)
      .then((data) => setLoaded({ customerId, items: data.items }))
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(messageOf(cause))
      })
    return () => controller.abort()
  }, [customerId])

  const close = () => dialogRef.current?.close()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setError('')
    try {
      const ticket = await postJson<{ code: string }>('/api/tickets', {
        ...form,
        // ช่องที่ยังไม่เลือกไม่ส่งไป ให้ API ตอบว่าต้องเลือกอะไร
        priority: form.priority ? Number(form.priority) : undefined,
        channel: form.channel || undefined
      })
      onCreated(ticket.code)
      close()
    } catch (cause) {
      setError(messageOf(cause))
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="new-ticket-title"
      onClose={onClose}
      onCancel={(event) => {
        if (saving) event.preventDefault()
      }}
      className="m-auto w-[520px] rounded-md border border-line bg-surface text-ink backdrop:bg-ink/40"
    >
      <form noValidate onSubmit={submit} className="grid gap-4 p-6">
        <h2 id="new-ticket-title" className="text-xl font-semibold">
          รับแจ้งเหตุ
        </h2>

        <Field label="ลูกค้า">
          <select
            className={CONTROL}
            value={form.customerId}
            onChange={(e) => update({ customerId: e.target.value, contractId: '' })}
          >
            <option value="">เลือกลูกค้า</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label="สัญญา">
          <select
            className={CONTROL}
            value={form.contractId}
            disabled={!contracts}
            onChange={(e) => update({ contractId: e.target.value })}
          >
            <option value="">{form.customerId ? 'เลือกสัญญา' : 'เลือกลูกค้าก่อน'}</option>
            {contracts?.map((contract) => (
              <option key={contract.id} value={contract.id}>
                {contractLabel(contract)}
              </option>
            ))}
          </select>
        </Field>

        <Field label="เรื่อง">
          <input
            type="text"
            className={CONTROL}
            value={form.title}
            onChange={(e) => update({ title: e.target.value })}
          />
        </Field>

        <div className="grid grid-cols-2 gap-4">
          <Field label="ระดับ">
            <select
              className={CONTROL}
              value={form.priority}
              onChange={(e) => update({ priority: e.target.value })}
            >
              <option value="">เลือกระดับ</option>
              {PRIORITY_LABELS.map((label, index) => (
                <option key={label} value={index + 1}>
                  {label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="ช่องทางแจ้ง">
            <select
              className={CONTROL}
              value={form.channel}
              onChange={(e) => update({ channel: e.target.value })}
            >
              <option value="">เลือกช่องทาง</option>
              {Object.entries(CHANNEL_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4 accent-brand"
            checked={form.requiresOnsite}
            onChange={(e) => update({ requiresOnsite: e.target.checked })}
          />
          ต้องไปหน้างาน
        </label>

        {error && (
          <p role="alert" className="rounded-sm border border-ink bg-paper px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={close}
            disabled={saving}
            className="rounded-sm border border-line-strong bg-surface px-3.5 py-1.5 hover:bg-paper disabled:text-ink-2"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-sm border border-brand bg-brand px-3.5 py-1.5 font-medium text-surface hover:bg-brand-hover disabled:opacity-60"
          >
            {saving ? 'กำลังบันทึก...' : 'รับแจ้งเหตุ'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
