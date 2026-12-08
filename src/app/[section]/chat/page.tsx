import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { sectionFor, sectionParts } from "@/lib/sections";

export const dynamic = "force-dynamic";

/** The section's chat opens on its first room (the group's own). */
export default async function SectionChatIndex({ params }: { params: Promise<{ section: string }> }) {
  const u = await requireUser();
  // (the layout says 404 too, but a page runs beside it)
  const g = sectionFor(u, (await params).section);
  if (!g) notFound();
  const first = sectionParts(u, g).rooms[0];
  if (!first) notFound();
  redirect(`/${g.section}/chat/${first.id}`);
}
