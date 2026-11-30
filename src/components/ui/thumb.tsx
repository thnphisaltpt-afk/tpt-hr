import { Icon } from "./icon";
import { cn } from "./cn";

/** Small square image from an attachment id, with a placeholder (`icon`) when there is none. */
export function Thumb({
  attachmentId,
  alt,
  size = 40,
  icon = "equipment",
  className,
}: {
  attachmentId?: string | null;
  alt: string;
  size?: number;
  icon?: string;
  className?: string;
}) {
  const box = { width: size, height: size };
  if (!attachmentId) {
    return (
      <span style={box} className={cn("flex shrink-0 items-center justify-center rounded-md border border-line bg-surface text-muted", className)} title="ไม่มีรูปภาพ">
        <Icon name={icon} size={Math.round(size * 0.45)} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- served by our permission-checked API, not optimisable
    <img src={`/api/attachments/${attachmentId}`} alt={alt} style={box} loading="lazy" className={cn("shrink-0 rounded-md border border-line object-cover", className)} />
  );
}
