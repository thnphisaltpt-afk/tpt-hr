"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { useToast } from "@/components/ui/toast";
import { ApiError, apiFetch, newKey, useMutation } from "@/lib/client-api";

type Values = Record<
  | "name"
  | "address"
  | "addressNo"
  | "moo"
  | "road"
  | "subdistrict"
  | "district"
  | "province"
  | "postalCode"
  | "phone"
  | "contactName"
  | "contactPosition"
  | "email"
  | "taxId"
  | "reportFooter"
  | "logoId"
  | "siteName"
  | "siteLogoId"
  | "loanDueSoonDays",
  string
>;

export function CompanyForm({
  initial,
  allowSelfApproval,
}: {
  initial: Values;
  allowSelfApproval: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [logoId, setLogoId] = useState(initial.logoId);
  const [siteLogoId, setSiteLogoId] = useState(initial.siteLogoId);
  const siteFile = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const file = useRef<HTMLInputElement>(null);
  const legacyAddress =
    !!initial.address &&
    ![
      "addressNo",
      "moo",
      "road",
      "subdistrict",
      "district",
      "province",
      "postalCode",
    ].some((k) => initial[k as keyof Values]);
  const save = useMutation((key: string, body: Record<string, unknown>) =>
    apiFetch("/api/settings/company", {
      method: "PUT",
      body,
      idempotencyKey: key,
    }),
  );

  async function uploadLogo(
    f: File | undefined,
    kind: "logo" | "site_logo" = "logo",
  ) {
    if (!f) return;
    setUploading(true);
    const form = new FormData();
    form.set("file", f);
    form.set("module", "company");
    form.set("refId", "company");
    form.set("kind", kind);
    const res = await fetch("/api/attachments", {
      method: "POST",
      body: form,
      headers: { "idempotency-key": newKey() },
    });
    const data = await res.json().catch(() => null);
    setUploading(false);
    if (!res.ok)
      return toast({
        tone: "error",
        title: "อัปโหลดโลโก้ไม่สำเร็จ",
        message: data?.error?.message,
      });
    (kind === "logo" ? setLogoId : setSiteLogoId)(data.id);
    toast({
      tone: "info",
      title: "อัปโหลดโลโก้แล้ว",
      message: "กด “บันทึก” เพื่อใช้โลโก้นี้",
    });
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    if (!f.name?.trim()) return setErrors({ name: "กรุณาระบุชื่อบริษัท" });
    setErrors({});
    try {
      await save.run({
        ...f,
        logoId: logoId || null,
        siteLogoId: siteLogoId || null,
        allowSelfApproval: f.allowSelfApproval === "on",
      });
      toast({ tone: "success", title: "บันทึกข้อมูลบริษัทแล้ว" });
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors);
        toast({ tone: "error", title: "บันทึกไม่สำเร็จ", message: err.message });
      }
    }
  }

  const field = (
    name: keyof Values,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
    required = false,
  ) => (
    <FormField
      label={label}
      htmlFor={name}
      required={required}
      error={errors[name]}
    >
      <input
        id={name}
        name={name}
        className="input"
        defaultValue={initial[name]}
        {...props}
      />
    </FormField>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="card space-y-6 p-4 sm:p-6">
      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-3 text-base font-semibold">
          1. ชื่อและโลโก้เว็บไซต์
        </legend>
        <FormField
          label="ชื่อเว็บไซต์"
          htmlFor="siteName"
          hint="แสดงที่แถบเมนู หน้าเข้าสู่ระบบ และชื่อแท็บของเบราว์เซอร์ (เว้นว่าง = EquipManage)"
        >
          <input
            id="siteName"
            name="siteName"
            className="input"
            defaultValue={initial.siteName}
            maxLength={100}
            placeholder="เช่น ระบบทรัพย์สิน TPT"
          />
        </FormField>
        <div>
          <p className="mb-1 text-sm font-medium">โลโก้เว็บไซต์</p>
          <div className="flex items-center gap-3">
            {siteLogoId ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/attachments/${siteLogoId}`}
                alt="โลโก้เว็บไซต์"
                className="h-14 w-14 rounded border border-line bg-white object-contain"
              />
            ) : (
              <span className="flex h-14 w-14 items-center justify-center rounded-md bg-brand text-lg font-bold text-on-brand">
                EM
              </span>
            )}
            <input
              ref={siteFile}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => (
                uploadLogo(e.target.files?.[0], "site_logo"),
                (e.target.value = "")
              )}
            />
            <Button
              size="sm"
              variant="secondary"
              loading={uploading}
              onClick={() => siteFile.current?.click()}
            >
              เลือกไฟล์
            </Button>
            {siteLogoId && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setSiteLogoId("")}
              >
                ใช้โลโก้เริ่มต้น
              </Button>
            )}
            {!siteLogoId && (
              <span className="text-xs text-muted">รูปสี่เหลี่ยมจัตุรัสจะดูดีที่สุด</span>
            )}
          </div>
        </div>
      </fieldset>

      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-3 text-base font-semibold">2. ข้อมูลบริษัท</legend>
        {field("name", "ชื่อบริษัท", { maxLength: 200 }, true)}
        {field("taxId", "เลขประจำตัวผู้เสียภาษี", { maxLength: 30 })}
        {field("phone", "โทรศัพท์", {
          maxLength: 50,
          placeholder: "เช่น 092-423-4911",
        })}
        {field("email", "อีเมล", { type: "email", maxLength: 200 })}
        {field("contactName", "ชื่อผู้ติดต่อ", { maxLength: 200 })}
        {field("contactPosition", "ตำแหน่ง", {
          maxLength: 200,
          placeholder: "เช่น หัวหน้าธุรการ",
        })}
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
        <legend className="mb-3 text-base font-semibold">3. ที่อยู่บริษัท</legend>
        {legacyAddress && (
          <p className="rounded-md border border-line bg-surface p-3 text-sm text-muted sm:col-span-2 md:col-span-4">
            ที่อยู่เดิม: {initial.address} — กรอกแยกตามช่องด้านล่างแล้วกดบันทึก
            เพื่อให้หัวเอกสารเรียงสวยงาม
            <input type="hidden" name="address" value={initial.address} />
          </p>
        )}
        {field("addressNo", "เลขที่", { maxLength: 50, placeholder: "เช่น 10" })}
        {field("moo", "หมู่", { maxLength: 20, placeholder: "เช่น 10" })}
        <div className="sm:col-span-2">
          {field("road", "ถนน / ซอย", { maxLength: 200 })}
        </div>
        {field("subdistrict", "ตำบล / แขวง", {
          maxLength: 100,
          placeholder: "เช่น บ้านป่า",
        })}
        {field("district", "อำเภอ / เขต", {
          maxLength: 100,
          placeholder: "เช่น แก่งคอย",
        })}
        {field("province", "จังหวัด", {
          maxLength: 100,
          placeholder: "เช่น สระบุรี",
        })}
        {field("postalCode", "รหัสไปรษณีย์", {
          maxLength: 20,
          placeholder: "เช่น 18110",
        })}
      </fieldset>

      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-3 text-base font-semibold">
          4. รายงานและการแจ้งเตือน
        </legend>
        <div>
          <p className="mb-1 text-sm font-medium">โลโก้บริษัท (หัวเอกสารที่พิมพ์)</p>
          <div className="flex items-center gap-3">
            {logoId ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/attachments/${logoId}`}
                alt="โลโก้บริษัท"
                className="h-14 w-14 rounded border border-line bg-white object-contain"
              />
            ) : (
              <span className="flex h-14 w-14 items-center justify-center rounded border border-dashed border-line text-xs text-muted">
                ไม่มี
              </span>
            )}
            <input
              ref={file}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => uploadLogo(e.target.files?.[0])}
            />
            <Button
              size="sm"
              variant="secondary"
              loading={uploading}
              onClick={() => file.current?.click()}
            >
              เลือกไฟล์
            </Button>
            {logoId && (
              <Button size="sm" variant="ghost" onClick={() => setLogoId("")}>
                ไม่ใช้โลโก้
              </Button>
            )}
          </div>
        </div>
        {field("loanDueSoonDays", "แจ้งเตือนก่อนถึงกำหนดคืนอุปกรณ์ (วัน)", {
          type: "number",
          min: 0,
          max: 30,
        })}
        <FormField
          label="ข้อความท้ายรายงาน"
          htmlFor="reportFooter"
          className="md:col-span-2"
          hint="เช่น หมายเหตุหรือข้อความรับรองที่ต้องการให้แสดงทุกรายงาน"
        >
          <input
            id="reportFooter"
            name="reportFooter"
            className="input"
            defaultValue={initial.reportFooter}
            maxLength={500}
          />
        </FormField>
      </fieldset>

      <fieldset>
        <legend className="mb-3 text-base font-semibold">5. การอนุมัติ</legend>
        <label className="flex cursor-pointer items-start gap-3 rounded-md border border-line p-3 hover:bg-surface">
          <input
            type="checkbox"
            name="allowSelfApproval"
            defaultChecked={allowSelfApproval}
            className="mt-1 h-4 w-4 accent-[rgb(var(--brand))]"
          />
          <span className="text-sm">
            <span className="block font-medium">
              ผู้ดูแลคนเดียว: อนุมัติเอกสารของตนเองได้
            </span>
            <span className="text-muted">
              เปิดเมื่อมีผู้ใช้งานเพียงคนเดียว — ผู้สร้างใบเบิก ใบยืม ใบสั่งซื้อ ใบคืน และใบตรวจนับ
              จะอนุมัติหรือตรวจรับเองได้ (ทุกการอนุมัติยังบันทึกในประวัติ) ถ้ามีผู้ใช้หลายคน
              ควรปิดไว้เพื่อแบ่งแยกหน้าที่ระหว่างผู้ขอและผู้อนุมัติ
            </span>
          </span>
        </label>
      </fieldset>

      <div className="flex justify-end border-t border-line pt-4">
        <Button type="submit" loading={save.loading}>
          บันทึก
        </Button>
      </div>
    </form>
  );
}
