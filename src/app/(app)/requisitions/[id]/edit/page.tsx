import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { dateTimeInput } from "@/lib/format";
import { materialOptions } from "@/lib/options";
import { openJobOptions } from "@/services/job";
import { loanableEquipment } from "@/services/loan";
import { RequisitionForm } from "../../requisition-form";

export const metadata: Metadata = { title: "แก้ไขใบเบิก" };

export default async function EditRequisitionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireActor("requisition:create");
  const { id } = await params;
  const req = await prisma.requisition.findUnique({
    where: { id },
    include: {
      items: true,
      loan: { include: { items: true } },
      job: { select: { id: true, docNo: true, name: true } },
    },
  });
  if (!req) notFound();
  if (req.requesterId !== actor.id && !can(actor, "requisition:approve"))
    redirect("/forbidden");
  if (req.status !== "DRAFT" && req.status !== "PENDING_APPROVAL")
    redirect(`/requisitions/${id}`);
  const loan = req.loan && req.loan.status !== "CANCELLED" ? req.loan : null;
  const canBorrow = can(actor, "loan:create") || !!loan;
  const [materials, equipment, openJobs] = await Promise.all([
    materialOptions(),
    canBorrow ? loanableEquipment(req.loanId ?? undefined) : [],
    openJobOptions(),
  ]);
  // A closed job it already belongs to stays selectable, so saving the form does not move it out.
  const jobs =
    req.job && !openJobs.some((j) => j.id === req.job!.id)
      ? [req.job, ...openJobs]
      : openJobs;
  return (
    <>
      <PageHeader
        title={`แก้ไข ${req.docNo}`}
        description="แก้ไขได้จนกว่าจะได้รับอนุมัติ"
      />
      <RequisitionForm
        materials={materials}
        equipment={equipment}
        canBorrow={canBorrow}
        minDue={dateTimeInput(new Date())}
        jobs={jobs}
        initial={{
          id: req.id,
          status: req.status,
          purpose: req.purpose,
          note: req.note ?? "",
          jobId: req.jobId ?? "",
          items: req.items.map((i) => ({
            materialId: i.materialId,
            qty: i.requestedQty.toString(),
          })),
          equipmentIds: loan?.items.map((i) => i.equipmentId) ?? [],
          dueAt: loan ? dateTimeInput(loan.dueAt) : "",
          requestedAt: dateTimeInput(req.requestedAt),
        }}
      />
    </>
  );
}
