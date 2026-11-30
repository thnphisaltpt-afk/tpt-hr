import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { IBM_Plex_Mono, IBM_Plex_Sans_Thai, Noto_Sans_Thai } from "next/font/google";
import { SoundEffects } from "@/components/sound-effects";
import { ToastProvider } from "@/components/ui/toast";
import { getBranding } from "@/lib/branding";
import "./globals.css";

// IBM Plex Sans Thai for everything; Noto Sans Thai only fills glyphs Plex lacks (not preloaded, fetched on demand);
// IBM Plex Mono for codes and document numbers.
const sans = IBM_Plex_Sans_Thai({ subsets: ["thai", "latin"], weight: ["400", "500", "600", "700"], variable: "--font-sans", display: "swap" });
const fallback = Noto_Sans_Thai({ subsets: ["thai", "latin"], weight: ["400", "500", "600", "700"], variable: "--font-fallback", display: "swap", preload: false });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-mono", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const { name, logoUrl } = await getBranding();
  return {
    title: { default: name, template: `%s · ${name}` },
    description: "ระบบบริหารจัดการทะเบียนอุปกรณ์ วัสดุ คลังสินค้า และค่าใช้จ่าย",
    ...(logoUrl ? { icons: { icon: logoUrl } } : {}),
  };
}

export const viewport: Viewport = { themeColor: "#FFFFFF", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Night mode is remembered per browser in a cookie, so the first paint already has the right colours (no flash).
  const dark = (await cookies()).get("em-theme")?.value === "dark";
  return (
    <html lang="th" className={`${sans.variable} ${fallback.variable} ${mono.variable}`} data-theme={dark ? "dark" : undefined} suppressHydrationWarning>
      <body className="min-h-screen font-sans antialiased">
        <ToastProvider>{children}</ToastProvider>
        <SoundEffects />
      </body>
    </html>
  );
}
