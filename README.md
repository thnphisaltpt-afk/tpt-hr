# EquipManage

ระบบบริหารจัดการทะเบียนอุปกรณ์ วัสดุ คลังสินค้า การยืม–คืน งานซ่อม การจัดซื้อ และค่าใช้จ่าย
สำหรับใช้ภายในบริษัท — Next.js 15 + TypeScript + Tailwind CSS + PostgreSQL + Prisma

> **สถานะ: ครบตามแผน P1–P9** — ทดสอบอัตโนมัติ 92 รายการ (กับ PostgreSQL จริง) + ทดสอบแบบ end-to-end 14 รายการ
> ครอบคลุม SRS Test 1–14 ผ่านเซิร์ฟเวอร์ production จริง
>
> - ติดตั้งใช้งานจริง: **[docs/INSTALL-PRODUCTION.md](docs/INSTALL-PRODUCTION.md)**
> - สถาปัตยกรรม ฐานข้อมูล แนวทางหน้าจอ และ**สมมติฐานด้านสต็อก/การเงินที่ต้องยืนยันกับผู้ว่าจ้าง**: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

---

## ระบบทำอะไรได้บ้าง

| โมดูล | หน้า | สรุป |
|---|---|---|
| Dashboard | `/dashboard` | การ์ดสรุป 10 รายการ, รายการที่ต้องติดตาม, กราฟค่าใช้จ่าย 12 เดือน, งานซ่อม, สถานะอุปกรณ์, วัสดุใกล้หมด — เลือกเดือน/ปีได้ |
| ทะเบียนอุปกรณ์ | `/equipment` | เพิ่ม/แก้ไข/ค้นหา, รหัสไม่ซ้ำ (ออกรหัสอัตโนมัติได้), รูปภาพและเอกสาร, เปลี่ยนสถานะพร้อมเหตุผล, ประวัติทั้งหมด, พิมพ์ A4, เลิกใช้งานแทนการลบเมื่อมีประวัติ |
| แจ้งซ่อม | `/maintenance` | แจ้ง → ตรวจสอบ/อนุมัติ → ซ่อม → ปิดงาน, ค่าแรง/อะไหล่/อื่น ๆ, รูปก่อน–หลัง; สถานะอุปกรณ์ “อยู่ระหว่างซ่อม” จนกว่าจะปิดงานซ่อมที่ค้างทุกใบ |
| วัสดุสิ้นเปลือง | `/materials` | ใส่รูปวัสดุได้หลายรูป ยอดคงเหลือเปลี่ยนได้ผ่านธุรกรรมเท่านั้น (รับ จ่าย คืน ปรับยอด) ทุกรายการมีประวัติตรวจย้อนหลังได้ กรองตามเดือน |
| เบิกวัสดุ | `/requisitions` | สร้าง → อนุมัติ (ปรับจำนวนได้) → จ่ายบางส่วน/ครบ; สต็อกลดเมื่อจ่ายจริงเท่านั้น |
| ยืม–คืนอุปกรณ์ | `/loans` | ขอยืม → อนุมัติ → จ่าย (บันทึกสภาพ) → คืนบางส่วน/ครบ, เกินกำหนดคำนวณอัตโนมัติ, ชำรุดแล้วเปิดใบแจ้งซ่อมได้ทันที |
| คืนวัสดุเหลือใช้ | `/material-returns` | แยกจากการคืนอุปกรณ์ที่ยืม; คลังตรวจรับ เฉพาะของใช้งานได้จึงเข้าสต็อก |
| จัดซื้อ | `/purchase-orders` | ใบสั่งซื้อ → อนุมัติ → สั่งซื้อ → รับสินค้าบางส่วนหลายครั้ง, ภาษี/ค่าขนส่งปันส่วนตามมูลค่า, ปิดยอดค้างรับ |
| ตรวจนับ | `/stocktakes` | ตรวจนับวัสดุ (ปรับยอดเมื่ออนุมัติ) และอุปกรณ์ (พบ/ไม่พบ), พิมพ์ใบตรวจนับ A4 (มีแบบซ่อนยอดในระบบ) |
| ทะเบียนรถยนต์ | `/vehicles` | ข้อมูลรถ รูปรถ/เอกสาร สถานะว่าง/กำลังใช้ ประวัติการเบิกและค่าน้ำมัน |
| เบิกรถและน้ำมัน | `/vehicle-trips` | ใบเบิกรถ (คนขับ เลขไมล์ เงินสำรองจ่าย คืนเงิน/จ่ายเพิ่ม), บิลน้ำมัน (เลขบิล ลิตร ราคา รูปบิล), พิมพ์ A4 |
| ค่าใช้จ่าย | `/expenses` | แยก จัดซื้อที่รับสินค้าแล้ว / ค่าซ่อมบำรุง / ค่าสิ้นเปลือง (น้ำมัน) / ใบสั่งซื้อรอรับ (ภาระผูกพัน) / รวม — กรองเดือน แผนก ประเภท, พิมพ์ A4, CSV |
| รายงาน | `/reports` | 13 รายงานตาม SRS 13.1, พิมพ์ A4 (ไม่มีเมนูเว็บติดไป), ส่งออก CSV ภาษาไทยเปิดใน Excel ได้ |
| แจ้งเตือน | กระดิ่ง / `/notifications` | 10 ประเภทตาม SRS 14 ส่งตามบทบาท ไม่ซ้ำ ปิดเองเมื่อเรื่องจบ |
| ประวัติการดำเนินการ | `/audit-logs` | ใคร ทำอะไร เมื่อไร ค่าเดิม→ค่าใหม่ — แก้ไข/ลบไม่ได้ (trigger ในฐานข้อมูล), ส่งออก CSV |
| ตั้งค่า | `/settings/*` | ข้อมูลบริษัท+โลโก้, ข้อมูลพื้นฐาน, รูปแบบเลขที่เอกสาร, ผู้ใช้/บทบาท/สิทธิ์, **สำรองและกู้คืนข้อมูล** |

