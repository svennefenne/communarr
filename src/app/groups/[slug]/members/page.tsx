import { requireUser } from "@/lib/auth";
import { memberEmails } from "@/lib/admin";
import { canManageGroup, canReadGroup, groupMembers, groupRequests, groupRole, groupRow } from "@/lib/groups";
import { GroupMembers } from "@/components/groups/GroupMembers";
import { GroupColumns } from "@/components/groups/GroupColumns";

export const dynamic = "force-dynamic";

export default async function GroupMembersPage({ params }: { params: Promise<{ slug: string }> }) {
  const u = await requireUser();
  const g = groupRow(decodeURIComponent((await params).slug));
  if (!g || !canReadGroup(u, g)) return null;
  const manage = canManageGroup(u, g);
  const members = groupMembers(g.id);
  const requests = manage ? groupRequests(g.id) : [];
  // (their addresses: to the site's admins only, and only those listed here)
  const all = u.isAdmin ? memberEmails() : null;
  const emails = all ? Object.fromEntries([...members, ...requests].flatMap((m) => (all[m.user.id] ? [[m.user.id, all[m.user.id]!]] : []))) : undefined;
  return (
    // (the side column leaves its members out here: they're all listed)
    <GroupColumns u={u} g={g} members={false}>
      <GroupMembers groupId={g.id} groupName={g.name} members={members} requests={requests} canManage={manage} canAdd={u.isAdmin} isOwner={groupRole(g.id, u.id) === "owner" || u.isAdmin} emails={emails} />
    </GroupColumns>
  );
}
