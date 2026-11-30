import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/layout/logo";
import { IconTile } from "@/components/fx/icon-tile";
import { getCurrentActor } from "@/lib/auth/current";
import { getBranding } from "@/lib/branding";
import { APP_VERSION } from "@/lib/version";
import { LoginFilm } from "./login-film";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "เข้าสู่ระบบ" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  // Only same-site relative paths, so ?next= cannot be used as an open redirect.
  const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/my-work";
  if (await getCurrentActor()) redirect(target);
  const brand = await getBranding();
  const productLine = brand.name.trim().toLowerCase() === "equipmanage" ? "Asset & Inventory Management" : "EquipManage · Asset & Inventory";

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#040914]">
      {/* v1.47: the 3D film fills the whole page (desktop) — blueprint → warehouse → data city → "EM" — and the sign-in
          card floats over it as frosted glass. Phones get the dark blue with soft light instead. */}
      <div className="absolute inset-0" aria-hidden="true">
        <span className="absolute -left-24 top-[8%] h-96 w-96 rounded-full bg-blue-600/25 blur-3xl" />
        <span className="absolute -right-16 bottom-[6%] h-[28rem] w-[28rem] rounded-full bg-sky-500/15 blur-3xl" />
      </div>
      <section className="absolute inset-0 hidden lg:block" aria-label={`แนะนำระบบ ${brand.name}`}>
        <LoginFilm shift={0.22} />
      </section>
      <div className="pointer-events-none relative z-10 hidden items-center justify-between gap-4 p-8 lg:flex xl:p-10">
        <div className="flex items-center gap-3">
          <Logo size={46} src={brand.logoUrl} />
          <div>
            <p className="text-lg font-bold leading-tight tracking-tight text-white">{brand.name}</p>
            <p className="mt-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.16em] text-sky-300">{productLine}</p>
          </div>
        </div>
        <p className="font-mono text-[11px] text-white/50">
          © {new Date().getFullYear()} · v{APP_VERSION}
        </p>
      </div>

      <div className="relative z-10 flex min-h-screen items-center justify-center px-4 py-10 sm:px-8 lg:absolute lg:inset-y-0 lg:right-0 lg:min-h-0 lg:w-[44%] lg:max-w-[620px] lg:px-12">
        <div className="relative w-full max-w-[400px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <Logo size={42} src={brand.logoUrl} />
            <div>
              <p className="text-lg font-bold leading-tight text-white">{brand.name}</p>
              <p className="mt-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-sky-300">{productLine}</p>
            </div>
          </div>
          <div className="login-glass animate-enter relative rounded-[18px] p-7 sm:p-8">
            <div className="mb-6 flex items-center gap-3.5">
              <IconTile icon="lock" size={46} />
              <div>
                <h1 className="text-[22px] font-bold leading-tight tracking-tight text-fg">เข้าสู่ระบบ</h1>
                <p className="text-sm text-muted">ใช้บัญชีผู้ใช้ที่ได้รับจากผู้ดูแลระบบ</p>
              </div>
            </div>
            <LoginForm next={target} brand={{ name: brand.name, logoUrl: brand.logoUrl }} />
            {/* v1.38: everyone should know their actions are on record — the strongest nudge to do the work carefully. */}
            <p className="mt-5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs leading-relaxed text-muted">
              ทุกการบันทึก อนุมัติ จ่ายของ และรับของ ระบบเก็บชื่อผู้ใช้และวันเวลาไว้ในประวัติการดำเนินการ ตรวจสอบย้อนหลังได้
              · ใช้บัญชีของตนเองเท่านั้น ห้ามบอกหรือใช้รหัสผ่านร่วมกับผู้อื่น
            </p>
          </div>
          <p className="mt-6 text-center font-mono text-[11px] text-white/50 lg:hidden">EquipManage v{APP_VERSION}</p>
        </div>
      </div>
    </main>
  );
}
