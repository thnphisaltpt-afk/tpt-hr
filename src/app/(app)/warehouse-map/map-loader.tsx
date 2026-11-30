"use client";

import dynamic from "next/dynamic";
import type { MapData } from "./warehouse-map";

export type { MapData };

/** three.js is loaded only on this page, in the browser, so no other page gets heavier. */
const WarehouseMap = dynamic(() => import("./warehouse-map").then((m) => m.WarehouseMap), {
  ssr: false,
  loading: () => (
    <div className="wh-stage flex h-[70vh] min-h-[440px] items-center justify-center rounded-2xl border border-line text-sm text-muted">
      กำลังเตรียมแผนที่คลัง…
    </div>
  ),
});

export function WarehouseMapLoader({ data }: { data: MapData }) {
  return <WarehouseMap data={data} />;
}
