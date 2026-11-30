import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { dateTimeInput } from "@/lib/format";
import { usersWithPermission } from "@/lib/options";
import { ReturnForm } from "./return-form";

export const metadata: Metadata = { title: "รับคืนอุปกรณ์" };

export default async function ReturnLoanPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor("loan:handle");
  const { id } = await params;
  const loan = await prisma.loan.findUnique({
    where: { id },
    include: {
      items: { where: { isOut: true }, include: { equipment: true } },
    },
  });
  if (!loan) notFound();
  if (loan.status !== "ON_LOAN" && loan.status !== "PARTIALLY_RETURNED")
    redirect(`/loans/${id}`);
  const borrower = await prisma.user.findUnique({
    where: { id: loan.borrowerId },
    select: { fullName: true },
  });

  return (
    <>
      <PageHeader
        title={`รับคืนอุปกรณ์ ${loan.docNo}`}
        description={`ผู้ยืม: ${borrower?.fullName ?? "-"} · ยังไม่คืน ${loan.items.length} รายการ เลือกเฉพาะชิ้นที่นำมาคืนในครั้งนี้`}
      />
      <ReturnForm
        loanId={loan.id}
        items={loan.items.map((i) => ({
          id: i.id,
          code: i.equipment.code,
          name: i.equipment.name,
          conditionBefore: i.conditionBefore,
        }))}
        receivers={await usersWithPermission("loan:handle")}
        defaultReceiver={actor.id}
        now={dateTimeInput(new Date())}
        minReturn={loan.loanedAt ? dateTimeInput(loan.loanedAt) : undefined}
      />
    </>
  );
}
