# สเปก: แนะนำช่างและส่งช่างไปหน้างาน (Dispatch)

อ้างอิง: AC-1 ถึง AC-6, `docs/design/design.md` และ `docs/design/mockups/png/02-ticket-detail.png`
ขอบเขตของสเปกนี้คือ API และฐานข้อมูล ไม่รวมหน้าจอ

## 1. ข้อมูลที่มีอยู่

สำรวจจากฐานข้อมูลบนเครื่องพัฒนาผ่าน dbhub-sqlite (อ่านอย่างเดียว) และ `apps/api/src/db/schema.ts`

| ตาราง | ฟิลด์ที่ใช้ | หมายเหตุ |
| --- | --- | --- |
| `engineers` | `lat`, `lng` (NOT NULL), `status`, `current_site_id` (ว่างได้), `team` | `lat`, `lng` คือตำแหน่งล่าสุดของช่าง |
| `sites` | `lat`, `lng` (NOT NULL), `customer_id` | ตำแหน่งหน้างาน |
| `tickets` | `site_id` (ว่างได้), `customer_id`, `requires_onsite`, `priority`, `status`, `engineer_id`, `onsite_at` | ไม่มีพิกัดในตาราง ต้องอ่านผ่าน `site_id` |
| `ticket_events` | `ticket_id`, `kind`, `author`, `body`, `created_at` | ใช้บันทึกเหตุการณ์ได้ทันที |

สถานะช่าง (`engineers.status`)

| ค่า | ความหมาย |
| --- | --- |
| `available` | ว่าง |
| `busy` | ทำงานอื่นอยู่ |
| `en_route` | กำลังเดินทาง |
| `onsite` | อยู่ที่หน้างาน |
| `off` | ไม่ได้เข้างาน |

ข้อสังเกต

- ยังไม่มีตาราง `dispatches` (ดูหัวข้อ 6)
- Ticket อาจไม่มีหน้างาน (เช่น ND-2045 ต้องไปหน้างานแต่ `site_id` ว่าง)
- ฐานข้อมูลบนเครื่องมีคอลัมน์ `tickets.channel` แต่ `schema.ts` ของ Branch นี้ไม่มี สเปกนี้ไม่ใช้คอลัมน์ดังกล่าว

## 2. กติกาการคำนวณ

### 2.1 ระยะทางและ ETA

```
km  = Haversine(จุดเริ่ม, หน้างาน)          // รัศมีโลก R = 6371 กม.
ETA = ceil(km / 30 * 60) + เวลาเตรียมตัว     // หน่วยนาที ความเร็ว 30 กม./ชม.
```

| กรณี | เวลาเตรียมตัว | จุดเริ่ม |
| --- | --- | --- |
| `sameCustomer` | 10 นาที | พิกัดของหน้างานใน `current_site_id` |
| `available` | 10 นาที | `engineers.lat`, `engineers.lng` |
| `busy`, `en_route`, `onsite` (ลูกค้ารายอื่น) | 40 นาที | `engineers.lat`, `engineers.lng` |

`sameCustomer` เป็น `true` เมื่อช่างมีสถานะ `en_route` หรือ `onsite` และหน้างานใน `current_site_id` เป็นของลูกค้ารายเดียวกับ Ticket

> **ข้อยกเว้นจาก AC-2:** ช่างที่ `sameCustomer` บวกเวลาเตรียมตัว 10 นาที แม้กำลังเดินทางหรืออยู่หน้างาน เพื่อให้ตรงกับ Mockup 02 (วิชัย 10 นาที ทัน SLA)

`ceil` ใช้กับค่าระยะทางที่ยังไม่ปัดเศษ ส่วน `distanceKm` ใน Response ปัดเหลือ 2 ตำแหน่งเพื่อแสดงผลเท่านั้น

### 2.2 เวลาที่เหลือและ `fitsSla`

ใช้ `calcSla` จาก `apps/api/src/legacy/sla.ts` ตาม AC-4 โดยเรียกใช้อย่างเดียว ไม่แก้และไม่ลอกโค้ด

