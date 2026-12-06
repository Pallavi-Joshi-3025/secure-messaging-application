-- CipherChat (INSE 6110) — Supabase PostgreSQL Schema & Row Level Security
-- Run this in your Supabase SQL Editor (Dashboard -> SQL Editor -> New query).
-- Note: Only public identity keys, conversation metadata, handshake payloads,
-- and AES-256-GCM ciphertext/nonce/tag are stored here.
-- Plaintext messages, private Ed25519 keys, and session keys NEVER leave the browser.

create extension if not exists pgcrypto;

-- 1. User profiles & public Ed25519 identity keys
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  display_name text not null,
  username text not null,
  identity_public_key text,
  identity_fingerprint text,
  key_created_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Authenticated users can view profiles"
  on public.profiles for select
  to authenticated
  using (true);

create policy "Users can insert their own profile"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

create policy "Users can update their own profile"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- 2. 1-on-1 Conversations
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references public.profiles(id) on delete cascade,
  user_b uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint different_users check (user_a <> user_b)
);

-- Ensure at most one conversation row per pair of users regardless of ordering
create unique index if not exists conversations_pair_unique_idx
  on public.conversations (least(user_a, user_b), greatest(user_a, user_b));

alter table public.conversations enable row level security;

create policy "Members can view their conversations"
  on public.conversations for select
  to authenticated
  using (auth.uid() = user_a or auth.uid() = user_b);

create policy "Members can create conversations they belong to"
  on public.conversations for insert
  to authenticated
  with check (auth.uid() = user_a or auth.uid() = user_b);

-- 3. Authenticated X25519 + Ed25519 handshake relay
create table if not exists public.handshake_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  session_id uuid not null,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('hello', 'signature')),
  role text not null check (role in ('initiator', 'responder')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists handshake_messages_conv_idx
  on public.handshake_messages (conversation_id, created_at desc);

alter table public.handshake_messages enable row level security;

create policy "Conversation members can read handshake messages"
  on public.handshake_messages for select
  to authenticated
  using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (c.user_a = auth.uid() or c.user_b = auth.uid())
    )
  );

create policy "Sender can insert handshake messages for their conversation"
  on public.handshake_messages for insert
  to authenticated
  with check (
    auth.uid() = sender_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (
          (c.user_a = auth.uid() and c.user_b = recipient_id)
          or (c.user_b = auth.uid() and c.user_a = recipient_id)
        )
    )
  );

-- 4. Encrypted messages (ciphertext + authenticated metadata only)
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  session_id uuid not null,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  version integer not null default 1 check (version = 1),
  sequence bigint not null check (sequence > 0),
  nonce text not null,
  ciphertext text not null,
  tag text not null,
  created_at timestamptz not null default now(),
  unique (session_id, sender_id, sequence)
);

create index if not exists messages_conv_created_idx
  on public.messages (conversation_id, created_at asc);

alter table public.messages enable row level security;

create policy "Conversation members can read encrypted messages"
  on public.messages for select
  to authenticated
  using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (c.user_a = auth.uid() or c.user_b = auth.uid())
    )
  );

create policy "Sender can insert encrypted messages in their conversation"
  on public.messages for insert
  to authenticated
  with check (
    auth.uid() = sender_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and (c.user_a = auth.uid() or c.user_b = auth.uid())
    )
  );

-- Enable Supabase Realtime for live handshake & encrypted message delivery
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'
  ) then
    alter publication supabase_realtime add table public.conversations;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'handshake_messages'
  ) then
    alter publication supabase_realtime add table public.handshake_messages;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;
