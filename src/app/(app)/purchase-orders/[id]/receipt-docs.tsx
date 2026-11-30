"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  AttachmentPanel,
  type AttachmentItem,
} from "@/components/ui/attachment-uploader";
import { ButtonLink } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TagListInput } from "@/components/ui/tag-list-input";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, useMutation } from "@/lib/client-api";

/** Delivery note / tax invoice numbers and bill photos of one goods receipt — editable after the receipt was recorded. */
export function ReceiptDocs({
  receiptId,
  docNo,
  invoiceNos,
  files,
  canEdit,
}: {
  receiptId: string;
  docNo: string;
  invoiceNos: string[];
  files: AttachmentItem[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>(invoiceNos);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation((key: string, list: string[]) =>
    apiFetch(`/api/goods-receipts/${receiptId}/invoices`, {
      method: "PUT",
      body: { invoiceNos: list },
      idempotencyKey: key,
    }),
  );

  async function confirm() {
    try {
      await save.run(draft);
      toast({
        tone: "success",
        title: "บันทึกเลขที่เอกสารแล้ว",
        message: docNo,
      });
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "บันทึกไม่สำเร็จ");
    }
  }

  return (
    <div className="rounded-lg border border-line">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5">
        <span className="font-mono text-sm font-medium">{docNo}</span>
        <ButtonLink
          href={`/print/goods-receipts/${receiptId}`}
          variant="secondary"
          size="sm"
        >
          พิมพ์ใบรับสินค้า
        </ButtonLink>
      </div>
      <div className="space-y-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">ใบส่งของ / ใบกำกับภาษี:</span>
          {invoiceNos.length ? (
            invoiceNos.map((n) => (
              <span
                key={n}
                className="rounded-full border border-line bg-surface px-2.5 py-0.5 font-mono text-xs"
              >
                {n}
              </span>
            ))
          ) : (
            <span className="text-muted">-</span>
          )}
          {canEdit && (
            <button
              type="button"
              className="text-brand hover:underline"
              onClick={() => {
                setDraft(invoiceNos);
                setError(null);
                setOpen(true);
              }}
            >
              แก้ไข
            </button>
          )}
        </div>
        <AttachmentPanel
          module="goods_receipt"
          refId={receiptId}
          canEdit={canEdit}
          kinds={[{ value: "invoice", label: "รูปใบบิล / ใบส่งของ / ใบกำกับภาษี" }]}
          items={files}
        />
      </div>

      <ConfirmDialog
        open={open}
        title={`เลขที่ใบส่งของ / ใบกำกับภาษี · ${docNo}`}
        confirmLabel="บันทึก"
        loading={save.loading}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      >
        <TagListInput
          id={`inv-${receiptId}`}
          values={draft}
          onChange={setDraft}
          placeholder="พิมพ์เลขที่แล้วกด Enter"
        />
        {error && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