`calcSla` คืนค่าของ "ขั้นถัดไป" ดังนั้นถ้า Ticket ยังไม่ตอบรับจะได้ขั้นตอบรับ จึงต้องส่งสำเนาที่ถือว่าตอบรับแล้ว

```ts
const { remainingMinutes } = calcSla(
  { ...ticket, acknowledgedAt: ticket.acknowledgedAt ?? ticket.reportedAt },
  contract.tier,
  now
)
```

- `fitsSla = etaMinutes <= remainingMinutes`
- ถ้าไม่ทัน ตอบ `fitsSla: false` พร้อม `lateByMinutes = etaMinutes - remainingMinutes` (ถ้าเกิน SLA แล้ว `remainingMinutes` เป็นลบ จึงรวมเวลาที่เกินไปด้วย)
- ถ้าทัน ไม่ส่ง `lateByMinutes`
- Ticket ที่ไม่มีขั้นถึงหน้างานแล้ว (P4 หรือมี `onsite_at` แล้ว) ตอบ `remainingMinutes: null` และ `fitsSla: true` ทุกคน

**ข้อจำกัดที่รู้อยู่แล้ว:** Logic เดิมนับเวลานาฬิกา ผลของสัญญา Standard และ Basic จึงยังไม่ตรงกับเวลาทำการ จะแก้เมื่อมี SLA Engine

### 2.3 การเรียงลำดับ

1. กลุ่มแรก: `sameCustomer && fitsSla`
2. กลุ่มที่สอง: ช่างที่เหลือทั้งหมด
3. ภายในกลุ่มเรียง `etaMinutes` น้อยไปมาก ถ้าเท่ากันเรียงตามชื่อ

ช่างสถานะ `off` ไม่อยู่ในรายการ

## 3. API

Error ทุกตัวตอบเป็น `{ "error": { "code": "...", "message": "..." } }` และเวลาทุกค่าเป็น ISO 8601 UTC

### 3.1 `GET /api/tickets/:code/engineer-suggestions`

**Request:** `code` รูปแบบ `ND-1234` ใช้ `ticketCodeParam` เดิม ไม่มี Query และ Body

**Response 200** (ND-2042 รับแจ้งมาแล้ว 95 นาที แสดง 2 จาก 8 รายการ)

```json
{
  "remainingMinutes": 25,
  "items": [
    {
      "engineerId": "eng-wichai",
      "name": "วิชัย สายทอง",
      "initials": "วส",
      "team": "network",
      "status": "en_route",
      "distanceKm": 0,
      "etaMinutes": 10,
      "sameCustomer": true,
      "fitsSla": true
    },
    {
      "engineerId": "eng-thanakorn",
      "name": "ธนกร รุ่งเรือง",
      "initials": "ธร",
      "team": "network",
      "status": "onsite",
      "distanceKm": 29.9,
      "etaMinutes": 100,
      "sameCustomer": false,
      "fitsSla": false,
      "lateByMinutes": 75
    }
  ]
}
```

| สถานะ | Code | เมื่อ | message |
| --- | --- | --- | --- |
| 400 | `VALIDATION_ERROR` | `code` ผิดรูปแบบ | ข้อมูลไม่ถูกต้อง code: เลข Ticket ต้องอยู่ในรูปแบบ ND-1234 |
| 404 | `NOT_FOUND` | ไม่มี Ticket | ไม่พบ Ticket ND-9999 ตรวจเลข Ticket อีกครั้ง |
| 409 | `TICKET_RESOLVED` | Ticket ปิดแล้ว | Ticket นี้แก้ไขแล้ว ส่งช่างไม่ได้ ถ้าปัญหายังอยู่ให้รับแจ้งเหตุใหม่ |
| 422 | `ONSITE_NOT_REQUIRED` | `requires_onsite = false` | Ticket นี้ไม่ได้ระบุว่าต้องไปหน้างาน แก้ข้อมูล Ticket ก่อนส่งช่าง |
| 422 | `SITE_REQUIRED` | `site_id` ว่าง | Ticket นี้ยังไม่ได้ระบุหน้างาน เพิ่มหน้างานก่อนส่งช่าง |

