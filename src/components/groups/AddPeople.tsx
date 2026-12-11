"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { MemberEmail } from "@/lib/admin";
import { useMe, useT, useToast } from "@/components/app/AppProvider";
import { PeoplePicker } from "@/components/ui/PeoplePicker";
import { memberEmailsAction } from "@/app/actions/admin";
import { addToGroupAction } from "@/app/actions/groups";

/**
 * Putting people straight into a group (its admins, or the site's): pick them, and they're in, without
 * an invitation to answer. The site's admins see each one's mail address too, to tell them apart.
 */
export function AddPeople({ groupId, groupName, exclude, onClose }: { groupId: number; groupName: string; exclude: number[]; onClose: () => void }) {
  const me = useMe();
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const [emails, setEmails] = useState<Record<number, MemberEmail>>();
  useEffect(() => {
    if (!me?.isAdmin) return;
    memberEmailsAction().then((r) => {
      if (r.ok) setEmails(r.data);
    });
  }, [me?.isAdmin]);
  return (
    <PeoplePicker
      title={t("Add to {name}", { name: groupName })}
      exclude={exclude}
      confirm={t("Add")}
      emails={emails}
      onClose={onClose}
      onDone={async (ids) => {
        const r = await addToGroupAction(groupId, ids);
        if (!r.ok) return toast(r.error, { kind: "err" });
        toast(r.data ? t.n(r.data, "Added {n} person.", "Added {n} people.") : t("They're already in."));
        onClose();
        router.refresh();
      }}
    />
  );
}
