import type { Metadata } from "next";
import { IconTile } from "@/components/fx/icon-tile";
import { PointerFx } from "@/components/fx/interactive";
import { SoundSettingsPanel } from "@/components/sound-controls";
import { Badge } from "@/components/ui/badge";
import {
  DefinitionGrid,
  PageHeader,
  Section,
} from "@/components/ui/page-header";
import { requireActor } from "@/lib/auth/current";
import { prisma } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { DEFAULT_ROLES, PERMISSIONS, type Permission } from "@/lib/permissions";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "โปรไฟล์ของฉัน" };

export default async function ProfilePage() {
  const actor = await requireActor();
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: actor.id },
    include: { department: true },
  });
  const roles = actor.roles.map((r) => DEFAULT_ROLES[r]?.name ?? r);
  const initial =
    user.fullName.match(/[ก-ฮA-Za-z0-9]/)?.[0]?.toUpperCase() ?? "•";

  return (
    <>
      <PageHeader
        title="โปรไฟล์ของฉัน"
        description="ข้อมูลบัญชี บทบาท สิทธิ์ การเปลี่ยนรหัสผ่าน และเสียงตอบสนอง"
      />
      <PointerFx className="bento grid gap-4 lg:grid-cols-3">
        {/* Identity tile: who is signed in, at a glance. */}
        <section
          className="card spot tilt group relative overflow-hidden p-6 lg:col-span-3"
          data-tilt="1.5"
          style={{ "--i": 0 } as React.CSSProperties}
        >
          <span
            className="bg-blueprint pointer-events-none absolute inset-y-0 right-0 w-1/2"
            aria-hidden="true"
          />
          <span
            className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full bg-orange-200/40 blur-3xl"
            aria-hidden="true"
          />
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
            <span
              className="icon-float relative flex h-20 w-20 shrink-0 items-center justify-center rounded-[22px] bg-gradient-to-br from-orange-400 to-orange-600 text-[34px] font-bold text-white shadow-[0_14px_30px_-12px_rgb(234_88_12/0.7),inset_0_1px_0_rgb(255_255_255/0.4)]"
              aria-hidden="true"
            >
              {initial}
            </span>
            <div className="min-w-0 flex-1">
              <p className="eyebrow">Signed in</p>
              <p className="title-kinetic mt-1 text-[26px] font-bold leading-tight tracking-tight text-fg">
                {user.fullName}
              </p>
              <p className="mt-1 font-mono text-sm text-muted">
                @{user.username}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {roles.map((r) => (
                  <Badge key={r} tone="brand">
                    {r}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="grid shrink-0 grid-cols-2 gap-3 text-sm sm:w-72">
              <div className="glass-card rounded-lg border p-3">
                <p className="text-[11.5px] text-muted">แผนก</p>
                <p className="mt-0.5 truncate font-semibold text-fg">
                  {user.department?.name ?? "-"}
                </p>
              </div>
              <div className="glass-card rounded-lg border p-3">
                <p className="text-[11.5px] text-muted">สิทธิ์ที่ได้รับ</p>
                <p className="mt-0.5 font-semibold text-fg">
                  {actor.permissions.size} รายการ
                </p>
              </div>
            </div>
          </div>
        </section>

        <div
          className="lg:col-span-2"
          style={{ "--i": 1 } as React.CSSProperties}
        >
          <Section index={1} title="ข้อมูลบัญชี">
            <DefinitionGrid
              items={[
                { label: "ชื่อ-นามสกุล", value: user.fullName },
                {
                  label: "ชื่อผู้ใช้",
                  value: <span className="font-mono">{user.username}</span>,
                },
                { label: "อีเมล", value: user.email ?? "-" },
                { label: "แผนก", value: user.department?.name ?? "-" },
                { label: "เข้าสู่ระบบล่าสุด", value: fmtDateTime(user.lastLoginAt) },
                { label: "บทบาท", value: roles.join(", ") },
              ]}
            />
          </Section>
        </div>
        <div
          className="lg:row-span-2"
          style={{ "--i": 2 } as React.CSSProperties}
        >
          <Section index={2} title="เปลี่ยนรหัสผ่าน">
            <div className="mb-4 flex items-center gap-3">
              <IconTile icon="lock" size={40} />
              <p className="text-sm text-muted">
                ตั้งรหัสผ่านใหม่ที่จำได้ และไม่ใช้ซ้ำกับระบบอื่น
              </p>
            </div>
            <ChangePasswordForm />
          </Section>
        </div>
        <div
          className="lg:col-span-2"
          style={{ "--i": 3 } as React.CSSProperties}
        >
          <Section index={3} title="สิทธิ์ที่ได้รับ">
            <div className="flex flex-wrap gap-2">
              {[...actor.permissions].sort().map((p) => (
                <Badge key={p} tone="info">
                  {PERMISSIONS[p as Permission] ?? p}
                </Badge>
              ))}
            </div>
          </Section>
        </div>
        <div
          className="lg:col-span-3"
          style={{ "--i": 4 } as React.CSSProperties}
        >
          <Section index={4} title="เสียงตอบสนอง">
            <SoundSettingsPanel />
          </Section>
        </div>
      </PointerFx>
    </>
  );
}
