import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { prisma } from "@/lib/db";
import { param, type SearchParams } from "@/lib/search-params";
import { CHARTS, isChart, orgChart } from "@/services/org";
import { OrgChartView } from "./org-chart-view";

export const metadata: Metadata = { title: "ผังองค์กร" };

/** Management, work and intern charts. Click a box to edit it (org:write). */
export default async function OrgChartPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor("org:read");
  const sp = await searchParams;
  const chart = isChart(param(sp, "chart") ?? "") ? (param(sp, "chart") as keyof typeof CHARTS) : "MANAGEMENT";
  const writer = can(actor, "org:write");
  const [nodes, counts, emps, company] = await Promise.all([
    orgChart(actor, chart),
    prisma.orgNode.groupBy({ by: ["chart"], _count: { _all: true } }),
    writer ? prisma.employee.findMany({ where: { status: "ACTIVE" }, orderBy: { code: "asc" }, select: { id: true, code: true, fullName: true, nickname: true, position: true } }) : [],
    prisma.companySetting.findUnique({ where: { id: 1 } }),
  ]);
  const count = Object.fromEntries(counts.map((c) => [c.chart, c._count._all]));
  return (
    <>
      <PageHeader title="ผังองค์กร" description="ผังบริหารแสดงสายการบังคับบัญชา ผังการทำงานแสดงหน่วยงานและผู้ปฏิบัติงาน ผังนักศึกษาฝึกงานแสดงนักศึกษาและพี่เลี้ยง" />
      <OrgChartView
        key={chart}
        chart={chart}
        tabs={(Object.keys(CHARTS) as (keyof typeof CHARTS)[]).map((c) => ({ chart: c, label: CHARTS[c], count: count[c] ?? 0 }))}
        nodes={nodes}
        employees={emps.map((e) => ({ id: e.id, label: `${e.code} · ${e.fullName}${e.nickname ? ` (${e.nickname})` : ""}`, position: e.position ?? "" }))}
        writer={writer}
        company={company?.name ?? "บริษัท"}
      />
    </>
  );
}
