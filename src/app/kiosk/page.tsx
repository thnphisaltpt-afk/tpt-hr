import type { Metadata } from "next";
import { getBranding } from "@/lib/branding";
import { Kiosk } from "./kiosk";

export const metadata: Metadata = { title: "เครื่องสแกนลงเวลา" };

/** The scanner screen at the entrance. Needs no sign-in: the device is paired once by HR (see /scan). */
export default async function KioskPage() {
  const brand = await getBranding();
  return <Kiosk brand={brand.name} />;
}
