import { z } from 'zod'
import { CONTRACT_TIERS, TICKET_CHANNELS, TICKET_STATUSES } from '../../db/schema'

/** Query string ที่เป็นค่าว่าง (เช่น ?status=) ถือว่าไม่ได้ส่ง */
const optionalParam = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() || undefined : value),
    schema.optional()
  )

export const listTicketsQuery = z.object({
  q: optionalParam(z.string().max(200, 'คำค้นยาวเกิน 200 ตัวอักษร ย่อให้สั้นลง')),
  status: optionalParam(z.enum(TICKET_STATUSES, 'ไม่รู้จักสถานะที่เลือก เลือกสถานะจากรายการ')),
  tier: optionalParam(
    z.enum(CONTRACT_TIERS, 'ไม่รู้จักระดับสัญญาที่เลือก เลือก premium, standard หรือ basic')
  ),
  customerId: optionalParam(z.string())
})

export type ListTicketsQuery = z.infer<typeof listTicketsQuery>

export const ticketCodeParam = z.object({
  code: z.string().regex(/^ND-\d+$/, 'เลข Ticket ต้องอยู่ในรูปแบบ ND-1234')
})

const CUSTOMER_REQUIRED = 'ต้องเลือกลูกค้า'
const CONTRACT_REQUIRED = 'ต้องเลือกสัญญา'
const TITLE_REQUIRED = 'ต้องระบุเรื่อง'
const SITE_INVALID = 'รหัสหน้างานไม่ถูกต้อง เลือกหน้างานใหม่'
const DESCRIPTION_INVALID = 'รายละเอียดต้องเป็นข้อความไม่เกิน 5000 ตัวอักษร'
const PRIORITY_INVALID = 'ต้องเลือกระดับความสำคัญ P1 ถึง P4'
const CHANNEL_INVALID = 'ต้องเลือกช่องทางแจ้ง: โทรศัพท์, อีเมล, LINE หรือ Portal'
const ONSITE_INVALID = 'ต้องระบุว่าต้องไปหน้างานหรือไม่ เป็น true หรือ false'

export const createTicketInput = z.object(
  {
    customerId: z.string(CUSTOMER_REQUIRED).min(1, CUSTOMER_REQUIRED),
    contractId: z.string(CONTRACT_REQUIRED).min(1, CONTRACT_REQUIRED),
    siteId: z.string(SITE_INVALID).min(1, SITE_INVALID).optional(),
    title: z.string(TITLE_REQUIRED).trim().min(1, TITLE_REQUIRED).max(200, 'เรื่องยาวเกิน 200 ตัวอักษร'),
    description: z.string(DESCRIPTION_INVALID).max(5000, DESCRIPTION_INVALID).optional(),
    priority: z
      .number(PRIORITY_INVALID)
      .int(PRIORITY_INVALID)
      .min(1, PRIORITY_INVALID)
      .max(4, PRIORITY_INVALID),
    channel: z.enum(TICKET_CHANNELS, CHANNEL_INVALID),
    requiresOnsite: z.boolean(ONSITE_INVALID).default(false)
  },
  'ต้องส่งข้อมูลเป็น JSON object'
)

export type CreateTicketInput = z.infer<typeof createTicketInput>
