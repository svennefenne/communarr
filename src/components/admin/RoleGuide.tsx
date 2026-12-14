import { Check, Minus, ShieldCheck, ShieldHalf, UserRound, UsersRound } from "lucide-react";
import type { requestT } from "@/lib/t";
import type { Role } from "@/lib/types";

type T = Awaited<ReturnType<typeof requestT>>;

/**
 * What each role may do and may not, beside the Admin page (and folded into Members where there's no
 * room beside it). Written from what the code allows: change one, change the other.
 */
export function RoleGuide({ t, mine }: { t: T; mine: Role }) {
  const roles: { role: Role; icon: React.ReactNode; lead: string; can: string[]; cannot: string[] }[] = [
    {
      role: "admin",
      icon: <ShieldCheck size={16} aria-hidden />,
      lead: t("Runs the whole site."),
      can: [
        t("All a moderator can"),
        t("Give and take roles, add members, set their address and password, make reset links"),
        t("Close and delete accounts"),
        t("Invites and how people join; read the feedback"),
        t("Every setting: name, texts, look, front page, features and permissions, notifications, sounds, mail, backup"),
        t("Join and run every group, make one a section; archive and delete chat rooms"),
        t("See sections before they're opened, and the groups' shared costs"),
      ],
      cannot: [t("Read private chat rooms or direct messages they aren't in"), t("See someone else's private shared costs"), t("Stop being admin while the only one")],
    },
    {
      role: "moderator",
      icon: <ShieldHalf size={16} aria-hidden />,
      lead: t("Keeps order among posts and people."),
      can: [
        t("Let in new members waiting to be approved"),
        t("Suspend members for a while, and log them out everywhere"),
        t("Deal with reports"),
        t("Delete others' posts, comments and chat messages; pin posts and events"),
        t("Change, close and delete others' polls, lists and events, and edit their forum posts"),
        t("Lock, move and merge forum threads; run the forum categories and emoji"),
        t("Write news posts"),
        t("Send mailings: news by mail to everyone in a group"),
        t("Read every group, private and secret ones too"),
        t("Start what's kept to moderators under Features & permissions"),
      ],
      cannot: [t("Change roles, or close or delete accounts"), t("Suspend or log out admins"), t("See members' mail addresses"), t("Change the site's settings, invites, mail or backup"), t("Read private chat rooms or direct messages they aren't in")],
    },
    {
      role: "member",
      icon: <UserRound size={16} aria-hidden />,
      lead: t("An ordinary account."),
      can: [
        t("Post in the feed, the forum and the chat; comment and react"),
        t("Start groups, chat rooms, events, polls, lists, shared costs and emoji, where that isn't kept to moderators"),
        t("Change and delete what they made themselves"),
        t("Report things and send feedback"),
      ],
      cannot: [t("See secret groups, or read private ones, they aren't in"), t("Change or delete others' things, outside groups and rooms they run"), t("Send mailings to a group, even one they run")],
    },
  ];
  return (
    <div className="role-guide">
      {roles.map((r) => (
        <section key={r.role} className={`role-card ${r.role === mine ? "mine" : ""}`} aria-labelledby={`role-${r.role}`}>
          <h3 id={`role-${r.role}`}>
            {r.icon}
            <span className="role-name">{t(r.role)}</span>
            {r.role === mine ? <span className="role-tag">{t("you")}</span> : null}
          </h3>
          <p className="small muted">{r.lead}</p>
          <p className="role-sub">{t("Can")}</p>
          <ul className="role-can">
            {r.can.map((x) => (
              <li key={x}>
                <Check size={14} aria-hidden />
                <span>{x}</span>
              </li>
            ))}
          </ul>
          <p className="role-sub">{t("Can't")}</p>
          <ul className="role-cannot">
            {r.cannot.map((x) => (
              <li key={x}>
                <Minus size={14} aria-hidden />
                <span>{x}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section className="role-card" aria-labelledby="role-groups">
        <h3 id="role-groups">
          <UsersRound size={16} aria-hidden />
          <span>{t("In groups and chat rooms")}</span>
        </h3>
        <p className="small muted">{t("They have roles of their own, whatever someone is on the site.")}</p>
        <ul className="role-can">
          <li>
            <Check size={14} aria-hidden />
            <span>{t("Owner: everything in it, and may delete it or hand it over")}</span>
          </li>
          <li>
            <Check size={14} aria-hidden />
            <span>{t("Admin: its members and settings, its posts (delete, pin) and its shared costs")}</span>
          </li>
        </ul>
        <p className="tiny muted">{t("The site's admins may do the same in every group and room.")}</p>
      </section>
    </div>
  );
}
