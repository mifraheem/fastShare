-- Additive only: the deployed app keeps working before and after this runs.

-- Owner can lock a room: existing members stay, nobody new can join.
alter table rooms add column locked boolean not null default false;

-- One-time files: the first download by someone other than the uploader consumes it.
-- consumed_at hides it from the room; the daily cron deletes the stored object.
alter table files
  add column once boolean not null default false,
  add column consumed_at bigint;

-- Self-destructing messages (e.g. a pasted secret). Null = lives as long as the room.
alter table messages add column expires_at bigint;
