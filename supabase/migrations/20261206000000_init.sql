-- The Council: questions and votes.
--
-- Everyone signs in anonymously (Supabase anonymous auth), so every visitor
-- has a stable auth.uid() and can vote once per question.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.questions (
  id               bigint generated always as identity primary key,
  author_id        uuid not null default auth.uid()
                     references auth.users (id) on delete cascade,
  prompt           text not null check (char_length(btrim(prompt)) between 1 and 500),
  choices          text[] not null check (cardinality(choices) between 2 and 6),
  duration_seconds integer not null default 30
                     check (duration_seconds between 10 and 86400),
  created_at       timestamptz not null default now(),
  closes_at        timestamptz not null default now()
);

create index questions_created_at_idx on public.questions (created_at desc);
create index questions_author_id_idx on public.questions (author_id);

create table public.votes (
  id           bigint generated always as identity primary key,
  question_id  bigint not null references public.questions (id) on delete cascade,
  -- null for the AI council member's vote
  voter_id     uuid default auth.uid() references auth.users (id) on delete cascade,
  choice_index  integer not null check (choice_index >= 0),
  is_ai        boolean not null default false,
  -- for the AI vote: which decision model picked, and how sure it was (0..1)
  ai_model      text,
  ai_confidence real check (ai_confidence between 0 and 1),
  -- set by trigger on every insert/update; a vote is "late" if cast_at > closes_at
  cast_at      timestamptz not null default now(),

  constraint votes_voter_kind check (
    (is_ai and voter_id is null)
    or (not is_ai and voter_id is not null and ai_model is null and ai_confidence is null)
  ),
  constraint votes_one_per_voter unique (question_id, voter_id)
);

-- at most one AI vote per question
create unique index votes_one_ai_per_question
  on public.votes (question_id) where is_ai;

-- ---------------------------------------------------------------------------
-- Triggers: server-controlled timestamps and validation
-- ---------------------------------------------------------------------------

create function public.questions_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_at := now();
  new.closes_at := now() + make_interval(secs => new.duration_seconds);
  new.prompt := btrim(new.prompt);
  if exists (select 1 from unnest(new.choices) c where c is null or btrim(c) = '') then
    raise exception 'choices cannot be empty';
  end if;
  return new;
end;
$$;

create trigger questions_before_insert
  before insert on public.questions
  for each row execute function public.questions_before_insert();

create function public.votes_before_write()
returns trigger
language plpgsql
security definer -- needs to read the question regardless of the caller
set search_path = ''
as $$
declare
  q public.questions;
begin
  select * into q from public.questions where id = new.question_id;
  if not found then
    raise exception 'question % not found', new.question_id;
  end if;

  if new.choice_index >= cardinality(q.choices) then
    raise exception 'choice_index % out of range', new.choice_index;
  end if;

  if not new.is_ai and new.voter_id = q.author_id then
    raise exception 'you cannot vote on your own question';
  end if;

  if tg_op = 'UPDATE' then
    -- only the choice can change
    new.question_id := old.question_id;
    new.voter_id := old.voter_id;
    new.is_ai := old.is_ai;
    if new.choice_index = old.choice_index then
      return null; -- no-op, don't bump cast_at or broadcast
    end if;
  end if;

  new.cast_at := now();
  return new;
end;
$$;

create trigger votes_before_write
  before insert or update on public.votes
  for each row execute function public.votes_before_write();

-- ---------------------------------------------------------------------------
-- Privileges + row-level security
-- ---------------------------------------------------------------------------
-- Supabase grants everything on new public tables to anon/authenticated by
-- default. Start from nothing and grant only what the app needs, down to the
-- column, so clients can't set author_id, voter_id, is_ai, timestamps, etc.

revoke all on table public.questions, public.votes from anon, authenticated;

grant select on table public.questions, public.votes to anon, authenticated;
grant insert (prompt, choices, duration_seconds) on table public.questions to authenticated;
grant insert (question_id, choice_index) on table public.votes to authenticated;
grant update (choice_index) on table public.votes to authenticated;

alter table public.questions enable row level security;
alter table public.votes enable row level security;

create policy "Questions are public"
  on public.questions for select
  to anon, authenticated
  using (true);

create policy "Signed-in users ask as themselves"
  on public.questions for insert
  to authenticated
  with check (author_id = (select auth.uid()));

create policy "Votes are public"
  on public.votes for select
  to anon, authenticated
  using (true);

create policy "Signed-in users vote as themselves"
  on public.votes for insert
  to authenticated
  with check (voter_id = (select auth.uid()) and not is_ai);

create policy "Users can change their own vote"
  on public.votes for update
  to authenticated
  using (voter_id = (select auth.uid()))
  with check (voter_id = (select auth.uid()) and not is_ai);

-- AI votes are written by the server with the secret key, which bypasses RLS.

-- ---------------------------------------------------------------------------
-- Realtime: stream new questions and votes to clients
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.questions, public.votes;
