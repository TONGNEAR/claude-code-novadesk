import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  formatThaiDate,
  formatThaiTime,
  priorityLabel,
  sortByCodeDesc,
  statusLabel,
  THAI_MONTHS,
  tierLabel,
  toCsv,
  toTicketRow,
  validateTicket
} from './ticket-utils'

// Characterization Test: บันทึกพฤติกรรมปัจจุบันของโค้ดเดิม ไม่ใช่พฤติกรรมที่ควรจะเป็น
// กรณีที่ทำเครื่องหมาย "พฤติกรรมเดิม" ดูเหมือนบั๊กหรือชวนให้เข้าใจผิด ถ้าตั้งใจแก้ ให้แก้เทสต์ไปพร้อมกัน

const now = '2026-12-03T07:00:00.000Z'

describe('THAI_MONTHS', () => {
  it('มีชื่อเดือนย่อ 12 เดือน เรียงจาก ม.ค. ถึง ธ.ค.', () => {
    expect(THAI_MONTHS).toEqual([
      'ม.ค.',
      'ก.พ.',
      'มี.ค.',
      'เม.ย.',
      'พ.ค.',
      'มิ.ย.',
      'ก.ค.',
      'ส.ค.',
      'ก.ย.',
      'ต.ค.',
      'พ.ย.',
      'ธ.ค.'
    ])
  })
})

describe('statusLabel', () => {
  it.each([
    ['new', 'ใหม่'],
    ['acknowledged', 'ตอบรับแล้ว'],
    ['in_progress', 'กำลังแก้ไข'],
    ['en_route', 'ช่างกำลังเดินทาง'],
    ['waiting_customer', 'รอลูกค้า'],
    ['resolved', 'แก้ไขแล้ว']
  ])('%s เป็น %s', (status, label) => {
    expect(statusLabel(status)).toBe(label)
  })

  // พฤติกรรมเดิม: สถานะที่ไม่รู้จักถูกส่งกลับตามเดิม รวมถึงค่าที่ไม่ใช่ข้อความ
  it.each(['closed', 'NEW', '', undefined, null, 5])('ค่าที่ไม่รู้จัก %j ได้ค่าเดิม', (value) => {
    expect(statusLabel(value)).toBe(value)
  })
})

describe('priorityLabel', () => {
  it.each([
    [1, 'P1 วิกฤต'],
    [2, 'P2 สูง'],
    [3, 'P3 ปานกลาง'],
    [4, 'P4 คำขอบริการ']
  ])('%i เป็น %s', (priority, label) => {
    expect(priorityLabel(priority)).toBe(label)
  })

  // พฤติกรรมเดิม: ใช้ == จึงรับข้อความและ true เหมือนตัวเลข
  it.each([
    ['1', 'P1 วิกฤต'],
    ['4', 'P4 คำขอบริการ'],
    [true, 'P1 วิกฤต']
  ])('%j เป็น %s', (priority, label) => {
    expect(priorityLabel(priority)).toBe(label)
  })

  // พฤติกรรมเดิม: ค่านอกช่วง 1-4 ไม่ถูกปฏิเสธ
  it.each([
    [0, 'P0'],
    [9, 'P9'],
    [1.5, 'P1.5'],
    [undefined, 'Pundefined'],
    [null, 'Pnull']
  ])('ค่านอกช่วง %j เป็น %s', (priority, label) => {
    expect(priorityLabel(priority)).toBe(label)
  })
})

describe('tierLabel', () => {
  it.each([
    ['premium', 'Premium'],
    ['standard', 'Standard'],
    ['basic', 'Basic']
  ])('%s เป็น %s', (tier, label) => {
    expect(tierLabel(tier)).toBe(label)
  })

  // พฤติกรรมเดิม: ค่าที่ไม่รู้จักถูกส่งกลับตามเดิม และตัวพิมพ์ใหญ่เล็กมีผล
  it.each(['gold', 'PREMIUM', '', undefined, null])('ค่าที่ไม่รู้จัก %j ได้ค่าเดิม', (value) => {
    expect(tierLabel(value)).toBe(value)
  })
})