### 3.2 `POST /api/tickets/:code/dispatches`

**Request**

```json
{ "engineerId": "eng-wichai" }
```

**Response 201**

```json
{
  "id": 1,
  "ticketCode": "ND-2042",
  "engineerId": "eng-wichai",
  "status": "assigned",
  "etaMinutes": 10,
  "assignedAt": "2026-12-03T07:20:00.000Z",
  "enRouteAt": null,
  "onsiteAt": null,
  "doneAt": null
}
```

`etaMinutes` คำนวณด้วยฟังก์ชันเดียวกับ 3.1 ณ เวลาที่สร้าง ช่างที่ไม่ทัน SLA ยังส่งได้

ตรวจตามลำดับนี้ และตอบ Error ตัวแรกที่พบ

| ลำดับ | สถานะ | Code | เมื่อ | message |
| --- | --- | --- | --- | --- |
| 1 | 400 | `INVALID_JSON` | Body ไม่ใช่ JSON | อ่านข้อมูลไม่ได้ ตรวจว่าส่ง JSON ที่ถูกต้อง |
| 2 | 400 | `VALIDATION_ERROR` | `code` ผิดรูปแบบ หรือไม่มี `engineerId` | ข้อมูลไม่ถูกต้อง engineerId: ต้องเลือกช่าง (ถ้า `code` ผิด ใช้ข้อความเดียวกับ 3.1) |
| 3 | 404 | `NOT_FOUND` | ไม่มี Ticket | ไม่พบ Ticket ND-9999 ตรวจเลข Ticket อีกครั้ง |
| 4 | 409 | `TICKET_RESOLVED` | Ticket ปิดแล้ว | เหมือน 3.1 |
| 5 | 422 | `ONSITE_NOT_REQUIRED` | `requires_onsite = false` | เหมือน 3.1 |
| 6 | 422 | `SITE_REQUIRED` | `site_id` ว่าง | เหมือน 3.1 |
| 7 | 404 | `NOT_FOUND` | ไม่มีช่าง | ไม่พบช่างรหัส eng-x ตรวจรหัสช่างอีกครั้ง |
| 8 | 422 | `ENGINEER_UNAVAILABLE` | ช่างสถานะ `off` | ช่างคนนี้ไม่ได้เข้างาน เลือกช่างคนอื่น |
| 9 | 409 | `DISPATCH_ALREADY_ACTIVE` | Ticket มี dispatch ที่ `status != done` | Ticket นี้มีการส่งช่างที่ยังไม่จบ ปิดงานเดิมก่อนส่งช่างใหม่ |

ถ้าสองคำขอเข้ามาพร้อมกันและชน Unique Index ต้องตอบ `DISPATCH_ALREADY_ACTIVE` ไม่ใช่ 500

ข้อจำกัด "ครั้งละ 1 รายการ" นับต่อ Ticket ช่างหนึ่งคนมีหลาย dispatch ได้

### 3.3 `PATCH /api/dispatches/:id`

**Request:** `id` เป็นจำนวนเต็มบวก

```json
{ "status": "en_route" }
```

`status` รับ `assigned`, `en_route`, `onsite`, `done` และเปลี่ยนได้ทีละขั้นตามลำดับนี้เท่านั้น

```
assigned → en_route → onsite → done
```

**Response 200** รูปแบบเดียวกับ 3.2 พร้อมเวลาของขั้นที่ผ่านแล้ว

| สถานะ | Code | เมื่อ | message |
| --- | --- | --- | --- |
| 400 | `INVALID_JSON` | Body ไม่ใช่ JSON | อ่านข้อมูลไม่ได้ ตรวจว่าส่ง JSON ที่ถูกต้อง |
| 400 | `VALIDATION_ERROR` | `id` หรือ `status` ไม่ถูกต้อง | ข้อมูลไม่ถูกต้อง status: เลือกจาก assigned, en_route, onsite, done |
| 404 | `NOT_FOUND` | ไม่มี dispatch | ไม่พบการส่งช่างรหัส 99 ตรวจรหัสอีกครั้ง |
| 409 | `INVALID_TRANSITION` | ข้ามขั้น ย้อนกลับ หรือส่งสถานะเดิม | เปลี่ยนจาก assigned เป็น onsite ไม่ได้ ขั้นถัดไปคือ en_route |

