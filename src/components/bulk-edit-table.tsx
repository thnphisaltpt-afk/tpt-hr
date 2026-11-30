"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

/**
 * A spreadsheet-like table for editing a few fields on many records at once. Rows can be filtered, a value can be
 * applied to every row shown, and only changed rows (only their changed fields) are sent when saving.
 */
export type BulkColumn =
  | {
      key: string;
      label: string;
      kind: "number";
      step?: string;
      width?: string;
    }
  | { key: string; label: string; kind: "date"; width?: string }
  | {
      key: string;
      label: string;
      kind: "select";
      options: { value: string; label: string }[];
      empty?: string;
      width?: string;
    };

export interface BulkRow {
  id: string;
  /** Shown read-only on the left: code, name, extra line. */
  code: string;
  name: string;
  sub?: string;
  /** Free text used by the search box and the group filter. */
  group?: string;
  values: Record<string, string>;
}

export function BulkEditTable({
  rows,
  columns,
  endpoint,
  groupLabel,
  backHref,
}: {
  rows: BulkRow[];
  columns: BulkColumn[];
  endpoint: string;
  groupLabel?: string;
  backHref: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [values, setValues] = useState<Record<string, Record<string, string>>>(
    () => Object.fromEntries(rows.map((r) => [r.id, { ...r.values }])),
  );
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [onlyEmpty, setOnlyEmpty] = useState("");
  const [applyCol, setApplyCol] = useState(columns[0].key);
  const [applyVal, setApplyVal] = useState("");
  const [error, setError] = useState<string>();
  const save = useMutation((key: string, body: unknown) =>
    apiFetch<{ updated: number }>(endpoint, {
      method: "PUT",
      body,
      idempotencyKey: key,
    }),
  );

  const original = useMemo(
    () => new Map(rows.map((r) => [r.id, r.values])),
    [rows],
  );
  const groups = useMemo(
    () =>
      [
        ...new Set(rows.map((r) => r.group).filter((g): g is string => !!g)),
      ].sort(),
    [rows],
  );
  const shown = rows.filter((r) => {
    const v = values[r.id];
    if (group && r.group !== group) return false;
    if (onlyEmpty && (v[onlyEmpty] ?? "") !== "" && v[onlyEmpty] !== "0")
      return false;
    if (!q.trim()) return true;
    const s = q.trim().toLowerCase();
    return r.code.toLowerCase().includes(s) || r.name.toLowerCase().includes(s);
  });
  const changed = rows.filter((r) =>
    columns.some(
      (c) => (values[r.id][c.key] ?? "") !== (original.get(r.id)![c.key] ?? ""),
    ),
  );
  const set = (id: string, key: string, v: string) =>
    setValues((all) => ({ ...all, [id]: { ...all[id], [key]: v } }));
  const applyColumn = columns.find((c) => c.key === applyCol)!;

  async function submit() {
    setError(undefined);
    if (!changed.length) return;
    const body = {
      rows: changed.map((r) => ({
        id: r.id,
        ...Object.fromEntries(
          columns
            .filter(
              (c) =>
                (values[r.id][c.key] ?? "") !==
                (original.get(r.id)![c.key] ?? ""),
            )
            .map((c) => [c.key, values[r.id][c.key] ?? ""]),
        ),
      })),
    };
    try {
      const res = await save.run(body);
      if (!res) return;
      toast({ tone: "success", title: `บันทึกแล้ว ${res.updated} รายการ` });
      router.push(backHref);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "บันทึกไม่สำเร็จ");
    }
  }

  const input = (r: BulkRow, c: BulkColumn) => {
    const v = values[r.id][c.key] ?? "";
    const dirty = v !== (original.get(r.id)![c.key] ?? "");
    const cls = `input h-9 py-0 ${dirty ? "border-brand bg-brand/5" : ""}`;
    const label = `${c.label} ${r.code}`;
    if (c.kind === "select")
      return (
        <select
          aria-label={label}
          className={cls}
          value={v}
          onChange={(e) => set(r.id, c.key, e.target.value)}
        >
          <option value="">{c.empty ?? "- ไม่ระบุ -"}</option>
          {c.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    return (
      <input
        aria-label={label}
        type={c.kind}
        min={c.kind === "number" ? 0 : undefined}
        step={c.kind === "number" ? (c.step ?? "any") : undefined}
        inputMode={c.kind === "number" ? "decimal" : undefined}
        className={`${cls} ${c.kind === "number" ? "text-right" : ""}`}
        value={v}
        onChange={(e) => set(r.id, c.key, e.target.value)}
      />
    );
  };

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-end gap-3 p-3">
        <label className="min-w-[12rem] flex-1 text-xs font-semibold">
          ค้นหา
          <input
            className="input mt-1 h-9 py-0"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="รหัสหรือชื่อ"
          />
        </label>
        {groups.length > 1 && (
          <label className="text-xs font-semibold">
            {groupLabel ?? "กลุ่ม"}
            <select
              className="input mt-1 h-9 py-0"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
            >
              <option value="">ทั้งหมด</option>
              {groups.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
        )}
        <label className="text-xs font-semibold">
          แสดงเฉพาะที่ยังไม่กรอก
          <select
            className="input mt-1 h-9 py-0"
            value={onlyEmpty}
            onChange={(e) => setOnlyEmpty(e.target.value)}
          >
            <option value="">ทุกแถว</option>
            {columns.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed border-line p-2">
          <label className="text-xs font-semibold">
            ใส่ค่าเดียวกันให้ {shown.length} แถวที่แสดง
            <select
              className="input mt-1 h-9 py-0"
              value={applyCol}
              onChange={(e) => (setApplyCol(e.target.value), setApplyVal(""))}
            >
              {columns.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          {applyColumn.kind === "select" ? (
            <select
              aria-label="ค่าที่จะใส่"
              className="input h-9 w-48 py-0"
              value={applyVal}
              onChange={(e) => setApplyVal(e.target.value)}
            >
              <option value="">{applyColumn.empty ?? "- ไม่ระบุ -"}</option>
              {applyColumn.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : (
            <input
              aria-label="ค่าที่จะใส่"
              type={applyColumn.kind}
              className="input h-9 w-36 py-0"
              value={applyVal}
              onChange={(e) => setApplyVal(e.target.value)}
            />
          )}
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setValues((all) => ({
                ...all,
                ...Object.fromEntries(
                  shown.map((r) => [
                    r.id,
                    { ...all[r.id], [applyCol]: applyVal },
                  ]),
                ),
              }))
            }
          >
            ใส่ให้ทุกแถว
          </Button>
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-surface text-left text-xs text-muted">
            <tr className="[&>th]:px-2 [&>th]:py-2.5 [&>th]:font-semibold">
              <th>รายการ</th>
              {columns.map((c) => (
                <th key={c.key} className={c.width ?? "w-40"}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((r) => (
              <tr key={r.id}>
                <td className="px-2 py-1.5">
                  <span className="font-mono text-xs text-muted">{r.code}</span>
                  <span className="block font-medium">{r.name}</span>
                  {r.sub && (
                    <span className="block text-xs text-muted">{r.sub}</span>
                  )}
                </td>
                {columns.map((c) => (
                  <td key={c.key} className="px-2 py-1.5">
                    {input(r, c)}
                  </td>
                ))}
              </tr>
            ))}
            {!shown.length && (
              <tr>
                <td
                  colSpan={columns.length + 1}
                  className="px-3 py-8 text-center text-muted"
                >
                  ไม่พบรายการ
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-3 rounded-xl border border-line bg-surface/95 p-3 shadow-lg backdrop-blur">
        {error && (
          <p role="alert" className="mr-auto text-sm text-danger">
            {error}
          </p>
        )}
        <span className="text-sm text-muted">
          {changed.length
            ? `แก้ไขแล้ว ${changed.length} รายการ (ช่องสีส้ม)`
            : "ยังไม่มีการแก้ไข"}
        </span>
        <Button variant="secondary" onClick={() => router.push(backHref)}>
          ยกเลิก
        </Button>
        <Button
          onClick={submit}
          loading={save.loading}
          disabled={!changed.length}
        >
          บันทึก {changed.length ? `${changed.length} รายการ` : ""}
        </Button>
      </div>
    </div>
  );
}
