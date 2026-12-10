-- Additive only: the deployed app keeps working before and after this runs.

alter table rooms
  -- Room PIN (scrypt hash, never returned) and a wrong-attempt counter that auto-locks the room
  add column pin_hash text,
  add column pin_failures integer not null default 0,
  -- End-to-end encrypted room: the server only ever stores ciphertext
  add column encrypted boolean not null default false,
  -- "Close when quiet": each activity pushes expires_at to now + idle_secs, capped by hard_expires_at
  add column idle_secs integer,
  add column hard_expires_at bigint,
  -- Only the owner/co-owners may upload
  add column owner_uploads_only boolean not null default false,
  -- Shared notes (last write wins, guarded by a version number)
  add column notes text not null default '',
  add column notes_version integer not null default 0;

alter table messages
  add column reply_to bigint references messages (id) on delete set null,
  -- Burn after reading: deleted once every other member has seen it
  add column burn boolean not null default false;

-- Newest message time each member has seen (drives burn-after-read)
alter table room_members add column seen_at bigint not null default 0;

create table message_reactions (
  message_id bigint not null references messages (id) on delete cascade,
  client_id  bigint not null references clients (id) on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 16),
  created_at bigint not null,
  primary key (message_id, client_id, emoji)
);

-- Removed members can't rejoin
create table room_bans (
  room_id   bigint not null references rooms (id) on delete cascade,
  client_id bigint not null references clients (id) on delete cascade,
  primary key (room_id, client_id)
);

-- Same rule as every other table: RLS on, no policies, so the public anon key can't touch them
alter table message_reactions enable row level security;
alter table room_bans         enable row level security;
