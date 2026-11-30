"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

/** Useful life (years) per equipment category; saved together. */
export function UsefulLifeForm({ categories }: { categories: { id: string; name: string; years: number | null }[] }) {
  const router = useRouter();
  const toast = useToast();
  const [vals, setVals] = useState(() => Object.fromEntries(categories.map((c) => [c.id, c.years == null ? "" : String(c.years)])));
  const save = useMutation((key: string, body: unknown) =>
    apiFetch<{ changed: number }>("/api/equipment-depreciation/useful-life", { method: "PUT", body, idempotencyKey: key }),
  );
  async function submit() {
    try {
      const r = await save.run({ items: categories.map((c) => ({ categoryId: c.id, years: vals[c.id] })) });
      if (!r) return;
      toast({ tone: "success", title: r.changed ? `บันทึกอายุการใช้งาน ${r.changed} ประเภท` : "ไม่มีการเปลี่ยนแปลง" });
      router.refresh();
    } catch (e) {
      toast({ tone: "error", title: "บันทึกไม่สำเร็จ", message: e instanceof ApiError ? e.message : undefined });
    }
  }
  return (
    <div className="mt-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {categories.map((c) => (
          <label key={c.id} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">
            <span className="font-medium">{c.name}</span>
            <span className="flex items-center gap-1.5">
              <input
                className="input h-8 w-20 py-0 text-right"
                inputMode="numeric"
                value={vals[c.id]}
                onChange={(e) => setVals((v) => ({ ...v, [c.id]: e.target.value.replace(/[^\d]/g, "") }))}
                aria-label={`อายุการใช้งาน ${c.name}`}
              />
              <span className="text-muted">ปี</span>
            </span>
          </label>
        ))}
      </div>
      <Button className="mt-3" onClick={submit} loading={save.loading}>
        บันทึกอายุการใช้งาน
      </Button>
    </div>
  );
}
