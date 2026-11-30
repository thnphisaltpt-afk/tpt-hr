import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { NAV } from "@/components/layout/nav";
import { requireActor } from "@/lib/auth/current";

/**
 * Menu entries whose screens arrive in a later phase. Shows an honest notice instead of
 * a mock-up with buttons that do nothing (SRS 23.15). Unknown paths are 404.
 */
const planned = (slug: string) =>
  NAV.find((n) => n.href === `/${slug}` && n.plannedIn);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ module: string }>;
}): Promise<Metadata> {
  return { title: planned((await params).module)?.label ?? "ไม่พบหน้า" };
}

export default async function PlannedModulePage({
  params,
}: {
  params: Promise<{ module: string }>;
}) {
  const item = planned((await params).module);
  if (!item) notFound();
  await requireActor(item.permission);

  return (
    <>
      <PageHeader title={item.label} description={item.description} />
      <div className="card">
        <EmptyState
          icon="construction"
          title={`หน้าจอนี้อยู่ในแผนพัฒนา ${item.plannedIn}`}
          description="ข้อมูลและกฎทางธุรกิจของโมดูลนี้จะเปิดใช้งานเมื่อพัฒนาส่วนดังกล่าวเสร็จและผ่านการทดสอบแล้ว"
          action={
            <ButtonLink href="/dashboard" variant="secondary">
              กลับหน้า Dashboard
            </ButtonLink>
          }
        />
      </div>
    </>
  );
}
