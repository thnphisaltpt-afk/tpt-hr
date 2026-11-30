"use client";

import { useRouter } from "next/navigation";
import { startTransition } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  // reset() alone re-renders the cached result; refresh() asks the server again (e.g. once the database is back).
  const retry = () => startTransition(() => (router.refresh(), reset()));
  return (
    <div className="card relative overflow-hidden">
      <span
        className="absolute inset-x-0 top-0 h-[3px] bg-danger"
        aria-hidden="true"
      />
      <EmptyState
        icon="alert"
        title="เกิดข้อผิดพลาดในการโหลดหน้านี้"
        description={
          <>
            ระบบอาจกำลังเริ่มทำงาน (เช่น เพิ่งเปิดเครื่อง) กรุณารอสักครู่แล้วกด “ลองใหม่”
            หากยังพบปัญหา ให้ตรวจว่าหน้าต่าง “ฐานข้อมูล” ที่เครื่องเซิร์ฟเวอร์ยังเปิดอยู่
            {error.digest && (
              <span className="mt-1 block font-mono text-xs">
                รหัสอ้างอิง: {error.digest}
              </span>
            )}
          </>
        }
        action={<Button onClick={retry}>ลองใหม่</Button>}
      />
    </div>
  );
}
