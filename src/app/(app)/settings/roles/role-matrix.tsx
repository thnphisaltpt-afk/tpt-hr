"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

interface Role {
  code: string;
  name: string;
  users: number;
  permissions: string[];
}

/** Permission × role checkbox grid; one role is edited and saved at a time. ADMIN is fixed. */
export function RoleMatrix({
  roles,
  permissions,
}: {
  roles: Role[];
  permissions: { code: string; label: string }[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [selected, setSelected] = useState(
    roles.find((r) => r.code !== "ADMIN")?.code ?? roles[0].code,
  );
  const [draft, setDraft] = useState<Record<string, string[]>>(
    Object.fromEntries(roles.map((r) => [r.code, r.permissions])),
  );
  const save = useMutation((key: string, code: string) =>
    apiFetch(`/api/roles/${code}`, {
      method: "PUT",
      body: { permissions: draft[code] },
      idempotencyKey: key,
    }),
  );
  const role = roles.find((r) => r.code === selected)!;
  const locked = selected === "ADMIN";
  const dirty =
    JSON.stringify([...draft[selected]].sort()) !==
    JSON.stringify([...role.permissions].sort());
  const groups = permissions.reduce<
    Record<string, { code: string; label: string }[]>
  >((g, p) => {
    (g[p.code.split(":")[0]] ??= []).push(p);
    return g;
  }, {});

  async function submit() {
    try {
      await save.run(selected);
      toast({
        tone: "success",
        title: `บันทึกสิทธิ์ของ “${role.name}” แล้ว`,
        message: `มีผลกับผู้ใช้ ${role.users} คนทันที`,
      });
      router.refresh();
    } catch (err) {
      toast({
        tone: "error",
        title: "บันทึกไม่สำเร็จ",
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  }

  const toggle = (code: string) =>
    setDraft((d) => ({
      ...d,
      [selected]: d[selected].includes(code)
        ? d[selected].filter((c) => c !== code)
        : [...d[selected], code],
    }));

  return (
    <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
      <nav aria-label="บทบาท" className="card h-fit p-2">
        {roles.map((r) => (
          <button
            key={r.code}
            onClick={() => setSelected(r.code)}
            aria-current={r.code === selected ? "true" : undefined}
            className={`flex w-full items-center justify-between rounded px-3 py-2 text-left text-sm ${r.code === selected ? "bg-brand/15 text-brand" : "hover:bg-surface"}`}
          >
            <span>{r.name}</span>
            <span className="text-xs text-muted">{r.users} คน</span>
          </button>
        ))}
      </nav>
      <section className="card p-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">
            {role.name}{" "}
            <span className="text-sm font-normal text-muted">
              · {draft[selected].length} สิทธิ์
            </span>
          </h2>
          {!locked && (
            <div className="flex gap-2">
              {dirty && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setDraft((d) => ({ ...d, [selected]: role.permissions }))
                  }
                >
                  คืนค่าเดิม
                </Button>
              )}
              <Button
                size="sm"
                disabled={!dirty}
                loading={save.loading}
                onClick={submit}
              >
                บันทึกสิทธิ์
              </Button>
            </div>
          )}
        </div>
        {locked && (
          <p className="mb-3 rounded-md border border-info/40 bg-info/10 px-3 py-2 text-sm text-info">
            ผู้ดูแลระบบมีสิทธิ์ครบทุกอย่างเสมอ เพื่อไม่ให้ระบบขาดผู้ที่จัดการผู้ใช้ได้
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Object.entries(groups).map(([g, ps]) => (
            <fieldset key={g} className="rounded-md border border-line p-3">
              <legend className="px-1 font-mono text-xs text-muted">{g}</legend>
              {ps.map((p) => (
                <label
                  key={p.code}
                  className="flex items-start gap-2 py-0.5 text-sm"
                >
                  <input
                    type="checkbox"
                    className="mt-1 accent-[rgb(var(--brand))]"
                    checked={draft[selected].includes(p.code)}
                    disabled={locked}
                    onChange={() => toggle(p.code)}
                  />
                  <span>{p.label}</span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      </section>
    </div>
  );
}