เมื่อสถานะเป็น `done` แล้ว ทุกคำขอตอบ `INVALID_TRANSITION` พร้อมข้อความว่างานส่งช่างนี้จบแล้ว

## 4. ผลของการเปลี่ยนสถานะ

ทุกแถวทำใน Transaction เดียว ถ้าขั้นใดล้มเหลวต้องไม่มีข้อมูลเปลี่ยน

| สถานะ dispatch | `tickets` | `engineers` | `ticket_events.body` |
| --- | --- | --- | --- |
| `assigned` (POST) | `engineer_id` = ช่างที่เลือก | ไม่เปลี่ยน | ส่งช่าง {ชื่อ} ไปหน้างาน |
| `en_route` | `status = en_route` | `status = en_route`, `current_site_id` = หน้างานของ Ticket | {ชื่อ} กำลังเดินทางไปหน้างาน |
| `onsite` | `status = in_progress`, `onsite_at` = เวลาปัจจุบัน (ถ้ายังว่าง) | `status = onsite`, `lat`/`lng` = พิกัดหน้างาน | {ชื่อ} ถึงหน้างานแล้ว |
| `done` | ไม่เปลี่ยน (ไม่ปิด Ticket) | `status = available`, `current_site_id` = ว่าง | {ชื่อ} จบงานที่หน้างาน |

- ทุกเหตุการณ์ใช้ `kind: 'system'`, `author: 'ระบบ'`, `created_at` = เวลาปัจจุบัน
- Ticket ที่ `status = waiting_customer` ไม่เปลี่ยน `status` เพื่อไม่ให้ SLA กลับมานับเอง ฟิลด์อื่นยังบันทึกตามตาราง
- Ticket ที่ถูกปิด (`resolved`) ระหว่างการส่งช่างยังไม่จบ ยังเปลี่ยนสถานะการส่งช่างได้ แต่ไม่เปลี่ยน `status` ของ Ticket
- เมื่อ `done` ถ้าช่างยังมี dispatch อื่นที่ `en_route` หรือ `onsite` ให้สถานะและ `current_site_id` ตามงานนั้นแทน `available` (ถ้ามีทั้งสองแบบ ยึด `onsite`)
- เวลาของแต่ละขั้นบันทึกใน `en_route_at`, `onsite_at`, `done_at` ของ dispatch

## 5. แนวทางเขียน Route (Hono 4.13.23)

context7 ไม่มีเอกสารแยกสำหรับ 4.13.23 จึงอ้างอิงเอกสารปัจจุบันของ `/honojs/website` เรื่อง `c.req.param()`, `c.req.json()` และ `app.route()` และทำตามรูปแบบใน `modules/engineers/engineer-routes.ts`

```ts
// modules/tickets/ticket-routes.ts (ต่อ chain เดิม)
.get('/:code/engineer-suggestions', async (c) => {
  const { code } = parseOrThrow(ticketCodeParam, c.req.param())
  return c.json(await suggestEngineers(db, code, now()))
})
.post('/:code/dispatches', async (c) => {
  const body = await readJson(c.req) // อ่านก่อน เพื่อให้ INVALID_JSON มาเป็นลำดับแรกตามตาราง 3.2
  const { code } = parseOrThrow(ticketCodeParam, c.req.param())
  const input = parseOrThrow(createDispatchInput, body)
  return c.json(await createDispatch(db, code, input, now()), 201)
})

// modules/dispatches/dispatch-routes.ts
export const dispatchRoutes = (db: Db, now: () => Date) =>
  new Hono().patch('/:id', async (c) => {
    const { id } = parseOrThrow(dispatchIdParam, c.req.param())
    const input = parseOrThrow(updateDispatchInput, await readJson(c.req))
    return c.json(await updateDispatchStatus(db, id, input, now()))
  })

// app.ts
app.route('/api/dispatches', dispatchRoutes(db, now))
```

