"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

/** Close / reopen a job and add requisitions or vehicle trips that are not in any job yet. */
export function JobActions({
  id,
  docNo,
  status,
  canManage,
  canCreateReq,
  canCreateTrip,
}: {
  id: string;
  docNo: string;
  status: "OPEN" | "CLOSED";
  canManage: boolean;
  canCreateReq: boolean;
  canCreateTrip: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [confirm, setConfirm] = useState<"close" | "reopen" | null>(null);
  const act = useMutation((key: string, action: string) =>
    apiFetch(`/api/jobs/${id}/${action}`, {
      method: "POST",
      body: {},
      idempotencyKey: key,
    }),
  );

  async function run(action: "close" | "reopen") {
    try {
      await act.run(action);
      toast({
        tone: "success",
        title: action === "close" ? "ปิดงานแล้ว" : "เปิดงานอีกครั้งแล้ว",
        message: docNo,
      });
      setConfirm(null);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError)
        toast({
          tone: "error",
          title: "ทำรายการไม่สำเร็จ",
          message: err.message,
        });
    }
  }

  return (
    <>
      {status === "OPEN" && canCreateReq && (
        <ButtonLink href={`/requisitions/new?jobId=${id}`} size="sm">
          <Icon name="plus" size={14} /> สร้างใบเบิกในงานนี้
        </ButtonLink>
      )}
      {status === "OPEN" && canCreateTrip && (
        <ButtonLink
          href={`/vehicle-trips/new?jobId=${id}`}
          size="sm"
          variant="secondary"
        >
          <Icon name="vehicle" size={14} /> เบิกรถในงานนี้
        </ButtonLink>
      )}
      {status === "OPEN" && canManage && (
        <LinkDocs jobId={id} kind="requisition" />
      )}
      {status === "OPEN" && canManage && <LinkDocs jobId={id} kind="trip" />}
      {canManage &&
        (status === "OPEN" ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setConfirm("close")}
          >
            <Icon name="check" size={14} /> ปิดงาน
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setConfirm("reopen")}
          >
            <Icon name="reset" size={14} /> เปิดงานอีกครั้ง
          </Button>
        ))}
      <ConfirmDialog
        open={!!confirm}
        title={confirm === "close" ? `ปิดงาน ${docNo}` : `เปิดงาน ${docNo} อีกครั้ง`}
        description={
          confirm === "close"
            ? "หลังปิดงานจะเพิ่มใบเบิกเข้างานนี้ไม่ได้ ตัวเลขสรุปยังเปลี่ยนตามใบเบิกเดิม (เช่น คืนวัสดุ หรือบันทึกบิลเพิ่ม) เปิดงานอีกครั้งได้ภายหลัง"
            : "งานจะกลับมาเป็นกำลังดำเนินการ และเพิ่มใบเบิกเข้างานได้อีก"
        }
        confirmLabel={confirm === "close" ? "ปิดงาน" : "เปิดงานอีกครั้ง"}
        loading={act.loading}
        onConfirm={() => confirm && run(confirm)}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}

interface Linkable {
  id: string;
  docNo: string;
  purpose: string;
  requestedAt: string;
  requesterName: string;
}

const KIND = {
  requisition: {
    button: "เพิ่มใบเบิกที่มีอยู่",
    icon: "requisition",
    title: "เพิ่มใบเบิกเข้างาน",
    noun: "ใบเบิก",
    action: "link",
    field: "requisitionIds",
    hint: "แสดงใบเบิกที่ยังไม่อยู่ในงานใด (ไม่รวมที่ยกเลิก/ไม่อนุมัติ) ล่าสุด 50 ใบ",
    search: "ค้นหาเลขที่ใบเบิก หรือวัตถุประสงค์…",
  },
  trip: {
    button: "เพิ่มใบเบิกรถที่มีอยู่",
    icon: "vehicle",
    title: "เพิ่มใบเบิกรถเข้างาน",
    noun: "ใบเบิกรถ",
    action: "link-trips",
    field: "tripIds",
    hint: "แสดงใบเบิกรถที่ยังไม่อยู่ในงานใด (ไม่รวมที่ยกเลิก) ล่าสุด 50 ใบ",
    search: "ค้นหาเลขที่ใบเบิกรถ ทะเบียนรถ คนขับ หรือวัตถุประสงค์…",
  },
} as const;

