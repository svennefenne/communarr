"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Archive, Download, Hash, Lock, Plus, RefreshCw, Send, Sparkles, Trash2, Wrench } from "lucide-react";
import type { SiteSettings, IceServer } from "@/lib/settings";
import { useT, useToast } from "@/components/app/AppProvider";
import { PRIVACY } from "@/components/groups/privacy";
import { Time } from "@/components/ui/Time";
import { Switch, useConfirm } from "@/components/ui/ui";
import { bytes } from "./Overview";
import { SaveBar } from "./Section";
import { archiveRoomAdminAction, cleanupAction, clearFcmAction, deleteGroupAdminAction, deleteRoomAdminAction, reindexAction, rotateVapidAction, saveFcmAction, saveSettingsAction, testPushAction, vacuumAction } from "@/app/actions/admin";

export interface AdminGroup {
  id: number;
  slug: string;
  name: string;
  privacy: string;
  members: number;
  owner: string | null;
  createdAt: number;
}
export interface AdminRoom {
  id: number;
  name: string;
  emoji: string;
  kind: string;
  visibility: string;
  members: number;
  messages: number;
  lastMessageAt: number | null;
  archived: boolean;
}

export function GroupsRooms({ groups, rooms }: { groups: AdminGroup[]; rooms: AdminRoom[] }) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const { confirm, node } = useConfirm();
  const run = async (p: Promise<{ ok: boolean; error?: string }>) => {
    const r = await p;
    if (!r.ok) toast(r.error ?? t("That didn't work."), { kind: "err" });
    router.refresh();
  };
  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      <div className="stack tight">
        <span className="label">{t("Groups · {n}", { n: groups.length })}</span>
        <div className="list inset">
          {groups.map((g) => (
            <div key={g.id} className="list-row">
              <span className="grow" style={{ minWidth: 0 }}>
                <Link href={`/groups/${g.slug}`} className="strong">
                  {g.name}
                </Link>
                <span className="tiny muted" style={{ display: "block" }}>
                  {PRIVACY[g.privacy as keyof typeof PRIVACY] ? t(PRIVACY[g.privacy as keyof typeof PRIVACY].label) : g.privacy} · {t.n(g.members, "{n} member", "{n} members")} · {t("by {name}", { name: g.owner ?? "—" })}
                </span>
              </span>
              <button type="button" className="icon-btn xs" aria-label={t("Delete")} onClick={() => confirm(t("Delete the group {name} with everything in it?", { name: g.name }), t("Delete"), () => run(deleteGroupAdminAction(g.id)))}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {!groups.length ? <div className="panel-body small muted" style={{ paddingTop: 12 }}>{t("No groups.")}</div> : null}
        </div>
      </div>
      <div className="stack tight">
        <span className="label">{t("Chat rooms · {n}", { n: rooms.length })}</span>
        <div className="list inset">
          {rooms.map((r) => (
            <div key={r.id} className="list-row">
              <span className="room-icon" style={{ width: 28, height: 28, fontSize: 14 }}>
                {r.emoji || (r.visibility === "private" ? <Lock size={13} /> : <Hash size={14} />)}
              </span>
              <span className="grow" style={{ minWidth: 0 }}>
                <Link href={`/chat/${r.id}`} className="strong">
                  {r.name}
                </Link>{" "}
                {r.archived ? <span className="badge">{t("archived")}</span> : null}
                <span className="tiny muted" style={{ display: "block" }}>
                  {r.kind === "group" ? t("group room") : r.visibility === "private" ? t("private room") : r.visibility === "open" ? t("open room") : r.visibility} · {t.n(r.members, "{n} member", "{n} members")} · {t.n(r.messages, "{n} message", "{n} messages")}
                  {r.lastMessageAt ? <> · {t("last")} <Time t={r.lastMessageAt} /></> : null}
                </span>
              </span>
              <button type="button" className="icon-btn xs" aria-label={r.archived ? t("Unarchive") : t("Archive")} title={r.archived ? t("Unarchive") : t("Archive")} onClick={() => run(archiveRoomAdminAction(r.id, !r.archived))}>
                <Archive size={14} />
              </button>
              <button type="button" className="icon-btn xs" aria-label={t("Delete")} onClick={() => confirm(t("Delete {name} and all its messages?", { name: r.name }), t("Delete"), () => run(deleteRoomAdminAction(r.id)))}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
        <span className="tiny muted">{t("Direct messages aren't listed: they're private.")}</span>
      </div>
      {node}
    </div>
  );
}

/**
 * The room /chat opens on a computer (value: the one it opens now; 0 for none, just the list). Only
 * open rooms: a group's or a private room would only open for some.
 */
export function DefaultRoom({ rooms, value }: { rooms: AdminRoom[]; value: number }) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const open = rooms.filter((r) => r.kind === "room" && r.visibility === "open" && !r.archived);
  return (
    <div className="field" style={{ maxWidth: 420 }}>
      <label htmlFor="default-room">{t("Default chat room")}</label>
      <select
        id="default-room"
        className="select"
        value={value}
        disabled={pending}
        onChange={(e) =>
          start(async () => {
            const r = await saveSettingsAction({ defaultRoom: Number(e.target.value) });
            if (r.ok) toast(t("Saved."));
            else toast(r.error, { kind: "err" });
            router.refresh();
          })
        }
      >
        <option value={0}>{t("None: just the list of chats")}</option>
        {open.map((r) => (
          <option key={r.id} value={r.id}>
            {r.emoji ? `${r.emoji} ` : "#"}
            {r.name}
          </option>
        ))}
      </select>
      <span className="small muted">{t("Opens when someone goes to Chat on a computer. On a phone the list of chats comes first.")}</span>
    </div>
  );
}

export function NotifyVoice({ s, vapid, devices, timezones, fcm }: { s: SiteSettings; vapid: string; devices: number; timezones: string[]; fcm: { project: string | null; apps: string[]; account: string | null; phones: number } }) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const [contact, setContact] = useState(s.pushContact);
  const [ice, setIce] = useState<IceServer[]>(s.voice.ice);
  const [max, setMax] = useState(s.voice.max);
  const [streams, setStreams] = useState(s.voice.streams);
  const [streamRelay, setStreamRelay] = useState(s.voice.streamRelay);
  const [cameras, setCameras] = useState(s.voice.cameras);
  const [tz, setTz] = useState(s.timezone);
  const [pending, start] = useTransition();
  const { confirm, node } = useConfirm();
  const save = (patch: Partial<SiteSettings>) =>
    start(async () => {
      const r = await saveSettingsAction(patch);
      if (!r.ok) toast(r.error, { kind: "err" });
      else {
        toast(t("Saved."));
        router.refresh();
      }
    });
  return (
    <div className="stack loose">
      <div className="stack tight">
        <b>{t("Push notifications")}</b>
        <span className="small muted">
          {t.n(devices, "{n} device signed up.", "{n} devices signed up.")} {t("Phones need the site on https://, and iPhones need it added to the home screen.")}
        </span>
        <div className="field">
          <label>{t("Contact the push services can reach (mailto: or https:)")}</label>
          <input className="input sm" value={contact} onChange={(e) => setContact(e.target.value)} placeholder={t("mailto:you@example.com")} />
        </div>
        <div className="row wrap">
          <button
            type="button"
            className="btn btn-sm"
            onClick={async () => {
              const r = await testPushAction();
              if (r.ok) toast(r.data.sent ? t("Sent to {n} of your devices.", { n: r.data.sent }) : t("You have no devices signed up (Settings → Notifications)."));
            }}
          >
            <Send size={14} /> {t("Send me a test")}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => confirm(t("Make new push keys? Every device has to turn notifications on again."), t("New keys"), async () => {
            await rotateVapidAction();
            router.refresh();
          })}>
            <RefreshCw size={14} /> {t("New keys")}
          </button>
        </div>
        <details className="tiny muted">
          <summary style={{ cursor: "pointer" }}>{t("Public key")}</summary>
          <code style={{ wordBreak: "break-all" }}>{vapid}</code>
        </details>
        <SaveBar pending={pending} onSave={() => save({ pushContact: contact.trim() })} />
      </div>
      <AppPush fcm={fcm} />
      <div className="stack tight">
        <b>{t("Voice chat")}</b>
        <span className="small muted">{t("Calls go directly between people. STUN finds the way through home routers; a TURN server relays calls that can't (phones on mobile data often need one, e.g. coturn).")}</span>
        {ice.map((x, i) => (
          <div key={i} className="input-group">
            <input className="input sm mono" value={x.urls} onChange={(e) => setIce(ice.map((y, j) => (j === i ? { ...y, urls: e.target.value } : y)))} placeholder={t("stun:host:3478 or turn:host:3478")} />
            {x.urls.startsWith("turn") ? (
              <>
                <input className="input sm" style={{ maxWidth: 140 }} value={x.username ?? ""} onChange={(e) => setIce(ice.map((y, j) => (j === i ? { ...y, username: e.target.value } : y)))} placeholder={t("username")} />
                <input className="input sm" style={{ maxWidth: 140 }} type="password" value={x.credential ?? ""} onChange={(e) => setIce(ice.map((y, j) => (j === i ? { ...y, credential: e.target.value } : y)))} placeholder={t("password")} />
              </>
            ) : null}
            <button type="button" className="icon-btn sm" onClick={() => setIce(ice.filter((_, j) => j !== i))} aria-label={t("Remove")}>
              <Trash2 size={14} />
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => setIce([...ice, { urls: "turn:" }])}>
          <Plus size={14} /> {t("Add a server")}
        </button>
        <label className="row small">
          <span className="grow">{t("Most people in one call")}</span>
          <input type="number" className="input sm" style={{ width: 80 }} min={2} max={25} value={max} onChange={(e) => setMax(Number(e.target.value))} />
        </label>
        <div className="setting-row">
          <span className="grow">
            <b>{t("Webcams")}</b>
            <span className="small muted">{t("People in a call turn their camera on, and everyone in the call sees it. It goes straight between them, the call's way (through the TURN server only when it has to, small).")}</span>
          </span>
          <Switch on={cameras} onChange={setCameras} label={t("Webcams")} />
        </div>
        <div className="setting-row">
          <span className="grow">
            <b>{t("Sharing a screen")}</b>
            <span className="small muted">{t("Someone in a call shares their screen or a window (a game, a film) with the others in it. It goes straight from them to each one watching, not through the site.")}</span>
          </span>
          <Switch on={streams} onChange={setStreams} label={t("Sharing a screen")} />
        </div>
        <div className="setting-row">
          <span className="grow">
            <b>{t("Streams through the TURN server")}</b>
            <span className="small muted">{t("When someone can't reach the one sharing directly, the stream may go through the TURN server instead, at a lower quality (720p, about 1.5 Mbit/s each). Off: only those who reach them directly can watch.")}</span>
          </span>
          <Switch on={streamRelay} onChange={setStreamRelay} label={t("Streams through the TURN server")} disabled={!streams} />
        </div>
        <SaveBar pending={pending} onSave={() => save({ voice: { ice, max, streams, streamRelay, cameras } })} />
      </div>
      <div className="stack tight">
        <b>{t("Time zone")}</b>
        <span className="small muted">{t("For reminders, birthdays and the calendar files. (Everyone sees times in their own device's time zone.)")}</span>
        <select className="select" value={tz} onChange={(e) => setTz(e.target.value)}>
          {timezones.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </select>
        <SaveBar pending={pending} onSave={() => save({ timezone: tz })} />
      </div>
      {node}
    </div>
  );
}

/**
 * The Android app's notifications, through Firebase: the project's google-services.json (the apps'
 * settings) and a service account's key (to send with: saved, never shown again).
 */
function AppPush({ fcm }: { fcm: { project: string | null; apps: string[]; account: string | null; phones: number } }) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const [services, setServices] = useState("");
  const [account, setAccount] = useState("");
  const [pending, start] = useTransition();
  const { confirm, node } = useConfirm();
  const ready = !!(fcm.project && fcm.account);
  return (
    <div className="stack tight">
      <b>{t("Notifications in the Android app (Firebase)")}</b>
      <span className="small muted">
        {ready
          ? `${t("Project {project}, sent as {account}.", { project: fcm.project!, account: fcm.account! })} ${t("Apps: {apps}.", { apps: fcm.apps.join(", ") })} ${t.n(fcm.phones, "{n} phone signed up.", "{n} phones signed up.")}`
          : t("Not set up: the app gets no notifications yet.")}
      </span>
      <details className="small">
        <summary style={{ cursor: "pointer" }}>{t("How to set it up")}</summary>
        <ol style={{ margin: "6px 0 0", paddingLeft: 20 }}>
          <li>{t("At console.firebase.google.com, make a project (it's free; Google Analytics isn't needed).")}</li>
          <li>{t("Add an Android app for each copy of the app, by its package name (Communarr: io.github.svennefenne.communarr; a copy of your own: its own, such as com.example.friends). Skip the steps about the SDK.")}</li>
          <li>{t("Project settings → General: download google-services.json (after adding the apps, so they're all in it).")}</li>
          <li>{t("Project settings → Service accounts: Generate new private key.")}</li>
          <li>{t("Paste both here and save. Phones that already have the app sign up the next time it's opened.")}</li>
        </ol>
      </details>
      <div className="field">
        <label htmlFor="fcm-services">google-services.json</label>
        <textarea id="fcm-services" className="textarea mono small" rows={3} value={services} onChange={(e) => setServices(e.target.value)} placeholder={fcm.project ? t("Saved. Paste a new one to replace it.") : '{ "project_info": … }'} />
      </div>
      <div className="field">
        <label htmlFor="fcm-account">{t("The service account's key")}</label>
        <textarea id="fcm-account" className="textarea mono small" rows={3} value={account} onChange={(e) => setAccount(e.target.value)} placeholder={fcm.account ? t("Saved. Paste a new one to replace it.") : '{ "type": "service_account", … }'} />
      </div>
      <div className="row wrap">
        <button
          type="button"
          className={`btn btn-sm btn-primary ${pending ? "loading" : ""}`}
          disabled={pending || (!services.trim() && !account.trim())}
          onClick={() =>
            start(async () => {
              const r = await saveFcmAction({ services, account });
              if (!r.ok) return toast(r.error, { kind: "err" });
              setServices("");
              setAccount("");
              toast(t("Saved."));
              router.refresh();
            })
          }
        >
          {t("Save")}
        </button>
        {fcm.project || fcm.account ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => confirm(t("Take Firebase away? The app gets no notifications until it's set up again."), t("Remove"), async () => {
            await clearFcmAction();
            router.refresh();
          })}>
            <Trash2 size={14} /> {t("Remove")}
          </button>
        ) : null}
      </div>
      {node}
    </div>
  );
}

export interface SystemInfo {
  version: string;
  node: string;
  uptime: number;
  rss: number;
  heap: number;
  dataDir: string;
  uploadDir: string;
  publicUrl: string;
  tz: string;
}

export function SystemSection({ sys, storage, audit }: { sys: SystemInfo; storage: { db: number; uploads: number; byKind: { kind: string; n: number; bytes: number }[] }; audit: { id: number; who: string; action: string; target: string; detail: string; at: number }[] }) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const job = async (name: string, fn: () => Promise<{ ok: boolean; error?: string; data?: unknown }>, done: (d: unknown) => string) => {
    setBusy(name);
    const r = await fn();
    setBusy("");
    if (r.ok) toast(done(r.data));
    else toast(r.error ?? t("That didn't work."), { kind: "err" });
    router.refresh();
  };
  const h = Math.floor(sys.uptime / 3600);
  // the log keeps the action's English name; "audit: <name>" in the dictionary is how it reads
  const actionLabel = (a: string) => {
    const k = `audit: ${a}`;
    const l = t(k);
    return l === k ? a : l;
  };
  return (
    <div className="stack loose">
      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="stack tight">
          <b>{t("Storage")}</b>
          <div className="list inset small">
            <div className="list-row">
              <span className="grow">{t("Database")}</span>
              <b>{bytes(storage.db)}</b>
            </div>
            {storage.byKind.map((k) => (
              <div key={k.kind} className="list-row">
                <span className="grow">
                  {k.kind === "sound" ? t("Sounds ({n})", { n: k.n }) : k.kind === "photo" ? t("Photo albums: {n} photos", { n: k.n }) : k.kind === "preview" ? t("Link previews ({n})", { n: k.n }) : t(`Pictures: ${k.kind} ({n})`, { n: k.n })}
                </span>
                <b>{bytes(k.bytes)}</b>
              </div>
            ))}
            <div className="list-row">
              <span className="grow">
                <b>{t("Everything")}</b>
              </span>
              <b>{bytes(storage.db + storage.uploads)}</b>
            </div>
          </div>
        </div>
        <div className="stack tight">
          <b>{t("Upkeep")}</b>
          <button type="button" className={`btn btn-sm ${busy === "clean" ? "loading" : ""}`} onClick={() => job("clean", cleanupAction, (d) => {
            const x = d as { removed: number; bytes: number };
            return t.n(x.removed, "Removed {n} unused picture ({size}).", "Removed {n} unused pictures ({size}).", { size: bytes(x.bytes) });
          })}>
            <Sparkles size={14} /> {t("Remove pictures nothing uses")}
          </button>
          <button type="button" className={`btn btn-sm ${busy === "vac" ? "loading" : ""}`} onClick={() => job("vac", vacuumAction, () => t("The database is tidied up."))}>
            <Wrench size={14} /> {t("Tidy up the database")}
          </button>
          <button type="button" className={`btn btn-sm ${busy === "re" ? "loading" : ""}`} onClick={() => job("re", reindexAction, (d) => t("Search rebuilt: {n} things indexed.", { n: String(d) }))}>
            <RefreshCw size={14} /> {t("Rebuild the search")}
          </button>
          <a className="btn btn-primary btn-sm" href="/api/admin/backup" download>
            <Download size={14} /> {t("Download a backup of the database")}
          </a>
          <span className="tiny muted">{t("The pictures are in {dir}: back up the whole data folder (on Unraid: the appdata share) to keep everything.", { dir: sys.uploadDir })}</span>
        </div>
      </div>
      <div className="stack tight">
        <b>{t("What admins did")}</b>
        <div className="list inset audit">
          {audit.map((a) => (
            <div key={a.id} className="list-row tiny">
              <span className="grow">
                <b>{a.who}</b> {actionLabel(a.action)} {a.target ? <span className="dim">{a.target}</span> : null} {a.detail ? <span className="muted">· {a.detail}</span> : null}
              </span>
              <Time t={a.at} />
            </div>
          ))}
          {!audit.length ? <div className="panel-body small muted" style={{ paddingTop: 12 }}>{t("Nothing yet.")}</div> : null}
        </div>
      </div>
      <div className="small muted mono admin-sys">
        {t("Communarr {version} · Node {node} · up {h}h {m}m · memory {mem} · data {dir} · time zone {tz}", { version: sys.version, node: sys.node, h, m: Math.floor((sys.uptime % 3600) / 60), mem: bytes(sys.rss), dir: sys.dataDir, tz: sys.tz })}
        {sys.publicUrl ? ` · ${sys.publicUrl}` : ` · ${t("PUBLIC_URL not set")}`}
      </div>
    </div>
  );
}
