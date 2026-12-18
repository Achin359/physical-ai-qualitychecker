// The shapes the API returns. The server computes every number; the web app only displays them.
// Nothing here is a formula: these are results.

export type Role = 'viewer' | 'planner' | 'ops' | 'admin';
export type User = { email: string; name: string; role: Role };
export type LeadStatus = 'new' | 'hold' | 'submitted';

// view settings every submission page sends: k = scene rule, mask = which of the six things count, scope = score the saved selection
export type View = { k: number; mask: number; scope: boolean };

export type ScopeInfo = {
  scoped: boolean; pool: boolean; leads: number; episodes: number; hours: number;
  pool_leads: number; pool_hours: number; hold: number; new: number; submitted: number;
};

// one episode, ready to show in a list
export type EpRow = {
  id: string; lead: string; uuid: string; dur: number; name: string; ws: string; wk: string;
  l1: string; l2: string; l3: string; skill: string; job: string; diff: string; fdiff: string | null; op: string;
  flags: string[]; status: LeadStatus; status_tip: string; seen_before: boolean; tile: [number, number];
};

export type ModelInfo = { id: number; name: string; family: 'formant' | 'ours'; scope: 'all' | 'hard'; active: boolean; note: string; created_at: string; created_by: string; deliveries: number; fit_max_err: number; loo_max_err: number };

export type Meta =
  | { ready: false; slug: string; name: string }
  | {
      ready: true; slug: string; name: string; version: number; built_at: string;
      dataset: { leads: number; episodes: number; hours: number; operators: number };
      rule_default: number; rules: { k: number; score: number; scenes: number }[];
      model: ModelInfo; user: User; can: { select: boolean; ops: boolean; admin: boolean };
    };

export type PlanRow = { target: number; already: boolean; by_removal: boolean; leads: number; episodes: number; hours_removed: number; hours_left: number; add_hours: number | null; score_after: number };

export type VersionScore = { id: number; name: string; family: 'formant' | 'ours'; scope: 'all' | 'hard'; active: boolean; score: number | null; band: number; basis: string };

export type Overview = {
  scope: ScopeInfo; cust: boolean; rule: number; fitted_rule: number; scale: number;
  headline: {
    score40: number; band: number; fit: number; deliveries: number; model: string;
    scenes: number; leads: number; episodes: number; hours: number; repeat_share: number;
    internal10: number; eff: number; overall100: number | null; overall_ex_style: number | null;
  };
  versions: VersionScore[];
  next_step: { target: number; leads: number; hours_removed: number; hours_left: number; add_hours: number | null; score_after: number } | null;
  targets: PlanRow[];
  frontier: [number, number][]; dots: { t: number; score: number; hours: number; leads: number }[];
  curve: [number, number][];
  largest: { id: number; n: number; name: string; eps: number; share: number }[];
  filmed: [string, number][]; scenes_total: number;
  l1: { label: string; share: number }[]; l1_count: number;
  flags: { flag: string; n: number }[]; flagged: number;
  batches: { target: 'all' | number; score: number; episodes: number; hours: number; share: number; may_repeat: number }[] | null;
  version: { number: number; snapshot: string; hours_processed: number; note: string } | null;
  repeats: number;
};

export type CatRow = { key: string; label: string; n: number; hours: number; rep_n: number; rep_hours: number; share: number; target: number | null; cap: number | null; over: boolean; pull: number; pull_hours: number; under: boolean };
export type Conc = { labels: number; top1: number; top5: number; top10: number };
export type Caps = { env_max: number; top5_max: number; top10_max: number; min_envs: number; difficulty: Record<string, number> };

export type RemovalLead = { lead: string; name: string; episodes: number; hours: number; first: EpRow; keep: EpRow | null; scenes: { id: number; n: number; size: number }[]; env: string };

export type Plan = {
  scope: ScopeInfo; cust: boolean; rule: number; targets: number[];
  plan: null | {
    target: number; now: number; total: number; repeats_hours: number; leads_now: number; episodes_now: number;
    by_removal: boolean; leads: number; episodes: number; hours_removed: number; hours_left: number; score_after: number; add_hours: number | null; ceiling: number;
    where: { dim: string; title: string; rows: [string, number][] }[];
    page: RemovalLead[]; total_leads: number;
  };
  caps: Caps; conc: Conc; over: (CatRow & { dim: string })[];
  under: { dim: string; rows: CatRow[] }[];
};

export type Area = { key: string; name: string; v: number | null; max: number; exact: boolean; band?: number };
export type Card = {
  n: number; hours: number; share: number; scenes: number; areas: Area[]; total: number; total_ex_style: number; style_measured: boolean;
  easy: number; med: number; hard: number; rep: number | null;
};

