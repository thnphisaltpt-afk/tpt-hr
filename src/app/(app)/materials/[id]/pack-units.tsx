"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";
import { STANDARD_PACKS, type Pack } from "@/lib/pack";

/**
 * Pack units of one material (v1.37): "1 โหล = 12 คู่". Read-only list for everyone; editable with material:write.
 * Stock stays counted in the base unit; packs are only for entering and reading quantities.
 */
export function PackUnits({ id, base, packs, editable }: { id: string; base: string; packs: Pack[]; editable: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [rows, setRows] = useState(() => packs.map((p) => ({ name: p.name, factor: String(p.factor) })));
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string>();
  const save = useMutation((key: string, body: unknown) =>
    apiFetch<{ count: number }>(`/api/materials/${id}/pack-units`, { method: "PUT", body, idempotencyKey: key }),
  );
  const set = (i: number, patch: Partial<{ name: string; factor: string }>) =>
    setRows((r) => r.map((x, k) => (k === i ? { ...x, ...patch } : x)));

  async function submit() {
    setError(undefined);
    const clean = rows.filter((r) => r.name.trim() || r.factor.trim());
    try {
      const r = await save.run({ packs: clean.map((x) => ({ name: x.name.trim(), factor: x.factor })) });
      if (!r) return;
      toast({ tone: "success", title: `บันทึกหน่วยบรรจุ ${r.count} หน่วย` });
      setEditing(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "บันทึกไม่สำเร็จ");
    }
  }

  if (!editing)
    return (
      <div className="text-sm">
        {packs.length ? (
          <ul className="space-y-1">
            {packs.map((p) => (
              <li key={p.name} className="flex justify-between gap-2">
                <span>1 {p.name}</span>
                <span className="tabular-nums text-muted">
                  = {p.factor.toLocaleString("th-TH")} {base}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">ยังไม่มีหน่วยบรรจุ — สั่งซื้อ เบิก และนับเป็น {base} เท่านั้น</p>
        )}
        {editable && (
          <button type="button" className="mt-2 text-sm font-medium text-brand hover:underline" onClick={() => setEditing(true)}>
            {packs.length ? "แก้ไขหน่วยบรรจุ" : "+ เพิ่มหน่วยบรรจุ"}
          </button>
        )}
      </div>
    );

  return (
    <div className="space-y-2 text-sm">
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <span className="shrink-0 text-muted">1</span>
          <input
            className="input h-8 w-24 py-0"
            placeholder="เช่น โหล"
            value={r.name}
            onChange={(e) => set(i, { name: e.target.value })}
            aria-label={`ชื่อหน่วยบรรจุ ${i + 1}`}
          />
          <span className="shrink-0 text-muted">=</span>
          <input
            className="input h-8 w-20 py-0 text-right"
            inputMode="decimal"
            value={r.factor}
            onChange={(e) => set(i, { factor: e.target.value })}
            aria-label={`จำนวน${base}ต่อหน่วยบรรจุ ${i + 1}`}
          />
          <span className="shrink-0 text-muted">{base}</span>
          <button type="button" className="ml-auto text-muted hover:text-danger" onClick={() => setRows((x) => x.filter((_, k) => k !== i))} aria-label="ลบ">
            ✕
          </button>
        </div>
      ))}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className="rounded-md border border-line px-2 py-0.5 text-xs hover:bg-surface-2" onClick={() => setRows((x) => [...x, { name: "", factor: "" }])}>
          + หน่วยอื่น
        </button>
        {STANDARD_PACKS.filter((s) => !rows.some((r) => r.name === s.name)).map((s) => (
          <button
            key={s.name}
            type="button"
            className="rounded-md border border-line px-2 py-0.5 text-xs hover:bg-surface-2"
            onClick={() => setRows((x) => [...x, { name: s.name, factor: String(s.factor) }])}
          >
            + {s.name} ({s.factor})
          </button>
        ))}
      </div>
      {error && <p className="text-danger">{error}</p>}
      <div className="flex gap-2">
        <Button size="sm" onClick={submit} loading={save.loading}>
          บันทึก
        </Button>
        <Button size="sm" variant="secondary" onClick={() => { setRows(packs.map((p) => ({ name: p.name, factor: String(p.factor) }))); setEditing(false); }}>
          ยกเลิก
        </Button>
      </div>
      <p className="text-xs text-muted">สต็อกยังนับเป็น {base} เสมอ หน่วยบรรจุใช้กรอกตอนสั่งซื้อ เบิก และตรวจนับ</p>
    </div>
  );
}
