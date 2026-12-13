import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { pollsAndLists } from "@/components/shell/nav";

export const dynamic = "force-dynamic";

/** Shared costs of their own are on the polls page (beside the polls and lists): its column there. */
export default async function CostsPage() {
  await requireUser();
  if (!pollsAndLists(getSettings().features)) notFound();
  redirect("/polls?kind=costs");
}
