"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AtSign, Ban, Check, Copy, KeyRound, LogOut, Mail, MailQuestion, Search, Timer, Trash2, UserPlus, UsersRound, X } from "lucide-react";
import type { AdminMember } from "@/lib/admin";
import type { AdminGroup } from "./SystemSections";
import type { Role } from "@/lib/types";
import { hourCycle } from "@/lib/clock";
import { useApp, useT, useToast } from "@/components/app/AppProvider";
import { UserChip } from "@/components/ui/Avatar";
import { Time } from "@/components/ui/Time";
import { Dropdown, Modal, useConfirm } from "@/components/ui/ui";
import { addMemberAction, approveAction, banAction, deleteMemberAction, logoutEverywhereAction, mailResetLinkAction, resetLinkAction, setEmailAction, setPasswordAction, setRoleAction, suspendAction } from "@/app/actions/admin";
import { addToGroupAction } from "@/app/actions/groups";

type Filter = "all" | "waiting" | "suspended" | "closed" | "staff";

/**
 * Everyone on the site, for its admins and moderators: letting them in, roles, suspending, closing. An
 * admin also sees each one's mail address, and can put them in a group.
 */
export function Members({ members, groups, base, focus, mail }: { members: AdminMember[]; groups: AdminGroup[]; base: string; focus?: number; mail: boolean }) {
  const { me } = useApp();
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>(members.some((m) => m.pending) ? "waiting" : "all");
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const [pwFor, setPwFor] = useState<AdminMember | null>(null);
  const [pw, setPw] = useState("");
  const [adding, setAdding] = useState(false);
  const blank = { username: "", name: "", role: "member" as Role, email: "", welcome: true };
  const [newUser, setNewUser] = useState(blank);
  // (with an address and mail set up, a welcome mail goes with a link to choose a password: asked, and whether it went)
  const welcome = mail && !!newUser.email.trim() && newUser.welcome;
  const [created, setCreated] = useState<{ username: string; password: string; email: string | null; asked: boolean; mailed: boolean } | null>(null);
  // (an admin gives someone an address, or changes it: theirs at once)
  const [mailFor, setMailFor] = useState<AdminMember | null>(null);
  const [address, setAddress] = useState("");
  const saveAddress = async (m: AdminMember, value: string) => {
    const r = await setEmailAction(m.id, value);
    if (!r.ok) {
      toast(r.error, { kind: "err" });
      return;
    }
    toast(r.data ? t("{name}'s address is {email} now.", { name: m.name, email: r.data }) : t("{name} has no mail address now.", { name: m.name }));
    setMailFor(null);
    router.refresh();
  };
  const [banFor, setBanFor] = useState<AdminMember | null>(null);
  const [reason, setReason] = useState("");
  // (by id: the member as the page has them now, their groups too, after each one added)
  const [groupsFor, setGroupsFor] = useState<number | null>(null);
  const { confirm, node } = useConfirm();
  const isAdmin = !!me?.isAdmin;
  const run = async (p: Promise<{ ok: boolean; error?: string }>, done?: string) => {
    const r = await p;
    if (!r.ok) toast(r.error ?? t("That didn't work."), { kind: "err" });
    else {
      if (done) toast(done);
      router.refresh();
    }
  };
  const now = Date.now();
  const list = members.filter((m) => {
    const s = q.toLowerCase();
    if (s && !m.name.toLowerCase().includes(s) && !m.username.toLowerCase().includes(s) && !m.email?.address.toLowerCase().includes(s)) return false;
    if (filter === "waiting") return m.pending || m.unconfirmed;
    if (filter === "suspended") return !!m.suspendedUntil && m.suspendedUntil > now;
    if (filter === "closed") return m.banned;
    if (filter === "staff") return m.role !== "member";
    return true;
  });
  const counts = {
    waiting: members.filter((m) => m.pending || m.unconfirmed).length,
    suspended: members.filter((m) => m.suspendedUntil && m.suspendedUntil > now).length,
    closed: members.filter((m) => m.banned).length,
  };
  return (
    <div className="stack">
      <div className="row wrap">
        <div className="chat-search" style={{ margin: 0, flex: "1 1 200px", maxWidth: 320 }}>
          <Search size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Find a member")} aria-label={t("Find a member")} />
        </div>
        <div className="pills scroll">
          {(
            [
              ["all", t("All · {n}", { n: members.length })],
              ["waiting", t("Waiting · {n}", { n: counts.waiting })],
              ["suspended", t("Suspended · {n}", { n: counts.suspended })],
              ["closed", t("Closed · {n}", { n: counts.closed })],
              ["staff", t("Admins & mods")],
            ] as [Filter, string][]
          ).map(([f, l]) => (
            <button key={f} type="button" className={`pill ${filter === f ? "active" : ""}`} onClick={() => setFilter(f)}>
              {l}
            </button>
          ))}
        </div>
        {isAdmin ? (
          <button type="button" className="btn btn-sm" onClick={() => setAdding(true)}>
            <UserPlus size={15} /> {t("Add a member")}
          </button>
        ) : null}
      </div>
      <div className="list inset admin-members">
        {list.map((m) => {
          const suspended = !!m.suspendedUntil && m.suspendedUntil > now;
          return (
            <div key={m.id} className={`list-row ${focus === m.id ? "unread" : ""}`} id={`member-${m.id}`}>
              <UserChip
                user={m}
                size={36}
                presence
                sub={
                  <>
                    @{m.username} · {t("joined")} <Time t={m.createdAt} mode="date" />
                    {m.invitedBy ? ` · ${t("invited by {name}", { name: m.invitedBy })}` : ""}
                    {m.email ? (
                      <span className="member-email mono">
                        {m.email.address}
                        {m.email.confirmed ? "" : ` (${t("not confirmed")})`}
                      </span>
                    ) : null}
                  </>
                }
              />
              <span className="spacer" />
              <span className="admin-member-meta tiny muted">
                {m.lastSeen ? <>{t("seen")} <Time t={m.lastSeen} /></> : t("never seen")}
                <br />
                {t("{posts} posts · {messages} messages", { posts: m.posts, messages: m.messages })}
              </span>
              {m.pending ? <span className="badge accent">{t("Waiting")}</span> : null}
              {m.unconfirmed ? (
                <span className="badge" title={t("Signed up, but hasn't clicked the link in the confirmation mail yet. Removed after a week if they don't.")}>
                  <MailQuestion size={11} /> {t("Unconfirmed")}
                </span>
              ) : null}
              {suspended ? (
                <span className="badge danger" title={t("Until {date}", { date: new Date(m.suspendedUntil!).toLocaleString(t.locale, { dateStyle: "medium", timeStyle: "short", ...hourCycle() }) })}>
                  <Timer size={11} /> {t("Suspended")}
                </span>
              ) : null}
              {m.banned ? <span className="badge danger">{t("Closed")}</span> : null}
              {m.pending || m.unconfirmed ? (
                <>
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    title={m.unconfirmed ? t("Let them in without confirming their address") : undefined}
                    onClick={() => run(approveAction(m.id, true), t("{name} is in.", { name: m.name }))}
                  >
                    <Check size={13} /> {t("Let in")}
                  </button>
                  <button type="button" className="btn btn-ghost btn-xs" onClick={() => confirm(t("Turn {name} away? Their account is deleted.", { name: m.name }), t("Turn away"), () => run(approveAction(m.id, false)))}>
                    <X size={13} /> {t("No")}
                  </button>
                </>
              ) : null}
              {isAdmin && m.id !== me?.id ? (
                <select className="select admin-role" value={m.role} onChange={(e) => run(setRoleAction(m.id, e.target.value as Role), t("Role changed."))} aria-label={t("{name}'s role", { name: m.name })}>
                  <option value="member">{t("Member")}</option>
                  <option value="moderator">{t("Moderator")}</option>
                  <option value="admin">{t("Admin")}</option>
                </select>
              ) : (
                <span className="badge">{t(m.role)}</span>
              )}
              {m.id !== me?.id ? (
                <Dropdown label={t("Manage")} button={<span className="small">⋯</span>}>
                  <div className="menu-label">{t("Suspend (can't log in)")}</div>
                  {[1, 7, 30].map((d) => (
                    <button key={d} type="button" className="menu-item" data-close onClick={() => run(suspendAction(m.id, d), t.n(d, "{name} is suspended for {n} day.", "{name} is suspended for {n} days.", { name: m.name }))}>
                      <Timer size={16} /> {t.n(d, "{n} day", "{n} days")}
                    </button>
                  ))}
                  {suspended ? (
                    <button type="button" className="menu-item" data-close onClick={() => run(suspendAction(m.id, null), t("Suspension lifted."))}>
                      <Check size={16} /> {t("Lift the suspension")}
                    </button>
                  ) : null}
                  <div className="menu-sep" />
                  {isAdmin && !m.pending && !m.unconfirmed && !m.banned ? (
                    <button type="button" className="menu-item" data-close onClick={() => setGroupsFor(m.id)}>
                      <UsersRound size={16} /> {t("Add to a group")}
                    </button>
                  ) : null}
                  {m.email ? (
                    <button type="button" className="menu-item" data-close onClick={() => navigator.clipboard?.writeText(m.email!.address).then(() => toast(t("Copied.")))}>
                      <Copy size={16} /> {t("Copy the mail address")}
                    </button>
                  ) : null}
                  {isAdmin && !m.unconfirmed ? (
                    <button
                      type="button"
                      className="menu-item"
                      data-close
                      onClick={() => {
                        setAddress(m.email?.address ?? "");
                        setMailFor(m);
                      }}
                    >
                      <AtSign size={16} /> {m.email ? t("Change the mail address") : t("Add a mail address")}
                    </button>
                  ) : null}
                  <button type="button" className="menu-item" data-close onClick={() => run(logoutEverywhereAction(m.id), t("Logged out everywhere."))}>
                    <LogOut size={16} /> {t("Log out everywhere")}
                  </button>
                  {isAdmin ? (
                    <>
                      <button
                        type="button"
                        className="menu-item"
                        data-close
                        onClick={async () => {
                          const r = await resetLinkAction(m.id);
                          if (r.ok) setLink({ name: m.name, url: `${base}/reset/${r.data}` });
                          else toast(r.error, { kind: "err" });
                        }}
                      >
                        <KeyRound size={16} /> {t("Password reset link")}
                      </button>
                      {mail && m.hasEmail ? (
                        <button
                          type="button"
                          className="menu-item"
                          data-close
                          onClick={async () => {
                            const r = await mailResetLinkAction(m.id);
                            if (r.ok) toast(t("A link for a new password is on its way to {name}'s confirmed address.", { name: m.name }));
                            else toast(r.error, { kind: "err" });
                          }}
                        >
                          <Mail size={16} /> {t("Mail a reset link")}
                        </button>
                      ) : null}
                      <button type="button" className="menu-item" data-close onClick={() => setPwFor(m)}>
                        <KeyRound size={16} /> {t("Set a password")}
                      </button>
                      <div className="menu-sep" />
                      {m.banned ? (
                        <button type="button" className="menu-item" data-close onClick={() => run(banAction(m.id, false, ""), t("Account opened again."))}>
                          <Check size={16} /> {t("Open the account again")}
                        </button>
                      ) : (
                        <button type="button" className="menu-item danger" data-close onClick={() => setBanFor(m)}>
                          <Ban size={16} /> {t("Close the account")}
                        </button>
                      )}
                      <button
                        type="button"
                        className="menu-item danger"
                        data-close
                        onClick={() => confirm(t("Delete {name} and everything they made? This can't be undone. (Closing the account keeps their posts.)", { name: m.name }), t("Delete"), () => run(deleteMemberAction(m.id), t("Deleted.")))}
                      >
                        <Trash2 size={16} /> {t("Delete for good")}
                      </button>
                    </>
                  ) : null}
                </Dropdown>
              ) : (
                <span className="badge accent">{t("You")}</span>
              )}
            </div>
          );
        })}
        {!list.length ? <div className="panel-body small muted" style={{ paddingTop: 14 }}>{t("Nobody here.")}</div> : null}
      </div>

      {link ? (
        <Modal title={t("A new password for {name}", { name: link.name })} onClose={() => setLink(null)}>
          <p className="small" style={{ marginTop: 0 }}>
            {t("Send them this link (it works once, for three days). Opening it lets them choose a new password.")}
          </p>
          <div className="input-group">
            <input className="input sm mono" value={link.url} readOnly onFocus={(e) => e.target.select()} />
            <button type="button" className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(link.url).then(() => toast(t("Copied.")))}>
              <Copy size={14} /> {t("Copy")}
            </button>
          </div>
        </Modal>
      ) : null}
      {pwFor ? (
        <Modal
          title={t("Set {name}'s password", { name: pwFor.name })}
          onClose={() => setPwFor(null)}
          footer={
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                await run(setPasswordAction(pwFor.id, pw), t("Password set. They've been logged out everywhere."));
                setPw("");
                setPwFor(null);
              }}
            >
              {t("Set it")}
            </button>
          }
        >
          <input className="input" type="text" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={t("At least 8 characters")} autoFocus />
        </Modal>
      ) : null}
      {banFor ? (
        <Modal
          title={t("Close {name}'s account?", { name: banFor.name })}
          onClose={() => setBanFor(null)}
          footer={
            <button
              type="button"
              className="btn btn-danger"
              onClick={async () => {
                await run(banAction(banFor.id, true, reason), t("Account closed."));
                setReason("");
                setBanFor(null);
              }}
            >
              {t("Close it")}
            </button>
          }
        >
          <p className="small" style={{ marginTop: 0 }}>
            {t("They can't log in any more; what they wrote stays. You can open it again later.")}
          </p>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("Why (they see this when they try to log in)")} maxLength={200} />
        </Modal>
      ) : null}
      {mailFor ? (
        <Modal
          title={t("{name}'s mail address", { name: mailFor.name })}
          onClose={() => setMailFor(null)}
          footer={
            <>
              {mailFor.email ? (
                <button type="button" className="btn btn-ghost" onClick={() => saveAddress(mailFor, "")}>
                  {t("Remove the address")}
                </button>
              ) : null}
              <button type="button" className="btn btn-primary" onClick={() => saveAddress(mailFor, address)}>
                {t("Save")}
              </button>
            </>
          }
        >
          <div className="stack">
            <input className="input" type="email" value={address} onChange={(e) => setAddress(e.target.value)} onKeyDown={(e) => e.key === "Enter" && saveAddress(mailFor, address)} placeholder={t("Email address")} aria-label={t("Email address")} autoCapitalize="none" autoFocus />
            <p className="hint" style={{ margin: 0 }}>
              {t("It's theirs at once, as confirmed, without a mail to click: new passwords and the notifications they choose by mail go there.")}
            </p>
          </div>
        </Modal>
      ) : null}
      {groupsFor ? <AddToGroups m={members.find((x) => x.id === groupsFor)!} groups={groups} onClose={() => setGroupsFor(null)} /> : null}
      {adding ? (
        <Modal
          title={t("Add a member")}
          onClose={() => {
            setAdding(false);
            setCreated(null);
            setNewUser(blank);
          }}
          footer={
            created ? null : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  const r = await addMemberAction(newUser.username, newUser.name, newUser.role, newUser.email, welcome);
                  if (r.ok) {
                    setCreated({ username: newUser.username, ...r.data, asked: welcome });
                    router.refresh();
                  } else toast(r.error, { kind: "err" });
                }}
              >
                {t("Make the account")}
              </button>
            )
          }
        >
          {created ? (
            <div className="stack small">
              <p style={{ margin: 0 }}>
                {created.mailed
                  ? t("Done. A welcome mail with their username and a link to choose a password is on its way to {email}. If it doesn't come, give them these:", { email: created.email! })
                  : created.asked
                    ? t("The account is made, but the welcome mail couldn't be sent (see Admin → Mail). Give them these instead:")
                    : t("Done. Give them these (they can change the password under Settings → Account):")}
              </p>
              <div className="inset panel-pad-sm mono">
                {base}/login
                <br />
                {t("username: {username}", { username: created.username })}
                <br />
                {t("password: {password}", { password: created.password })}
              </div>
              <button type="button" className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => navigator.clipboard?.writeText(`${base}/login\n${t("username: {username}", { username: created.username })}\n${t("password: {password}", { password: created.password })}`).then(() => toast(t("Copied.")))}>
                <Copy size={14} /> {t("Copy")}
              </button>
            </div>
          ) : (
            <div className="stack">
              <div className="field">
                <label>{t("Username")}</label>
                <input className="input" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} maxLength={24} autoCapitalize="none" autoFocus />
              </div>
              <div className="field">
                <label>
                  {t("Alias")} <span className="muted">({t("optional")})</span>
                </label>
                <input className="input" value={newUser.name} onChange={(e) => setNewUser({ ...newUser, name: e.target.value })} maxLength={40} placeholder={newUser.username} />
              </div>
              <div className="field">
                <label>
                  {t("Email address")} <span className="muted">({t("optional")})</span>
                </label>
                <input className="input" type="email" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} autoCapitalize="none" />
              </div>
              {mail && newUser.email.trim() ? (
                <label className="check">
                  <input type="checkbox" checked={newUser.welcome} onChange={(e) => setNewUser({ ...newUser, welcome: e.target.checked })} /> {t("Mail them a welcome, with a link to choose their password")}
                </label>
              ) : null}
              <div className="field">
                <label>{t("Role")}</label>
                <select className="select" value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value as Role })}>
                  <option value="member">{t("Member")}</option>
                  <option value="moderator">{t("Moderator")}</option>
                  <option value="admin">{t("Admin")}</option>
                </select>
              </div>
              <p className="hint" style={{ margin: 0 }}>
                {welcome ? t("They choose their password with the link in the mail (it works for a week). One is made up for them as well, shown to you once, in case the mail doesn't come.") : t("A password is made up for them; you'll see it once. (An invite link is usually nicer: they choose their own.)")}
              </p>
            </div>
          )}
        </Modal>
      ) : null}
      {node}
    </div>
  );
}

