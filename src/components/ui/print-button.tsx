"use client";

import { Button, ButtonLink } from "./button";
import { Icon } from "./icon";

export function PrintToolbar({ backHref }: { backHref: string }) {
  return (
    <div className="no-print mb-4 flex justify-end gap-2">
      <ButtonLink href={backHref} variant="secondary" size="sm">
        กลับ
      </ButtonLink>
      <Button size="sm" onClick={() => window.print()}>
        <Icon name="report" size={14} /> พิมพ์ / บันทึกเป็น PDF
      </Button>
    </div>
  );
}
