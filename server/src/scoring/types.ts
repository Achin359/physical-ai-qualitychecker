// Shared types for the scoring engine. Used by the server (pipeline, API) and the browser (pages).

export const PARAMS = ['workspace', 'layout', 'objects', 'tools', 'materials', 'workflow'] as const;
export type Param = (typeof PARAMS)[number];
export const ALL_MASK = 63;

export type Quality = { blur: number; dark: number; bright: number; dropped: number; flags: string[] };

export type Card = {
  work_kind: string;
  workspace: string;
  layout?: string;
  objects?: string[];
  tools?: string[];
  materials?: string[];
  workflow?: string;
};

export type Episode = {
  idx: number; // position in the report's episode list
  id: string;
  lead: string;
  uuid: string;
  dur: number; // seconds
  l1: string;
  l2: string;
  l3: string;
  skill: string;
  job: string;
  diff: string; // the collector's own label
  fdiff: string | null; // graded from the footage (buyer's definition)
  fmoment: string | null;
  op: string;
  task: string;
  desc: string;
  q: Quality;
  card: Card;
  rep: boolean; // flagged repetitive (self-similar footage)
  scene: number[]; // scene id per rule k = 1..6 (index k-1), all six things counted
  rank: number[]; // removal rank per rule; kept episodes have the highest rank
  pr: (string | null)[]; // probable repeat in another scene, per rule
};

export type MenuRow = { target: number; score: number; episodes: number; hours: number; share: number; cut: number; scenes: number };

export type RuleStats = {
  k: number;
  scenes: number;
  score: number; // internal score out of 10
  eff: number; // effective number of scenes
  repeats: number;
  largest: number;
  top10: number;
  menu: MenuRow[];
  curve: [number, number][]; // [score, hours kept]
};

export type Formulas = {
  difficulty: { k1: number; k2: number };
  env: { a: number; b: number };
  l2: { a: number; b: number };
  l3: { a: number };
  skill: { a: number; n: number };
  job: { a: number; n: number };
  task: { a: number; b: number; cover: number; scale: number };
  requirements: { base: number; pen: number; capture: number };
  style: { ref: number; measured?: boolean; from?: string }; // ref = points out of 40; measured = taken from a buyer card (from = which one)
  total: number;
};

export type Dim = 'l1' | 'l2' | 'l3' | 'skill' | 'job';

export type BuyerConfig = {
  scale: number;
  rule: number;
  line: { a: number; b: number };
  ceiling: number;
  fit_max_err: number;
  loo_max_err: number;
  formulas: Formulas;
  targets: Partial<Record<Dim, Record<string, number>>>;
  caps: {
    env_max: number;
    top5_max: number;
    top10_max: number;
    min_envs: number;
    difficulty: Record<string, number>; // Easy / Medium / Hard bar in %
    next_delivery: Partial<Record<Dim, Record<string, number>>>;
  };
  ground_truth: { label: string; scored: string; client: number; share: number }[];
  model_rev?: number; // bumped whenever the line, ground truth or style input changes
};

// The buyer's scorecard parameters reverse-engineered in the PRD (customer.json, update 14).
export const DEFAULT_FORMULAS: Formulas = {
  difficulty: { k1: 0.01382, k2: 0.01948 },
  env: { a: 0.257, b: 5.71 },
  l2: { a: 0.0651, b: 5.5 },
  l3: { a: 0.0622 },
  skill: { a: 10.99, n: 18 },
  job: { a: 8.89, n: 235 },
  task: { a: 0.0697, b: 3.32, cover: 0.9, scale: 0.8 },
  requirements: { base: 7.5, pen: 0.0375, capture: 1.8 },
  style: { ref: 27.1 },
  total: 170,
};

export type LeadStatus = 'new' | 'hold' | 'submitted';

export type Ledger = {
  decisions: Record<string, { status: 'submitted' | 'hold'; n: number }>;
  submissions: { n: number; name: string; at: string; by: string; leads: number; already: number; hours: number; unknown: string[]; held: number }[];
  carried: Record<string, { via: string; old: string[]; from: string; hours_before: number | null; sim: number | null; confirmed: boolean | null }>;
  changes: { lead: string; old: string[]; new: string[]; kind: string; at: string; version: number }[];
  rescore: string[];
  selection: { ids: string[]; from: string; by: string; at: string } | null;
};
