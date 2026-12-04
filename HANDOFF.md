# HANDOFF: รับแจ้งเหตุและค้นหา Ticket (4 ธ.ค. 2569)
Branch `feature/ticket-intake` **ยังไม่ได้ commit** | `npm test` 140/140, typecheck และ lint ผ่าน

## ทำเสร็จวันนี้ (AC-1 ถึง AC-6)
- API: `POST /api/tickets` ตรวจสัญญาตามวันที่ไทย (422), ค้นหาและกรอง, เรียงตาม SLA ที่เหลือ
- แก้บั๊กเลข Ticket ซ้ำ (`docs/issues/001-duplicate-ticket-code.md`) และเพิ่มคอลัมน์ `channel`
- UI: ตารางคิวงาน, ค้นหา, ปุ่ม `/`, ตัวกรองลูกค้าและระดับสัญญา, Dialog รับแจ้งเหตุ
- ตรวจบนเบราว์เซอร์ด้วยสคริปต์ Playwright (1440px) ผ่าน และเทียบ Mockup แล้ว

## ไฟล์สำคัญ
- แผนและขอบเขต: `docs/plans/day1-ticket-intake.md`
- API: `apps/api/src/modules/tickets/` (service, schema, routes, sort, code และเทสต์)
- Migration ใหม่: `apps/api/drizzle/0002_simple_inertia.sql`
- UI: `apps/web/src/pages/TicketListPage.tsx`, `components/{TicketTable,TicketFilters,NewTicketDialog,SlaFuse,EngineerCell}.tsx`
- ภาพหน้าจอ: `.screenshots/tickets.png` (ไม่เข้า git) | ไฟล์สำรองก่อนแก้: `C:\dev\novadesk-backup\`

## ยังค้าง
- Commit, push, เปิด PR พร้อมแนบภาพหน้าจอ และให้ทีมรีวิว; ลองหน้าจอด้วยมือ
- รอตัดสินใจ: ตัดชื่อ field อังกฤษออกจาก Error 400 (`apps/api/src/lib/errors.ts`)
- รอตัดสินใจ: ปุ่ม `/` บนแป้นพิมพ์ภาษาไทย (คาดว่าได้ "ฝ" จึงไม่ทำงาน ยังไม่ได้ลองจริง)
- นอกขอบเขต: แท็บ, ตัวกรองทีมและช่าง, แบ่งหน้า, ส่งช่าง, หน้ารายละเอียด, SLA Engine, Authentication

## ข้อควรระวังพรุ่งนี้
- SLA บนจอของ Standard และ Basic **ยังไม่ตรงสัญญา** (`legacy/sla.ts` ไม่หักนอกเวลาทำการ, วันหยุด, ช่วงรอลูกค้า)
- เทสต์ `ticket-sla.test.ts` ยืนยันพฤติกรรม legacy เมื่อทำ SLA Engine ต้องปรับค่าที่คาดหวัง
- ก่อนแก้ `apps/api/src/modules/sla/` ต้องใช้ Plan Mode; ห้ามเพิ่มโค้ดใน `legacy/`
- เครื่องอื่นที่มีฐานเดิมต้องรัน migration 0002 ก่อน ไม่งั้นได้ 500 (API ไม่รันให้เอง)
- ฐานพัฒนาเครื่องนี้รัน 0002 แล้ว แต่เวลา SLA เก่า; `npm run db:reset` ได้ข้อมูลสดแต่**ลบข้อมูลเดิม**
- `format:check` ยังเตือน `AGENTS.md`, `CLAUDE.md` และไฟล์แผน
