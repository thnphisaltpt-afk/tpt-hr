import { redirect } from "next/navigation";

/** The old text-only guide was replaced by the illustrated manual; keep old links and bookmarks working. */
export default function GuidePage() {
  redirect("/settings/manual");
}
