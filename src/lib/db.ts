import "server-only";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

/**
 * The one SQLite database (DATA_DIR/communarr.db). Every timestamp is milliseconds since the epoch (UTC).
 * Migrations run in order on first use; each is applied once and recorded in meta.schema_version.
 */

// (turbopackIgnore: a folder of the running server's, nothing to bundle)
export const DATA_DIR = path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), ".data"));
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
export const DB_FILE = "communarr.db";

const MIGRATIONS: string[] = [
  /* 1: everything */ `
  create table if not exists meta (key text primary key, value text);
  create table settings (key text primary key, value text not null);

  create table users (
    id integer primary key,
    username text not null unique collate nocase,
    display_name text not null,
    password_hash text not null,
    role text not null default 'member',
    avatar text,
    banner text,
    bio_html text not null default '',
    pronouns text not null default '',
    location text not null default '',
    website text not null default '',
    birthday text,
    accent text,
    status_text text not null default '',
    status_emoji text not null default '',
    status_until integer,
    presence text not null default 'auto',
    theme_json text,
    notify_json text,
    suspended_until integer,
    banned integer not null default 0,
    ban_reason text,
    invited_by integer references users(id) on delete set null,
    created_at integer not null,
    last_seen integer
  );

  create table sessions (
    id text primary key,
    user_id integer not null references users(id) on delete cascade,
    created_at integer not null,
    last_used integer not null,
    expires_at integer not null,
    user_agent text not null default '',
    ip text not null default ''
  );
  create index sessions_user on sessions(user_id);

  create table invites (
    code text primary key,
    created_by integer references users(id) on delete set null,
    note text not null default '',
    max_uses integer,
    uses integer not null default 0,
    expires_at integer,
    role text not null default 'member',
    group_id integer,
    revoked integer not null default 0,
    created_at integer not null
  );
  create table invite_uses (code text not null, user_id integer not null references users(id) on delete cascade, at integer not null);

  create table resets (
    token text primary key,
    user_id integer not null references users(id) on delete cascade,
    created_at integer not null,
    expires_at integer not null,
    used integer not null default 0
  );

  create table uploads (
    id text primary key,
    user_id integer references users(id) on delete set null,
    kind text not null,
    path text not null,
    thumb text,
    mime text not null,
    size integer not null default 0,
    width integer,
    height integer,
    name text not null default '',
    created_at integer not null
  );
  create index uploads_user on uploads(user_id, created_at);

  create table groups (
    id integer primary key,
    slug text not null unique collate nocase,
    name text not null,
    tagline text not null default '',
    description_html text not null default '',
    avatar text,
    banner text,
    color text,
    privacy text not null default 'open',
    owner_id integer references users(id) on delete set null,
    room_id integer,
    created_at integer not null
  );
  create table group_members (
    group_id integer not null references groups(id) on delete cascade,
    user_id integer not null references users(id) on delete cascade,
    role text not null default 'member',
    joined_at integer not null,
    primary key (group_id, user_id)
  );
  create index group_members_user on group_members(user_id);
  create table group_requests (
    group_id integer not null references groups(id) on delete cascade,
    user_id integer not null references users(id) on delete cascade,
    kind text not null,
    by_id integer references users(id) on delete set null,
    created_at integer not null,
    primary key (group_id, user_id)
  );

  create table posts (
    id integer primary key,
    author_id integer not null references users(id) on delete cascade,
    kind text not null default 'post',
    title text not null default '',
    body_html text not null,
    body_text text not null,
    cover text,
    visibility text not null default 'members',
    group_id integer references groups(id) on delete cascade,
    pinned integer not null default 0,
    comments_locked integer not null default 0,
    created_at integer not null,
    edited_at integer
  );
  create index posts_created on posts(created_at);
  create index posts_author on posts(author_id, created_at);
  create index posts_group on posts(group_id, created_at);

  create table comments (
    id integer primary key,
    target_type text not null,
    target_id integer not null,
    author_id integer not null references users(id) on delete cascade,
    parent_id integer references comments(id) on delete cascade,
    body_html text not null,
    body_text text not null,
    created_at integer not null,
    edited_at integer
  );
  create index comments_target on comments(target_type, target_id, created_at);

  create table reactions (
    target_type text not null,
    target_id integer not null,
    user_id integer not null references users(id) on delete cascade,
    emoji text not null,
    created_at integer not null,
    primary key (target_type, target_id, user_id, emoji)
  );

  create table bookmarks (
    user_id integer not null references users(id) on delete cascade,
    target_type text not null,
    target_id integer not null,
    created_at integer not null,
    primary key (user_id, target_type, target_id)
  );

  create table forum_categories (
    id integer primary key,
    slug text not null unique collate nocase,
    name text not null,
    description text not null default '',
    color text,
    icon text not null default '',
    position integer not null default 0,
    locked integer not null default 0,
    group_id integer references groups(id) on delete cascade,
    created_at integer not null
  );
  create table forum_threads (
    id integer primary key,
    category_id integer not null references forum_categories(id) on delete cascade,
    author_id integer not null references users(id) on delete cascade,
    title text not null,
    body_html text not null,
    body_text text not null,
    pinned integer not null default 0,
    locked integer not null default 0,
    reply_count integer not null default 0,
    view_count integer not null default 0,
    last_post_at integer not null,
    last_post_by integer references users(id) on delete set null,
    created_at integer not null,
    edited_at integer
  );
  create index forum_threads_cat on forum_threads(category_id, last_post_at);
  create index forum_threads_last on forum_threads(last_post_at);
  create table forum_posts (
    id integer primary key,
    thread_id integer not null references forum_threads(id) on delete cascade,
    author_id integer not null references users(id) on delete cascade,
    body_html text not null,
    body_text text not null,
    created_at integer not null,
    edited_at integer
  );
  create index forum_posts_thread on forum_posts(thread_id, created_at);
  create table forum_subs (
    thread_id integer not null references forum_threads(id) on delete cascade,
    user_id integer not null references users(id) on delete cascade,
    primary key (thread_id, user_id)
  );
  create table forum_reads (
    thread_id integer not null references forum_threads(id) on delete cascade,
    user_id integer not null references users(id) on delete cascade,
    read_at integer not null,
    primary key (thread_id, user_id)
  );

  create table polls (
    id integer primary key,
    author_id integer not null references users(id) on delete cascade,
    question text not null,
    description_html text not null default '',
    description_text text not null default '',
    multiple integer not null default 0,
    max_choices integer,
    anonymous integer not null default 0,
    allow_change integer not null default 1,
    allow_add integer not null default 0,
    results text not null default 'always',
    closes_at integer,
    closed integer not null default 0,
    group_id integer references groups(id) on delete cascade,
    created_at integer not null,
    edited_at integer
  );
  create index polls_created on polls(created_at);
  create table poll_options (
    id integer primary key,
    poll_id integer not null references polls(id) on delete cascade,
    label text not null,
    position integer not null default 0,
    added_by integer references users(id) on delete set null
  );
  create table poll_votes (
    poll_id integer not null references polls(id) on delete cascade,
    option_id integer not null references poll_options(id) on delete cascade,
    user_id integer not null references users(id) on delete cascade,
    created_at integer not null,
    primary key (option_id, user_id)
  );
  create index poll_votes_poll on poll_votes(poll_id, user_id);

  create table events (
    id integer primary key,
    author_id integer not null references users(id) on delete cascade,
    title text not null,
    description_html text not null default '',
    description_text text not null default '',
    location text not null default '',
    start_at integer not null,
    end_at integer not null,
    all_day integer not null default 0,
    color text,
    cover text,
    group_id integer references groups(id) on delete cascade,
    repeat text not null default 'none',
    repeat_until integer,
    capacity integer,
    cancelled integer not null default 0,
    created_at integer not null,
    edited_at integer
  );
  create index events_start on events(start_at);
  create table event_rsvps (
    event_id integer not null references events(id) on delete cascade,
    user_id integer not null references users(id) on delete cascade,
    status text not null,
    updated_at integer not null,
    primary key (event_id, user_id)
  );
  create table event_reminders (
    event_id integer not null references events(id) on delete cascade,
    occurrence integer not null,
    kind text not null,
    primary key (event_id, occurrence, kind)
  );

  create table rooms (
    id integer primary key,
    name text not null,
    topic text not null default '',
    emoji text not null default '',
    kind text not null default 'room',
    visibility text not null default 'open',
    owner_id integer references users(id) on delete set null,
    group_id integer references groups(id) on delete cascade,
    last_message_at integer,
    archived integer not null default 0,
    created_at integer not null
  );
  create table room_members (
    room_id integer not null references rooms(id) on delete cascade,
    user_id integer not null references users(id) on delete cascade,
    role text not null default 'member',
    last_read_id integer not null default 0,
    notify text not null default 'all',
    joined_at integer not null,
    primary key (room_id, user_id)
  );
  create index room_members_user on room_members(user_id);
  create table room_invites (
    room_id integer not null references rooms(id) on delete cascade,
    user_id integer not null references users(id) on delete cascade,
    invited_by integer references users(id) on delete set null,
    created_at integer not null,
    primary key (room_id, user_id)
  );
  create table messages (
    id integer primary key,
    room_id integer not null references rooms(id) on delete cascade,
    author_id integer references users(id) on delete set null,
    kind text not null default 'text',
    body_html text not null,
    body_text text not null,
    reply_to integer,
    pinned integer not null default 0,
    deleted integer not null default 0,
    created_at integer not null,
    edited_at integer
  );
  create index messages_room on messages(room_id, id);

  create table notifications (
    id integer primary key,
    user_id integer not null references users(id) on delete cascade,
    kind text not null,
    actor_id integer references users(id) on delete set null,
    title text not null,
    body text not null default '',
    url text not null default '/',
    read_at integer,
    created_at integer not null
  );
  create index notifications_user on notifications(user_id, created_at);
  create table push_subs (
    id integer primary key,
    user_id integer not null references users(id) on delete cascade,
    endpoint text not null unique,
    p256dh text not null,
    auth text not null,
    user_agent text not null default '',
    created_at integer not null,
    last_ok_at integer,
    fails integer not null default 0
  );

  create table themes (
    id integer primary key,
    user_id integer references users(id) on delete cascade,
    name text not null,
    data_json text not null,
    shared integer not null default 0,
    uses integer not null default 0,
    created_at integer not null,
    updated_at integer not null
  );

  create table reports (
    id integer primary key,
    reporter_id integer references users(id) on delete set null,
    target_type text not null,
    target_id integer not null,
    reason text not null,
    status text not null default 'open',
    resolved_by integer references users(id) on delete set null,
    resolved_at integer,
    note text not null default '',
    created_at integer not null
  );
  create table audit_log (
    id integer primary key,
    actor_id integer references users(id) on delete set null,
    action text not null,
    target text not null default '',
    detail text not null default '',
    created_at integer not null
  );
  create index audit_created on audit_log(created_at);

  create virtual table search_index using fts5(
    kind unindexed, ref unindexed, scope unindexed, author_id unindexed, created_at unindexed, url unindexed,
    title, body,
    tokenize = "unicode61 remove_diacritics 2"
  );
  `,
  /* 2: each member's own language (null: the site's) */ `
  alter table users add column lang text;
  `,
  /* 3: events only the one who planned them sees ("Only me") */ `
  alter table events add column private integer not null default 0;
  `,
  /* 4: feedback members send the admins (the user menu's "Send feedback") */ `
  create table feedback (
    id integer primary key,
    user_id integer references users(id) on delete set null,
    body text not null,
    page text not null default '',
    created_at integer not null,
    done_at integer,
    done_by integer references users(id) on delete set null
  );
  create index feedback_created on feedback(created_at);
  `,
  /* 5: mail. A member's address (only once it's confirmed), the key in the "stop these mails" link, and
        the links that confirm an address (the address waiting to be confirmed rides on its link) */ `
  alter table users add column email text;
  alter table users add column mail_token text;
  create unique index users_email on users(email);
  create unique index users_mail_token on users(mail_token);
  create table mail_tokens (
    token text primary key,
    user_id integer not null references users(id) on delete cascade,
    email text not null,
    created_at integer not null,
    expires_at integer not null,
    used_at integer
  );
  create index mail_tokens_user on mail_tokens(user_id);
  `,
  /* 6: an alias (what's shown; display_name is the alias, or else the username), the order an admin
        gives the chat rooms, and a custom repeat for events (repeat = 'custom', the rule as JSON) */ `
  alter table users add column alias text;
  update users set alias = display_name where display_name <> username;
  alter table rooms add column position integer;
  alter table events add column repeat_rule text;
  `,
  /* 7: link previews (what a link in an event's details shows: a page's title, text and picture, or the
        picture a link is), fetched once and kept a while; their pictures are uploads of their own */ `
  create table link_previews (
    url text primary key,
    kind text not null,
    title text not null default '',
    description text not null default '',
    site text not null default '',
    image text,
    fetched_at integer not null
  );
  `,
  /* 8: (a step for sites older than the project's present name: nothing to do now) */ `
  select 1;
  `,
  /* 9: screenshots with feedback: the sender's uploads, as JSON [{ url, thumb }] */ `
  alter table feedback add column images text not null default '[]';
  `,
  /* 10: one reaction per person and thing: where someone has several, their newest stays */ `
  delete from reactions where exists (
    select 1 from reactions r2
    where r2.target_type = reactions.target_type and r2.target_id = reactions.target_id and r2.user_id = reactions.user_id
      and (r2.created_at > reactions.created_at or (r2.created_at = reactions.created_at and r2.rowid > reactions.rowid))
  );
  `,
  /* 11: the site's own emoji (Discord style): a name for :name: and a small picture, animated or not */ `
  create table emojis (
    id integer primary key,
    name text not null unique collate nocase,
    url text not null,
    animated integer not null default 0,
    user_id integer references users(id) on delete set null,
    created_at integer not null
  );
  `,
  /* 12: where an emoji's picture is from: '' someone's own, 'noto' Google's animated Noto Emoji (CC BY 4.0,
         so the site says so) */ `
  alter table emojis add column source text not null default '';
  `,
  /* 13: BoardGameGeek (bgg: in the editor): games looked up there and searches made, kept a while so the
         site asks BGG as little as it can */ `
  create table bgg_games (
    id integer primary key,
    name text not null,
    year integer,
    thumb text,
    image text,
    min_players integer,
    max_players integer,
    min_time integer,
    max_time integer,
    min_age integer,
    weight real,
    rating real,
    users_rated integer,
    rank integer,
    fetched_at integer not null
  );
  create table bgg_searches (
    query text primary key,
    ids text not null,
    fetched_at integer not null
  );
  `,
  /* 14: lists (Lists): columns of their own (text, a checkbox, a member, a date, a time, a number, a
         choice) as JSON, and rows that people fill in; filled_by is whose row it is */ `
  create table lists (
    id integer primary key,
    author_id integer not null references users(id) on delete cascade,
    title text not null,
    description_html text not null default '',
    description_text text not null default '',
    columns_json text not null,
    group_id integer references groups(id) on delete cascade,
    private integer not null default 0,
    fill text not null default 'members',
    add_rows integer not null default 1,
    own_rows integer not null default 1,
    created_at integer not null,
    edited_at integer,
    updated_at integer not null
  );
  create index lists_updated on lists(updated_at);
  create table list_rows (
    id integer primary key,
    list_id integer not null references lists(id) on delete cascade,
    position integer not null,
    cells_json text not null default '{}',
    filled_by integer references users(id) on delete set null,
    updated_by integer references users(id) on delete set null,
    updated_at integer
  );
  create index list_rows_list on list_rows(list_id, position);
  `,
  /* 15: lists with automatic rows: an empty row stays last, and Tab in the last cell adds one */ `
  alter table lists add column auto_rows integer not null default 0;
  `,
  /* 16: a list shown whole (its table) on its card in Lists */ `
  alter table lists add column show_all integer not null default 0;
  `,
  /* 17: the Android app's notifications (Firebase): each phone's token, for as long as the session it
         logged in with lasts */ `
  create table app_push (
    token text primary key,
    user_id integer not null references users(id) on delete cascade,
    session_id text not null references sessions(id) on delete cascade,
    app text not null default '',
    created_at integer not null,
    last_ok_at integer,
    fails integer not null default 0
  );
  create index app_push_user on app_push(user_id);
  `,
  /* 18: a countdown on the front page (its heading, "18 days to …"): how many days before the event it
         starts, 0 the whole time; null, none */ `
  alter table events add column countdown integer;
  `,
  /* 19: a member's game shelf: the board games they own on BoardGameGeek, by their name there, fetched
         now and then (bggShelf.ts); status: pending (not in yet), ok, unknown (no such user), error */ `
  create table bgg_accounts (
    user_id integer primary key references users(id) on delete cascade,
    username text not null,
    status text not null default 'pending',
    games integer not null default 0,
    fetched_at integer,
    next_at integer not null,
    tries integer not null default 0
  );
  create index bgg_accounts_next on bgg_accounts(next_at);
  create table bgg_shelf (
    user_id integer not null references users(id) on delete cascade,
    game_id integer not null,
    name text not null,
    year integer,
    thumb text,
    min_players integer,
    max_players integer,
    min_time integer,
    max_time integer,
    rating real,
    rank integer,
    mine real,
    plays integer not null default 0,
    added_at integer,
    primary key (user_id, game_id)
  );
  create index bgg_shelf_game on bgg_shelf(game_id);
  `,
  /* 20: a group's game shelf (the games its members own on BoardGameGeek) only where its admins switch it on */ `
  alter table groups add column game_shelf integer not null default 0;
  `,
  /* 21: posts saved as drafts (drafts.ts): where it was going ("all", "me", "g:<group>"), news or not,
         and what the composer had; `preview` is what the list of drafts shows */ `
  create table post_drafts (
    id integer primary key,
    user_id integer not null references users(id) on delete cascade,
    target text not null default 'all',
    news integer not null default 0,
    title text not null default '',
    body_html text not null default '',
    preview text not null default '',
    cover text,
    notify_all integer not null default 1,
    created_at integer not null,
    updated_at integer not null
  );
  create index post_drafts_user on post_drafts(user_id, updated_at);
  `,
  /* 22: forum threads saved as drafts too: kind 'post' or 'thread' (a thread's target is "c:<category>") */ `
  alter table post_drafts add column kind text not null default 'post';
  `,
  /* 23: what members make of the games on the shelves (gameMarks.ts): their own rating, wanting to play it */ `
  create table game_marks (
    user_id integer not null references users(id) on delete cascade,
    game_id integer not null,
    rating integer,
    want integer not null default 0,
    updated_at integer not null,
    primary key (user_id, game_id)
  );
  create index game_marks_game on game_marks(game_id);
  `,
  /* 24: games brought to an event, off the bringer's game shelf (eventGames.ts) */ `
  create table event_games (
    event_id integer not null references events(id) on delete cascade,
    user_id integer not null references users(id) on delete cascade,
    game_id integer not null,
    created_at integer not null,
    primary key (event_id, user_id, game_id)
  );
  `,
  /* 25: games lent off the shelves (gameLoans.ts): asked, lent, then returned (or declined, cancelled) */ `
  create table game_loans (
    id integer primary key,
    game_id integer not null,
    owner_id integer not null references users(id) on delete cascade,
    borrower_id integer not null references users(id) on delete cascade,
    status text not null,
    asked_at integer not null,
    answered_at integer,
    returned_at integer
  );
  create index game_loans_owner on game_loans(owner_id, status);
  create index game_loans_borrower on game_loans(borrower_id, status);
  `,
  /* 26: avatars to choose from (avatarPresets.ts): pictures an admin put up, for members' profiles */ `
  create table avatar_presets (
    id integer primary key,
    url text not null unique,
    created_by integer references users(id) on delete set null,
    created_at integer not null
  );
  `,
  /* 27: a ring around a member's picture (Settings → Profile; rings.ts has the list) */ `
  alter table users add column avatar_ring text;
  `,
  /* 28: a group as a section of its own in the menu, for its members (sections.ts): section is its
         address (/<section>), null for none; section_json what else it gathers (forum categories, chat
         rooms and groups from elsewhere); section_open 0 while only the site's admins see it, to try it
         out, 1 once its members do. And a group's photo albums (photos.ts): each photo in three
         sizes (the whole, for the viewer, for the grid), and when it was taken where the camera said */ `
  alter table groups add column section text;
  alter table groups add column section_json text not null default '{}';
  alter table groups add column section_open integer not null default 0;
  create unique index groups_section on groups(section);
  create table albums (
    id integer primary key,
    group_id integer not null references groups(id) on delete cascade,
    title text not null,
    description text not null default '',
    year integer,
    cover_id integer,
    created_by integer references users(id) on delete set null,
    created_at integer not null,
    updated_at integer not null
  );
  create index albums_group on albums(group_id);
  create table photos (
    id integer primary key,
    album_id integer not null references albums(id) on delete cascade,
    user_id integer references users(id) on delete set null,
    file text not null,
    view text not null,
    thumb text not null,
    width integer not null,
    height integer not null,
    size integer not null,
    caption text not null default '',
    name text not null default '',
    taken_at integer,
    created_at integer not null
  );
  create index photos_album on photos(album_id, taken_at);
  `,
  /* 29: shared costs in a group's section (costs.ts): a split (a trip, a week in a house; its days, if
         given) with who's in it (members, or a name for someone without an account; days: the ones they
         were there, JSON, null for all; exempt: pays nothing, but gets back what they paid), what each
         paid for whom (öre; parts as JSON, person id → weight or öre), and the money that has changed
         hands since. published_at null: a draft, which only whoever runs it sees; email: where someone
         without an account gets the summary */ `
  create table splits (
    id integer primary key,
    group_id integer not null references groups(id) on delete cascade,
    title text not null,
    first_day text,
    last_day text,
    created_by integer references users(id) on delete set null,
    sent_at integer,
    sent_by integer references users(id) on delete set null,
    published_at integer,
    created_at integer not null,
    updated_at integer not null
  );
  create index splits_group on splits(group_id, created_at);
  create table split_people (
    id integer primary key,
    split_id integer not null references splits(id) on delete cascade,
    user_id integer references users(id) on delete set null,
    name text not null,
    phone text not null default '',
    days text,
    exempt integer not null default 0,
    note text not null default '',
    email text not null default '',
    ord integer not null default 0
  );
  create index split_people_split on split_people(split_id);
  create unique index split_people_user on split_people(split_id, user_id) where user_id is not null;
  create table split_expenses (
    id integer primary key,
    split_id integer not null references splits(id) on delete cascade,
    day text not null,
    text text not null default '',
    amount integer not null,
    paid_by integer not null references split_people(id),
    mode text not null default 'equal',
    parts text not null default '{}',
    created_by integer references users(id) on delete set null,
    created_at integer not null,
    updated_at integer not null
  );
  create index split_expenses_split on split_expenses(split_id, day);
  create table split_payments (
    id integer primary key,
    split_id integer not null references splits(id) on delete cascade,
    from_id integer not null references split_people(id),
    to_id integer not null references split_people(id),
    amount integer not null,
    day text not null,
    created_by integer references users(id) on delete set null,
    created_at integer not null
  );
  create index split_payments_split on split_payments(split_id);
  `,
  /* 30: the days an expense is for (costs.ts): JSON, null for all the split's days. What was on one
         day and not shared by the day keeps that day; what was shared by the day was for all of them */ `
  alter table split_expenses add column days text;
  update split_expenses set days = json_array(day)
    where mode != 'days' and exists (select 1 from splits s where s.id = split_expenses.split_id and s.first_day is not null and split_expenses.day between s.first_day and s.last_day);
  `,
  /* 31: groups whose chat was deleted from the chat itself kept pointing at it (chat.ts deleteRoom) */ `
  update groups set room_id = null where room_id is not null and room_id not in (select id from rooms);
  `,
  /* 32: a split's message to everyone in it (in the mail and the PDF), and a picture behind the PDF's pages (an upload's /media/… path; how much of it shows, in %) */ `
  alter table splits add column message text not null default '';
  alter table splits add column background text;
  alter table splits add column background_opacity integer not null default 100;
  `,
  /* 33: the whole calculation (costLetter.ts wholePdf) shown to everyone who sees the split, not only to whoever runs it */ `
  alter table splits add column calc_public integer not null default 0;
  `,
  /* 34: shared costs of their own (on the polls page), not only in a group: a split's group may be none,
         and then whoever started it, those in it and the members picked (split_viewers) see it. A group
         that's deleted leaves its splits to those in them (money owed doesn't go with it). Rebuilt with
         the foreign keys off (FK_OFF), so its people, expenses and payments stay */ `
  create table splits_new (
    id integer primary key,
    group_id integer references groups(id) on delete set null,
    title text not null,
    first_day text,
    last_day text,
    created_by integer references users(id) on delete set null,
    sent_at integer,
    sent_by integer references users(id) on delete set null,
    published_at integer,
    created_at integer not null,
    updated_at integer not null,
    message text not null default '',
    background text,
    background_opacity integer not null default 100,
    calc_public integer not null default 0
  );
  insert into splits_new (id, group_id, title, first_day, last_day, created_by, sent_at, sent_by, published_at, created_at, updated_at, message, background, background_opacity, calc_public)
    select id, group_id, title, first_day, last_day, created_by, sent_at, sent_by, published_at, created_at, updated_at, message, background, background_opacity, calc_public from splits;
  drop table splits;
  alter table splits_new rename to splits;
  create index splits_group on splits(group_id, created_at);
  create table split_viewers (
    split_id integer not null references splits(id) on delete cascade,
    user_id integer not null references users(id) on delete cascade,
    primary key (split_id, user_id)
  );
  create index split_viewers_user on split_viewers(user_id);
  `,
  /* 35: a split of its own can be private: only whoever started it sees it (not those in it, not the
         site's admins). And the members picked to see one (34's split_viewers) are gone: those in it
         see it, and that's all */ `
  alter table splits add column private integer not null default 0;
  drop table split_viewers;
  `,
  /* 36: what each one was asked to pay when it was sent out (costs.ts deliver): JSON [{to, amount}]. When
         it has changed since and they paid by the mail, marking it paid offers what the mail said */ `
  create table split_letters (
    id integer primary key,
    split_id integer not null references splits(id) on delete cascade,
    person_id integer not null references split_people(id) on delete cascade,
    pay text not null,
    sent_at integer not null
  );
  create index split_letters_split on split_letters(split_id);
  `,
];

