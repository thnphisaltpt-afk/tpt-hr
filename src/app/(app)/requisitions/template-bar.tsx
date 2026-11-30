"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

interface Template {
  id: string;
  name: string;
  shared: boolean;
  mine: boolean;
  canEdit: boolean;
  items: { materialId: string; name: string; qty: string }[];
}
interface Line {
  key: number;
  materialId: string;
  qty: string;
}

/**
 * ชุดเบิกประจำ on the requisition form: pick a saved set to add all its materials at once, or save the current
 * materials as a set. Materials not offered on this form (inactive or out of stock) are skipped and reported.
 */
export function TemplateBar({
  lines,
  setLines,
  offered,
}: {
  lines: Line[];
  setLines: (fn: (ls: Line[]) => Line[]) => void;
  offered: Set<string>;
}) {
  const toast = useToast();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [canShare, setCanShare] = useState(false);
  const [pick, setPick] = useState("");
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [replaceId, setReplaceId] = useState("");
  const [error, setError] = useState<string>();
  const load = () =>
    apiFetch<{ templates: Template[]; canShare: boolean }>(
      "/api/requisition-templates",
    )
      .then((r) => {
        setTemplates(r.templates);
        setCanShare(r.canShare);
      })
      .catch(() => {});
  useEffect(() => {
    load();
  }, []);
  const save = useMutation((key: string, body: unknown) =>
    apiFetch<{ id: string }>(
      replaceId
        ? `/api/requisition-templates/${replaceId}`
        : "/api/requisition-templates",
      { method: replaceId ? "PUT" : "POST", body, idempotencyKey: key },
    ),
  );

  function add() {
    const t = templates.find((x) => x.id === pick);
    if (!t) return;
    const usable = t.items.filter((i) => offered.has(i.materialId));
    const skipped = t.items.filter((i) => !offered.has(i.materialId));
    setLines((ls) => {
      const next = [...ls];
      let key = Math.max(-1, ...ls.map((x) => x.key));
      for (const i of usable) {
        const at = next.findIndex((l) => l.materialId === i.materialId);
        if (at >= 0)
          next[at] = {
            ...next[at],
            qty: String(Number(next[at].qty || 0) + Number(i.qty)),
          };
        else next.push({ key: ++key, materialId: i.materialId, qty: i.qty });
      }
      return next;
    });
    toast(
      skipped.length
        ? {
            tone: "info",
            title: `เพิ่ม ${usable.length} รายการจาก ${t.name}`,
            message: `ข้ามรายการที่ไม่มีของหรือปิดใช้งาน: ${skipped.map((s) => s.name).join(", ")}`,
          }
        : {
            tone: "success",
            title: `เพิ่ม ${usable.length} รายการจาก ${t.name}`,
          },
    );
    setPick("");
  }

  async function submit() {
    setError(undefined);
    if (!name.trim()) return setError("กรุณาตั้งชื่อชุดเบิก");
    try {
      await save.run({
        name,
        shared,
        items: lines
          .filter((l) => l.materialId && Number(l.qty) > 0)
          .map((l) => ({ materialId: l.materialId, qty: l.qty })),
      });
      toast({
        tone: "success",
        title: replaceId ? "อัปเดตชุดเบิกแล้ว" : "บันทึกชุดเบิกแล้ว",
        message: name,
      });
      setSaving(false);
      load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "บันทึกไม่สำเร็จ");
    }
  }

  const editable = templates.filter((t) => t.canEdit);
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-line bg-surface p-2">
      <span className="text-xs font-semibold text-muted">ชุดเบิกประจำ</span>
      <select
        aria-label="เลือกชุดเบิก"
        className="input h-8 w-auto min-w-[12rem] py-0 text-sm"
        value={pick}
        onChange={(e) => setPick(e.target.value)}
        disabled={!templates.length}
      >
        <option value="">
          {templates.length ? "- เลือกชุดเบิก -" : "ยังไม่มีชุดเบิก"}
        </option>
        {templates.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name} ({t.items.length} รายการ){t.shared ? " · ใช้ร่วมกัน" : ""}
          </option>
        ))}
      </select>
      <Button size="sm" variant="secondary" onClick={add} disabled={!pick}>
        เพิ่มทั้งชุด
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={!lines.length}
        onClick={() => {
          setName("");
          setShared(false);
          setReplaceId("");
          setError(undefined);
          setSaving(true);
        }}
      >
        บันทึกรายการนี้เป็นชุดเบิก
      </Button>
      <Link
        href="/requisitions/templates"
        className="ml-auto text-xs text-brand hover:underline"
      >
        จัดการชุดเบิก
      </Link>
      <ConfirmDialog
        open={saving}
        title="บันทึกเป็นชุดเบิกประจำ"
        confirmLabel="บันทึก"
        loading={save.loading}
        onConfirm={submit}
        onCancel={() => setSaving(false)}
      >
        <div className="space-y-3">
          <p className="text-sm text-muted">
            เก็บวัสดุ {lines.length} รายการพร้อมจำนวนในใบนี้ไว้ใช้ครั้งหน้า
          </p>
          {editable.length > 0 && (
            <FormField label="บันทึกเป็น" htmlFor="tpl-replace">
              <select
                id="tpl-replace"
                className="input"
                value={replaceId}
                onChange={(e) => {
                  const t = editable.find((x) => x.id === e.target.value);
                  setReplaceId(e.target.value);
                  if (t) {
                    setName(t.name);
                    setShared(t.shared);
                  }
                }}
              >
                <option value="">ชุดใหม่</option>
                {editable.map((t) => (
                  <option key={t.id} value={t.id}>
                    แทนที่ชุด {t.name}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          <FormField label="ชื่อชุดเบิก" htmlFor="tpl-name" required error={error}>
            <input
              id="tpl-name"
              className="input"
              value={name}
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
              placeholder="เช่น ชุดงานติดตั้งไฟ, ชุด PPE ช่างใหม่"
            />
          </FormField>
          {canShare && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={shared}
                onChange={(e) => setShared(e.target.checked)}
                className="accent-[rgb(var(--brand))]"
              />
              ใช้ร่วมกันทุกคน (ไม่เลือก = เห็นเฉพาะฉัน)
            </label>
          )}
        </div>
      </ConfirmDialog>
    </div>
  );
}