- `c.req.json()` โยน `SyntaxError` เมื่อ Body เสีย ซึ่ง `app.onError` ปัจจุบันจะตอบ 500 (ทดลองแล้วกับเวอร์ชันนี้) จึงต้องมีตัวช่วย `readJson` ใน `lib/` ที่แปลงเป็น `AppError(400, 'INVALID_JSON', ...)`
- ค่าจาก Path เป็นข้อความเสมอ `dispatchIdParam` ใช้ `z.coerce.number().int().positive()`
- Route ตรวจ Input แล้วเรียก Service เท่านั้น Service รับ `db` และ `now` ผ่านพารามิเตอร์
- โมดูล `dispatches` มี `dispatch-routes.ts`, `dispatch-schema.ts`, `dispatch-service.ts`, `dispatch.test.ts` และฟังก์ชันคำนวณล้วนใน `eta.ts` กับ `eta.test.ts`

## 6. Schema ที่ต้องเพิ่ม: `dispatches`

| คอลัมน์ | ชนิด | ข้อกำหนด |
| --- | --- | --- |
| `id` | integer | PK, autoincrement |
| `ticket_id` | integer | NOT NULL, FK → `tickets.id` |
| `engineer_id` | text | NOT NULL, FK → `engineers.id` |
| `status` | text | NOT NULL, default `assigned` (`assigned`, `en_route`, `onsite`, `done`) |
| `eta_minutes` | integer | NOT NULL |
| `assigned_at` | text | NOT NULL |
| `en_route_at` | text | ว่างได้ |
| `onsite_at` | text | ว่างได้ |
| `done_at` | text | ว่างได้ |

Index

- `dispatches_ticket_idx` บน `ticket_id`
- `dispatches_engineer_idx` บน `engineer_id`
- `dispatches_active_ticket_unique` เป็น Unique Index บน `ticket_id` เฉพาะแถวที่ `status <> 'done'`

เพิ่มใน `schema.ts` แล้วสร้าง Migration ใหม่ด้วย `npm run db:generate` ห้ามแก้ไฟล์เดิมใน `apps/api/drizzle/`

Seed เดิมมีช่างที่ `en_route` และ `onsite` (ND-2019, ND-2034, ND-2038) แต่จะยังไม่มีแถว dispatch ต้องเพิ่มใน `seed.ts` ให้สอดคล้องกัน

## 7. ตัวอย่างการคำนวณ ETA

โจทย์: ND-2042 (รพ.เวชธารา, Premium) หน้างานอาคารผู้ป่วยนอก (13.7645, 100.5312)
รับแจ้ง 12:45 เวลาปัจจุบัน 14:20 (ผ่านมา 95 นาที) SLA ถึงหน้างาน 120 นาที จึงเหลือ **25 นาที**

### ตัวอย่างที่ 1: วิชัย (ทัน SLA)

- สถานะ `en_route`, `current_site_id` = `site-vejthara-opd` ซึ่งเป็นของลูกค้ารายเดียวกัน → `sameCustomer: true`
- จุดเริ่ม = พิกัดหน้างานนั้น (13.7645, 100.5312) → ระยะ 0 กม.
- เดินทาง = ceil(0 / 30 × 60) = 0 นาที
- ETA = 0 + 10 = **10 นาที**
- 10 ≤ 25 → `fitsSla: true`

### ตัวอย่างที่ 2: ธนกร (ไม่ทัน)

- สถานะ `onsite` ที่คลังสินค้ารังสิตของลูกค้ารายอื่น → `sameCustomer: false`
- จุดเริ่ม = ตำแหน่งล่าสุด (14.0208, 100.6150) → ระยะ Haversine 29.90 กม.
- เดินทาง = ceil(29.90 / 30 × 60) = ceil(59.80) = 60 นาที
- ETA = 60 + 40 = **100 นาที**
- 100 > 25 → `fitsSla: false`, `lateByMinutes: 75`