ทุกหน้ารายการกรองตามเดือน/ปีได้จริงจากวันที่ในฐานข้อมูล (เขตเวลา Asia/Bangkok) และคลิกทั้งแถวเพื่อเปิดรายละเอียดได้

### หลักการที่ระบบบังคับ (ไม่ใช่แค่ซ่อนปุ่ม)

- **สิทธิ์ตรวจที่เซิร์ฟเวอร์ทุกคำขอ** — ผู้ไม่มีสิทธิ์เรียก API โดยตรงก็ได้ 403
- **สต็อกเปลี่ยนได้ทางเดียว** ผ่านสมุดบัญชีสต็อก: lock แถว, ห้ามติดลบ, ประวัติแก้ไข/ลบไม่ได้
- **ไม่บันทึกซ้ำ** — คำขอบันทึกมี `Idempotency-Key`; ผู้ใช้สองคนจ่ายพร้อมกันก็ไม่จ่ายเกิน
- **เลขที่เอกสารไม่ซ้ำ** แม้สร้างพร้อมกัน, รูปแบบปรับได้
- **ผู้อนุมัติต้องไม่ใช่ผู้สร้างเอกสาร** (แบ่งแยกหน้าที่) — ยกเว้นเปิด “ผู้ดูแลคนเดียว: อนุมัติเอกสารของตนเองได้”
  ที่ ตั้งค่าระบบ → ข้อมูลบริษัท สำหรับองค์กรที่มีผู้ใช้คนเดียว (ทุกการอนุมัติยังบันทึกในประวัติ)

---

## เริ่มต้นสำหรับนักพัฒนา

ต้องมี Node.js 20+ และ PostgreSQL 15+ (หรือใช้ PostgreSQL แบบฝังที่ระบบเตรียมให้ — ไม่ต้องติดตั้งเอง)

> **Windows:** วางโปรเจกต์ใน path สั้น (เช่น `C:\Users\<ชื่อ>\equipmanage`) — path เกิน 260 ตัวอักษรทำให้ติดตั้ง binary ไม่สำเร็จ
> ถ้า PowerShell บล็อก `npm` ให้ใช้ `npm.cmd`

```bash
npm install
```

```bash
copy .env.example .env
```

ถ้าไม่มี PostgreSQL ให้เปิดอีกหน้าต่างแล้วรันค้างไว้ (สร้างฐานข้อมูล UTF8 ใน `.pgdata`):

