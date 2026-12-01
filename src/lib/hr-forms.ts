/**
 * HR forms (แบบฟอร์ม HR), ported from the old app (HD / docGo / docPara / ctHTML).
 * The 36 templates are the company's own wording, copied verbatim into hr-forms-data.json. A template is plain text:
 * {key} is filled with a value (or a dotted blank to write by hand), "\n" separates paragraphs, and the part after
 * "\n@" is a list of "label {key}" lines drawn as label + dotted line. Everything is returned as data (text segments),
 * never as HTML, so nothing typed into a form can inject markup.
 */
import data from "./hr-forms-data.json";
import { FORM_CONTRACT, FORM_CONTRACT_FIXED, FORM_TAX_50TAWI, FORM_TIME_EXCEPTIONS, FORM_TIME_HOURS, isDateKey, type FormField } from "./hr-forms-meta";
export * from "./hr-forms-meta";

export interface FormDef { index: number; category: number; title: string; fields: FormField[]; template: string | null }
export const FORM_CATEGORIES: string[] = data.categories;
export const FORMS: FormDef[] = data.forms as FormDef[];

const SHORT_KEYS = /^(ret|yrs|probe|days|age|compd|notice|sec)$/;

export type Seg = string | { blank: "long" | "short" };
export type Block =
  | { kind: "salutation" | "plain" | "check"; segs: Seg[] }
  | { kind: "numbered"; num: string; segs: Seg[] }
  | { kind: "clause"; num: string; segs: Seg[] }
  | { kind: "table"; caption?: string; head: string[]; rows: string[][]; right: number[] };
export type Line = { kind: "check"; text: string } | { kind: "field"; label: string; value: Seg[] };
export interface RenderedForm { title: string; blocks: Block[]; lines: Line[]; signature: { kind: "three"; employee: string } | { kind: "contract"; boss: string; employee: string } | { kind: "none" }; edited?: boolean }

/** What a saved document holds (the same keys the old app stored, so imported documents open the same way). */
export interface Snapshot { dForm: string; _editedText?: string; dName?: string; dPos?: string; dDept?: string; dPay?: string; dHire?: string; dDate?: string; [x: `x_${string}`]: string | undefined }

export interface FormEmployee {
  payType: "MONTHLY" | "DAILY"; positionAllowance: number; allowance: number; diligence: number;
  birthDate: string | null; nationalId: string | null; address: string | null;
}
/** Figures from payroll and time records that some forms print. */
export interface FormExtras {
  pay?: { gross: number; tax: number; sso: number };
  logs?: { date: string; kind: "IN" | "OUT"; time: string; status: string | null; reason: string | null }[];
  otHours?: Record<string, number>;
  employeeLabel?: { code: string; name: string; pos: string };
}

const f2 = (n: number) => Number(n).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const thaiDate = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("th-TH", { month: "short", year: "numeric", timeZone: "UTC" });
const num = (v: unknown) => { const x = Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : NaN; };

/** Severance days by length of service (ม.118), as the old app worked it out for termination letters. */
export function severanceDays(days: number) {
  return days < 120 ? 0 : days < 365 ? 30 : days < 1095 ? 90 : days < 2190 ? 180 : days < 3650 ? 240 : days < 7300 ? 300 : 400;
}

