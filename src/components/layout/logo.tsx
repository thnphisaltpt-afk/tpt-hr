/** The website logo from Settings, or the "HR" mark when none is set. */
export function Logo({
  size = 40,
  src,
}: {
  size?: number;
  src?: string | null;
}) {
  if (src)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        className="shrink-0 rounded-md object-contain"
        style={{ width: size, height: size }}
      />
    );
  return (
    <span
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-gradient-to-br from-orange-400 via-brand to-orange-600 font-bold tracking-tight text-on-brand shadow-brand"
      style={{ width: size, height: size, fontSize: size * 0.4 }}
      aria-hidden="true"
    >
      {/* A machined bevel: light top edge, darker lower corner. */}
      <span className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/20 to-transparent" />
      <span className="relative">HR</span>
    </span>
  );
}