```bash
npm run db:local
```

แล้วตั้ง `DATABASE_URL="postgresql://postgres:postgres@localhost:5432/equipmanage"` ใน `.env`

```bash
npm run db:setup
```

```bash
npm run db:seed
```

```bash
npm run dev
```

เปิด http://localhost:3000 — ผู้ใช้ตัวอย่าง (รหัสผ่าน `Passw0rd!`): `admin`, `manager`, `asset`, `warehouse`, `warehouse2`, `purchasing`, `tech`, `employee`, `auditor`

ข้อมูลเคลื่อนไหวตัวอย่าง (ใบสั่งซื้อรับบางส่วน ใบเบิกจ่ายบางส่วน ฯลฯ สร้างผ่าน service จริง): `npm run db:demo`

### เปลี่ยนโครงสร้างฐานข้อมูล

แก้ `prisma/schema.prisma` แล้วสร้าง migration ใหม่ (production ใช้ `npm run db:deploy` ตามลำดับ migration):

```bash
npx prisma migrate dev --name <ชื่อการเปลี่ยนแปลง>
```

> ฐานข้อมูลพัฒนาที่สร้างด้วย `db:setup` (db push) ก่อนมีโฟลเดอร์ `prisma/migrations` ให้ทำเครื่องหมาย baseline ครั้งเดียว:
> `npx prisma migrate resolve --applied 0001_init`

---

## การทดสอบ

| คำสั่ง | ทดสอบอะไร |
|---|---|
| `npm test` | 92 รายการ: กฎทางธุรกิจทุกโมดูล, สิทธิ์, การทำงานพร้อมกัน, สำรอง/กู้คืน — กับ PostgreSQL ชั่วคราวที่สร้างให้อัตโนมัติ |
| `npm run test:e2e` | 14 รายการ: build production → `next start` → ทำ SRS Test 1–14 ผ่าน HTTP จริงด้วย cookie ของผู้ใช้แต่ละบทบาท + เปิดทุกหน้าจอ (~80 หน้า) และ CSV ทุกรายงาน |
| `npm run typecheck` | ตรวจชนิดข้อมูล TypeScript ทั้งโปรเจกต์ |

- ทั้งสองชุดไม่แตะฐานข้อมูลพัฒนา (ใช้ PostgreSQL ชั่วคราวแล้วลบทิ้ง) — ตั้ง `TEST_DATABASE_URL` ถ้าจะใช้เซิร์ฟเวอร์ที่มีอยู่ (**ข้อมูลในฐานนั้นจะถูกล้าง**)
- `test:e2e` ใช้ build ใน `.next-e2e` ซ้ำถ้ามีอยู่แล้ว — ตั้ง `E2E_REBUILD=1` หลังแก้โค้ดแอป
- build ระหว่างที่ `npm run dev` เปิดอยู่: `NEXT_DIST_DIR=.next-verify npx next build` (PowerShell: `$env:NEXT_DIST_DIR=".next-verify"; npx.cmd next build`)

| SRS | ทดสอบใน |
|---|---|
| Test 1 ทะเบียนอุปกรณ์, Test 2 แจ้งซ่อม | `tests/equipment-maintenance.test.ts`, e2e |
| Test 3 รับวัสดุบางส่วน | `tests/purchasing.test.ts`, e2e |
| Test 4–5 เบิก/จ่ายบางส่วน | `tests/requisition.test.ts`, e2e |
| Test 6 คืนวัสดุ, Test 8 ตรวจนับ | `tests/return-stocktake.test.ts`, e2e |
| Test 7 ยืม–คืน | `tests/loan.test.ts`, e2e |
| Test 9–11 ค่าใช้จ่าย/พิมพ์/กรองรายเดือน | `tests/auth-expense.test.ts`, `tests/p6-reports.test.ts`, e2e |
| Test 12 สิทธิ์ | `tests/auth-expense.test.ts`, `tests/p7-admin.test.ts`, e2e |
| Test 13 ทำงานพร้อมกัน | `tests/concurrency-api.test.ts`, `tests/stock-core.test.ts`, e2e |
| Test 14 สำรองและกู้คืน | `tests/backup.test.ts`, e2e |

