# Schema ฐานข้อมูล: tickets, engineers, sites, contracts

สำรวจเมื่อ 11 ธ.ค. 2026 ผ่าน dbhub (อ่านอย่างเดียว) จากฐานข้อมูลบนเครื่องพัฒนา ข้อมูลทั้งหมดเป็นข้อมูลสมมติ
จำนวนแถวและจำนวนช่างเป็นค่า ณ เวลาที่สำรวจ ส่วนนิยาม Schema ตัวจริงอยู่ที่ `apps/api/src/db/schema.ts`

เวลาเก็บเป็นข้อความ ISO 8601 แบบ UTC ส่วนวันที่เก็บเป็น `YYYY-MM-DD` คำว่า "ว่างได้" หมายถึงยอมให้เป็น NULL

## tickets (54 แถว)

| คอลัมน์ | ชนิด | ความหมาย |
| --- | --- | --- |
| `id` | INTEGER, PK | เลขลำดับ เพิ่มอัตโนมัติ |
| `code` | TEXT, unique | เลข Ticket ที่ผู้ใช้เห็น |
| `customer_id` | TEXT, FK → customers | ลูกค้าที่แจ้ง |
| `contract_id` | TEXT, FK → contracts | สัญญาที่ใช้คิด SLA |
| `site_id` | TEXT, FK → sites, ว่างได้ | หน้างาน |
| `title` | TEXT | หัวเรื่อง |
| `description` | TEXT, ค่าเริ่มต้น `''` | รายละเอียด |
| `priority` | INTEGER | ความสำคัญ 1-4 (P4 คือคำขอบริการ) |
| `status` | TEXT, ค่าเริ่มต้น `new` | `new`, `acknowledged`, `in_progress`, `en_route`, `waiting_customer`, `resolved` |
| `requires_onsite` | INTEGER (boolean), ค่าเริ่มต้น false | ต้องไปหน้างานหรือไม่ |
| `engineer_id` | TEXT, FK → engineers, ว่างได้ | ช่างที่รับงาน |
| `paused_reason` | TEXT, ว่างได้ | เหตุผลที่หยุดนับ SLA ตอนรอลูกค้า |
| `reported_at` | TEXT | เวลารับแจ้ง เป็นจุดเริ่มนับ SLA |
| `acknowledged_at` | TEXT, ว่างได้ | เวลาตอบรับ |
| `onsite_at` | TEXT, ว่างได้ | เวลาถึงหน้างาน |
| `resolved_at` | TEXT, ว่างได้ | เวลาแก้ไขเสร็จ |
| `created_at` | TEXT, ค่าเริ่มต้นเวลาปัจจุบัน | เวลาสร้างแถว |
| `channel` | TEXT, ว่างได้ | ช่องทางแจ้ง: `phone`, `email`, `line`, `portal` |

Index: `code` (unique), `customer_id`, `status`

## engineers (10 แถว)

| คอลัมน์ | ชนิด | ความหมาย |
| --- | --- | --- |
| `id` | TEXT, PK | รหัสช่าง |
| `name` | TEXT | ชื่อ |
| `initials` | TEXT | อักษรย่อสำหรับ Avatar |
| `team` | TEXT | `network`, `server`, `onsite` |
| `status` | TEXT | `available`, `busy`, `en_route`, `onsite`, `off` |
| `lat` | REAL | ละติจูดล่าสุดของช่าง |
| `lng` | REAL | ลองจิจูดล่าสุดของช่าง |
| `current_site_id` | TEXT, FK → sites, ว่างได้ | หน้างานที่กำลังเดินทางไปหรืออยู่ |

## sites (10 แถว)

| คอลัมน์ | ชนิด | ความหมาย |
| --- | --- | --- |
| `id` | TEXT, PK | รหัสหน้างาน |
| `customer_id` | TEXT, FK → customers | ลูกค้าเจ้าของหน้างาน |
| `name` | TEXT | ชื่อหน้างาน |
| `address` | TEXT | ที่อยู่ |
| `lat` | REAL | ละติจูด |
| `lng` | REAL | ลองจิจูด |

## contracts (7 แถว)

| คอลัมน์ | ชนิด | ความหมาย |
| --- | --- | --- |
| `id` | TEXT, PK | รหัสสัญญา |
| `number` | TEXT, unique | เลขสัญญา MA |
| `customer_id` | TEXT, FK → customers | ลูกค้าคู่สัญญา |
| `tier` | TEXT | `premium` (2 สัญญา), `standard` (2), `basic` (3) |
| `start_date` | TEXT | วันเริ่มสัญญา |
| `end_date` | TEXT | วันสิ้นสุดสัญญา |

Index: `number` (unique), `customer_id`

## จำนวนช่างแยกตามทีมและสถานะ

| ทีม | available (ว่าง) | busy (ทำงานอื่น) | en_route (เดินทาง) | onsite (หน้างาน) | off (ไม่เข้างาน) | รวม |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| network | 2 | 0 | 1 | 1 | 0 | **4** |
| server | 0 | 2 | 0 | 0 | 1 | **3** |
| onsite | 1 | 0 | 1 | 0 | 1 | **3** |
| **รวม** | **3** | **2** | **2** | **1** | **2** | **10** |

Query ที่ใช้:

```sql
SELECT team, status, COUNT(*) AS n
FROM engineers
GROUP BY team, status
ORDER BY team, status;
```

## ข้อสังเกต

- **ทีม server ไม่มีช่างว่างเลย** (ติดงาน 2 คน ไม่เข้างาน 1 คน)
- **`channel` เป็น NULL 53 จาก 54 Ticket** คอมเมนต์ใน Schema ระบุว่าว่างได้เฉพาะ Ticket ที่สร้างก่อนมีคอลัมน์นี้ หน้าจอหรือรายงานที่ใช้ช่องทางแจ้งจึงต้องรองรับค่าว่าง
- **ฐานข้อมูลไม่มี CHECK constraint** `status`, `team`, `tier` และ `channel` จำกัดค่าไว้แค่ในชั้นโค้ด ส่วน `priority` ในตารางก็ไม่มีข้อบังคับช่วง 1-4
