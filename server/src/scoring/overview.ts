// re-exports for pages, plus the "Everything" batch row
import type { RuleStats } from './types';
export * from './core';

export const everythingRow = (st: RuleStats, episodes: number, hours: number) => ({ target: 'all' as const, score: st.score, episodes, hours, share: 1, cut: 0, scenes: st.scenes });