---

## ติดตั้งใช้งานจริง

ดู **[docs/INSTALL-PRODUCTION.md](docs/INSTALL-PRODUCTION.md)** — สรุปขั้นตอน:

1. สร้างฐานข้อมูล PostgreSQL แบบ **UTF8**
2. `npm ci` → ตั้ง `.env` (`NODE_ENV=production`)
3. `npm run db:deploy` (migration + constraint/trigger) → `npm run create-admin` → `npm run build`
4. รันเป็นบริการ (NSSM / systemd) หลัง reverse proxy ที่มี **HTTPS** (cookie เป็น `Secure`)
5. ตั้งเวลา `npm run backup` ทุกคืน และ `npm run notify:sync` ทุก 15 นาที แล้วคัดลอกไฟล์สำรองออกนอกเครื่อง

`npm run db:seed` ปฏิเสธการทำงานเมื่อ `NODE_ENV=production` เพื่อไม่ให้ข้อมูลตัวอย่างปนข้อมูลจริง

---

## สำรองและกู้คืนข้อมูล (SRS 17.4)

ไฟล์สำรองเป็น `.json.gz` หนึ่งไฟล์ เก็บบนเซิร์ฟเวอร์ที่ `BACKUP_DIR` (ค่าเริ่มต้น `./backups`): ข้อมูลทุกตาราง (อ่านในจังหวะเดียว ไม่ต้องหยุดระบบ)
+ ไฟล์แนบทั้งหมด + ค่าตรวจสอบ SHA-256 — ไม่รวม session, idempotency key และประวัติการสำรอง

- **หน้าเว็บ:** ตั้งค่าระบบ → สำรองข้อมูล (สิทธิ์ `backup:manage` — ค่าเริ่มต้นคือผู้ดูแลระบบ): สำรอง / ดาวน์โหลด / อัปโหลด / ตรวจสอบ / กู้คืน / ประวัติ
- **อัตโนมัติ:** `npm run backup` (เก็บไฟล์ปกติล่าสุด `BACKUP_KEEP`=30 ไฟล์)
- **ตรวจก่อนกู้คืน:** checksum, ตาราง/คอลัมน์ตรงกับรุ่นนี้, รหัสไม่ซ้ำ, ทุกการอ้างอิงระหว่างข้อมูล (foreign key และการอ้างถึงผู้ใช้/ไฟล์/ธุรกรรม),
  ประวัติสต็อกคำนวณถูกและรวมได้เท่ายอดคงเหลือ, ไฟล์แนบไม่เสียหาย, หลังกู้คืนยังมีผู้จัดการระบบได้
- **กู้คืน:** สำรองข้อมูลปัจจุบันเป็น `pre-restore-*.json.gz` ให้ก่อน แล้วแทนที่ทั้งหมดใน transaction เดียว (ล้มเหลว = ข้อมูลเดิมไม่เปลี่ยน)
  ผู้ใช้ทุกคนต้องเข้าสู่ระบบใหม่; ไฟล์แนบที่หายถูกเขียนคืน (ไม่ทับไฟล์ที่มีอยู่)
- **เครื่องใหม่:** `npm run db:deploy` บนฐานข้อมูลว่าง → `npm run restore -- <ไฟล์>.json.gz` (ตรวจอย่างเดียว) → เพิ่ม `--yes` เพื่อกู้คืนจริง
- ไฟล์สำรองใช้กับรุ่นที่โครงสร้างตารางเดียวกัน — หลังอัปเกรดควรสำรองใหม่ทันที; ฐานข้อมูลขนาดใหญ่มากใช้ `pg_dump` ของ PostgreSQL ควบคู่ได้

---

## API

ทุก endpoint (ยกเว้น login) ต้องมี cookie session และตรวจสิทธิ์ที่ backend
คำขอที่แก้ไขข้อมูลแนบ `Idempotency-Key: <uuid>` ได้ — ส่งซ้ำด้วย key เดิมได้ผลเดิมโดยไม่ทำซ้ำ
ข้อผิดพลาดตอบรูปแบบเดียวกัน `{ "error": { "code", "message", "details?" } }` ข้อความภาษาไทย ไม่เปิดเผยรายละเอียดภายใน
รายการกรองด้วย `?year=&month=` (หรือ `?from=&to=`), `?q=`, `?status=`, `?page=&pageSize=` และตอบ `{ items, total, page, pageSize, totalPages }`

