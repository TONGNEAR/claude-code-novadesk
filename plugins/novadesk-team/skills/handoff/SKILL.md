---
name: handoff
description: อัปเดต HANDOFF.md สรุปสถานะงานก่อนจบวันหรือก่อนส่งต่อ
argument-hint: "[หมายเหตุเพิ่มเติม]"
disable-model-invocation: true
allowed-tools: Read Edit Write Bash(git status) Bash(git log *) Bash(git diff *)
---

# อัปเดต HANDOFF.md

หมายเหตุจากผู้ใช้: $ARGUMENTS

## ขั้นตอน
1. รัน git status, git log และ git diff เพื่อดูสถานะจริงของงาน
2. อ่าน HANDOFF.md เดิมที่รากโปรเจกต์ (ถ้ามี) เก็บรายการค้างที่ยังไม่เสร็จไว้
3. เขียน HANDOFF.md ใหม่เป็นภาษาไทยตามรูปแบบด้านล่าง
4. สรุปให้ผู้ใช้ว่าเปลี่ยนอะไรใน HANDOFF.md

## รูปแบบ
SessionStart Hook อ่านเฉพาะ 40 บรรทัดแรก จึงเขียนให้สั้นและไม่เกินนั้น

# HANDOFF: <วันที่> (branch `<ชื่อ>`, <commit แล้วหรือยัง>)

## เสร็จวันนี้
## ไฟล์สำคัญ
## ยังค้าง
## ข้อควรระวัง

## กติกา
- เขียนเฉพาะสิ่งที่ตรวจสอบได้ ผลเทสต์หรือ typecheck ให้ใส่เฉพาะที่รันจริง ถ้าไม่ได้รันให้เขียนว่าไม่ได้รัน
- ห้ามใส่รหัสผ่าน, Token, DSN หรือเนื้อหาจาก .env
- แก้เฉพาะ HANDOFF.md ไม่ commit และไม่ push
