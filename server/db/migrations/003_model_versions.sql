-- Score Calculator: schema v3. Every version of the buyer model is kept; one is active.
-- A version is the fitted line (visual diversity out of 40 = a + b x hours-kept share), the scored deliveries it was
-- fitted on and its errors. family 'formant' = taken from Formant's reports; 'ours' = fitted here (each re-fit adds a
-- new 'ours' version). scope 'hard' = meant for the episodes graded hard from the footage only.
create table if not exists model_versions (
  id serial primary key,
  family text not null check (family in ('formant', 'ours')),
  name text not null unique,
  scope text not null default 'all' check (scope in ('all', 'hard')),
  rule smallint not null default 3,
  line jsonb not null,
  fit_max_err real not null,
  loo_max_err real not null,
  ground_truth jsonb not null,
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by text not null default 'system'
);

insert into model_versions (family, name, scope, line, fit_max_err, loo_max_err, ground_truth, note) values
('formant', 'Formant v1', 'all', '{"a": -15.4309, "b": 83.2992}', 4.7, 6.0,
 '[{"label":"Pilot","scored":"2026-08-18","client":7.7,"share":0.2764},{"label":"Set 1","scored":"2026-09-18","client":6.7,"share":0.267},{"label":"Batch 1","scored":"2026-10-02","client":15.3,"share":0.3432},{"label":"Batch 2","scored":"2026-10-08","client":12.2,"share":0.3886},{"label":"Submission 15 Oct","scored":"2026-10-16","client":22.1,"share":0.4233},{"label":"Batch 6","scored":"2026-11-03","client":21.6,"share":0.4406}]',
 'Formant''s pipeline v1, used for submissions up to 22 Oct. Six scored deliveries. Formant says it is the closest to the buyer so far (within 0.6 of the Batch 6 card).'),
('formant', 'Formant v2', 'all', '{"a": -3.2114, "b": 54.9577}', 9.3, 12.9,
 '[{"label":"Pilot","scored":"2026-08-18","client":7.7,"share":0.33},{"label":"Set 1","scored":"2026-09-18","client":6.7,"share":0.2566},{"label":"Batch 1","scored":"2026-10-02","client":15.3,"share":0.3317},{"label":"Batch 2","scored":"2026-10-08","client":12.2,"share":0.3351},{"label":"Submission 15 Oct","scored":"2026-10-16","client":22.1,"share":0.3652},{"label":"Submission 21 and 22 Oct","scored":"2026-10-27","client":19.9,"share":0.4275},{"label":"Batch 6","scored":"2026-11-03","client":21.6,"share":0.2826}]',
 'Formant''s pipeline v2: newer models, recalibrated 29 Oct, seven scored deliveries. Formant''s default today. It misses the Batch 6 card by about 13 points, hence the wide band.'),
('formant', 'Formant hard-only', 'hard', '{"a": -13.5158, "b": 82.5057}', 5.0, 11.0,
 '[{"label":"Pilot","scored":"2026-08-18","client":7.7,"share":0.3035},{"label":"Set 1","scored":"2026-09-18","client":6.7,"share":0.2922},{"label":"Batch 1","scored":"2026-10-02","client":15.3,"share":0.3189},{"label":"Batch 2","scored":"2026-10-08","client":12.2,"share":0.2777},{"label":"Submission 15 Oct","scored":"2026-10-16","client":22.1,"share":0.3708},{"label":"Submission 21 and 22 Oct","scored":"2026-10-27","client":19.9,"share":0.4367}]',
 'Formant''s v2 scoring on the episodes graded hard from the footage only. Shown for the hard part of a set; the buyer scores the whole delivery.'),
('ours', 'Ours v1', 'all', '{"a": -15.4309, "b": 83.2992}', 4.7, 6.0,
 '[{"label":"Pilot","scored":"2026-08-18","client":7.7,"share":0.2764},{"label":"Set 1","scored":"2026-09-18","client":6.7,"share":0.267},{"label":"Batch 1","scored":"2026-10-02","client":15.3,"share":0.3432},{"label":"Batch 2","scored":"2026-10-08","client":12.2,"share":0.3886},{"label":"Submission 15 Oct","scored":"2026-10-16","client":22.1,"share":0.4233},{"label":"Batch 6","scored":"2026-11-03","client":21.6,"share":0.4406}]',
 'Our own line. It starts as a copy of Formant v1; every scored delivery an admin adds here is fitted into a new Ours version.')
on conflict (name) do nothing;

-- the active version (Formant v2 to start), and the style input shared by every version
insert into settings (key, value, updated_by)
select 'active_model', to_jsonb(id), 'migration' from model_versions where name = 'Formant v2'
on conflict (key) do nothing;
insert into settings (key, value, updated_by)
select 'style', coalesce((select value->'formulas'->'style' from settings where key = 'buyer_config'), '{"ref": 27.1}'::jsonb), 'migration'
on conflict (key) do nothing;
