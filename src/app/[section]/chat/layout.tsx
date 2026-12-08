import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { roomInfo } from "@/lib/chat";
import { CHAT_UI_COOKIE, readChatUi } from "@/lib/chatTypes";
import { getSettings } from "@/lib/settings";
import { sectionFor, sectionParts } from "@/lib/sections";
import { ChatShell } from "@/components/chat/ChatShell";
import { SectionChatSide } from "@/components/sections/SectionChatSide";

export const dynamic = "force-dynamic";

/** A section's chat: its rooms beside the open one, as the chat has them (the same rooms: they're in Chat too). */
export default async function SectionChatLayout({ params, children }: { params: Promise<{ section: string }>; children: React.ReactNode }) {
  const u = await requireUser();
  const g = sectionFor(u, (await params).section);
  const s = getSettings();
  if (!g || !s.features.chat) notFound();
  const parts = sectionParts(u, g);
  if (!parts.rooms.length) notFound();
  return (
    <ChatShell initial={readChatUi((await cookies()).get(CHAT_UI_COOKIE)?.value)}>
      <SectionChatSide address={g.section!} name={g.name} avatar={g.avatar} color={g.color || "#2f7088"} forum={s.features.forum && parts.categories.length > 0} initial={parts.rooms.map((r) => roomInfo(u, r))} />
      {children}
    </ChatShell>
  );
}
