import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { todayInput } from "@/lib/format";
import { masterOptions } from "@/lib/options";
import { StocktakeForm } from "./stocktake-form";

export const metadata: Metadata = { title: "สร้างใบตรวจนับ" };

export default async function NewStocktakePage() {
  await requireActor("stocktake:count");
  const opts = await masterOptions();
  return (
    <>
      <PageHeader
        title="สร้างใบตรวจนับ"
        description="ระบบจะบันทึกยอดในระบบ ณ เวลาที่สร้างใบไว้เปรียบเทียบกับจำนวนที่นับได้จริง"
      />
      <StocktakeForm locations={opts.locations} today={todayInput()} />
    </>
  );
}
