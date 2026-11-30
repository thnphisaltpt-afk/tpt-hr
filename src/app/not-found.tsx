import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";

export default function NotFound() {
  return (
    <main className="flex min-h-[60vh] items-center justify-center px-4 py-10">
      <div className="card relative w-full max-w-md overflow-hidden">
        <span className="absolute inset-x-0 top-0 h-[3px] bg-brand" aria-hidden="true" />
        <p className="pt-6 text-center font-mono text-[11px] font-semibold tracking-[0.2em] text-brand">ERROR 404</p>
        <EmptyState
          icon="search"
          title="ไม่พบหน้าหรือข้อมูลที่ต้องการ"
          description="ข้อมูลอาจถูกย้าย ปิดใช้งาน หรือลิงก์ไม่ถูกต้อง"
          action={
            <ButtonLink href="/dashboard">
              <Icon name="home" size={16} /> กลับหน้าหลัก
            </ButtonLink>
          }
        />
      </div>
    </main>
  );
}