describe('formatThaiDate', () => {
  it('วันที่ 10 ตัวอักษรถือเป็นวันที่ตามเวลาไทย แสดงปี พ.ศ.', () => {
    expect(formatThaiDate('2026-09-30')).toBe('30 ก.ย. 2569')
    expect(formatThaiDate('2026-01-01')).toBe('1 ม.ค. 2569')
    expect(formatThaiDate('2026-12-31')).toBe('31 ธ.ค. 2569')
  })

  it.each([
    ['2026-12-03T16:59:59.999Z', '3 ธ.ค. 2569'],
    ['2026-12-03T17:00:00.000Z', '4 ธ.ค. 2569'],
    ['2026-12-31T17:00:00.000Z', '1 ม.ค. 2570'],
    ['2026-12-04T00:30:00+07:00', '4 ธ.ค. 2569']
  ])('เวลา %s ตัดวันตามเวลาไทยได้ %s', (value, expected) => {
    expect(formatThaiDate(value)).toBe(expected)
  })

  it('รับ Date และตัวเลข Epoch', () => {
    expect(formatThaiDate(new Date(now))).toBe('3 ธ.ค. 2569')
    expect(formatThaiDate(Date.parse(now))).toBe('3 ธ.ค. 2569')
  })

  // พฤติกรรมเดิม: ค่า falsy ทุกชนิดได้ข้อความว่าง รวมถึง 0 ซึ่งเป็น Epoch ที่ถูกต้อง
  it.each(['', null, undefined, 0])('%j ได้ข้อความว่าง', (value) => {
    expect(formatThaiDate(value)).toBe('')
  })

  // พฤติกรรมเดิม: วันที่อ่านไม่ได้ไม่ throw แต่ได้ข้อความเสีย
  it.each(['abc', 'abcdefghij', '2026-13-01'])('%s ได้ NaN undefined NaN', (value) => {
    expect(formatThaiDate(value)).toBe('NaN undefined NaN')
  })

  // พฤติกรรมเดิม: วันที่ไม่มีจริงถูกเลื่อนไปเดือนถัดไปโดยไม่แจ้ง
  it('30 ก.พ. กลายเป็น 2 มี.ค.', () => {
    expect(formatThaiDate('2026-02-30')).toBe('2 มี.ค. 2569')
  })
})

describe('formatThaiTime', () => {
  it.each([
    ['2026-12-03T07:00:00.000Z', '14:00'],
    ['2026-12-03T05:45:00.000Z', '12:45'],
    ['2026-12-03T17:05:00.000Z', '00:05'],
    ['2026-12-03T16:59:59.999Z', '23:59'],
    ['2026-12-03T09:07:00+07:00', '09:07']
  ])('%s เป็น %s', (value, expected) => {
    expect(formatThaiTime(value)).toBe(expected)
  })

  it('รับ Date', () => {
    expect(formatThaiTime(new Date(now))).toBe('14:00')
  })

  // พฤติกรรมเดิม: ข้อความที่มีแต่วันที่ถูกอ่านเป็นเที่ยงคืน UTC (ต่างจาก formatThaiDate)
  it('วันที่ไม่มีเวลาได้ 07:00', () => {
    expect(formatThaiTime('2026-12-03')).toBe('07:00')
  })

  // พฤติกรรมเดิม: ค่า falsy ได้ข้อความว่าง รวมถึง 0
  it.each(['', null, undefined, 0])('%j ได้ข้อความว่าง', (value) => {
    expect(formatThaiTime(value)).toBe('')
  })

  // พฤติกรรมเดิม: เวลาอ่านไม่ได้ได้ข้อความ NaN:NaN
  it('ค่าที่อ่านไม่ได้ได้ NaN:NaN', () => {
    expect(formatThaiTime('abc')).toBe('NaN:NaN')
  })
})

const makeRow = (
  ticket: Record<string, unknown> = {},
  overrides: Record<string, unknown> = {}
) => ({
  ticket: {
    id: 1,
    code: 'ND-2042',
    title: 'Wi-Fi ชั้น 3 ใช้งานไม่ได้',
    description: 'ไม่ถูกส่งต่อ',
    priority: 2,
    status: 'new',
    requiresOnsite: true,
    reportedAt: '2026-12-03T06:55:00.000Z',
    ...ticket
  },
  customer: { id: 'cus-1', name: 'รพ.เวชธารา', phone: 'ไม่ถูกส่งต่อ' },
  contract: { id: 'ma-1', number: 'MA-2569-014', tier: 'premium', endDate: '2027-03-31' },
  engineer: { id: 'eng-1', name: 'วิชัย สายทอง', initials: 'วช', team: 'network' },
  ...overrides
})

