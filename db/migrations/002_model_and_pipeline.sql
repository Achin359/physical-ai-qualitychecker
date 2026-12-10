-- Score Calculator: schema v2
-- settings: one row per key. 'buyer_config' holds the current buyer model (line, ground truth, style input) that new
-- submissions start from and that a re-fit writes to every submission.
create table if not exists settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- the real pipeline's vocabulary: every distinct value of each of the six things, with the embedding of its label.
-- episodes.things holds ids from here (param 0..5 = workspace, layout, objects, tools, materials, workflow).
create table if not exists thing_vocab (
  param smallint not null,
  id int not null,
  label text not null,
  vec real[] not null,
  n int not null default 1,
  created_at timestamptz not null default now(),
  primary key (param, id)
);

-- where an episode's video lives in the bucket, and what the pipeline could not process
alter table episodes add column if not exists video_key text;
create table if not exists pipeline_failures (
  slug text not null, id text not null, video_key text, error text not null, tries int not null default 1, at timestamptz not null default now(),
  primary key (slug, id)
);

-- what the real pipeline read from one video (probe, quality stats, the vision model's answer), saved as soon as it
-- is done so a run that stops half way does not pay for the same video twice. Keyed by the object and its size.
create table if not exists episode_raw (
  bucket text not null, key text not null, size bigint not null default 0,
  data jsonb not null, at timestamptz not null default now(),
  primary key (bucket, key)
);
