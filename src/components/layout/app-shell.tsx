"use client";

import Link from "next/link";
import { NotificationRefresh } from "@/components/notification-refresh";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { EmbedBridge, PeekPanel } from "./peek";
import { CommandPalette } from "./command-palette";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { apiFetch } from "@/lib/client-api";
import { APP_VERSION } from "@/lib/version";
import { NotificationChime, SoundToggle } from "@/components/sound-controls";
import { ThemeToggle } from "@/components/theme-toggle";
import { PageGuideButton } from "@/components/page-guide";
import { QuickCreate } from "./quick-create";
import { TodayTasks } from "./today-tasks";
import { LaunchIntro } from "./launch-intro";
import type { TodayTask } from "@/services/today";
import { Icon3D } from "@/components/fx/icon-tile";
import { PageFx } from "@/components/fx/page-fx";
import { Logo } from "./logo";
import { BackdateFocus } from "@/components/backdate-focus";
import { OnboardingTour, startTour } from "@/components/onboarding-tour";
import {
  NAV_GROUP_LABEL,
  navFor,
  sectionNav,
  sectionsFor,
  type NavGroup,
  type NavItem,
} from "./nav";

interface ShellUser {
  fullName: string;
  username: string;
  roleNames: string[];
}

export function AppShell({
  brand,
  nav,
  user,
  unread,
  mustChangePassword,
  tour,
  today = [],
  compact = false,
  launch,
  children,
}: {
  brand: { name: string; logoUrl: string | null };
  nav: NavItem[];
  user: ShellUser;
  unread: number;
  mustChangePassword: boolean;
  tour: { pending: boolean; permissions: string[]; navHrefs: string[] };
  /** "งานวันนี้": the work waiting for this user (popup once a day + top-bar button). */
  today?: TodayTask[];
  /** Compact layout trial (UI_COMPACT=1): theme and sound switches live in the profile menu. */
  compact?: boolean;
  /** v1.47: the release shown in the after-sign-in launch intro. */
  launch?: { version: string; title: string };
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Desktop sidebar can fold to icons only; remembered per browser (a convenience, so storage failures are ignored).
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("em-sidebar") === "collapsed");
    } catch {}
  }, []);
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem("em-sidebar", c ? "open" : "collapsed");
      } catch {}
      return !c;
    });
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]); // close the mobile drawer after navigating
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  const router = useRouter();
  // Temporary password: keep the user on the profile page until it is changed (the API refuses everything else anyway).
  useEffect(() => {
    if (mustChangePassword && pathname !== "/profile")
      router.replace("/profile");
  }, [mustChangePassword, pathname, router]);
  // Opened inside the side panel of a list (?embed=1): the page alone, without menu and top bar.
  const embed = useSearchParams().get("embed") === "1";
  if (embed)
    return (
      <div data-compact={compact ? "" : undefined} className="min-h-screen">
        <EmbedBridge />
        <main className="px-5 py-5">{children}</main>
      </div>
    );

  return (
    <div
      data-compact={compact ? "" : undefined}
      className={cn(
        "min-h-screen transition-[padding] duration-200 ease-out print:pl-0",
        collapsed ? "lg:pl-[88px]" : "lg:pl-[276px]",
      )}
    >
      <PageFx pathname={pathname} />
      {/* v1.50: soft colour behind the sidebar, so its frosted glass has something to blur (like the login card). */}
      <div className={cn("sidebar-backdrop no-print pointer-events-none fixed z-0 hidden lg:block", collapsed && "is-collapsed")} aria-hidden="true" />
      {/* Mobile backdrop */}
      <div
        className={cn(
          "no-print fixed inset-0 z-30 bg-slate-900/40 transition-opacity duration-200 lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />
      <Sidebar
        brand={brand}
        nav={compact ? sectionNav(nav) : nav}
        pathname={pathname}
        unread={unread}
        open={open}
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
        onClose={() => setOpen(false)}
      />
      <Header
        pathname={pathname}
        user={user}
        unread={unread}
        onMenu={() => setOpen(true)}
        permissions={tour.permissions}
        compact={compact}
        today={today}
        todayAuto={!tour.pending && !mustChangePassword}
      />
      {mustChangePassword && (
        <div
          role="alert"
          className="no-print flex items-center justify-center gap-2 border-b border-warning/40 bg-warning/10 px-4 py-2 text-center text-sm font-medium text-warning sm:px-6"
        >
          <Icon name="lock" size={16} className="shrink-0" />
          คุณกำลังใช้รหัสผ่านชั่วคราว กรุณาตั้งรหัสผ่านใหม่ก่อนใช้งานส่วนอื่น
        </div>
      )}
      <main className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
        {compact && (
          // Tabs only where the nested menu is out of sight: phones and the folded sidebar.
          <div className={collapsed ? undefined : "lg:hidden"}>
            <SectionTabs nav={nav} pathname={pathname} />
          </div>
        )}
        {children}
      </main>
      <BackdateFocus />
      <PeekPanel />
      <CommandPalette nav={nav} permissions={tour.permissions} />
      <OnboardingTour {...tour} name={user.fullName} brand={brand.name} />
      {launch && (
        <LaunchIntro
          username={user.username}
          name={user.fullName}
          tasks={today.reduce((n, t) => n + t.count, 0)}
          version={launch.version}
          title={launch.title}
        />
      )}
    </div>
  );
}

function Sidebar({
  brand,
  nav,
  pathname,
  unread,
  open,
  collapsed,
  onToggleCollapsed,
  onClose,
}: {
  brand: { name: string; logoUrl: string | null };
  nav: NavItem[];
  pathname: string;
  unread: number;
  open: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onClose: () => void;
}) {
  // Folded only on desktop; the mobile drawer always shows labels.
  const fold = collapsed ? "lg:hidden" : "";
  // Sections opened by hand (v1.39); the section of the current page is always open. Remembered per browser.
  const [opened, setOpened] = useState<string[]>([]);
  useEffect(() => {
    try {
      setOpened(JSON.parse(localStorage.getItem("em-nav-open") ?? "[]"));
    } catch {}
  }, []);
  const toggleSection = (href: string) =>
    setOpened((o) => {
      const next = o.includes(href) ? o.filter((x) => x !== href) : [...o, href];
      try {
        localStorage.setItem("em-nav-open", JSON.stringify(next));
      } catch {}
      return next;
    });
  const current = navFor(pathname)?.href;
  // Consecutive items of the same group share one heading (menu order itself is unchanged).
  const groups = nav.reduce<{ group: NavGroup; items: NavItem[] }[]>(
    (acc, item) => {
      const last = acc[acc.length - 1];
      if (last && last.group === item.group) last.items.push(item);
      else acc.push({ group: item.group, items: [item] });
      return acc;
    },
    [],
  );
  const productLine =
    brand.name.trim().toLowerCase() === "equipmanage"
      ? "Asset · Inventory"
      : "EquipManage";

  return (
    <aside
      className={cn(
        "no-print sidebar-glass fixed bottom-3 left-3 top-3 z-40 flex w-[252px] flex-col overflow-hidden rounded-[22px] text-white transition-[transform,width] duration-200 ease-out lg:translate-x-0",
        collapsed && "lg:w-[64px]",
        open ? "translate-x-0" : "-translate-x-[calc(100%+1rem)]",
      )}
      aria-label="เมนูหลัก"
    >
      <div
        className={cn(
          "relative flex h-16 shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4",
          collapsed && "lg:justify-center lg:px-0",
        )}
      >
        <Link
          href="/dashboard"
          className="flex min-w-0 items-center gap-3"
          title={brand.name}
        >
          <Logo size={36} src={brand.logoUrl} />
          <span className={cn("min-w-0", fold)}>
            <span className="block truncate text-[15px] font-bold leading-tight tracking-tight text-white">
              {brand.name}
            </span>
            <span className="mt-0.5 block font-mono text-[10px] font-semibold uppercase leading-none tracking-[0.18em] text-sky-300">
              {productLine}
            </span>
          </span>
        </Link>
        <button
          onClick={onClose}
          className="rounded-md p-1.5 text-white/70 hover:bg-white/10 hover:text-white lg:hidden"
          aria-label="ปิดเมนู"
        >
          <Icon name="close" />
        </button>
        {/* Orange hairline under the brand block: the one accent the chrome carries. */}
        <span
          className="absolute -bottom-px left-4 h-px w-12 bg-sky-300/60"
          aria-hidden="true"
        />
      </div>

      <nav className="scroll-thin relative flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4 pt-3">
        {groups.map((g, gi) => (
          <div key={`${g.group}-${gi}`}>
            {/* Every group has a heading (v1.46: งาน · ทรัพย์สิน · เอกสาร …); the first sits right under the brand. */}
            {(collapsed ? (
                <>
                  <p className={cn("mb-1 truncate px-3 text-[11px] font-semibold tracking-wide text-white/45 lg:hidden", gi ? "mt-5" : "mt-1")}>
                    {NAV_GROUP_LABEL[g.group]}
                  </p>
                  {gi > 0 && (
                    <span
                      className="mx-auto my-3 hidden h-px w-8 bg-white/15 lg:block"
                      aria-hidden="true"
                    />
                  )}
                </>
              ) : (
                <p className={cn("mb-1 truncate px-3 text-[11px] font-semibold tracking-wide text-white/45", gi ? "mt-5" : "mt-1")}>
                  {NAV_GROUP_LABEL[g.group]}
                </p>
              ))}
            <ul className="space-y-1.5">
              {g.items.map((item) => {
                const active = item.match
                  ? navFor(pathname) != null &&
                    item.match.includes(navFor(pathname)!.href)
                  : (pathname === item.href ||
                      pathname.startsWith(item.href + "/")) &&
                    !g.items.some(
                      (o) =>
                        o.href.length > item.href.length &&
                        o.href.startsWith(item.href + "/") &&
                        (pathname === o.href ||
                          pathname.startsWith(o.href + "/")),
                    );
                const badge =
                  (item.href === "/notifications" ||
                    item.match?.includes("/notifications")) &&
                  unread > 0
                    ? unread > 99
                      ? "99+"
                      : String(unread)
                    : null;
                const kids = item.children;
                const expanded = !!kids && (active || opened.includes(item.href));
                return (
                  <li key={item.href}>
                    <div className="relative">
                    <Link
                      href={item.href}
                      aria-current={active && !kids ? "page" : undefined}
                      data-section-active={active && kids ? "" : undefined}
                      data-match={item.match?.join(" ")}
                      title={collapsed ? item.label : undefined}
                      className={cn(
                        "group relative flex h-10 items-center gap-3 rounded-xl px-2 text-[13.5px] transition-colors duration-150",
                        collapsed && "lg:justify-center lg:px-0",
                        kids && !collapsed && "pr-9",
                        active && !kids
                          ? "sidebar-tab -mr-3 font-semibold"
                          : active
                            ? "sidebar-pill bg-white/[0.14] font-semibold text-white"
                            : "sidebar-pill font-medium text-white/80 hover:text-white",
                        // Folded desktop sidebar: the pages are hidden, so the section itself carries the highlight.
                        active && kids && collapsed && "lg:bg-white lg:text-brand-ink",
                      )}
                    >
                      {/* Active rail on the sidebar edge; a short grey tick previews it on hover. */}
                      <span
                        className={cn(
                          "absolute -left-3 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full transition-[transform,background-color] duration-200",
                          "scale-y-0",
                        )}
                        aria-hidden="true"
                      />
                      <span
                        className={cn(
                          "icon-3d-stage relative flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors duration-150",
                          active && !kids
                            ? "text-brand"
                            : active
                              ? "text-sky-300"
                              : "text-white/65 group-hover:text-white",
                        )}
                      >
                        <Icon3D name={item.icon} size={17} />
                        {badge && collapsed && (
                          <span
                            className="absolute -right-0.5 -top-0.5 hidden h-2 w-2 rounded-full bg-brand ring-2 ring-panel lg:block"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                      <span
                        className={cn(
                          "flex-1 truncate transition-transform duration-200 ease-out group-hover:translate-x-0.5",
                          fold,
                        )}
                      >
                        {item.label}
                      </span>
                      {badge && (
                        <span
                          className={cn(
                            "min-w-[20px] rounded-full bg-sky-400 px-1.5 py-px text-center text-[10.5px] font-bold leading-4 text-slate-900",
                            fold,
                          )}
                          aria-label={`ยังไม่อ่าน ${badge}`}
                        >
                          {badge}
                        </span>
                      )}
                      {item.plannedIn && (
                        <span
                          className={cn(
                            "rounded bg-surface-2 px-1.5 text-[10px] text-muted",
                            fold,
                          )}
                          title={`เปิดใช้งานใน ${item.plannedIn}`}
                        >
                          {item.plannedIn}
                        </span>
                      )}
                    </Link>
                    {kids && !active && (
                      <button
                        type="button"
                        onClick={() => toggleSection(item.href)}
                        aria-expanded={expanded}
                        aria-label={(expanded ? "ซ่อน" : "แสดง") + "เมนูย่อย " + item.label}
                        className={cn(
                          "absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white",
                          fold,
                        )}
                      >
                        <Icon name="chevronRight" size={15} className={cn("transition-transform", expanded && "rotate-90")} />
                      </button>
                    )}
                    {kids && active && (
                      <span className={cn("pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rotate-90 text-white/60", fold)}>
                        <Icon name="chevronRight" size={15} />
                      </span>
                    )}
                    </div>
                    {kids && expanded && (
                      <ul className={cn("mb-1 ml-[21px] mt-1 space-y-1 border-l border-white/15 pl-2", fold)}>
                        {kids.map((k) => {
                          const on = current === k.href;
                          const kBadge = k.href === "/notifications" && unread > 0 ? (unread > 99 ? "99+" : String(unread)) : null;
                          return (
                            <li key={k.href}>
                              <Link
                                href={k.href}
                                aria-current={on ? "page" : undefined}
                                className={cn(
                                  "relative z-[1] flex h-8 items-center gap-2 rounded-lg px-2.5 text-[13px] transition-colors duration-150",
                                  on ? "sidebar-tab -mr-3 font-semibold" : "sidebar-sub text-white/70 hover:text-white",
                                )}
                              >
                                <span className="flex-1 truncate">{k.label}</span>
                                {kBadge && (
                                  <span
                                    className={cn(
                                      "min-w-[18px] rounded-full px-1.5 text-center text-[10px] font-bold leading-4",
                                      on ? "bg-brand text-white" : "bg-sky-400 text-slate-900",
                                    )}
                                  >
                                    {kBadge}
                                  </span>
                                )}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div
        className={cn(
          "flex h-12 shrink-0 items-center justify-between gap-2 border-t border-white/10 px-4",
          collapsed && "lg:justify-center lg:px-0",
        )}
      >
        <span
          className={cn(
            "flex items-center gap-2 font-mono text-[10.5px] text-white/55",
            fold,
          )}
        >
          <Link
            href="/changelog"
            title="ประวัติการอัปเดต"
            className="rounded border border-white/15 bg-white/10 px-1.5 py-px font-semibold text-white/80 transition-colors hover:border-white/40 hover:text-white"
          >
            v{APP_VERSION}
          </Link>
          EquipManage
        </span>
        <button
          onClick={onToggleCollapsed}
          className="hidden h-8 w-8 items-center justify-center rounded-lg border border-transparent text-white/60 transition-colors hover:border-white/15 hover:bg-white/10 hover:text-white lg:inline-flex"
          aria-label={collapsed ? "ขยายเมนู" : "ยุบเมนู"}
          title={collapsed ? "ขยายเมนู" : "ยุบเมนู"}
        >
          <Icon name={collapsed ? "chevronRight" : "chevronLeft"} size={16} />
        </button>
      </div>
    </aside>
  );
}

/** Named sub-sections (fixed path segments) that are not record detail pages. */
const SUB_PAGE_LABEL: Record<string, string> = {
  reorder: "สั่งซื้อจากของใกล้หมด",
  "bulk-edit": "แก้ไขหลายรายการ",
  approve: "อนุมัติหลายใบ",
  issue: "จ่ายของหลายใบเบิก",
  receive: "รับสินค้าหลายใบ",
  return: "รับคืนหลายรายการ",
  inspect: "ตรวจรับหลายใบ",
  status: "เปลี่ยนสถานะหลายชิ้น",
  drafts: "ยกเลิกใบร่าง",
  "print-many": "พิมพ์หลายใบ",
  templates: "ชุดเบิกประจำ",
  import: "นำเข้าจาก Excel",
  "master-data": "ข้อมูลพื้นฐาน",
  "document-codes": "รหัสเอกสาร",
  users: "ผู้ใช้งาน",
  roles: "บทบาทและสิทธิ์",
  backup: "สำรองและกู้คืนข้อมูล",
  "data-cleanup": "ลบข้อมูล",
  guide: "วิธีใช้งาน",
  manual: "คู่มือการใช้งาน",
  fuel: "บิลน้ำมัน",
};

/** Pages visited inside the app this tab session; > 1 means browser "back" stays in EquipManage. */
let inAppVisits = 0;

/** Parent of a page: /x/id/edit → /x/id, /x/id → /x, /x → /dashboard. */
function parentOf(pathname: string) {
  const parts = pathname.split("/").filter(Boolean);
  return parts.length > 1 ? "/" + parts.slice(0, -1).join("/") : "/dashboard";
}

function BackButton({ pathname }: { pathname: string }) {
  const router = useRouter();
  useEffect(() => {
    inAppVisits++;
  }, [pathname]);
  if (pathname === "/dashboard") return null;
  return (
    <button
      type="button"
      onClick={() => {
        // A full page load resets the counter, but a same-origin referrer still means "back" stays in the app.
        const cameFromApp =
          inAppVisits > 1 ||
          (document.referrer.startsWith(window.location.origin + "/") &&
            !document.referrer.includes("/login"));
        if (!cameFromApp) return router.push(parentOf(pathname));
        // History can point outside the app or be unavailable; if nothing changed shortly after, go to the parent page.
        const from = window.location.href;
        window.history.back();
        setTimeout(() => {
          if (window.location.href === from) router.push(parentOf(pathname));
        }, 400);
      }}
      className="group flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-line-strong bg-panel px-2.5 text-[13px] font-medium text-fg shadow-card transition-colors hover:border-brand/50 hover:bg-brand-soft active:scale-[0.98]"
      aria-label="ย้อนกลับ"
      title="ย้อนกลับ"
    >
      <Icon name="back" size={16} />
      <span className="hidden xl:inline">ย้อนกลับ</span>
    </button>
  );
}

interface Crumb {
  label: string;
  href?: string;
  icon?: string;
}

function crumbsFor(pathname: string): Crumb[] {
  const item = navFor(pathname);
  const home: Crumb = { label: "หน้าหลัก", href: "/dashboard", icon: "home" };
  if (pathname === "/search")
    return [home, { label: "ผลการค้นหา", icon: "search" }];
  if (pathname === "/profile")
    return [home, { label: "โปรไฟล์ของฉัน", icon: "user" }];
  if (!item) return [home];
  const rest = pathname.slice(item.href.length).split("/").filter(Boolean);
  if (item.href === "/dashboard")
    return [{ label: "Dashboard", icon: "dashboard" }];
  if (rest.length === 0) return [home, { label: item.label, icon: item.icon }];
  const sub =
    SUB_PAGE_LABEL[rest[0]] ??
    (rest[0] === "new"
      ? "เพิ่มข้อมูล"
      : rest.includes("edit")
        ? "แก้ไข"
        : rest.includes("return")
          ? "รับคืน"
          : "รายละเอียด");
  return [
    home,
    { label: item.label, href: item.href, icon: item.icon },
    { label: sub },
  ];
}

function Breadcrumbs({ pathname }: { pathname: string }) {
  const crumbs = crumbsFor(pathname);
  return (
    <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
      <ol className="flex min-w-0 items-center gap-1 text-[13.5px]">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li
              key={i}
              className={cn(
                "min-w-0 items-center gap-1",
                last ? "flex" : "hidden shrink-0 sm:flex",
              )}
            >
              {i > 0 && (
                <Icon
                  name="chevronRight"
                  size={14}
                  className="hidden shrink-0 text-muted/60 sm:block"
                />
              )}
              {c.href && !last ? (
                <Link
                  href={c.href}
                  className="flex items-center gap-1.5 rounded px-1 py-0.5 text-muted transition-colors hover:bg-surface-2 hover:text-fg"
                  title={c.label}
                >
                  {c.icon && <Icon name={c.icon} size={15} />}
                  <span
                    className={
                      c.icon === "home"
                        ? "sr-only"
                        : "hidden max-w-[12rem] truncate md:inline"
                    }
                  >
                    {c.label}
                  </span>
                </Link>
              ) : (
                <span
                  className="flex min-w-0 items-center gap-1.5 px-1 font-semibold text-fg"
                  aria-current="page"
                >
                  <span className="truncate text-[15px]">{c.label}</span>
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Global search. "/" or Ctrl+K focuses it from anywhere except while typing in another field. */
function SearchBox() {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // e.code keeps the shortcut working on the Thai keyboard layout too.
      const slash =
        (e.code === "Slash" || e.key === "/") &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey;
      const ctrlK = (e.ctrlKey || e.metaKey) && e.code === "KeyK";
      if (!slash && !ctrlK) return;
      const t = e.target as HTMLElement | null;
      if (
        slash &&
        t?.closest("input, textarea, select, [contenteditable='true']")
      )
        return;
      if (ctrlK) return; // handled by the command bar
      e.preventDefault();
      window.dispatchEvent(new Event("em-command"));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <form
      action="/search"
      method="get"
      role="search"
      className="hidden md:block"
    >
      <label className="relative block">
        <span className="sr-only">ค้นหา</span>
        <Icon
          name="search"
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
        />
        <input
          ref={ref}
          name="q"
          placeholder="ค้นหา หรือพิมพ์คำสั่ง…"
          readOnly
          onFocus={(e) => {
            e.currentTarget.blur();
            window.dispatchEvent(new Event("em-command"));
          }}
          className="input peer h-10 w-52 bg-surface pl-9 pr-9 focus:bg-panel xl:w-72 2xl:w-80"
        />
        <span
          className="kbd pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 peer-focus:opacity-0"
          aria-hidden="true"
          title="Ctrl+K หรือ / เพื่อเปิดแถบคำสั่ง"
        >
          Ctrl K
        </span>
      </label>
    </form>
  );
}

/** First letter for the avatar (skips Thai leading vowels เ แ โ ใ ไ so "เกียรติ" shows ก). */
const initialOf = (name: string) =>
  name.match(/[ก-ฮA-Za-z0-9]/)?.[0]?.toUpperCase() ?? "?";

function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-orange-400 to-orange-600 font-semibold text-white shadow-card ring-2 ring-panel"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
      aria-hidden="true"
    >
      {initialOf(name)}
    </span>
  );
}

function Header({
  pathname,
  user,
  unread,
  onMenu,
  permissions,
  compact,
  today,
  todayAuto,
}: {
  pathname: string;
  user: ShellUser;
  unread: number;
  onMenu: () => void;
  permissions: string[];
  compact: boolean;
  today: TodayTask[];
  todayAuto: boolean;
}) {
  // Once the page scrolls, the header turns frosted so content shows faintly through it.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header
      className={cn(
        "no-print sticky top-0 z-20 border-b transition-[background-color,box-shadow,border-color] duration-200 ease-out",
        scrolled
          ? "header-glass border-line/80"
          : "header-glass border-line/80",
      )}
    >
      <div className="flex h-16 items-center gap-2 px-4 sm:gap-3 sm:px-6 lg:px-8">
        <button
          onClick={onMenu}
          className="-ml-1 flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg lg:hidden"
          aria-label="เปิดเมนู"
        >
          <Icon name="menu" />
        </button>
        <BackButton pathname={pathname} />
        <Breadcrumbs pathname={pathname} />

        <SearchBox />
        <Link
          href="/search"
          className="group flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg md:hidden"
          aria-label="ค้นหา"
        >
          <Icon name="search" />
        </Link>

        <QuickCreate permissions={permissions} />
        <div className="flex items-center gap-0.5">
          {/* On phones the switch lives in Profile → เสียงตอบสนอง, to keep the header uncluttered. */}
          <PageGuideButton />
          <TodayTasks tasks={today} user={user.username} auto={todayAuto} />
          {!compact && <ThemeToggle />}
          {!compact && (
            <span className="hidden sm:block">
              <SoundToggle />
            </span>
          )}
          <NotificationChime unread={unread} />
          <NotificationRefresh unread={unread} />
          <Link
            href="/notifications"
            className={cn(
              "group relative flex h-9 w-9 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-brand",
            )}
            title="การแจ้งเตือน"
            aria-label={
              unread ? `การแจ้งเตือน ยังไม่อ่าน ${unread} รายการ` : "การแจ้งเตือน"
            }
          >
            <Icon name="bell" size={19} />
            {unread > 0 && (
              <span
                key={unread}
                className="animate-badge absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold leading-none text-white ring-2 ring-panel"
              >
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </Link>
        </div>
        <span
          className="mx-1 hidden h-7 w-px bg-line sm:block"
          aria-hidden="true"
        />
        <ProfileMenu user={user} compact={compact} />
      </div>
    </header>
  );
}

function ProfileMenu({
  user,
  compact,
}: {
  user: ShellUser;
  compact?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  async function logout() {
    setLoggingOut(true);
    try {
      await apiFetch("/api/auth/logout", { body: {} });
      router.replace("/login");
      router.refresh();
    } catch {
      toast({
        tone: "error",
        title: "ออกจากระบบไม่สำเร็จ",
        message: "กรุณาลองใหม่อีกครั้ง",
      });
      setLoggingOut(false);
    }
  }

  const item =
    "group flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors";
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex items-center gap-2.5 rounded-lg p-1 transition-colors hover:bg-surface-2 xl:pr-2",
          open && "bg-surface-2",
        )}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="เมนูผู้ใช้"
      >
        <Avatar name={user.fullName} size={34} />
        {/* Name and role from xl up; narrower screens keep the avatar so the breadcrumb has room. */}
        <span className="hidden text-left leading-tight xl:block">
          <span className="block max-w-[10rem] truncate text-[13px] font-semibold text-fg">
            {user.fullName}
          </span>
          <span className="block max-w-[10rem] truncate text-[11px] text-muted">
            {user.roleNames.join(", ")}
          </span>
        </span>
        <span
          className={cn(
            "hidden text-muted transition-transform duration-200 xl:block",
            open && "rotate-180",
          )}
        >
          <Icon name="chevronDown" size={14} />
        </span>
      </button>
      {open && (
        <>
          <div
            className="fixed inset-0 z-10"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div
            role="menu"
            className="animate-pop absolute right-0 z-20 mt-2 w-72 overflow-hidden rounded-lg border border-line bg-panel shadow-pop"
          >
            <div className="flex items-center gap-3 border-b border-line bg-surface px-4 py-3.5">
              <Avatar name={user.fullName} size={42} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-fg">
                  {user.fullName}
                </p>
                <p className="truncate font-mono text-[11.5px] text-muted">
                  @{user.username}
                </p>
              </div>
            </div>
            {user.roleNames.length > 0 && (
              <div className="flex flex-wrap gap-1.5 border-b border-line px-4 py-2.5">
                {user.roleNames.map((r) => (
                  <span
                    key={r}
                    className="rounded-md border border-brand/25 bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand"
                  >
                    {r}
                  </span>
                ))}
              </div>
            )}
            {compact && (
              <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2 text-[12.5px] text-muted">
                <span>โหมดกลางคืน · เสียงตอบสนอง</span>
                <span className="flex items-center gap-0.5">
                  <ThemeToggle />
                  <SoundToggle />
                </span>
              </div>
            )}
            <div className="p-1.5">
              <Link
                role="menuitem"
                href="/profile"
                onClick={() => setOpen(false)}
                className={cn(item, "text-fg hover:bg-brand-soft")}
              >
                <Icon
                  name="user"
                  size={16}
                  className="text-muted group-hover:text-brand"
                />{" "}
                โปรไฟล์และรหัสผ่าน
              </Link>
              <Link
                role="menuitem"
                href="/settings/manual"
                onClick={() => setOpen(false)}
                className={cn(item, "text-fg hover:bg-brand-soft")}
              >
                <Icon
                  name="book"
                  size={16}
                  className="text-muted group-hover:text-brand"
                />{" "}
                คู่มือการใช้งาน
              </Link>
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  setOpen(false);
                  startTour();
                }}
                className={cn(item, "text-fg hover:bg-brand-soft")}
              >
                <Icon
                  name="info"
                  size={16}
                  className="text-muted group-hover:text-brand"
                />{" "}
                ดูทัวร์แนะนำอีกครั้ง
              </button>
              <div className="my-1 h-px bg-line" />
              <button
                role="menuitem"
                onClick={logout}
                disabled={loggingOut}
                className={cn(
                  item,
                  "text-danger hover:bg-danger/5 disabled:opacity-60",
                )}
              >
                <Icon name="logout" size={16} />{" "}
                {loggingOut ? "กำลังออกจากระบบ…" : "ออกจากระบบ"}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Compact layout: the pages of the current menu section as tabs above the page (e.g. รถยนต์ = ทะเบียน · เบิกรถ · ค่าเสื่อม).
 * Nothing shows on a section with a single page.
 */
function SectionTabs({ nav, pathname }: { nav: NavItem[]; pathname: string }) {
  const current = navFor(pathname);
  const section =
    current &&
    sectionsFor(nav).find((s) => s.items.some((i) => i.href === current.href));
  // Settings pages have their own tab row; one row of tabs is enough there.
  if (!section || section.items.length < 2 || pathname.startsWith("/settings")) return null;
  return (
    <nav
      aria-label={`เมนู${section.label}`}
      className="no-print scroll-thin -mt-1 mb-4 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line"
    >
      {section.items.map((i) => {
        const on = i.href === current.href;
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "-mb-px flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-[13.5px] transition-colors",
              on
                ? "border-brand font-semibold text-fg"
                : "border-transparent text-muted hover:border-line-strong hover:text-fg",
            )}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