describe('toTicketRow', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('ประกอบแถวพร้อมป้ายข้อความและ SLA เฉพาะฟิลด์ที่กำหนด', () => {
    expect(toTicketRow(makeRow(), now)).toStrictEqual({
      id: 1,
      code: 'ND-2042',
      title: 'Wi-Fi ชั้น 3 ใช้งานไม่ได้',
      priority: 2,
      priorityLabel: 'P2 สูง',
      status: 'new',
      statusLabel: 'ใหม่',
      requiresOnsite: true,
      reportedAt: '2026-12-03T06:55:00.000Z',
      reportedAtText: '3 ธ.ค. 2569 13:55',
      customer: { id: 'cus-1', name: 'รพ.เวชธารา' },
      contract: { id: 'ma-1', number: 'MA-2569-014', tier: 'premium', tierLabel: 'Premium' },
      engineer: { id: 'eng-1', name: 'วิชัย สายทอง', initials: 'วช' },
      sla: {
        stage: 'ack',
        stageName: 'ตอบรับ',
        state: 'ok',
        remainingMinutes: 10,
        usedPercent: 33,
        label: 'ตอบรับ เหลือ 10 นาที',
        target: 'SLA 15 นาที'
      }
    })
  })

  // พฤติกรรมเดิม: ช่างที่ไม่มี id (หรือ id เป็นค่า falsy) ถือว่ายังไม่มีช่าง
  it.each([null, undefined, {}, { id: null }, { id: '' }, { id: 0, name: 'ช่าง' }])(
    'engineer เป็น %j ได้ null',
    (engineer) => {
      expect(toTicketRow(makeRow({}, { engineer }), now).engineer).toBeNull()
    }
  )

  it.each([
    [1, true],
    [0, false],
    [null, false],
    [undefined, false],
    ['false', true] // พฤติกรรมเดิม: ข้อความ "false" ถือเป็นจริง
  ])('requiresOnsite %j แปลงเป็น %j', (value, expected) => {
    expect(toTicketRow(makeRow({ requiresOnsite: value }), now).requiresOnsite).toBe(expected)
  })

  it('Ticket ที่แก้ไขแล้วไม่มีขั้น SLA ถัดไป', () => {
    expect(toTicketRow(makeRow({ status: 'resolved' }), now).sla).toStrictEqual({
      stage: null,
      stageName: '',
      state: 'ok', // พฤติกรรมเดิม: ได้ ok เสมอ แม้จะแก้ไขเกินเวลา
      remainingMinutes: 0,
      usedPercent: 100,
      label: 'แก้ไขแล้ว',
      target: ''
    })
  })

  it('ไม่ส่ง now จะคำนวณ SLA จากเวลาปัจจุบัน', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-03T07:20:00.000Z'))

    const { sla } = toTicketRow(makeRow())

    expect(sla.state).toBe('breach')
    expect(sla.label).toBe('ตอบรับ เกิน 10 นาที')
  })

  // พฤติกรรมเดิม: ไม่มี reportedAt ได้ข้อความวันที่เป็นช่องว่างตัวเดียว และ SLA เป็น NaN โดยสถานะ ok
  it('ไม่มี reportedAt ยังคืนแถวที่มีค่า SLA เสีย', () => {
    const result = toTicketRow(makeRow({ reportedAt: undefined }), now)

    expect(result.reportedAtText).toBe(' ')
    expect(result.sla.state).toBe('ok')
    expect(result.sla.remainingMinutes).toBeNaN()
    expect(result.sla.label).toBe('ตอบรับ เหลือ NaN นาที')
  })

  // พฤติกรรมเดิม: ระดับสัญญาที่ไม่รู้จักทำให้ throw
  it('ระดับสัญญาที่ไม่รู้จัก throw TypeError', () => {
    const row = makeRow({}, { contract: { id: 'ma-1', number: 'MA-1', tier: 'gold' } })

    expect(() => toTicketRow(row, now)).toThrow(TypeError)
  })
})

const validData = { title: 'เรื่อง', customerId: 'cus-1', contractId: 'ma-1', priority: 2 }
const TITLE_REQUIRED = 'ต้องระบุเรื่อง'
const PRIORITY_RANGE = 'ระดับความสำคัญต้องเป็น 1-4'