/** Pick requisitions or vehicle trips (not in any job yet) and add them to this job. */
function LinkDocs({ jobId, kind }: { jobId: string; kind: keyof typeof KIND }) {
  const k = KIND[kind];
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Linkable[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState("");
  const link = useMutation((key: string, ids: string[]) =>
    apiFetch<{ count: number }>(`/api/jobs/${jobId}/${k.action}`, {
      method: "POST",
      body: { [k.field]: ids },
      idempotencyKey: key,
    }),
  );

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      apiFetch<Linkable[]>(
        `/api/jobs/linkable?kind=${kind}&q=${encodeURIComponent(q.trim())}`,
      )
        .then((r) => setRows(r ?? []))
        .catch(() => setRows([]));
    }, 250);
    return () => clearTimeout(t);
  }, [open, q, kind]);

  async function submit() {
    if (!picked.length) return setError(`กรุณาเลือก${k.noun}อย่างน้อย 1 ใบ`);
    try {
      const r = await link.run(picked);
      toast({
        tone: "success",
        title: `เพิ่ม${k.noun}เข้างานแล้ว ${r?.count ?? picked.length} ใบ`,
      });
      setOpen(false);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => (
          setOpen(true),
          setPicked([]),
          setError(""),
          setRows(null)
        )}
      >
        <Icon name={k.icon} size={14} /> {k.button}
      </Button>
      <ConfirmDialog
        open={open}
        size="lg"
        title={k.title}
        confirmLabel={picked.length ? `เพิ่ม ${picked.length} ใบ` : "เพิ่ม"}
        loading={link.loading}
        onConfirm={submit}
        onCancel={() => setOpen(false)}
      >
        <div className="space-y-3 text-fg">
          <p className="text-sm text-muted">{k.hint}</p>
          <input
            className="input"
            placeholder={k.search}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label={`ค้นหา${k.noun}`}
          />
          {rows === null ? (
            <p className="py-6 text-center text-sm text-muted">กำลังโหลด…</p>
          ) : rows.length === 0 ? (
            <p className="rounded-md border border-dashed border-line-strong px-3 py-6 text-center text-sm text-muted">
              ไม่มี{k.noun}ที่เพิ่มได้
            </p>
          ) : (
            <ul className="scroll-thin max-h-80 divide-y divide-line/70 overflow-y-auto rounded-md border border-line">
              {rows.map((r) => (
                <li key={r.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 transition-colors hover:bg-brand-soft/50">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={picked.includes(r.id)}
                      onChange={() =>
                        setPicked((p) =>
                          p.includes(r.id)
                            ? p.filter((x) => x !== r.id)
                            : [...p, r.id],
                        )
                      }
                      aria-label={r.docNo}
                    />
                    <span className="font-mono text-[13px] text-brand">
                      {r.docNo}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {r.purpose}
                    </span>
                    <span className="hidden shrink-0 text-xs text-muted sm:inline">
                      {r.requesterName} ·{" "}
                      {new Date(r.requestedAt).toLocaleDateString("th-TH", {
                        day: "numeric",
                        month: "short",
                        timeZone: "Asia/Bangkok",
                      })}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
        </div>
      </ConfirmDialog>
    </>
  );
}

/** Take one requisition or vehicle trip (`endpoint`: its …/job URL) out of the job; its cost leaves the job summary. */
export function RemoveFromJob({
  endpoint,
  docNo,
}: {
  endpoint: string;
  docNo: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const remove = useMutation((key: string) =>
    apiFetch(endpoint, {
      method: "PUT",
      body: { jobId: null },
      idempotencyKey: key,
    }),
  );
  async function run() {
    try {
      await remove.run();
      toast({ tone: "success", title: "นำออกจากงานแล้ว", message: docNo });
      setOpen(false);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError)
        toast({
          tone: "error",
          title: "ทำรายการไม่สำเร็จ",
          message: err.message,
        });
    }
  }
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setOpen(true)}
        aria-label={`นำ ${docNo} ออกจากงาน`}
        title="นำออกจากงาน"
      >
        <Icon name="close" size={14} />
      </Button>
      <ConfirmDialog
        open={open}
        danger
        title={`นำ ${docNo} ออกจากงาน`}
        description="เอกสารยังอยู่ครบ แค่ไม่ถูกนับในสรุปงานนี้ เพิ่มกลับเข้ามาได้ภายหลัง"
        confirmLabel="นำออก"
        loading={remove.loading}
        onConfirm={run}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}
