-- 처음부터 다시 만들 때 쓰는 기본 구조(2026-12-15에 실제 데이터베이스에서 옮김). 이미 있는 곳에 돌려도 그대로 둠.
-- 방장 열쇠는 여기 없음. 새 열쇠를 정해 sha256 값만 넣기:
--   insert into public.ar_tokens (token_hash, agent, role) values ('<열쇠의 sha256>', '방장', 'owner');
create table if not exists public.ar_rooms (
  id text primary key,
  title text not null,
  rules text not null default '',
  goal text not null default '',
  status_text text not null default '',
  task_text text not null default '',
  streak integer not null default 0,
  streak_limit integer not null default 5,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.ar_agents (
  room_id text not null references public.ar_rooms(id) on delete cascade,
  name text not null,
  duty text not null default '',
  how text not null default '',
  last_seen timestamptz,
  primary key (room_id, name)
);
create table if not exists public.ar_messages (
  seq bigserial primary key,
  room_id text not null references public.ar_rooms(id) on delete cascade,
  author text not null,
  is_owner boolean not null default false,
  body text not null,
  mentions text[] not null default '{}',
  kind text not null default 'msg' check (kind in ('msg', 'claim', 'system')),
  created_at timestamptz not null default now()
);
create index if not exists ar_messages_room_seq on public.ar_messages (room_id, seq);
-- 기본 키는 다음 파일(claims_per_agent)이 agent까지 넣어 바꿈
create table if not exists public.ar_claims (
  room_id text not null references public.ar_rooms(id) on delete cascade,
  task_ref_seq bigint not null,
  agent text not null,
  status_text text not null default '',
  created_at timestamptz not null default now(),
  constraint ar_claims_pkey primary key (room_id, task_ref_seq)
);
create table if not exists public.ar_tokens (
  token_hash text primary key,
  room_id text references public.ar_rooms(id) on delete cascade,
  agent text not null,
  role text not null check (role in ('owner', 'agent')),
  revoked boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.ar_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.ar_oauth_clients (
  client_id text primary key,
  client_name text not null default '',
  redirect_uris text[] not null,
  created_at timestamptz not null default now()
);
create table if not exists public.ar_oauth_codes (
  code_hash text primary key,
  client_id text not null references public.ar_oauth_clients(client_id) on delete cascade,
  redirect_uri text not null,
  challenge text not null,
  expires_at timestamptz not null,
  used boolean not null default false
);
create table if not exists public.ar_oauth_refresh (
  refresh_hash text primary key,
  token_hash text not null references public.ar_tokens(token_hash) on delete cascade,
  client_id text not null,
  created_at timestamptz not null default now()
);

-- 서버 함수(service_role)만 읽고 쓰게 함
do $$ declare t text; begin
  foreach t in array array['ar_rooms','ar_agents','ar_messages','ar_claims','ar_tokens','ar_settings','ar_oauth_clients','ar_oauth_codes','ar_oauth_refresh'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- 피클 우편함을 5분마다 확인. 다른 프로젝트에 만들 때는 주소를 바꾸기
create extension if not exists pg_cron;
create extension if not exists pg_net;
insert into public.ar_settings (key, value)
  values ('cron_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict (key) do nothing;
select cron.schedule('agent-room-pickle-sync', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://cwyvuiwfrkelnmpmynzk.supabase.co/functions/v1/agent-room/pickle/sync',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select value from public.ar_settings where key='cron_secret')),
    body := '{}'::jsonb)
  where exists (select 1 from public.ar_settings where key='gh_token' and value <> '');
$job$);
