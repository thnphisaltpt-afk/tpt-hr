import { notFound, redirect } from "next/navigation";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";

/** Equipment is edited on its requisition (one document for materials and equipment). */
export default async function EditLoanPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireActor("loan:create");
  const { id } = await params;
  const req = await prisma.requisition.findUnique({
    where: { loanId: id },
    select: { id: true },
  });
  if (!req) notFound();
  redirect(`/requisitions/${req.id}/edit`);
}