describe('validateTicket', () => {
  it('ข้อมูลครบได้รายการว่าง', () => {
    expect(validateTicket(validData)).toEqual([])
  })

  it.each([null, undefined, 0, '', false])('ข้อมูลเป็น %j ได้ "ไม่มีข้อมูล"', (data) => {
    expect(validateTicket(data)).toEqual(['ไม่มีข้อมูล'])
  })

  it('object ว่างได้ Error ครบทุกข้อตามลำดับ', () => {
    expect(validateTicket({})).toEqual([
      TITLE_REQUIRED,
      'ต้องระบุลูกค้า',
      'ต้องระบุสัญญา',
      'ต้องระบุระดับความสำคัญ'
    ])
  })

  it.each(['', '   ', undefined, null])('title เป็น %j ต้องระบุเรื่อง', (title) => {
    expect(validateTicket({ ...validData, title })).toEqual([TITLE_REQUIRED])
  })

  it('title ยาว 200 ตัวอักษรผ่าน 201 ตัวอักษรไม่ผ่าน', () => {
    expect(validateTicket({ ...validData, title: 'ก'.repeat(200) })).toEqual([])
    expect(validateTicket({ ...validData, title: 'ก'.repeat(201) })).toEqual([
      'เรื่องยาวเกิน 200 ตัวอักษร'
    ])
  })

  // พฤติกรรมเดิม: นับความยาวก่อนตัดช่องว่าง และช่องว่างล้วนที่ยาวเกินได้ Error สองข้อ
  it('ความยาวรวมช่องว่างหัวท้าย', () => {
    expect(validateTicket({ ...validData, title: ' ' + 'ก'.repeat(200) })).toHaveLength(1)
    expect(validateTicket({ ...validData, title: ' '.repeat(201) })).toHaveLength(2)
  })

  // พฤติกรรมเดิม: title ที่ไม่ใช่ข้อความทำให้ throw แทนที่จะคืน Error
  it('title เป็นตัวเลข throw TypeError', () => {
    expect(() => validateTicket({ ...validData, title: 123 })).toThrow(TypeError)
  })

  it.each([1, 4])('priority %i ผ่าน', (priority) => {
    expect(validateTicket({ ...validData, priority })).toEqual([])
  })

  it.each([0, 5, -1])('priority %i อยู่นอกช่วง', (priority) => {
    expect(validateTicket({ ...validData, priority })).toEqual([PRIORITY_RANGE])
  })

  // พฤติกรรมเดิม: null ถือว่าไม่ได้ระบุ เพราะใช้ == undefined
  it('priority เป็น null ถือว่าไม่ได้ระบุ', () => {
    expect(validateTicket({ ...validData, priority: null })).toEqual(['ต้องระบุระดับความสำคัญ'])
  })

  // พฤติกรรมเดิม: ไม่ตรวจชนิดและจำนวนเต็ม ค่าเหล่านี้ผ่านหมด
  it.each([1.5, '2', 'สูง', NaN, true, {}])('priority %o ผ่านการตรวจ', (priority) => {
    expect(validateTicket({ ...validData, priority })).toEqual([])
  })

  // พฤติกรรมเดิม: ตรวจแค่ truthy ของรหัสลูกค้าและสัญญา
  it('customerId และ contractId เป็น 0 ถือว่าไม่ได้ระบุ ค่าชนิดอื่นที่ truthy ผ่าน', () => {
    expect(validateTicket({ ...validData, customerId: 0, contractId: 0 })).toEqual([
      'ต้องระบุลูกค้า',
      'ต้องระบุสัญญา'
    ])
    expect(validateTicket({ ...validData, customerId: {}, contractId: ' ' })).toEqual([])
  })
})

const HEADER = 'code,title,customer,contract,tier,priority,status,sla\n'

const csvRow = (overrides: Record<string, unknown> = {}) => ({
  code: 'ND-2042',
  title: 'Wi-Fi ใช้งานไม่ได้',
  customer: { name: 'รพ.เวชธารา' },
  contract: { number: 'MA-2569-014', tier: 'premium' },
  priority: 2,
  status: 'new',
  sla: { label: 'ตอบรับ เหลือ 10 นาที' },
  ...overrides
})

const csvLine = (title: string, customer = 'รพ.เวชธารา') =>
  `ND-2042,"${title}",${customer},MA-2569-014,premium,2,new,ตอบรับ เหลือ 10 นาที\n`

