import type { Metadata } from "next";
import Link from "next/link";
import { WarningLetter } from "@/components/hr/warning-letter";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { fmtDay } from "@/lib/format";
import { WARNING_STATUS } from "@/lib/warning";
import { getWarning } from "@/services/warning";
import { WarningActions } from "./warning-actions";

export const metadata: Metadata = { title: "หนังสือตักเตือน" };

/** One letter as it prints, with sign-for / refused-with-witness / cancel / delete. The employee sees their own and signs here. */
export default async function WarningPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const [w, company] = await Promise.all([getWarning(actor, id), prisma.companySetting.findUnique({ where: { id: 1 } })]);
  const self = w.employee.userId === actor.id;
  const writer = can(actor, "warning:write");
  const st = WARNING_STATUS[w.status];
  return (
    <>
      <PageHeader
        title={`หนังสือตักเตือน ${w.docNo}`}
        description={`${w.employee.fullName} · ${w.levelText} · ${fmtDay(w.date)}`}
        actions={
          <>
            {can(actor, "warning:read") && <Link href="/warnings" className={buttonClass("ghost")}><Icon name="back" size={15} /> รายการ</Link>}
            <Link href={`/print/warnings/${w.id}`} className={buttonClass("secondary")}><Icon name="printer" size={15} /> พิมพ์</Link>
            <WarningActions id={w.id} docNo={w.docNo} name={w.employee.fullName} status={w.status} self={self} writer={writer} />
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <Badge tone={st.tone}>{st.label}</Badge>
        {w.acknowledgedAt && <span className="text-muted">เมื่อ {fmtDay(w.acknowledgedAt)}{w.witness ? ` · พยาน ${w.witness}` : ""}</span>}
      </div>
      <div className="overflow-x-auto rounded-lg bg-surface-2 p-4"><WarningLetter w={w} company={company?.name ?? "บริษัท"} /></div>
    </>
  );
}
