-- Score Calculator: schema v1
create table if not exists users (
  id serial primary key,
  email text unique not null,
  name text not null,
  password_hash text not null,
  role text not null check (role in ('viewer', 'planner', 'ops', 'admin')),
  created_at timestamptz not null default now()
);

create table if not exists submissions (
  slug text primary key,
  name text not null,
  created_at timestamptz not null default now(),
  created_by text not null,
  sources jsonb not null default '[]',      -- [{bucket, prefixes[], layout?}]
  config jsonb not null,                    -- the buyer's scale, formulas, targets, caps (BuyerConfig)
  version int not null default 0,           -- 0 = no report yet
  built_at timestamptz,
  pending jsonb                             -- last folder check
);

create table if not exists versions (
  slug text references submissions(slug) on delete cascade,
  number int not null,
  snapshot date not null default current_date,
  note text,
  episodes int, hours real, hours_processed real, added int, gone int, changed int, kept int, score real,
  created_at timestamptz not null default now(),
  primary key (slug, number)
);

create table if not exists episodes (
  slug text references submissions(slug) on delete cascade,
  id text not null,
  idx int not null,
  lead text not null,
  uuid text not null,
  dur real not null,
  l1 text, l2 text, l3 text, skill text, job text, diff text,
  fdiff text, fmoment text,
  op text, task text, descr text, biz text, city text,
  quality jsonb not null default '{}',
  card jsonb not null default '{}',
  things int[] not null,                    -- the six things as category ids (pipeline output)
  rep boolean not null default false,
  source text not null,                     -- bucket/prefix it came from
  added_version int not null,
  primary key (slug, id)
);
create index if not exists episodes_lead on episodes (slug, lead);
create index if not exists episodes_uuid on episodes (uuid);

create table if not exists scenes (
  slug text, episode_id text, k smallint, scene int not null, rank int not null, pr text,
  primary key (slug, episode_id, k),
  foreign key (slug, episode_id) references episodes(slug, id) on delete cascade
);

create table if not exists rule_stats (
  slug text references submissions(slug) on delete cascade,
  k smallint, stats jsonb not null,
  primary key (slug, k)
);

-- leads ledger
create table if not exists lead_submissions (
  slug text references submissions(slug) on delete cascade,
  n int not null, name text not null, at timestamptz not null default now(), by text not null,
  leads int not null, already int not null, hours real not null, unknown jsonb not null default '[]', held int not null,
  undone boolean not null default false,
  primary key (slug, n)
);
create table if not exists lead_decisions (
  slug text, lead text, status char(1) not null check (status in ('s', 'h')), n int not null,
  primary key (slug, lead)
);
create table if not exists carried (
  slug text, lead text, via text not null, old jsonb not null default '[]', from_name text, hours_before real, sim real, confirmed boolean,
  primary key (slug, lead)
);
create table if not exists lead_changes (
  id serial primary key, slug text, lead text, old jsonb, new jsonb, kind text, at timestamptz default now(), version int
);
create table if not exists rescore_queue (
  slug text, lead text, by text, at timestamptz default now(), primary key (slug, lead)
);
create table if not exists selections (
  slug text primary key references submissions(slug) on delete cascade,
  ids jsonb not null, from_src text, by text, at timestamptz not null default now()
);

-- pipeline runs and the scoring host
create table if not exists runs (
  id serial primary key,
  slug text references submissions(slug) on delete cascade,
  kind text not null check (kind in ('update', 'check')),
  state text not null check (state in ('queued', 'running', 'done', 'failed')),
  stage text, pct real default 0, message text,
  started_by text, queued_at timestamptz default now(), started_at timestamptz, finished_at timestamptz,
  counts jsonb
);
create table if not exists host (
  id int primary key default 1 check (id = 1),
  state text not null default 'off',
  type text not null default 'mock.gpu',
  started_at timestamptz, started_by text, stopped_at timestamptz, stop_reason text,
  hold_until timestamptz, last_busy timestamptz
);
insert into host (id) values (1) on conflict do nothing;

-- mock storage: what "the bucket" holds. A real deployment reads S3 / R2 instead.
create table if not exists mock_folders (
  bucket text, prefix text, videos int not null, layout text not null default 'leads',
  primary key (bucket, prefix)
);

-- analytics
create table if not exists events (
  id bigserial primary key, at timestamptz default now(), user_email text, event text, props jsonb, ua text
);

create table if not exists schema_migrations (name text primary key, at timestamptz default now());

create table if not exists submission_leads (
  slug text, n int, ids jsonb not null, primary key (slug, n)
);
