"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

/** Put a requisition or vehicle trip (`endpoint`: its …/job URL) into a job, move it to another open job, or take it out. */
export function JobPicker({ endpoint, current, jobs }: { endpoint: string; current: string; jobs: { id: string; docNo: string; name: string }[] }) {
  const router = useRouter();
  const toast = useToast();
  const [value, setValue] = useState(current);
  const save = useMutation((key: string, jobId: string) => apiFetch(endpoint, { method: "PUT", body: { jobId: jobId || null }, idempotencyKey: key }));
  async function submit() {
    try {
      await save.run(value);
      toast({ tone: "success", title: value ? "ย้ายเข้างานแล้ว" : "นำออกจากงานแล้ว" });
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) toast({ tone: "error", title: "บันทึกไม่สำเร็จ", message: err.message });
    }
  }
  return (
    <div className="flex gap-2">
      <select className="input h-9 min-w-0 flex-1 py-0 text-[13px]" value={value} onChange={(e) => setValue(e.target.value)} aria-label="เลือกงาน">
        <option value="">- ไม่ระบุงาน -</option>
        {jobs.map((j) => (
          <option key={j.id} value={j.id}>
            {j.docNo} · {j.name}
          </option>
        ))}
      </select>
      <Button size="sm" variant="secondary" className="h-9" disabled={value === current} loading={save.loading} onClick={submit}>
        บันทึก
      </Button>
    </div>
  );
}
