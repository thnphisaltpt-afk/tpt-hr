"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey } from "@/lib/client-api";
import type { Chart, OrgNodeView } from "@/services/org";

type Emp = { id: string; label: string; position: string };
const FOLD_KEY = "hr-org-fold";
const initial = (s: string) => {
  const t = s.replace(/^(นาย|นางสาว|นาง|น\.ส\.|คุณ)\s*/, "").trim();
  return [...t].find((c) => /[ก-ฮA-Za-z0-9]/.test(c)) ?? "?";
};

/**
 * The chart drawn as a tree (boxes joined by lines, top-down), folding branches, and the edit panel beside it.
 * Wide charts scroll sideways inside their card; printing gives the whole chart on A4 landscape.
 */
export function OrgChartView({ chart, tabs, nodes, employees, writer, company }: { chart: Chart; tabs: { chart: Chart; label: string; count: number }[]; nodes: OrgNodeView[]; employees: Emp[]; writer: boolean; company: string }) {
  const router = useRouter();
  const toast = useToast();
  const [sel, setSel] = useState<string | "new" | null>(null);
  const [fold, setFold] = useState<Set<string>>(new Set());
  useEffect(() => { try { setFold(new Set(JSON.parse(localStorage.getItem(FOLD_KEY) ?? "[]"))); } catch { /* */ } }, []);
  const saveFold = (s: Set<string>) => { setFold(s); try { localStorage.setItem(FOLD_KEY, JSON.stringify([...s])); } catch { /* */ } };
  const kids = useMemo(() => {
    const m = new Map<string | null, OrgNodeView[]>();
    for (const n of nodes) m.set(n.parentId, [...(m.get(n.parentId) ?? []), n]);
    return m;
  }, [nodes]);
  const below = (id: string): number => (kids.get(id) ?? []).reduce((a, k) => a + 1 + below(k.id), 0);
  const current = sel && sel !== "new" ? nodes.find((n) => n.id === sel) ?? null : null;
  const label = tabs.find((t) => t.chart === chart)!.label;

  const box = (n: OrgNodeView) => {
    const k = kids.get(n.id) ?? [];
    const shut = fold.has(n.id) && k.length > 0;
    return (
      <li key={n.id}>
        <div className="oc-box-wrap">
          <button
            type="button"
            onClick={() => writer && setSel(n.id)}
            className={cn("oc-box", !n.parentId && "oc-root", sel === n.id && "oc-sel", writer && "cursor-pointer")}
            aria-label={`${n.title}${n.name ? ` ${n.name}` : ""}`}
          >
            {(n.name || n.photoId) && (
              <span className="oc-av">
                {n.photoId ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/attachments/${n.photoId}`} alt="" />
                ) : (
                  initial(n.name!)
                )}
              </span>
            )}
            <b>{n.title}</b>
            {n.name ? <span>{n.name}</span> : !k.length && <span className="opacity-60">(ว่าง)</span>}
            {n.phone && <small>☎ {n.phone}</small>}
            {n.email && <small>✉ {n.email}</small>}
            {n.note && <small className="oc-note">{n.note}</small>}
          </button>
          {k.length > 0 && (
            <button type="button" className="oc-fold no-print" onClick={() => { const s = new Set(fold); if (shut) s.delete(n.id); else s.add(n.id); saveFold(s); }} aria-expanded={!shut}>
              {shut ? `▾ แสดง ${below(n.id)} ตำแหน่ง` : "▴"}
            </button>
          )}
        </div>
        {k.length > 0 && !shut && <ul>{k.map(box)}</ul>}
      </li>
    );
  };
  const roots = kids.get(null) ?? [];

  return (
    <>
      <style>{CSS}</style>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <nav className="flex flex-wrap gap-1 rounded-lg bg-surface-2 p-1" aria-label="เลือกผัง">
          {tabs.map((t) => (
            <Link key={t.chart} href={`/org-chart?chart=${t.chart}`} aria-current={t.chart === chart ? "page" : undefined}
              className={cn("rounded-md px-3 py-1.5 text-sm font-medium", t.chart === chart ? "bg-panel text-fg shadow-card" : "text-muted hover:text-fg")}>
              {t.label} <span className="text-[11.5px] text-muted">{t.count}</span>
            </Link>
          ))}
        </nav>
        <span className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => saveFold(new Set(nodes.filter((n) => n.parentId && (kids.get(n.id)?.length ?? 0) > 0).map((n) => n.id)))}>▴ พับทั้งหมด</Button>
          <Button size="sm" variant="ghost" onClick={() => saveFold(new Set())}>▾ กางทั้งหมด</Button>
          <Button size="sm" variant="secondary" onClick={() => { saveFold(new Set()); setTimeout(() => window.print(), 50); }}><Icon name="printer" size={14} /> พิมพ์ผัง</Button>
          {writer && chart === "WORK" && (
            <Button size="sm" variant="secondary" onClick={async () => {
              if (!window.confirm("สร้างผังการทำงานใหม่จากแผนกและตำแหน่งของพนักงาน?\nผังการทำงานเดิมจะถูกแทนที่ (ผังบริหารไม่เปลี่ยน)")) return;
              try { await apiFetch("/api/org/rebuild-work", { body: {} }); router.refresh(); } catch (e) { toast({ title: "ไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined, tone: "error" }); }
            }}>สร้างจากแผนก/ตำแหน่ง</Button>
          )}
          {writer && <Button size="sm" onClick={() => setSel("new")}><Icon name="plus" size={14} /> เพิ่มตำแหน่ง</Button>}
        </span>
      </div>

      <div className={cn("grid min-w-0 gap-4", writer && sel ? "xl:grid-cols-[minmax(0,1fr)_380px]" : "")}>
        <section className="oc-card min-w-0 rounded-xl border border-line bg-panel p-4">
          <div className="print-only mb-3 text-center"><p className="text-lg font-bold">{company}</p><p className="font-semibold">{label}</p></div>
          {roots.length === 0 ? (
            <p className="py-10 text-center text-muted">ยังไม่มีตำแหน่งในผังนี้{writer ? " — กด \"เพิ่มตำแหน่ง\"" : ""}</p>
          ) : (
            <div className="overflow-x-auto pb-2"><div className="oc"><ul>{roots.map(box)}</ul></div></div>
          )}
        </section>
        {writer && sel && (
          <NodeForm key={sel} chart={chart} node={current} nodes={nodes} employees={employees} below={current ? below(current.id) : 0}
            onClose={() => setSel(null)} onSaved={(id) => { setSel(id); router.refresh(); }} />
        )}
      </div>
    </>
  );
}

function NodeForm({ chart, node, nodes, employees, below, onClose, onSaved }: { chart: Chart; node: OrgNodeView | null; nodes: OrgNodeView[]; employees: Emp[]; below: number; onClose: () => void; onSaved: (id: string | null) => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    title: node?.title ?? "", employeeId: node?.employeeId ?? "", personName: node?.personName ?? "", parentId: node?.parentId ?? (node ? "" : nodes.find((n) => !n.parentId)?.id ?? ""),
    phone: node?.phone ?? "", email: node?.email ?? "", note: node?.note ?? "",
  });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  // Not under itself or its own subordinates.
  const banned = useMemo(() => {
    const out = new Set<string>(node ? [node.id] : []);
    for (let grew = !!node; grew; ) { grew = false; for (const n of nodes) if (n.parentId && out.has(n.parentId) && !out.has(n.id)) { out.add(n.id); grew = true; } }
    return out;
  }, [node, nodes]);
  const fail = (e: unknown, t: string) => toast({ title: t, message: e instanceof ApiError ? e.message : undefined, tone: "error" });

  return (
    <aside className="no-print rounded-xl border border-line bg-panel p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">{node ? "แก้ไขตำแหน่ง" : "เพิ่มตำแหน่งในผัง"}</h2>
        <button className="rounded p-1 text-muted hover:bg-surface-2" onClick={onClose} aria-label="ปิด"><Icon name="close" size={16} /></button>
      </div>
      <form className="grid gap-3" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const body = { chart, ...f };
          const r = node ? await apiFetch<{ id: string }>(`/api/org/${node.id}`, { method: "PUT", body }) : await apiFetch<{ id: string }>("/api/org", { body, idempotencyKey: newKey() });
          toast({ title: "บันทึกแล้ว", tone: "success" });
          onSaved(r.id);
        } catch (err) { fail(err, "บันทึกไม่สำเร็จ"); } finally { setBusy(false); }
      }}>
        <label className="text-sm"><span className="mb-1 block font-semibold">ตำแหน่ง / หน่วยงาน</span>
          <input className="input" value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="เช่น ผู้จัดการฝ่ายผลิต" required maxLength={120} /></label>
        <label className="text-sm"><span className="mb-1 block font-semibold">พนักงานในตำแหน่ง</span>
          <select className="input" value={f.employeeId} onChange={(e) => { const emp = employees.find((x) => x.id === e.target.value); set({ employeeId: e.target.value, ...(emp && !f.title ? { title: emp.position } : {}) }); }}>
            <option value="">— ไม่ใช่พนักงานในระบบ / ว่าง —</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
          </select></label>
        {!f.employeeId && (
          <label className="text-sm"><span className="mb-1 block font-semibold">หรือพิมพ์ชื่อ</span>
            <input className="input" value={f.personName} onChange={(e) => set({ personName: e.target.value })} placeholder="เช่น คุณธนไพศาล (กรรมการ)" maxLength={120} /></label>
        )}
        <label className="text-sm"><span className="mb-1 block font-semibold">ขึ้นตรงต่อ</span>
          <select className="input" value={f.parentId} onChange={(e) => set({ parentId: e.target.value })}>
            <option value="">— บนสุดของผัง —</option>
            {nodes.filter((n) => !banned.has(n.id)).map((n) => <option key={n.id} value={n.id}>{n.title}{n.name ? ` · ${n.name}` : ""}</option>)}
          </select></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm"><span className="mb-1 block font-semibold">โทร / ต่อภายใน</span><input className="input" value={f.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={60} /></label>
          <label className="text-sm"><span className="mb-1 block font-semibold">อีเมล</span><input className="input" type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} maxLength={120} /></label>
        </div>
        <label className="text-sm"><span className="mb-1 block font-semibold">หน้าที่ / หมายเหตุ</span><input className="input" value={f.note} onChange={(e) => set({ note: e.target.value })} maxLength={300} /></label>
        {node && (
          <div className="text-sm">
            <span className="mb-1 block font-semibold">รูปในผัง</span>
            <p className="mb-1.5 text-[12px] text-muted">ถ้าไม่ใส่ จะใช้รูปจากแฟ้มพนักงาน</p>
            <input type="file" accept="image/*" className="text-[12.5px]" onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const fd = new FormData();
              fd.set("file", file); fd.set("module", "org_node"); fd.set("refId", node.id); fd.set("kind", "photo");
              const r = await fetch("/api/attachments", { method: "POST", body: fd, headers: { "idempotency-key": newKey() } });
              if (r.ok) { toast({ title: "ใส่รูปแล้ว", tone: "success" }); onSaved(node.id); } else toast({ title: "อัปโหลดรูปไม่สำเร็จ", tone: "error" });
            }} />
          </div>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button type="submit" loading={busy} disabled={!f.title.trim()}><Icon name="check" size={15} /> บันทึก</Button>
          {node && (
            <Button variant="danger" onClick={async () => {
              const msg = below ? `ลบตำแหน่ง "${node.title}"?\nตำแหน่งที่อยู่ใต้ ${below} ตำแหน่งจะย้ายขึ้นไปอยู่กับตำแหน่งที่สูงกว่า` : `ลบตำแหน่ง "${node.title}" ออกจากผัง?`;
              if (!window.confirm(msg)) return;
              try { await apiFetch(`/api/org/${node.id}`, { method: "DELETE" }); toast({ title: "ลบแล้ว", tone: "success" }); onSaved(null); } catch (err) { fail(err, "ลบไม่สำเร็จ"); }
            }}>ลบ</Button>
          )}
        </div>
      </form>
    </aside>
  );
}

/** Classic CSS org tree: each level a row, joined by lines drawn with ::before / ::after. */
const CSS = `
.oc { display: inline-block; min-width: 100%; }
.oc ul { display: flex; justify-content: center; padding-top: 18px; position: relative; margin: 0; }
.oc > ul { padding-top: 0; }
.oc li { list-style: none; text-align: center; position: relative; padding: 18px 6px 0; }
.oc > ul > li { padding-top: 0; }
.oc li::before, .oc li::after { content: ""; position: absolute; top: 0; right: 50%; width: 50%; height: 18px; border-top: 1.5px solid var(--color-line-strong, #94a3b8); }
.oc li::after { right: auto; left: 50%; border-left: 1.5px solid var(--color-line-strong, #94a3b8); }
.oc li:only-child::before, .oc li:only-child::after { display: none; }
.oc li:only-child { padding-top: 0; }
.oc ul ul li:only-child { padding-top: 18px; }
.oc ul ul li:only-child::after { display: block; border-top: 0; left: 50%; width: 0; }
.oc li:first-child::before, .oc li:last-child::after { border: 0 none; }
.oc li:last-child::before { border-right: 1.5px solid var(--color-line-strong, #94a3b8); border-radius: 0 6px 0 0; }
.oc li:first-child::after { border-radius: 6px 0 0 0; }
.oc > ul > li::before, .oc > ul > li::after { display: none; }
.oc ul ul::before { content: ""; position: absolute; top: 0; left: 50%; height: 18px; border-left: 1.5px solid var(--color-line-strong, #94a3b8); }
.oc-box-wrap { display: inline-flex; flex-direction: column; align-items: center; }
.oc-box { display: inline-flex; flex-direction: column; align-items: center; gap: 1px; min-width: 128px; max-width: 190px; padding: 8px 10px; border-radius: 10px;
  border: 1px solid rgb(148 163 184 / .55); background: var(--color-panel, #fff); font-size: 12.5px; line-height: 1.3; box-shadow: 0 1px 2px rgb(15 23 42 / .06); transition: box-shadow .15s, border-color .15s; }
.oc-box:hover { border-color: rgb(37 99 235 / .6); }
.oc-box b { font-weight: 600; }
.oc-box span { color: var(--color-muted, #64748b); }
.oc-box small { font-size: 11px; opacity: .8; }
.oc-box .oc-note { max-width: 170px; }
.oc-root { background: linear-gradient(180deg, #1e3a8a, #1d4ed8); color: #fff; border-color: transparent; }
.oc-root span { color: #dbeafe; }
.oc-sel { outline: 2.5px solid #2563eb; outline-offset: 2px; }
.oc-av { width: 40px; height: 40px; border-radius: 999px; overflow: hidden; display: flex; align-items: center; justify-content: center; margin-bottom: 3px;
  background: #dbeafe; color: #1e3a8a !important; font-weight: 700; font-size: 16px; }
.oc-av img { width: 100%; height: 100%; object-fit: cover; }
.oc-fold { margin-top: 3px; font-size: 11px; color: var(--color-muted, #64748b); border-radius: 6px; padding: 0 6px; }
.oc-fold:hover { background: rgb(148 163 184 / .2); }
.print-only { display: none; }
@media print {
  @page { size: A4 landscape; margin: 8mm; }
  .no-print, header, nav, aside { display: none !important; }
  .print-only { display: block; }
  .oc-card { border: 0; padding: 0; }
  .oc-box { box-shadow: none; break-inside: avoid; }
}
`;
