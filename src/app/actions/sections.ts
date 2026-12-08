"use server";

import { revalidatePath } from "next/cache";
import { act } from "@/lib/act";
import { UserError } from "@/lib/errors";
import { groupRow } from "@/lib/groups";
import { roomInfo } from "@/lib/chat";
import { sectionFor, sectionParts, setSection, type SectionLinks } from "@/lib/sections";

/** Group settings → Section (site admins): the group as a section of its own, who sees it (only the admins, to try it out, or its members), and what else it gathers */
export async function setSectionAction(groupId: number, on: boolean, links: SectionLinks, open?: boolean) {
  return act((u) => {
    const address = setSection(u, groupId, { on, links, open });
    const g = groupRow(groupId);
    if (g) revalidatePath(`/groups/${g.slug}`, "layout");
    if (address) revalidatePath(`/${address}`, "layout");
    return address;
  });
}

/** A section's chats, as its chat list shows them (again, after something changed) */
export async function sectionRoomsAction(address: string) {
  return act((u) => {
    const g = sectionFor(u, address);
    if (!g) throw new UserError("That's gone.");
    return sectionParts(u, g).rooms.map((r) => roomInfo(u, r));
  });
}
