import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { sectionFor } from "@/lib/sections";
import { MentionScope } from "@/components/editor/mentionScope";
import { memberIdsOf } from "@/lib/groups";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }) {
  const u = await requireUser();
  const g = sectionFor(u, (await params).section);
  return g ? { title: g.name } : {};
}

/** A group's own section (sections.ts): only for its members. Anything else at the top level isn't a page. */
export default async function SectionLayout({ params, children }: { params: Promise<{ section: string }>; children: React.ReactNode }) {
  const u = await requireUser();
  const g = sectionFor(u, (await params).section);
  if (!g) notFound();
  return (
    <MentionScope ids={memberIdsOf(g.id)} label="In the group">
      {children}
    </MentionScope>
  );
}
