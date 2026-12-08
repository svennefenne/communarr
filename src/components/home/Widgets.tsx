"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, CalendarDays, Hash, Headphones, ListChecks, Lock, MessageCircle, MessagesSquare, Newspaper, Pin, UsersRound, Vote } from "lucide-react";
import type { EventView, ListCard, PollView, PostView, ThreadCard } from "@/lib/contentTypes";
import type { RoomInfo } from "@/lib/chatTypes";
import type { UserSummary } from "@/lib/types";
import { plainText } from "@/lib/plainText";
import { useApp, useT } from "@/components/app/AppProvider";
import { useVoice } from "@/components/voice/VoiceProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Time } from "@/components/ui/Time";
import { DateTile, EventWhen } from "@/components/feed/EventCard";
import { TypingDots, TypingLine, useTyping } from "@/components/chat/useTyping";

export function Widget({ title, icon, href, more, className, children }: { title: string; icon: React.ReactNode; href?: string; more?: string; className?: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <section className={`panel widget ${className ?? ""}`}>
      <div className="panel-head">
        <span className="eyebrow row" style={{ gap: 7 }}>
          {icon} {title}
        </span>
        {href ? (
          <Link href={href} className="small muted row widget-more" style={{ gap: 4 }}>
            {more ?? t("See all")} <ArrowRight size={13} />
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** "Good evening, Anna" by the hour, and today's date (both once in the browser: its own clock) */
export function useGreeting(name: string) {
  const t = useT();
  const [hi, setHi] = useState("Hi, {name}");
  const [day, setDay] = useState("");
  useEffect(() => {
    const h = new Date().getHours();
    // whole phrases, so an admin can put the name anywhere (Admin → Texts)
    setHi(h < 5 ? "Up late, {name}" : h < 10 ? "Good morning, {name}" : h < 17 ? "Hi, {name}" : h < 22 ? "Good evening, {name}" : "Good night, {name}");
    setDay(new Date().toLocaleDateString(t.locale, { weekday: "long", day: "numeric", month: "long" }));
  }, [t]);
  return { hi: t(hi, { name: name.split(" ")[0] }), day };
}

export function Greeting({ name }: { name: string }) {
  const t = useT();
  const { hi, day } = useGreeting(name);
  return (
    <div>
      <span className="eyebrow" suppressHydrationWarning>
        {t("Front page")} {day ? `· ${day}` : ""}
      </span>
      <h1 className="display page-title" suppressHydrationWarning>
        {hi}
      </h1>
    </div>
  );
}

export function NewsHero({ post }: { post: PostView }) {
  const t = useT();
  return (
    <Link href={`/posts/${post.id}`} className="panel news-hero hoverable stripe-top">
      {post.cover ? <span className="news-hero-pic" style={{ backgroundImage: `url("${post.cover}")` }} /> : null}
      <span className="news-hero-text">
        <span className="eyebrow">
          {t(post.pinned ? "Pinned news" : "Latest news")} · <Time t={post.createdAt} />
        </span>
        <span className="display news-hero-title">{post.title}</span>
        <span className="small dim clamp-2">{plainText(post.html).slice(0, 200)}</span>
        <span className="row small" style={{ gap: 8, marginTop: 4 }}>
          <Avatar user={post.author} size={22} /> {post.author.name}
        </span>
      </span>
    </Link>
  );
}

/** What's coming up (a group's own: its calendar and "plan something" go to the group) */
export function UpcomingWidget({ events, href = "/calendar", planHref = "/events/new" }: { events: EventView[]; href?: string; planHref?: string }) {
  const t = useT();
  return (
    <Widget title={t("Coming up")} icon={<CalendarDays size={14} />} href={href} more={t("Calendar")}>
      {events.length ? (
        <div className="list">
          {events.map((e) => (
            <Link key={`${e.id}-${e.startAt}`} href={`/events/${e.id}`} className="list-row upcoming-row">
              <DateTile t={e.startAt} color={e.color} small />
              <span className="grow" style={{ minWidth: 0 }}>
                <b className="ellipsis" style={{ display: "block" }}>
                  {e.title}
                </b>
                <span className="tiny muted ellipsis" style={{ display: "block" }}>
                  <EventWhen e={e} />
                </span>
              </span>
              {e.mine === "going" ? <span className="badge accent">{t("Going")}</span> : e.mine === "maybe" ? <span className="badge">{t("Maybe")}</span> : <span className="tiny muted">{t("{n} going", { n: e.going.length })}</span>}
            </Link>
          ))}
        </div>
      ) : (
        <div className="panel-body small muted">
          {t("Nothing planned.")}{" "}
          <Link href={planHref} className="link">
            {t("Plan something")}
          </Link>
        </div>
      )}
    </Widget>
  );
}

/** `base`: where its rooms open (a section's own chat: /<section>/chat) */
export function ChatWidget({ rooms, base = "/chat" }: { rooms: RoomInfo[]; base?: string }) {
  const { counts } = useApp();
  const voice = useVoice();
  const typing = useTyping();
  const t = useT();
  return (
    <Widget title={t("Chat")} icon={<MessageCircle size={14} />} href={base} more={t("Open chat")}>
      {rooms.length ? (
        <div className="list">
          {rooms.map((r) => {
            const unread = counts.rooms[r.id] ?? 0;
            const talking = voice.channels[r.id]?.length ?? 0;
            return (
              <Link key={r.id} href={`${base}/${r.id}`} className={`list-row ${unread ? "unread" : ""}`}>
                {r.kind === "dm" && r.other ? <Avatar user={r.other} size={30} presence /> : <span className="room-icon">{r.emoji || (r.visibility === "private" ? <Lock size={14} /> : <Hash size={15} />)}</span>}
                <span className="grow" style={{ minWidth: 0 }}>
                  <b className="ellipsis" style={{ display: "block" }}>
                    {r.name}
                  </b>
                  {/* someone typing there: that, in place of the last message */}
                  {typing.get(r.id)?.length ? (
                    <span className="tiny ellipsis chat-row-typing" style={{ display: "block" }}>
                      {r.kind === "dm" ? (
                        <>
                          <TypingDots /> {t("typing…")}
                        </>
                      ) : (
                        <TypingLine typers={typing.get(r.id)!} />
                      )}
                    </span>
                  ) : (
                    <span className="tiny muted ellipsis" style={{ display: "block" }}>
                      {r.lastMessage ? `${r.lastMessage.author ? r.lastMessage.author + ": " : ""}${r.lastMessage.text}` : r.topic}
                    </span>
                  )}
                </span>
                {talking ? (
                  <span className="badge teal" title={t("{n} in voice", { n: talking })}>
                    <Headphones size={11} /> {talking}
                  </span>
                ) : null}
                {unread ? <span className="count-badge" style={{ position: "static", boxShadow: "none" }}>{unread}</span> : null}
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="panel-body small muted">{t("No chats yet.")}</div>
      )}
    </Widget>
  );
}

/** A group's members, the way "Here now" shows people (the first twelve; the rest on the members tab) */
export function MembersWidget({ members, count, href }: { members: UserSummary[]; count: number; href: string }) {
  const t = useT();
  return (
    <Widget title={t("Members · {n}", { n: count })} icon={<UsersRound size={14} />} href={href} more={t("Everyone")}>
      <div className="panel-body">
        <div className="online-grid">
          {members.slice(0, 12).map((m) => (
            <Link key={m.id} href={`/u/${encodeURIComponent(m.username)}`} className="online-person" title={m.name}>
              <Avatar user={m} size={40} presence />
              <span className="tiny ellipsis">{m.name.split(" ")[0]}</span>
            </Link>
          ))}
        </div>
      </div>
    </Widget>
  );
}

export function OnlineWidget({ members }: { members: UserSummary[] }) {
  const { presence } = useApp();
  const t = useT();
  const online = members.filter((m) => presence.has(m.id));
  return (
    <Widget title={t("Here now · {n}", { n: online.length })} icon={<span className="dot" style={{ background: "var(--ok)" }} />} href="/members" more={t("Everyone")}>
      <div className="panel-body">
        {online.length ? (
          <div className="online-grid">
            {online.map((m) => (
              <Link key={m.id} href={`/u/${encodeURIComponent(m.username)}`} className="online-person" title={`${m.name}${m.statusText ? ` · ${m.statusEmoji} ${m.statusText}` : ""}`}>
                <Avatar user={m} size={40} presence />
                <span className="tiny ellipsis">{m.name.split(" ")[0]}</span>
              </Link>
            ))}
          </div>
        ) : (
          <span className="small muted">{t("Nobody else right now.")}</span>
        )}
      </div>
    </Widget>
  );
}

export function PollsWidget({ polls }: { polls: PollView[] }) {
  const t = useT();
  if (!polls.length) return null;
  return (
    <Widget title={t("Waiting for your vote")} icon={<Vote size={14} />} href="/polls">
      <div className="list">
        {polls.map((p) => (
          <Link key={p.id} href={`/polls/${p.id}`} className="list-row">
            <span className="grow" style={{ minWidth: 0 }}>
              <b className="clamp-2">{p.question}</b>
              <span className="tiny muted">
                {t("{n} voted", { n: p.totalVoters })}{p.closesAt ? <> · {t("closes")} <Time t={p.closesAt} /></> : null}
              </span>
            </span>
            <ArrowRight size={15} className="muted" />
          </Link>
        ))}
      </div>
    </Widget>
  );
}

export function ForumWidget({ threads, href = "/forum", newHref = "/forum/new" }: { threads: ThreadCard[]; href?: string; newHref?: string }) {
  const tr = useT();
  return (
    <Widget title={tr("In the forum")} icon={<MessagesSquare size={14} />} href={href}>
      {threads.length ? (
        <div className="list">
          {threads.map((t) => (
            <Link key={t.id} href={`/forum/t/${t.id}`} className={`list-row ${t.unread ? "unread" : ""}`}>
              <span className="cat-dot" style={{ background: t.category.color }} />
              <span className="grow" style={{ minWidth: 0 }}>
                <b className="ellipsis" style={{ display: "block" }}>
                  {t.title}
                </b>
                <span className="tiny muted">
                  {tr.n(t.replies, "{n} reply", "{n} replies")} · <Time t={t.lastPostAt} />
                </span>
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="panel-body small muted">
          {tr("Quiet so far.")}{" "}
          <Link href={newHref} className="link">
            {tr("Start a thread")}
          </Link>
        </div>
      )}
    </Widget>
  );
}

/** The latest news: just the headlines and when they came (a pin on one that's pinned) */
export function NewsWidget({ posts }: { posts: PostView[] }) {
  const t = useT();
  return (
    <Widget title={t("News")} icon={<Newspaper size={14} />} href="/news">
      {posts.length ? (
        <div className="list">
          {posts.map((p) => (
            <Link key={p.id} href={`/posts/${p.id}`} className="list-row news-row" title={p.title}>
              {p.pinned ? <Pin size={12} className="news-row-pin" aria-label={t("Pinned")} /> : null}
              <b className="grow ellipsis">{p.title}</b>
              <span className="tiny muted news-row-time">
                <Time t={p.createdAt} />
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="panel-body small muted">{t("No news yet.")}</div>
      )}
    </Widget>
  );
}

/** The latest changed lists, and how far each is filled in (yours to fill in: marked) */
export function ListsWidget({ lists }: { lists: ListCard[] }) {
  const t = useT();
  return (
    <Widget title={t("Lists")} icon={<ListChecks size={14} />} href="/polls?kind=lists">
      {lists.length ? (
        <div className="list">
          {lists.map((l) => (
            <Link key={l.id} href={`/lists/${l.id}`} className="list-row">
              <span className="grow" style={{ minWidth: 0 }}>
                <b className="ellipsis" style={{ display: "block" }}>
                  {l.title}
                </b>
                <span className="tiny muted ellipsis" style={{ display: "block" }}>
                  {l.autoRows || !l.rows ? t.n(l.filled, "{n} row filled in", "{n} rows filled in") : t("{n} of {total} rows filled in", { n: l.filled, total: l.rows })}
                </span>
              </span>
              {l.mine ? <span className="badge accent">{t("You're on it")}</span> : null}
            </Link>
          ))}
        </div>
      ) : (
        <div className="panel-body small muted">
          {t("No lists yet.")}{" "}
          <Link href="/lists/new" className="link">
            {t("Make one")}
          </Link>
        </div>
      )}
    </Widget>
  );
}

export function GroupsWidget({ groups, title = "Your groups", href = "/groups" }: { groups: { id: number; slug: string; name: string; color: string; avatar: string | null; memberCount: number }[]; title?: string; href?: string }) {
  const t = useT();
  return (
    <Widget title={t(title)} icon={<UsersRound size={14} />} href={href}>
      {groups.length ? (
        <div className="list">
          {groups.map((g) => (
            <Link key={g.id} href={`/groups/${g.slug}`} className="list-row">
              <span className="group-avatar" style={{ ["--gc" as string]: g.color, backgroundImage: g.avatar ? `url("${g.avatar}")` : undefined }}>
                {g.avatar ? "" : g.name.slice(0, 1)}
              </span>
              <b className="grow ellipsis">{g.name}</b>
              <span className="tiny muted">{g.memberCount}</span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="panel-body small muted">
          {t("You're not in any groups.")}{" "}
          <Link href="/groups" className="link">
            {t("Find one")}
          </Link>
        </div>
      )}
    </Widget>
  );
}

/** Phones: what's coming up and who's here, in a strip that scrolls sideways. */
export function MobileStrip({ events, members }: { events: EventView[]; members: UserSummary[] }) {
  const { presence } = useApp();
  const online = members.filter((m) => presence.has(m.id));
  if (!events.length && !online.length) return null;
  return (
    <div className="mobile-strip">
      {online.length ? (
        <div className="strip-online">
          {online.map((m) => (
            <Link key={m.id} href={`/u/${encodeURIComponent(m.username)}`} className="online-person">
              <Avatar user={m} size={44} presence />
              <span className="tiny ellipsis">{m.name.split(" ")[0]}</span>
            </Link>
          ))}
        </div>
      ) : null}
      {events.length ? (
        <div className="strip-events">
          {events.map((e) => (
            <Link key={`${e.id}-${e.startAt}`} href={`/events/${e.id}`} className="panel strip-event">
              <DateTile t={e.startAt} color={e.color} small />
              <span style={{ minWidth: 0 }}>
                <b className="ellipsis" style={{ display: "block" }}>
                  {e.title}
                </b>
                <span className="tiny muted">
                  <Time t={e.startAt} mode={e.allDay ? "date" : "datetime"} />
                </span>
              </span>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
