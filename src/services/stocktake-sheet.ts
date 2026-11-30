import { assertCan, type Actor } from "@/lib/authz";
import { parsePackQty } from "@/lib/pack";
import { prisma } from "@/lib/db";
import { invalid, notFound } from "@/lib/errors";
import { readXlsx, writeXlsx } from "@/lib/xlsx";
import { recordCounts } from "./stocktake";

/**
 * Count sheet in Excel (v1.33): download the items of a stocktake, count on paper or in Excel, upload the counts back.
 * The upload goes through the normal "บันทึกผลนับ" (nothing changes stock until the stocktake is approved).
 * Rows are matched by code; a blank count leaves that item as it is.
 */
const HEAD = ["รหัส", "ชื่อ", "หน่วย", "ตามระบบ", "นับได้จริง", "สาเหตุของผลต่าง"];

async function load(id: string) {
  const s = await prisma.stocktakeSession.findUnique({
    where: { id },
    include: {
      items: {
        include: {
          material: { select: { code: true, name: true, unit: { select: { name: true } }, packUnits: true } },
          equipment: { select: { code: true, name: true } },
        },
      },
    },
  });
  if (!s) throw notFound("ใบตรวจนับ");
  return s;
}

export async function countSheet(actor: Actor, id: string) {
  assertCan(actor, "stocktake:read");
  const s = await load(id);
  const eq = s.kind === "EQUIPMENT";
  const rows = s.items
    .map((i) => ({
      code: i.material?.code ?? i.equipment?.code ?? "",
      name: i.material?.name ?? i.equipment?.name ?? "",
      unit: i.material?.unit.name ?? "ชิ้น",
      system: Number(i.systemQty),
      counted: i.countedQty == null ? "" : Number(i.countedQty),
      reason: i.varianceReason ?? "",
    }))
    .sort((a, b) => a.code.localeCompare(b.code));
  return {
    docNo: s.docNo,
    file: writeXlsx([
      {
        name: s.docNo,
        rows: [
          [`ใบตรวจนับ ${s.docNo}`, eq ? "อุปกรณ์: นับได้ใส่ 1 = พบ, 0 = ไม่พบ" : "กรอกจำนวนที่นับได้จริงในคอลัมน์ “นับได้จริง”"],
          HEAD,
          ...rows.map((r) => [r.code, r.name, r.unit, r.system, r.counted, r.reason]),
        ],
        widths: [16, 36, 10, 12, 14, 30],
        boldRows: [0, 1],
      },
    ]),
  };
}

export async function importCounts(actor: Actor, id: string, buf: Buffer) {
  assertCan(actor, "stocktake:count");
  const s = await load(id);
  let all: string[][];
  try {
    all = readXlsx(buf);
  } catch (e) {
    throw invalid(e instanceof Error ? e.message : "อ่านไฟล์ไม่ได้");
  }
  const at = all.findIndex((r) => (r[0] ?? "").trim() === HEAD[0]);
  if (at < 0) throw invalid("ไม่พบหัวตาราง “รหัส” · กรุณาใช้แบบฟอร์มที่ดาวน์โหลดจากใบตรวจนับนี้");
  const head = all[at].map((h) => h.trim());
  const col = (h: string) => head.indexOf(h);
  const [cCode, cCount, cReason] = [col("รหัส"), col("นับได้จริง"), col("สาเหตุของผลต่าง")];
  if (cCount < 0) throw invalid("ไม่พบคอลัมน์ “นับได้จริง”");
  const byCode = new Map(s.items.map((i) => [i.material?.code ?? i.equipment?.code ?? "", i]));
  const items: { itemId: string; countedQty: number; varianceReason: string | null }[] = [];
  const unknown: string[] = [];
  const bad: string[] = [];
  for (const r of all.slice(at + 1)) {
    const code = (r[cCode] ?? "").trim();
    const raw = (r[cCount] ?? "").trim().replace(/,/g, "");
    if (!code || raw === "") continue;
    const item = byCode.get(code);
    if (!item) {
      unknown.push(code);
      continue;
    }
    const n = item.equipmentId
      ? Number(raw)
      : (parsePackQty(raw, item.material?.unit.name ?? "", (item.material?.packUnits ?? []).map((p) => ({ name: p.name, factor: Number(p.factor) }))) ?? NaN);
    if (!Number.isFinite(n) || n < 0) {
      bad.push(`${code} (“${raw}”)`);
      continue;
    }
    items.push({ itemId: item.id, countedQty: n, varianceReason: (r[cReason] ?? "").trim() || item.varianceReason || null });
  }
  if (bad.length) throw invalid(`จำนวนไม่ถูกต้อง: ${bad.slice(0, 10).join(", ")}`);
  if (!items.length) throw invalid("ไม่มีจำนวนที่นับได้ในไฟล์ (กรอกในคอลัมน์ “นับได้จริง”)");
  await recordCounts(actor, id, { items });
  return { saved: items.length, unknown };
}
