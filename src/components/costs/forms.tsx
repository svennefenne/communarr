"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Check, ChevronDown, ImagePlus, Search, Trash2, UserPlus } from "lucide-react";
import { useT, useToast } from "@/components/app/AppProvider";
import { Avatar } from "@/components/ui/Avatar";
import { DateField } from "@/components/ui/DateTime";
import { Modal, uploadFile, useConfirm } from "@/components/ui/ui";
import { formatPhone, periodDays, type SplitPerson, type SplitView } from "@/lib/costMath";
import type { UserSummary } from "@/lib/types";
import { addPeopleAction, createSplitAction, removePersonAction, setSplitPictureAction, updatePersonAction, updateSplitAction } from "@/app/actions/costs";
import { DayPicker } from "./parts";

/** names written in, one per comma */
const namesIn = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** names as said: "Anna, Lisa and Per", or the first few "and 4 more" */
function nameList(t: ReturnType<typeof useT>, names: string[]) {
  const shown = names.length > 4 ? names.slice(0, 3) : names;
  const rest = names.length - shown.length;
  if (rest) return t("{names} and {n} more", { names: shown.join(", "), n: rest });
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")}${t(" and ")}${shown.at(-1)}` : (shown[0] ?? "");
}

/**
 * Members to tick, behind a button: Choose members opens a list of them with a box each (a search over
 * them when there are many, and all or none at once); closed, who's picked shows beside it. `fixed` is
 * always in (whoever starts a split).
 */
