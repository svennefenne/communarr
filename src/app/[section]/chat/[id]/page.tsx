import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { canManage, members, messages, readMarks, roomInfo } from "@/lib/chat";
import { sectionFor, sectionParts } from "@/lib/sections";
import { ChatRoom } from "@/components/chat/ChatRoom";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ section: string; id: string }> }) {
  const u = await requireUser();
  const p = await params;
  const g = sectionFor(u, p.section);
  const r = g ? sectionParts(u, g).rooms.find((x) => x.id === Number(p.id)) : null;
  return { title: r && g ? `${roomInfo(u, r).name} · ${g.name}` : g?.name };
}

/** One of the section's rooms, as it is in Chat. */
export default async function SectionRoom({ params, searchParams }: { params: Promise<{ section: string; id: string }>; searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser();
  const p = await params;
  // (the layout says 404 too, but a page runs beside it)
  const g = sectionFor(u, p.section);
  if (!g) notFound();
  const r = sectionParts(u, g).rooms.find((x) => x.id === Number(p.id));
  if (!r) notFound();
  const { m } = await searchParams;
  const me = db().prepare("select role, last_read_id from room_members where room_id = ? and user_id = ?").get(r.id, u.id) as { role: string; last_read_id: number } | undefined;
  return (
    <ChatRoom
      key={r.id}
      info={roomInfo(u, r)}
      initial={messages(u, r.id, m ? { around: Number(m) } : {})}
      members={members(r.id)}
      reads={readMarks(r.id)}
      lastRead={me?.last_read_id ?? 0}
      canManage={canManage(u, r)}
      isOwner={me?.role === "owner"}
      base={`/${g.section}/chat`}
    />
  );
}