| กลุ่ม | Endpoint |
|---|---|
| เข้าสู่ระบบ | `POST /api/auth/login` `{username,password}`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/password` |
| อุปกรณ์ | `GET/POST /api/equipment`, `GET/PUT/DELETE /api/equipment/:id`, `POST /api/equipment/:id/status` |
| แจ้งซ่อม | `GET/POST /api/maintenance`, `GET/PATCH /api/maintenance/:id`, `POST /api/maintenance/:id/transition`, `/costs`, `/costs/:costId` |
| วัสดุ | `GET/POST /api/materials`, `GET/PUT /api/materials/:id`, `GET /api/materials/:id/transactions` |
| เบิก | `GET/POST /api/requisitions`, `GET/PUT /api/requisitions/:id`, `POST /api/requisitions/:id/{submit,approve,reject,cancel,issue}` |
| ยืม–คืน | `GET/POST /api/loans`, `GET/PUT /api/loans/:id`, `POST /api/loans/:id/{submit,approve,reject,cancel,issue,return}` |
| คืนวัสดุ | `GET/POST /api/material-returns`, `POST /api/material-returns/:id/{accept,reject}` |
| รถยนต์ | `GET/POST /api/vehicles`, `GET/PUT/DELETE /api/vehicles/:id`, `GET/POST /api/vehicle-trips`, `POST /api/vehicle-trips/:id/{return,cancel}`, `GET/POST /api/fuel`, `PUT/DELETE /api/fuel/:id` |
| จัดซื้อ | `GET/POST /api/purchase-orders`, `GET/PUT /api/purchase-orders/:id`, `POST /api/purchase-orders/:id/{submit,approve,order,receive,cancel}` |
| ตรวจนับ | `GET/POST /api/stocktakes`, `POST /api/stocktakes/:id/{counts,submit,approve,reject}` |
| รายงาน | `GET /api/reports/:key/export` (CSV UTF-8 BOM), `GET /api/audit-logs/export` |
| อื่น ๆ | `/api/notifications`, `/api/attachments`, `/api/users`, `/api/roles/:code`, `/api/settings/*` |
| สำรองข้อมูล | `GET/POST /api/backups`, `GET /api/backups/:file`, `POST /api/backups/upload`, `POST /api/backups/:file/validate`, `POST /api/backups/:file/restore` `{confirm:"RESTORE"}` (ไม่ส่ง Idempotency-Key) |

---

## โครงสร้างโปรเจกต์

```
prisma/schema.prisma        โครงสร้างฐานข้อมูล (แหล่งความจริง)
prisma/migrations/          migration สำหรับ production (npm run db:deploy)
prisma/sql/constraints.sql  CHECK / trigger ที่ Prisma ระบุไม่ได้ (ห้ามสต็อกติดลบ, ประวัติแก้ไม่ได้)
prisma/seed*.ts             ข้อมูลพื้นฐาน + ข้อมูลตัวอย่าง (dev เท่านั้น)
src/app/(app)/              หน้าจอ (server components) ภายใต้โครงหน้าเว็บ
src/app/print/              หน้าพิมพ์ A4 (นอกโครงหน้าเว็บ)
src/app/api/                REST endpoints
src/services/               กฎทางธุรกิจทั้งหมด — UI และ API เรียกผ่านที่นี่เท่านั้น
src/lib/                    db, auth, สิทธิ์, audit, เลขที่เอกสาร, API wrapper, วันที่/เขตเวลา
src/components/ui/          ส่วนประกอบหน้าจอกลาง (ดูแนวทางใน docs/ARCHITECTURE.md หัวข้อ 7)
tests/                      integration tests (Vitest + PostgreSQL จริง)
tests/e2e/                  end-to-end ผ่านเซิร์ฟเวอร์ production
scripts/                    local-postgres, apply-sql, create-admin, backup, restore, sync-notifications, dev-demo
docs/                       ARCHITECTURE.md, INSTALL-PRODUCTION.md
```