/** The values a template is filled with (old docGo's V). */
export function formValues(form: FormDef, s: Snapshot, company: string, e: FormEmployee | null, x: FormExtras = {}): Record<string, string> {
  const V: Record<string, string> = {
    co: company,
    name: s.dName ?? "",
    pos: s.dPos ?? "",
    dept: s.dDept ?? "",
    pay: s.dPay && !Number.isNaN(num(s.dPay)) ? f2(num(s.dPay)) : "",
    unit: e ? (e.payType === "MONTHLY" ? "ต่อเดือน" : "ต่อวัน") : "",
    date: s.dDate ? thaiDate(s.dDate) : "",
    hire: s.dHire ? thaiDate(s.dHire) : "",
    ym: monthLabel((s.dDate ?? new Date().toISOString()).slice(0, 7)),
  };
  for (const { key } of form.fields) {
    const v = (s[`x_${key}`] ?? "").trim();
    V[key] = v && isDateKey(key) && /^\d{4}-\d{2}-\d{2}$/.test(v) ? thaiDate(v) : v;
  }
  if (form.fields.some((f) => f.key === "posa")) {
    const typed = (s.x_posa ?? "").trim();
    const pa = typed !== "" ? num(typed) : (e?.positionAllowance ?? NaN);
    V.posa = Number.isNaN(pa) || (typed === "" && !pa) ? "" : f2(pa);
  }
  const end = (s.x_end ?? "").trim();
  V.endtxt = end ? `จนถึงวันที่ ${thaiDate(end)}` : "จนถึงปัจจุบัน";
  if (end && s.dHire) {
    const d = (Date.parse(end) - Date.parse(s.dHire)) / 864e5;
    const n = severanceDays(d);
    const p = num(s.dPay) || 0;
    V.compd = String(n);
    V.comp = f2(n * (e?.payType === "DAILY" ? p : p / 30));
  }
  if (form.index === FORM_TAX_50TAWI && x.pay) { V.gross = f2(x.pay.gross); V.tax = f2(x.pay.tax); V.sso = f2(x.pay.sso); }
  return V;
}

// Blanks travel through the text as private markers, then become segments (values cannot contain them).
const LONG = "\u0001", SHORT = "\u0002";
const clean = (v: string) => v.replace(/[\u0001\u0002]/g, "");
function fill(t: string, V: Record<string, string>) {
  return t.replace(/\{(\w+)\}/g, (_, k: string) => (V[k] ? clean(V[k]) : SHORT_KEYS.test(k) ? SHORT : LONG));
}
function segs(t: string): Seg[] {
  const out: Seg[] = [];
  for (const part of t.split(/([\u0001\u0002])/)) {
    if (part === LONG) out.push({ blank: "long" });
    else if (part === SHORT) out.push({ blank: "short" });
    else if (part) out.push(part);
  }
  return out;
}
/** old docPara: "เรียน …" salutation, "1." / "ข้อ 1" hanging numbered, "☐" checkbox line, else an indented paragraph. */
function para(t: string): Block {
  if (/^เรียน/.test(t)) return { kind: "salutation", segs: segs(t) };
  const m = t.match(/^(\d+\.|ข้อ \d+)\s+([\s\S]*)$/);
  if (m) return { kind: "numbered", num: m[1], segs: segs(m[2]) };
  if (/^☐/.test(t)) return { kind: "check", segs: segs(t) };
  return { kind: "plain", segs: segs(t) };
}

export function renderForm(form: FormDef, s: Snapshot, company: string, e: FormEmployee | null, x: FormExtras = {}): RenderedForm {
  // Edited by hand in the old app: print the edited wording as it was (header and signature lines included in it).
  if (typeof s._editedText === "string" && s._editedText) return { title: form.title, blocks: s._editedText.split("\n").map((t): Block => ({ kind: "plain", segs: [t] })), lines: [], signature: { kind: "none" }, edited: true };
  const V = formValues(form, s, company, e, x);
  const three = { kind: "three" as const, employee: V.name };
  if (form.index === FORM_CONTRACT || form.index === FORM_CONTRACT_FIXED) return { title: form.title, blocks: contract(form.index === FORM_CONTRACT_FIXED, V, e), lines: [], signature: { kind: "contract", boss: V.boss ?? "", employee: V.name } };
  if (form.index === FORM_TIME_HOURS || form.index === FORM_TIME_EXCEPTIONS) return { title: form.title, blocks: timeBlocks(form.index, V, x), lines: [], signature: three };
  if (!form.template) return { title: form.title, blocks: [], lines: [], signature: three };
  const [body, list] = form.template.split("\n@");
  const blocks = fill(body, V).split("\n").map(para);
  const lines: Line[] = (list ?? "").split("|").filter(Boolean).map((l) => {
    if (/^☐/.test(l)) return { kind: "check", text: l };
    const k = l.indexOf("{");
    const label = (k < 0 ? l : l.slice(0, k)).replace(/[:\s]+$/, "");
    const value = k < 0 ? [] : segs(l.slice(k).replace(/\{(\w+)\}/g, (_, key: string) => (V[key] ? clean(V[key]) : "")));
    return { kind: "field", label, value };
  });
  return { title: form.title, blocks, lines, signature: three };
}

