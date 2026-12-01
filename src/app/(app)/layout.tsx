import { AppShell } from "@/components/layout/app-shell";
import { SamePageLinks } from "@/components/same-page-links";
import { TOUR_UPDATED_AT } from "@/lib/tour";
import { NAV } from "@/components/layout/nav";
import { requireActor } from "@/lib/auth/current";
import { can } from "@/lib/authz";
import { getBranding } from "@/lib/branding";
import { DEFAULT_ROLES } from "@/lib/permissions";
import { unreadCount } from "@/services/notification";
import { prisma } from "@/lib/db";
import { compactUi } from "@/lib/ui-mode";
import { todayTasks } from "@/services/today";
import { RELEASES } from "@/lib/version";
import { UpdateBanner } from "@/components/layout/update-banner";
import { LiveSync } from "@/components/live-sync";
import { changeStamp } from "@/services/changes";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const actor = await requireActor();
  // Hide menu entries the user cannot use; every page and API still checks permissions itself.
  const nav = NAV.filter((n) => !n.permission || can(actor, n.permission));
  const roleNames = actor.roles.map((r) => DEFAULT_ROLES[r]?.name ?? r);
  const [unread, brand, me, today, live] = await Promise.all([
    unreadCount(actor),
    getBranding(),
    prisma.user.findUnique({
      where: { id: actor.id },
      select: { tourSeenAt: true },
    }),
    todayTasks(actor),
    // The change marker as of this render: the poller compares against what this page actually shows.
    changeStamp(actor),
  ]);
  const tour = {
    pending:
      (!me?.tourSeenAt || me.tourSeenAt < TOUR_UPDATED_AT) &&
      !actor.mustChangePassword,
    permissions: [...actor.permissions],
    navHrefs: nav.map((n) => n.href),
  };

  return (
    <>
    <SamePageLinks />
    <LiveSync stamp={live.stamp} />
    <AppShell
      brand={brand}
      nav={nav}
      unread={unread}
      mustChangePassword={!!actor.mustChangePassword}
      user={{ fullName: actor.fullName, username: actor.username, roleNames }}
      tour={tour}
      today={today}
      compact={compactUi()}
      launch={{ version: RELEASES[0].version, title: RELEASES[0].title }}
    >
      {can(actor, "settings:manage") && <UpdateBanner />}
      {children}
    </AppShell>
    </>
  );
}