### ผลรวมทุกคน (ใช้เป็นค่าคาดหวังในเทสต์ด้วยข้อมูล Seed)

| ลำดับ | ช่าง | สถานะ | ระยะ (กม.) | ETA | ผล |
| ---: | --- | --- | ---: | ---: | --- |
| 1 | วิชัย (`sameCustomer`) | `en_route` | 0.00 | 10 | ทัน |
| 2 | พิมพ์ชนก | `available` | 2.17 | 15 | ทัน |
| 3 | สมชาย | `available` | 2.17 | 15 | ทัน |
| 4 | สุกัญญา | `available` | 4.84 | 20 | ทัน |
| 5 | ปิยะนุช | `busy` | 2.17 | 45 | ไม่ทัน 20 |
| 6 | อนันต์ | `busy` | 2.17 | 45 | ไม่ทัน 20 |
| 7 | มาลี | `en_route` | 18.32 | 77 | ไม่ทัน 52 |
| 8 | ธนกร | `onsite` | 29.90 | 100 | ไม่ทัน 75 |

กิตติพงษ์และณรงค์สถานะ `off` จึงไม่อยู่ในรายการ

ตัวเลขของสุกัญญา (35 นาที) และธนกร (50 นาที) ใน Mockup เป็นค่าประกอบภาพ ไม่ตรงกับสูตรของ AC-2 ให้ยึดสูตร

## 8. เทสต์ที่ต้องมี

ใช้ `app.request()` กับ SQLite in-memory และกำหนด `now` คงที่ เขียนเทสต์ก่อนโค้ด

| AC | กรณี |
| --- | --- |
| AC-1 | ไม่มีช่าง `off`, เรียง ETA ถูกต้อง, 400, 404 |
| AC-2 | ค่าตามตารางหัวข้อ 7, เตรียมตัว 10 และ 40 นาที, ปัดขึ้น |
| AC-3 | `sameCustomer` ใช้พิกัดหน้างาน, ขึ้นก่อนเมื่อทัน, ไม่ขึ้นก่อนเมื่อไม่ทัน |
| AC-4 | `fitsSla`, `lateByMinutes`, เกิน SLA แล้ว, ยังไม่ตอบรับ, P4, ครบ 3 ระดับสัญญา |
| AC-5 | 201, `ONSITE_NOT_REQUIRED`, `DISPATCH_ALREADY_ACTIVE`, ส่งใหม่ได้หลัง `done`, Error อื่นในตาราง 3.2 |
| AC-6 | ครบทั้งลำดับ, ข้ามขั้น, ย้อน, ซ้ำ, `onsiteAt`, `ticket_events` ทุกครั้ง, ผลต่อช่างตามหัวข้อ 4, `waiting_customer` |

## 9. ข้อสมมติที่เกินจาก AC (โปรดทบทวน)

ตกลงแล้ว

1. ช่าง `sameCustomer` บวกเวลาเตรียมตัว 10 นาที (หัวข้อ 2.1)
2. อัปเดตทั้ง Ticket และข้อมูลช่างเมื่อสถานะเปลี่ยน (หัวข้อ 4)

ยังไม่ได้ยืนยัน

1. `GET` ตอบ Error 409 และ 422 เหมือน `POST` แทนการคืนรายชื่อ
2. Ticket ที่ไม่มีขั้นถึงหน้างานแล้วตอบ `remainingMinutes: null` และ `fitsSla: true`
3. จำกัด dispatch ที่ยังไม่จบต่อ Ticket ไม่จำกัดต่อช่าง
4. เพิ่ม Error code `TICKET_RESOLVED`, `SITE_REQUIRED`, `ENGINEER_UNAVAILABLE`
5. `done` ไม่ปิด Ticket และไม่เปลี่ยนสถานะ Ticket
6. ยังไม่มีการยกเลิกการส่งช่าง ถ้าเลือกผิดคนต้องเดินสถานะจนถึง `done` ซึ่งจะบันทึก `onsiteAt` ที่ไม่จริง ควรตัดสินใจว่าจะเพิ่มการยกเลิกหรือไม่ก่อนทำจริง