/** Employment contract (old ctHTML): open-ended (5) or fixed-term (6). */
function contract(fixed: boolean, V: Record<string, string>, e: FormEmployee | null): Block[] {
  const B = (v: string | number | null | undefined, short = false) => (v !== undefined && v !== null && v !== "" ? clean(String(v)) : short ? SHORT : LONG);
  const age = e?.birthDate ? Math.floor((Date.now() - Date.parse(e.birthDate)) / 31557600000) : "";
  const ex = [
    e && e.positionAllowance ? `ค่าตำแหน่ง ${f2(e.positionAllowance)} บาทต่อเดือน` : "",
    e && e.allowance ? `เบี้ยเลี้ยง ${f2(e.allowance)} บาทต่อเดือน` : "",
    e && e.payType === "MONTHLY" && e.diligence ? `เบี้ยขยัน ${f2(e.diligence)} บาทต่อเดือน (ตามเงื่อนไขของบริษัท)` : "",
  ].filter(Boolean);
  const C: string[] = [];
  C.push(`ผู้ว่าจ้างตกลงจ้างลูกจ้างเข้าทำงานในตำแหน่ง ${B(V.pos)} แผนก ${B(V.dept)}${fixed ? ` เพื่อปฏิบัติงาน ${B(V.work)}` : ""} ณ ${B(V.wplace)} ลูกจ้างตกลงปฏิบัติหน้าที่ตามที่ได้รับมอบหมายด้วยความซื่อสัตย์และเต็มความสามารถ ทั้งนี้ผู้ว่าจ้างอาจมอบหมายงานหรือเปลี่ยนสถานที่ทำงานตามความเหมาะสม โดยไม่ลดค่าจ้างและสิทธิประโยชน์ของลูกจ้าง`);
  if (fixed) C.push(`สัญญานี้มีกำหนดระยะเวลาตั้งแต่วันที่ ${B(V.start)} ถึงวันที่ ${B(V.end)} และสิ้นสุดลงเมื่อครบกำหนดโดยไม่ต้องบอกกล่าวล่วงหน้า หากตกลงจ้างต่อต้องทำเป็นหนังสือ (การจ้างที่มีกำหนดระยะเวลาใช้ได้เฉพาะงานที่กฎหมายกำหนด เช่น งานโครงการเฉพาะ งานชั่วคราว หรืองานตามฤดูกาล)`);
  else C.push(`ลูกจ้างเริ่มทำงานตั้งแต่วันที่ ${B(V.start)} โดยไม่มีกำหนดระยะเวลาสิ้นสุด และต้องทดลองงานเป็นเวลา ${B(V.probe, true)} วัน นับวันเริ่มทำงานเป็นวันแรก ผู้ว่าจ้างจะประเมินผลก่อนครบกำหนด หากผ่านการประเมินจะบรรจุเป็นพนักงานประจำ หากไม่ผ่านผู้ว่าจ้างอาจเลิกจ้างโดยปฏิบัติตามกฎหมาย`);
  C.push(`ผู้ว่าจ้างตกลงจ่ายค่าจ้างในอัตรา ${B(V.pay)} บาท ${B(V.unit)}${ex.length ? ` และ${ex.join(" ")} ` : " "}โดยจ่าย ${B(V.payday)} ผ่านบัญชีธนาคารของลูกจ้าง ทั้งนี้ผู้ว่าจ้างมีสิทธิหักภาษีเงินได้ เงินสมทบประกันสังคม และรายการอื่นที่กฎหมายอนุญาตหรือลูกจ้างยินยอมเป็นหนังสือ`);
  C.push(`เวลาทำงานปกติ ${B(V.hours)} ไม่เกินวันละ 8 ชั่วโมงและสัปดาห์ละไม่เกิน 48 ชั่วโมง มีเวลาพักไม่น้อยกว่าวันละ 1 ชั่วโมง วันหยุดประจำสัปดาห์ ${B(V.off)}`);
  C.push("กรณีผู้ว่าจ้างให้ทำงานล่วงเวลาหรือทำงานในวันหยุดโดยได้รับความยินยอมจากลูกจ้าง ผู้ว่าจ้างจะจ่ายค่าล่วงเวลาและค่าทำงานในวันหยุดตามอัตราที่ พ.ร.บ.คุ้มครองแรงงานกำหนด");
  C.push("ลูกจ้างมีสิทธิหยุดตามประเพณีไม่น้อยกว่าปีละ 13 วันรวมวันแรงงานแห่งชาติ มีสิทธิหยุดพักผ่อนประจำปีไม่น้อยกว่า 6 วันทำงานเมื่อทำงานครบ 1 ปี และมีสิทธิลาป่วย ลากิจ ลาคลอด ลาเพื่อรับราชการทหาร ลาทำหมัน และการลาอื่นตามกฎหมายและข้อบังคับเกี่ยวกับการทำงานของผู้ว่าจ้าง");
  C.push(`ผู้ว่าจ้างจะขึ้นทะเบียนและนำส่งเงินสมทบประกันสังคมให้ลูกจ้างตามกฎหมาย${V.benefit ? ` และจัดสวัสดิการอื่น ได้แก่ ${clean(V.benefit)}` : ""}`);
  C.push("ลูกจ้างต้องปฏิบัติตามข้อบังคับเกี่ยวกับการทำงาน ระเบียบ และคำสั่งอันชอบด้วยกฎหมายของผู้ว่าจ้าง ต้องไม่เปิดเผยความลับทางการค้าหรือข้อมูลของผู้ว่าจ้างทั้งระหว่างและหลังการจ้าง ต้องดูแลทรัพย์สินของผู้ว่าจ้างที่ได้รับมอบหมายและส่งคืนเมื่อสิ้นสุดการจ้าง ผลงานที่ลูกจ้างทำขึ้นในหน้าที่ให้เป็นกรรมสิทธิ์ของผู้ว่าจ้าง");
  C.push(fixed
    ? "หากฝ่ายใดประสงค์เลิกสัญญาก่อนครบกำหนด ต้องบอกกล่าวเป็นหนังสือล่วงหน้าตามกฎหมาย เมื่อการจ้างสิ้นสุดลง ลูกจ้างมีสิทธิได้รับค่าชดเชยตามมาตรา 118 แห่ง พ.ร.บ.คุ้มครองแรงงาน เว้นแต่เข้าข้อยกเว้นตามกฎหมาย หรือเป็นกรณีตามมาตรา 119"
    : `หากลูกจ้างประสงค์จะลาออก ต้องแจ้งเป็นหนังสือล่วงหน้าไม่น้อยกว่า ${B(V.notice, true)} วัน หากผู้ว่าจ้างประสงค์จะเลิกจ้าง ต้องบอกกล่าวล่วงหน้าหรือจ่ายค่าจ้างแทนการบอกกล่าวล่วงหน้า และจ่ายค่าชดเชยตามมาตรา 118 แห่ง พ.ร.บ.คุ้มครองแรงงาน เว้นแต่เป็นกรณีตามมาตรา 119 เช่น ทุจริตต่อหน้าที่ จงใจทำให้ผู้ว่าจ้างได้รับความเสียหาย หรือได้รับโทษจำคุกตามคำพิพากษาถึงที่สุด`);
  C.push("เรื่องใดที่สัญญานี้ไม่ได้กำหนดไว้ ให้เป็นไปตาม พ.ร.บ.คุ้มครองแรงงาน กฎหมายที่เกี่ยวข้อง และข้อบังคับเกี่ยวกับการทำงานของผู้ว่าจ้าง");
  const P = (t: string): Block => ({ kind: "plain", segs: segs(t) });
  return [
    P(`สัญญาฉบับนี้ทำขึ้นที่ ${B(V.place)} เมื่อวันที่ ${B(V.date)} ระหว่าง ${clean(V.co)} โดย ${B(V.boss)} ผู้มีอำนาจกระทำการแทน ซึ่งต่อไปในสัญญานี้เรียกว่า “ผู้ว่าจ้าง” ฝ่ายหนึ่ง กับ ${B(V.name)} อายุ ${B(age, true)} ปี ถือบัตรประจำตัวประชาชนเลขที่ ${B(e?.nationalId)} อยู่บ้านเลขที่ ${B(e?.address)} ซึ่งต่อไปในสัญญานี้เรียกว่า “ลูกจ้าง” อีกฝ่ายหนึ่ง`),
    P("คู่สัญญาทั้งสองฝ่ายตกลงทำสัญญากันโดยมีข้อความดังต่อไปนี้"),
    ...C.map((t, k): Block => ({ kind: "clause", num: `ข้อ ${k + 1}`, segs: segs(t) })),
    P("สัญญานี้ทำขึ้นเป็นสองฉบับมีข้อความถูกต้องตรงกัน คู่สัญญาได้อ่านและเข้าใจข้อความโดยตลอดแล้ว จึงลงลายมือชื่อไว้เป็นสำคัญต่อหน้าพยาน และต่างเก็บไว้ฝ่ายละหนึ่งฉบับ"),
  ];
}

