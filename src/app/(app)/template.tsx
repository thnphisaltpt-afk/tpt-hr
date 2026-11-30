/** Re-mounts on every navigation, so each page settles in once (a short fade; off with prefers-reduced-motion). */
export default function AppTemplate({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="animate-enter">{children}</div>;
}