/** One member, and the site's groups: those they're in, and the others to put them in with a click. */
function AddToGroups({ m, groups, onClose }: { m: AdminMember; groups: AdminGroup[]; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const mine = new Set(m.groups ?? []);
  const add = async (g: AdminGroup) => {
    setBusy(g.id);
    const r = await addToGroupAction(g.id, [m.id]);
    setBusy(null);
    if (!r.ok) return toast(r.error, { kind: "err" });
    toast(t("{name} is in {group} now.", { name: m.name, group: g.name }));
    router.refresh();
  };
  return (
    <Modal title={t("Add {name} to a group", { name: m.name })} onClose={onClose}>
      <p className="small muted" style={{ marginTop: 0 }}>
        {t("They're in at once, without an invitation to answer, and they hear of it.")}
      </p>
      {groups.length ? (
        <div className="list inset picker-list">
          {groups.map((g) => (
            <div key={g.id} className="list-row">
              <span className="grow" style={{ minWidth: 0 }}>
                <b className="ellipsis" style={{ display: "block" }}>
                  {g.name}
                </b>
                <span className="tiny muted">{t.n(g.members, "{n} member", "{n} members")}</span>
              </span>
              {mine.has(g.id) ? (
                <span className="badge">
                  <Check size={11} /> {t("In it")}
                </span>
              ) : (
                <button type="button" className={`btn btn-sm ${busy === g.id ? "loading" : ""}`} disabled={busy !== null} onClick={() => add(g)}>
                  <UserPlus size={14} /> {t("Add")}
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="small muted">{t("No groups yet")}</p>
      )}
    </Modal>
  );
}