/** Hours worked (16) and late / early / absent record (18) for the document's month, from time records. */
function timeBlocks(index: number, V: Record<string, string>, x: FormExtras): Block[] {
  const L = x.logs ?? [];
  const who = x.employeeLabel;
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  if (index === FORM_TIME_HOURS) {
    const days = [...new Set(L.map((l) => l.date))].sort();
    const rows = days.map((d) => {
      const a = L.find((l) => l.date === d && l.kind === "IN");
      const o = L.find((l) => l.date === d && l.kind === "OUT");
      const ot = x.otHours?.[d] ?? 0;
      return [thaiDate(d), a?.time ?? "-", o?.time ?? "-", a && o ? ((m(o.time) - m(a.time)) / 60).toFixed(2) : "-", ot ? String(ot) : "-"];
    });
    return [
      { kind: "plain", segs: [`พนักงาน: ${V.name}${who ? ` (${who.code})` : ""} ตำแหน่ง ${V.pos || "-"} งวด ${V.ym} รวม ${days.length} วัน`] },
      { kind: "table", head: ["วันที่", "เข้า", "ออก", "ชม.", "OT (ชม.)"], rows, right: [3, 4] },
    ];
  }
  const ex = L.filter((l) => l.status && l.status !== "ปกติ");
  return [
    { kind: "plain", segs: [`พนักงาน: ${V.name}${who ? ` (${who.code})` : ""} งวด ${V.ym} มาสาย ${ex.filter((l) => l.status === "มาสาย").length} ครั้ง ออกก่อน ${ex.filter((l) => l.status === "ออกก่อน").length} ครั้ง (การขาดงานให้บันทึกเพิ่มด้วยตนเอง)`] },
    { kind: "table", head: ["วันที่", "รายการ", "เวลา", "สถานะ", "เหตุผลที่ชี้แจง"], rows: ex.map((l) => [thaiDate(l.date), l.kind === "IN" ? "เข้างาน" : "ออกงาน", l.time, l.status ?? "", l.reason ?? ""]), right: [] },
  ];
}
