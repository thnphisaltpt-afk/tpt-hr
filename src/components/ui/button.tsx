import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cn } from "./cn";
import { Spinner } from "./spinner";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

const VARIANTS: Record<Variant, string> = {
  primary: "border border-brand-hover bg-brand text-on-brand font-semibold shadow-[inset_0_1px_0_rgb(255_255_255/0.2)] hover:bg-brand-hover",
  secondary: "border border-line-strong bg-panel text-fg font-medium hover:bg-surface",
  ghost: "text-muted font-medium hover:bg-surface-2 hover:text-fg",
  danger: "border border-danger bg-transparent text-danger font-semibold hover:bg-danger hover:text-white",
};
const SIZES: Record<Size, string> = { sm: "h-[30px] px-2.5 text-[12.5px] gap-1.5", md: "h-9 px-3.5 text-[13.5px] gap-2" };

/** Press feedback: a slight scale-down on click (transform only, so layout never moves). */
export const buttonClass = (variant: Variant = "primary", size: Size = "md", extra?: string) =>
  cn(
    "btn-ripple group relative inline-flex items-center justify-center overflow-hidden rounded whitespace-nowrap select-none transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100",
    VARIANTS[variant],
    SIZES[size],
    extra,
  );

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
  variant?: Variant;
  size?: Size;
  /** Shows a spinner and disables the button — prevents double submit (SRS 20.4). */
  loading?: boolean;
}

export function Button({ variant, size, loading, disabled, className, children, type = "button", ...rest }: ButtonProps) {
  return (
    <button type={type} className={buttonClass(variant, size, className)} disabled={disabled || loading} aria-busy={loading} {...rest}>
      {loading && <Spinner size={14} />}
      {children}
    </button>
  );
}

export function ButtonLink({
  href,
  variant,
  size,
  className,
  children,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={buttonClass(variant, size, className)}>
      {children}
    </Link>
  );
}
