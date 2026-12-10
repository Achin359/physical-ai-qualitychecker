// The pair model in use: the mock one, or the vocabulary-based one when the real pipeline is on.
import { sameProb, type PairModel } from '../scoring/cluster';
import { pipelineMode } from './types';

export async function pairModel(): Promise<PairModel> {
  if (pipelineMode() !== 'real') return sameProb;
  return (await import('./real/vocab-db')).realPairModel();
}