describe('toCsv', () => {
  it('ไม่มีแถวได้เฉพาะหัวตาราง', () => {
    expect(toCsv([])).toBe(HEADER)
  })

  it('ครอบ title ด้วยเครื่องหมายคำพูด จบทุกบรรทัดด้วย \\n', () => {
    expect(toCsv([csvRow()])).toBe(HEADER + csvLine('Wi-Fi ใช้งานไม่ได้'))
  })

  it('เรียงแถวตามลำดับที่ส่งเข้ามา', () => {
    const lines = toCsv([csvRow({ code: 'ND-2' }), csvRow({ code: 'ND-1' })]).split('\n')

    expect(lines.map((line) => line.split(',')[0])).toEqual(['code', 'ND-2', 'ND-1', ''])
  })

  it('เครื่องหมายคำพูดใน title ถูกเขียนซ้ำสองตัว', () => {
    expect(toCsv([csvRow({ title: 'จอ "ดำ", ดับ' })])).toBe(HEADER + csvLine('จอ ""ดำ"", ดับ'))
  })

  it('ขึ้นบรรทัดใหม่ใน title อยู่ภายในเครื่องหมายคำพูด', () => {
    expect(toCsv([csvRow({ title: 'บรรทัด1\nบรรทัด2' })])).toBe(HEADER + csvLine('บรรทัด1\nบรรทัด2'))
  })

  // พฤติกรรมเดิม: คอลัมน์อื่นไม่ escape เครื่องหมายจุลภาคทำให้คอลัมน์เลื่อน
  it('ชื่อลูกค้าที่มีจุลภาคไม่ถูกครอบ', () => {
    const customer = { name: 'ABC Co., Ltd.' }

    expect(toCsv([csvRow({ customer })])).toBe(HEADER + csvLine('Wi-Fi ใช้งานไม่ได้', 'ABC Co., Ltd.'))
  })

  // พฤติกรรมเดิม: ไม่กันสูตรของโปรแกรมตารางคำนวณ (CSV formula injection)
  it('title ที่ขึ้นต้นด้วย = ถูกส่งออกตามเดิม', () => {
    expect(toCsv([csvRow({ title: '=1+1' })])).toBe(HEADER + csvLine('=1+1'))
  })

  // พฤติกรรมเดิม: ค่าที่ขาดกลายเป็นข้อความ "undefined"
  it('ไม่มี title และ priority ได้คำว่า undefined', () => {
    expect(toCsv([csvRow({ title: undefined, priority: undefined })])).toContain(
      'ND-2042,"undefined",รพ.เวชธารา,MA-2569-014,premium,undefined,new,'
    )
  })

  it.each(['customer', 'contract', 'sla'])('ไม่มี %s throw TypeError', (field) => {
    expect(() => toCsv([csvRow({ [field]: undefined })])).toThrow(TypeError)
  })
})

describe('sortByCodeDesc', () => {
  const codes = (values: string[]) =>
    sortByCodeDesc(values.map((code) => ({ code }))).map((row: { code: string }) => row.code)

  it('เลขที่จำนวนหลักเท่ากันเรียงจากมากไปน้อย', () => {
    expect(codes(['ND-2038', 'ND-2044', 'ND-2027'])).toEqual(['ND-2044', 'ND-2038', 'ND-2027'])
  })

  // พฤติกรรมเดิม: เทียบเป็นข้อความ เลขต่างจำนวนหลักจึงเรียงผิด
  it('ND-999 อยู่ก่อน ND-1000', () => {
    expect(codes(['ND-1000', 'ND-999', 'ND-2'])).toEqual(['ND-999', 'ND-2', 'ND-1000'])
  })

  // พฤติกรรมเดิม: แก้ array ที่ส่งเข้ามาและคืน array ตัวเดิม
  it('เรียงในที่ (mutate) และคืน reference เดิม', () => {
    const rows = [{ code: 'ND-1' }, { code: 'ND-2' }]

    const result = sortByCodeDesc(rows)

    expect(result).toBe(rows)
    expect(rows.map((row) => row.code)).toEqual(['ND-2', 'ND-1'])
  })

  it('รหัสซ้ำคงลำดับเดิม', () => {
    const rows = [
      { code: 'ND-1', id: 'a' },
      { code: 'ND-1', id: 'b' }
    ]

    expect(sortByCodeDesc(rows).map((row: { id: string }) => row.id)).toEqual(['a', 'b'])
  })

  it('array ว่างได้ array ว่าง', () => {
    expect(sortByCodeDesc([])).toEqual([])
  })
})