export type SelectFilters = { ls: string; l1: string; l2: string; skill: string; diff: string; mdiff: string; op: string; size: string; st: string; q: string };
export type SelectRow = { lead: string; ticked: boolean; first: EpRow; episodes: number; dur: number; scene: { id: number; n: number; size: number; longest: boolean; only: boolean } | null };
export type Select = {
  scope: ScopeInfo; cust: boolean; can_edit: boolean;
  rows: SelectRow[]; match: number; page: number;
  options: Record<'l1' | 'l2' | 'skill' | 'diff' | 'mdiff', [string, string, number][]>;
  status_counts: { pool: number; new: number; hold: number; carried: number; submitted: number };
  ticked: { leads: number; episodes: number; hours: number; whole: boolean; saved: null | { by: string; at: string; from: string } };
  card: Card | null; full: Card | null; style_ref: number;
  caps: { label: string; cap: number; share: number }[]; bar: { easy: number; medium: number };
  scale_total: number;
};
export type SelectionOp =
  | { op: 'tick'; leads: string[]; on: boolean }
  | { op: 'match'; filters: SelectFilters; mode: 'only' | 'add' | 'remove' }
  | { op: 'pick'; kind: 'everything' | 'longest' | 'caps' | 'clear' }
  | { op: 'best'; filters: SelectFilters; hours: number; obj: 'overall' | 'visual' | 'difficulty'; by: 'cust' | 'own' | 'both'; hard?: number; pct?: number }
  | { op: 'plan'; t: number }
  | { op: 'ids'; text: string; mode: 'add' | 'remove' | 'only' }
  | { op: 'upload'; text: string; apply: boolean };
export type SelectionResult = { msg: string; preview?: { mode: 'ids' | 'column'; tick: number; untick: number; unknown: number } };

export type Categories = { scope: ScopeInfo; dim: string; rows: CatRow[]; total: number; conc: Conc; caps: Caps };

export type SceneRow = { id: number; n: number; name: string; eps: number; hours: number; share: number; strip: EpRow[] };
export type Scenes = { scope: ScopeInfo; rule: number; total: number; rows: SceneRow[] };
export type SceneDetail = {
  scope: ScopeInfo; rule: number; cust: boolean; total_scenes: number;
  scene: { id: number; n: number; name: string; eps: number; leads: number; hours: number; work: [string, number][]; workspace: [string, number][]; place: string };
  near: { scene: number; n: number; name: string; eps: number; hours: number; p: number | null; differ: number; note: string; same: number[]; a: EpRow | null; b: EpRow | null }[] | null;
  rows: (EpRow & { batches_up_to: number | null })[]; page_total: number;
};

export type Episodes = { total: number; match: number; hours: number; rows: (EpRow & { scene: { id: number; n: number; size: number } | null })[] };
export type EpisodeDetail = {
  ep: EpRow; things: Record<string, string>; descr: string; biz: string; source: string; task: string; fmoment: string | null;
  quality: { blur: number; dark: number; bright: number; dropped: number };
  carried: null | { from: string; via: string };
  scene: { id: number; n: number; name: string; eps: number } | null;
  repeat_of: null | { ep: EpRow; scene_n: number };
  batches: { target: number; kept: boolean }[];
  ticked: number;
  lookalikes: { ep: EpRow; grouped: boolean; p: number; differ: number; note: string; chips: { label: string; state: 'same' | 'diff' | 'off'; sure: number }[] }[];
};

export type Quality = { total: number; flagged: number; counts: { flag: string; n: number }[]; rows: EpRow[]; match: number; detail: Record<string, { blur: number; dropped: number }> };

export type Leads = {
  summary: Record<string, number>;
  submissions: { n: number; name: string; at: string; by: string; leads: number; already: number; hours: number; unknown: number; held: number }[];
  carried: { lead: string; first: EpRow; from: string; via: string; hours_before: number | null }[]; carried_total: number; carried_hours: number;
  difficulty: null | { graded: number; mine: { easy: number; medium: number; hard: number }; footage: { easy: number; medium: number; hard: number }; relabel: number; relabel_hours: number };
  changes: { lead: string; kind: string; at: string; version: number }[];
  rescore: string[];
  can_ops: boolean;
};

export type Method = {
  rule: number; scale: number; total_points: number; admin: boolean;
  model: ModelInfo; versions: ModelInfo[];
  // the evidence behind the active line; the line itself only for admins
  line: { a: number; b: number } | null;
  ground_truth: { label: string; scored: string; client: number; share: number | null; line: number; miss: number }[];
  recorded: { n: number; name: string; episodes: number; share: number }[];
  share_now: number;
  style: { ref: number; measured: boolean; from?: string };
  report_versions: { number: number; snapshot: string; episodes: number; hours: number; score: number | null; note: string }[];
};
