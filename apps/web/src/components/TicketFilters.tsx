import { ChevronDown } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getJson, type ContractTier, type Customer } from '../lib/api'

export type TicketFilterValue = { customerId: string; tier: ContractTier | '' }

type Option = { value: string; label: string }

const TIER_OPTIONS: Option[] = [
  { value: 'premium', label: 'Premium' },
  { value: 'standard', label: 'Standard' },
  { value: 'basic', label: 'Basic' }
]

type SelectProps = {
  name: string
  value: string
  options: Option[]
  onChange: (value: string) => void
}

const FilterSelect = ({ name, value, options, onChange }: SelectProps) => (
  <span className="relative inline-flex items-center">
    <select
      aria-label={`กรองตาม${name}`}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="field-sizing-content cursor-pointer appearance-none rounded-sm border border-line-strong bg-surface py-1 pr-7 pl-2.5 text-sm hover:bg-paper"
    >
      <option value="">{name}: ทั้งหมด</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {name}: {option.label}
        </option>
      ))}
    </select>
    <ChevronDown
      aria-hidden="true"
      className="pointer-events-none absolute right-2 size-3.5 text-ink-2"
    />
  </span>
)

type Props = { value: TicketFilterValue; onChange: (value: TicketFilterValue) => void }

export const TicketFilters = ({ value, onChange }: Props) => {
  const [customers, setCustomers] = useState<Customer[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    getJson<{ items: Customer[] }>('/api/customers', controller.signal)
      .then((data) => setCustomers(data.items))
      .catch(() => {
        if (!controller.signal.aborted) setError('โหลดรายชื่อลูกค้าไม่สำเร็จ โหลดหน้านี้อีกครั้ง')
      })
    return () => controller.abort()
  }, [])

  return (
    <div className="flex flex-wrap items-center gap-2">
      <FilterSelect
        name="ลูกค้า"
        value={value.customerId}
        options={customers.map((c) => ({ value: c.id, label: c.name }))}
        onChange={(customerId) => onChange({ ...value, customerId })}
      />
      <FilterSelect
        name="สัญญา"
        value={value.tier}
        options={TIER_OPTIONS}
        onChange={(tier) => onChange({ ...value, tier: tier as ContractTier | '' })}
      />
      {error && <span className="text-sm text-ink-2">{error}</span>}
      <span className="ml-auto text-sm text-ink-2">เรียงตาม: เวลาที่เหลือของ SLA (น้อยไปมาก)</span>
    </div>
  )
}