function MemberChecklist({ id, members, picked, onChange, fixed, me, startOpen = false }: { id: string; members: UserSummary[]; picked: Set<number>; onChange: (next: Set<number>) => void; fixed?: number; me?: number; startOpen?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(startOpen);
  const [q, setQ] = useState("");
  const many = members.length > 10;
  const want = q.trim().toLocaleLowerCase("sv");
  const shown = want ? members.filter((m) => m.name.toLocaleLowerCase("sv").includes(want) || m.username.toLocaleLowerCase("sv").includes(want)) : members;
  // (you last: "Anna, Lisa and you")
  const chosen = members.filter((m) => picked.has(m.id)).sort((a, b) => Number(a.id === me) - Number(b.id === me));
  const all = chosen.length === members.length;
  const toggle = (uid: number) => {
    const next = new Set(picked);
    if (next.has(uid)) next.delete(uid);
    else next.add(uid);
    if (fixed != null) next.add(fixed);
    onChange(next);
  };
  const everyone = () => onChange(all ? new Set(fixed != null ? [fixed] : []) : new Set(members.map((m) => m.id)));
  return (
    <div className="cost-members">
      <div className="cost-members-bar">
        <button type="button" className={`btn btn-sm ${open ? "on" : ""}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
          <UserPlus size={15} /> {t("Choose members")} <ChevronDown size={15} className="cost-members-chev" aria-hidden />
        </button>
        {chosen.length ? (
          <span className="cost-members-sum">
            <span className="cost-members-faces" aria-hidden>
              {chosen.slice(0, 5).map((m) => (
                <Avatar key={m.id} user={m} size={22} />
              ))}
            </span>
            <span className="small ellipsis cost-members-names">{nameList(t, chosen.map((m) => (m.id === me ? t("you") : m.name)))}</span>
          </span>
        ) : (
          <span className="small muted">{t("Nobody picked yet")}</span>
        )}
      </div>
      {open ? (
        <div className="cost-members-list" id={id}>
          <div className="cost-members-tools">
            {many ? (
              <span className="cost-members-search">
                <Search size={15} aria-hidden />
                <input className="input" type="search" value={q} placeholder={t("Find someone")} aria-label={t("Find someone")} onChange={(e) => setQ(e.target.value)} />
              </span>
            ) : (
              <span className="small muted">{t.n(chosen.length, "{n} member picked", "{n} members picked")}</span>
            )}
            <button type="button" className="link small" onClick={everyone}>
              {all ? t("Untick all") : t("Tick all")}
            </button>
          </div>
          <ul>
            {shown.map((m) => (
              <li key={m.id}>
                <label className="cost-member">
                  <input type="checkbox" checked={picked.has(m.id)} disabled={m.id === fixed} onChange={() => toggle(m.id)} />
                  <Avatar user={m} size={26} />
                  <span className="ellipsis">
                    {m.name}
                    {m.id === me ? <span className="muted"> ({t("you")})</span> : null}
                  </span>
                </label>
              </li>
            ))}
            {!shown.length ? <li className="small muted cost-member-none">{t("Nobody by that name.")}</li> : null}
          </ul>
          <div className="cost-members-done">
            <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>
              <Check size={15} /> {t("Done")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** The days it's about: both, or neither. */
function PeriodFields({ first, last, onChange }: { first: string; last: string; onChange: (first: string, last: string) => void }) {
  const t = useT();
  return (
    <div className="field">
      <span className="label">{t("The days (if you like)")}</span>
      <div className="cost-pair">
        <DateField value={first} label={t("First day")} placeholder={t("First day")} clearable onChange={(d) => onChange(d, last && d && last < d ? d : last)} />
        <DateField value={last} label={t("Last day")} placeholder={t("Last day")} clearable min={first || undefined} onChange={(d) => onChange(first, d)} />
      </div>
      <span className="hint">{t("With the days, what's for the whole stay is shared by how many days each was there.")}</span>
    </div>
  );
}

/** Where a new split can be: one of its own (id null: any of the site's members in it), or a group's (its members). */
export interface SplitHome {
  id: number | null;
  name: string;
  members: UserSummary[];
}

/**
 * A new split: where and how it is (one of its own, which those in it see, or a private one only you
 * see; or a group's), its name, its days, and who's in it (everyone in a group, to start with; just you
 * in one of your own); and whether it starts as a draft (only whoever runs it sees it until it's
 * published) or open at once. A private one is never a draft: nobody else sees it anyway.
 */
export function NewSplit({ homes, me, suggestion, onClose }: { homes: SplitHome[]; me: number; suggestion: string; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  /** "open": one of its own, those in it see it; "private": only you; else a group's id */
  const [where, setWhere] = useState(homes[0]!.id === null ? "open" : String(homes[0]!.id));
  const home = homes.find((h) => (h.id === null ? where === "open" || where === "private" : String(h.id) === where)) ?? homes[0]!;
  const priv = where === "private";
  const [title, setTitle] = useState(suggestion);
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const everyone = (h: SplitHome) => new Set(h.id === null ? [me] : h.members.map((m) => m.id));
  const [picked, setPicked] = useState(() => everyone(home));
  const [guests, setGuests] = useState("");
  const [draft, setDraft] = useState(true);
  const own = homes.find((h) => h.id === null);
  const groups = homes.filter((h) => h.id !== null);
  const moveTo = (w: string) => {
    const next = homes.find((h) => (h.id === null ? w === "open" || w === "private" : String(h.id) === w)) ?? homes[0]!;
    // (between the two of its own, who's in it stays)
    if (next !== home) setPicked(everyone(next));
    setWhere(w);
  };
  const save = () =>
    start(async () => {
      const r = await createSplitAction(home.id, {
        title,
        firstDay: first && last ? first : null,
        lastDay: first && last ? last : null,
        userIds: [...picked],
        names: namesIn(guests),
        private: priv,
        draft: draft && !priv,
      });
      if (!r.ok) return toast(r.error, { kind: "err" });
      onClose();
      router.push(r.data);
    });
  return (
    <Modal
      title={t("New split")}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={`btn btn-primary ${pending ? "loading" : ""}`} disabled={!title.trim() || pending} onClick={save}>
            {draft && !priv ? t("Start the draft") : t("Make it")}
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="field">
          <label htmlFor="sp-title">{t("Name")}</label>
          <input id="sp-title" className="input" autoFocus maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        {homes.length > 1 || own ? (
          <div className="field">
            <label htmlFor="sp-home">{t("Where & how")}</label>
            <select id="sp-home" className="select" value={where} onChange={(e) => moveTo(e.target.value)}>
              {own ? (
                <>
                  <option value="open">{t("No group: those in it see it")}</option>
                  <option value="private">{t("Private: only you see it")}</option>
                </>
              ) : null}
              {groups.length ? (
                <optgroup label={t("In a group")}>
                  {groups.map((h) => (
                    <option key={h.id} value={String(h.id)}>
                      {h.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
            <span className="hint">
              {priv
                ? t("Nobody but you sees it, not even the admins. You can still send each their part by mail.")
                : home.id === null
                  ? t("Those in it see it, and can add what they paid.")
                  : t("Everyone in {group} sees it.", { group: home.name })}
            </span>
          </div>
        ) : null}
        <PeriodFields
          first={first}
          last={last}
          onChange={(a, b) => {
            setFirst(a);
            setLast(b);
          }}
        />
        <div className="field">
          <span className="label">{t("Who's in it")}</span>
          <MemberChecklist id="sp-members" members={home.members} picked={picked} onChange={setPicked} fixed={me} me={me} />
          <span className="hint">{t("Who was there can be changed afterwards, and so can their days.")}</span>
        </div>
        <div className="field">
          <label htmlFor="sp-guests">{t("Others, without an account here")}</label>
          <input id="sp-guests" className="input" maxLength={300} value={guests} placeholder={t("Names, with commas between")} onChange={(e) => setGuests(e.target.value)} />
        </div>
        {!priv ? (
          <div className="field">
            <span className="label">{t("To begin with")}</span>
            <div className="pills" role="group" aria-label={t("To begin with")}>
              <button type="button" className={`pill ${draft ? "active" : ""}`} aria-pressed={draft} onClick={() => setDraft(true)}>
                {t("A draft, to begin with")}
              </button>
              <button type="button" className={`pill ${draft ? "" : "active"}`} aria-pressed={!draft} onClick={() => setDraft(false)}>
                {t("Everyone in it, at once")}
              </button>
            </div>
            <span className="hint">
              {draft
                ? home.id === null
                  ? t("Only you see it. Put everyone and everything in, look at what each will get, then publish it.")
                  : t("Only you and the group's admins see it. Put everyone and everything in, look at what each will get, then publish it.")
                : t("Everyone in it sees it at once, and can add what they paid.")}
            </span>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

/** A split's name and days, and its message to everyone (whoever runs it). */
export function SplitSettings({ v, onClose }: { v: SplitView; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [title, setTitle] = useState(v.title);
  const [first, setFirst] = useState(v.firstDay ?? "");
  const [last, setLast] = useState(v.lastDay ?? "");
  const [message, setMessage] = useState(v.message);
  const save = () =>
    start(async () => {
      const r = await updateSplitAction(v.id, { title, firstDay: first && last ? first : null, lastDay: first && last ? last : null, message });
      if (!r.ok) return toast(r.error, { kind: "err" });
      onClose();
    });
  return (
    <Modal
      title={t("The split")}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={`btn btn-primary ${pending ? "loading" : ""}`} disabled={!title.trim() || pending} onClick={save}>
            {t("Save")}
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="field">
          <label htmlFor="sp-name">{t("Name")}</label>
          <input id="sp-name" className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <PeriodFields
          first={first}
          last={last}
          onChange={(a, b) => {
            setFirst(a);
            setLast(b);
          }}
        />
        <MessageField id="sp-message" value={message} onChange={setMessage} />
      </div>
    </Modal>
  );
}

/**
 * The picture behind a split's PDF (whoever runs it), its own: none to begin with (white pages), and
 * how much of it shows.
 */
export function SplitPicture({ v, onClose }: { v: SplitView; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [background, setBackground] = useState(v.background);
  const [opacity, setOpacity] = useState(v.backgroundOpacity);
  const [uploading, setUploading] = useState(false);
  const save = () =>
    start(async () => {
      const r = await setSplitPictureAction(v.id, background, opacity);
      if (!r.ok) return toast(r.error, { kind: "err" });
      onClose();
    });
  return (
    <Modal
      title={t("A picture behind the PDF")}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={`btn btn-primary ${pending ? "loading" : ""}`} disabled={pending || uploading} onClick={save}>
            {t("Save")}
          </button>
        </>
      }
    >
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>
          {t("Just for this split. Without one, its pages are white.")}
        </p>
        <div className="field">
          {background ? (
            <span className="cost-backdrop">
              <img src={background} alt="" style={{ opacity: opacity / 100 }} />
            </span>
          ) : null}
          <div className="row">
            <label className={`btn btn-sm ${uploading ? "loading" : ""}`}>
              <ImagePlus size={15} /> {background ? t("Choose another picture") : t("Choose a picture")}
              <input
                type="file"
                accept="image/*"
                hidden
                disabled={uploading}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  setUploading(true);
                  try {
                    setBackground((await uploadFile(f, "image")).url);
                  } catch (err) {
                    toast(err instanceof Error ? err.message : t("The upload didn't work."), { kind: "err" });
                  } finally {
                    setUploading(false);
                  }
                }}
              />
            </label>
            {background ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBackground(null)}>
                <Trash2 size={15} /> {t("Remove the picture")}
              </button>
            ) : null}
          </div>
          <span className="hint">{t("It goes behind every page, all of it, with the text on top: a light picture works best.")}</span>
        </div>
        {background ? (
          <label className="field">
            <span className="label">{t("How much of it shows: {n}%", { n: opacity })}</span>
            <input type="range" min={5} max={100} step={5} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
          </label>
        ) : null}
      </div>
    </Modal>
  );
}

/** The message to everyone in a split: on its page, at the top of the mail and of the PDF. */
export function MessageField({ id, value, onChange }: { id: string; value: string; onChange: (s: string) => void }) {
  const t = useT();
  return (
    <div className="field">
      <label htmlFor={id}>
        {t("A message to everyone")} <span className="muted">({t("optional")})</span>
      </label>
      <textarea id={id} className="textarea" rows={4} maxLength={1000} value={value} onChange={(e) => onChange(e.target.value)} placeholder={t("Thanks for a great week! Pay by the end of the month, please.")} />
      <span className="hint">{t("At the top of the mail and the PDF, and on the page.")}</span>
    </div>
  );
}

/** More people in it: the group's members (or the site's, for one of its own) not in it yet, and names written in. */
export function AddPeople({ v, members, onClose }: { v: SplitView; members: UserSummary[]; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const [pending, start] = useTransition();
  const inIt = new Set(v.people.map((p) => p.user?.id).filter(Boolean));
  const left = members.filter((m) => !inIt.has(m.id));
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [guests, setGuests] = useState("");
  const save = () =>
    start(async () => {
      const r = await addPeopleAction(v.id, { userIds: [...picked], names: namesIn(guests) });
      if (!r.ok) return toast(r.error, { kind: "err" });
      onClose();
    });
  return (
    <Modal
      title={t("Add people")}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={`btn btn-primary ${pending ? "loading" : ""}`} disabled={pending || (!picked.size && !namesIn(guests).length)} onClick={save}>
            <UserPlus size={15} /> {t("Add")}
          </button>
        </>
      }
    >
      <div className="stack">
        {left.length ? (
          <div className="field">
            <span className="label">{t(v.groupId ? "From the group" : "Members")}</span>
            <MemberChecklist id="ap-members" members={left} picked={picked} onChange={setPicked} startOpen />
          </div>
        ) : null}
        <div className="field">
          <label htmlFor="ap-guests">{t("Others, without an account here")}</label>
          <input id="ap-guests" className="input" autoFocus={!left.length} maxLength={300} value={guests} placeholder={t("Names, with commas between")} onChange={(e) => setGuests(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
}

type There = "all" | "some" | "none";

/**
 * Someone in a split: their Swish number (they, or whoever runs it), and from whoever runs it how much
 * they share: every day, some of the days (picked), or nothing at all (they get back what they paid).
 */
export function PersonForm({ v, p, onClose }: { v: SplitView; p: SplitPerson; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const { confirm, node } = useConfirm();
  const [pending, start] = useTransition();
  const period = useMemo(() => periodDays(v.firstDay, v.lastDay), [v.firstDay, v.lastDay]);
  const manage = v.manage;
  const self = v.me === p.id;
  const [name, setName] = useState(p.name);
  const [phone, setPhone] = useState(p.phone ? formatPhone(p.phone) : "");
  const [there, setThere] = useState<There>(p.exempt ? "none" : p.days && period.length ? "some" : "all");
  const [days, setDays] = useState<Set<string>>(() => new Set(p.days ?? period));
  const [note, setNote] = useState(p.note);
  const [email, setEmail] = useState(p.email ?? "");
  const save = () =>
    start(async () => {
      if (there === "some" && !days.size) return toast(t("Pick the days they were there (or that they pay nothing)."), { kind: "err" });
      const input = manage
        ? { name: p.user ? undefined : name, email: p.user ? undefined : email, phone, exempt: there === "none", days: there === "some" ? [...days] : null, note: there === "all" ? "" : note }
        : { phone };
      const r = await updatePersonAction(p.id, input);
      if (!r.ok) return toast(r.error, { kind: "err" });
      onClose();
    });
  const remove = () =>
    confirm(t("Take {name} out of the split?", { name: p.name }), t("Take out"), async () => {
      const r = await removePersonAction(p.id);
      if (!r.ok) return toast(r.error, { kind: "err" });
      onClose();
    });
  const options: { k: There; label: string }[] = [
    { k: "all", label: period.length ? t("Every day") : t("Shares the costs") },
    ...(period.length ? [{ k: "some" as const, label: t("Some days") }] : []),
    { k: "none", label: t("Pays nothing") },
  ];
  return (
    <Modal
      title={p.name}
      onClose={onClose}
      footer={
        <>
          {manage ? (
            <button type="button" className="btn btn-ghost cost-danger" onClick={remove} style={{ marginRight: "auto" }}>
              <Trash2 size={15} /> {t("Take out")}
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className={`btn btn-primary ${pending ? "loading" : ""}`} disabled={pending} onClick={save}>
            {t("Save")}
          </button>
        </>
      }
    >
      <div className="stack">
        {manage && !p.user ? (
          <div className="field">
            <label htmlFor="pf-name">{t("Name")}</label>
            <input id="pf-name" className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        ) : null}
        {manage && !p.user ? (
          <div className="field">
            <label htmlFor="pf-mail">{t("Mail address")}</label>
            <input id="pf-mail" className="input" type="email" inputMode="email" autoComplete="off" maxLength={254} value={email} placeholder={t("For the summary, with the PDF")} onChange={(e) => setEmail(e.target.value)} />
            <span className="hint">{t("They have no account here, so this is how their part reaches them. Only whoever runs the split sees it.")}</span>
          </div>
        ) : null}
        {manage || self ? (
          <div className="field">
            <label htmlFor="pf-phone">{t("Mobile number for Swish")}</label>
            <input id="pf-phone" className="input mono" type="tel" inputMode="tel" value={phone} placeholder="070-123 45 67" autoComplete="off" onChange={(e) => setPhone(e.target.value)} />
            <span className="hint">{t("So the others can Swish {name} with a tap. Everyone in the split sees it.", { name: self ? t("you") : p.name.split(" ")[0] })}</span>
          </div>
        ) : null}
        {manage ? (
          <div className="field">
            <span className="label">{t("Shares the costs")}</span>
            <div className="pills" role="group" aria-label={t("Shares the costs")}>
              {options.map((o) => (
                <button key={o.k} type="button" className={`pill ${there === o.k ? "active" : ""}`} aria-pressed={there === o.k} onClick={() => setThere(o.k)}>
                  {o.label}
                </button>
              ))}
            </div>
            {there === "some" ? (
              <DayPicker period={period} on={days} label={t("The days {name} was there", { name: p.name })} onChange={setDays} />
            ) : null}
            <span className="hint">
              {there === "none"
                ? t("Their share of everything is the others'. What they paid themselves they get back in full.")
                : there === "some"
                  ? t("What's shared by the day is theirs for {n} of {of} days; what's shared equally, on the days they were there.", { n: days.size, of: period.length })
                  : period.length
                    ? t("There the whole time.")
                    : t("Shares whatever they're ticked for.")}
            </span>
          </div>
        ) : null}
        {manage && there !== "all" ? (
          <div className="field">
            <label htmlFor="pf-note">{t("Why (everyone sees it)")}</label>
            <input id="pf-note" className="input" maxLength={120} value={note} placeholder={there === "none" ? t("Fell ill and went home on the first day") : t("Came on the Monday")} onChange={(e) => setNote(e.target.value)} />
          </div>
        ) : null}
      </div>
      {node}
    </Modal>
  );
}