/** migrations (by the version they make) that rebuild a table others point at: run with the foreign keys off, then checked */
const FK_OFF = new Set([34]);

function open(): Database.Database {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const db = new Database(path.join(DATA_DIR, DB_FILE));
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.pragma("synchronous = NORMAL");
  db.exec("create table if not exists meta (key text primary key, value text)");
  const row = db.prepare("select value from meta where key = 'schema_version'").get() as { value: string } | undefined;
  let version = row ? Number(row.value) : 0;
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version];
    // (dropping a table with the foreign keys on would delete what points at it; they can only be switched outside a transaction)
    const off = FK_OFF.has(version + 1);
    if (off) db.pragma("foreign_keys = OFF");
    try {
      db.transaction(() => {
        db.exec(sql);
        if (off && (db.pragma("foreign_key_check") as unknown[]).length) throw new Error(`Migration ${version + 1} broke a foreign key.`);
        version += 1;
        db.prepare("insert into meta (key, value) values ('schema_version', ?) on conflict(key) do update set value = excluded.value").run(String(version));
      })();
    } finally {
      if (off) db.pragma("foreign_keys = ON");
    }
  }
  return db;
}

// one connection per process, kept across hot reloads and across Next's separately bundled routes
const g = globalThis as typeof globalThis & { __communarrDb?: Database.Database };

export function db(): Database.Database {
  if (!g.__communarrDb) g.__communarrDb = open();
  return g.__communarrDb;
}

export const now = () => Date.now();

/** Run `fn` in a transaction. */
export function tx<T>(fn: () => T): T {
  return db().transaction(fn)();
}
