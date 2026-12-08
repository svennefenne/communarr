"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { HandCoins, Images, LayoutGrid, MessagesSquare } from "lucide-react";
import type { ChatMessage, RoomInfo } from "@/lib/chatTypes";
import { useApp, useLive, useT } from "@/components/app/AppProvider";
import { useVoice } from "@/components/voice/VoiceProvider";
import { VoicePanel } from "@/components/voice/VoiceDock";
import { useChatUi } from "@/components/chat/ChatShell";
import { Row } from "@/components/chat/ChatSidebar";
import { useRoomMenu, useVoiceLook } from "@/components/chat/chatMenus";
import { useTyping } from "@/components/chat/useTyping";
import { sectionRoomsAction } from "@/app/actions/sections";

/**
 * A section's chats beside the open one, as a Discord server's channels: the section's name at the
 * top (back to its front, its photos, its forum, its shared costs), then its rooms, with who's talking in each.
 */
export function SectionChatSide({ address, name, avatar, color, forum, initial }: { address: string; name: string; avatar: string | null; color: string; forum: boolean; initial: RoomInfo[] }) {
  const t = useT();
  const { counts } = useApp();
  const v = useVoice();
  const typing = useTyping();
  const look = useVoiceLook();
  const roomMenu = useRoomMenu();
  const pathname = usePathname();
  const ui = useChatUi();
  const [rooms, setList] = useState(initial);
  const base = `/${address}`;
  const activeId = Number(pathname.match(/\/chat\/(\d+)/)?.[1]) || 0;

  const refresh = useCallback(async () => {
    const r = await sectionRoomsAction(address);
    if (r.ok) setList(r.data);
  }, [address]);
  useLive("rooms", () => void refresh());
  useLive("msg", (d) => {
    const { room, message } = d as { room: number; message: ChatMessage };
    setList((x) => x.map((r) => (r.id === room ? { ...r, lastMessageAt: message.createdAt, lastMessage: { author: message.author?.name ?? "", text: message.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || t("📷 Picture") } } : r)));
  });
  // (the room's members and menus elsewhere know the rooms' names)
  const { setRooms } = ui;
  useEffect(() => {
    setRooms(rooms);
  }, [rooms, setRooms]);

  const inRoom = activeId > 0;
  const panel = look === "list" && v.room != null && (!ui.phone || !inRoom);
  return (
    <aside className="panel chat-side sec-chat-side" style={{ ["--gc" as string]: color }}>
      <div className="sec-side-head">
        <Link href={base} className="sec-side-name">
          <span className="group-avatar" style={{ backgroundImage: avatar ? `url("${avatar}")` : undefined }} aria-hidden>
            {avatar ? "" : name.slice(0, 1)}
          </span>
          <b className="ellipsis">{name}</b>
        </Link>
        <nav className="sec-side-tabs" aria-label={name}>
          <Link href={base} title={t("Overview")} aria-label={t("Overview")}>
            <LayoutGrid size={16} />
          </Link>
          <Link href={`${base}/photos`} title={t("Photos")} aria-label={t("Photos")}>
            <Images size={16} />
          </Link>
          {forum ? (
            <Link href={`${base}/forum`} title={t("Forum")} aria-label={t("Forum")}>
              <MessagesSquare size={16} />
            </Link>
          ) : null}
          <Link href={`${base}/costs`} title={t("Shared costs")} aria-label={t("Shared costs")}>
            <HandCoins size={16} />
          </Link>
        </nav>
      </div>
      <div className="chat-side-scroll">
        <div className="menu-label chat-section">{t("Chats")}</div>
        {rooms.map((r) => (
          <Row key={r.id} r={r} base={`${base}/chat`} typers={typing.get(r.id)} active={r.id === activeId} unread={counts.rooms[r.id] ?? 0} look={look} roomMenu={roomMenu} onChanged={refresh} />
        ))}
        <Link href="/chat" className="tiny muted sec-all-chats">
          {t("All chats")} →
        </Link>
      </div>
      {panel ? <VoicePanel /> : null}
    </aside>
  );
}
