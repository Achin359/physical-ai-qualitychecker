// Picks the pipeline: PIPELINE=real reads the bucket and runs the models; anything else is the mock generator.
import { mockAdapter } from './mock';
import { pipelineMode, type PipelineAdapter } from './types';

let real: PipelineAdapter | null = null;

export async function getAdapter(): Promise<PipelineAdapter> {
  if (pipelineMode() !== 'real') return mockAdapter;
  if (!real) real = (await import('./real')).createRealAdapter();
  return real;
}
