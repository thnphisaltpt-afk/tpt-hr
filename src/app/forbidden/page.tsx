import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";

export default function ForbiddenPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="card relative w-full max-w-md overflow-hidden">
        <span className="absolute inset-x-0 top-0 h-[3px] bg-danger" aria-hidden="true" />
        <p className="pt-6 text-center font-mono text-[11px] font-semibold tracking-[0.2em] text-danger">ACCESS DENIED · 403</p>
        <EmptyState
          icon="lock"
          title="คุณไม่มีสิทธิ์เข้าถึงหน้านี้"
          description="หากต้องการใช้งาน กรุณาติดต่อผู้ดูแลระบบเพื่อขอสิทธิ์"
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
