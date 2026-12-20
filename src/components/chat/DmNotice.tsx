"use client";

import { useLive, useT, useToast } from "@/components/app/AppProvider";

/**
 * A direct message while you're somewhere else on the site: who wrote and the start of it, a press
 * opens the conversation (in the conversation itself it's just there; a muted one stays quiet). Out
 * of sight, the push notification says it instead.
 */
export function DmNotice() {
  const t = useT();
  const toast = useToast();
  useLive("unread", (d) => {
    const e = d as { room: number; new?: boolean; quiet?: boolean; dm?: { from: string; text: string } };
    if (!e.new || e.quiet || !e.dm || document.visibilityState !== "visible") return;
    toast(e.dm.text || t("Sent you a picture"), { kind: "dm", title: e.dm.from, href: `/chat/${e.room}` });
  });
  return null;
}
