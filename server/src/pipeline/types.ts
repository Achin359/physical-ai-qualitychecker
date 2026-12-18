// What every pipeline adapter (mock or real) speaks. A run lists the videos in a submission's folders (cheap),
// diffs that against what is already scored, and asks the adapter to process only the new ones.

// a submission's footage: whole folders laid out lead_id_<lead>/episode_uuid_<uuid>/, or an explicit list of
// lead -> video keys (a lead sheet), for buckets organised some other way
export type Source = { bucket: string; prefixes: string[]; layout?: string; videos?: { lead: string; key: string }[] };

// one video found in the bucket; nothing has been read from it yet
export type VideoRef = {
  id: string; // aw__<lead>__<uuid>
  lead: string;
  uuid: string;
  bucket: string;
  prefix: string;
  key: string; // object key of the video inside the bucket
  size?: number; // bytes
  dur_est?: number; // seconds, a guess before the video is opened (for "about N hours of new video")
};

export type PipelineEpisode = {
  id: string; lead: string; uuid: string; dur: number;
  l1: string; l2: string; l3: string; skill: string; job: string; diff: string;
  fdiff: string | null; fmoment: string | null; op: string; task: string; descr: string; biz: string; city: string;
  quality: { blur: number; dark: number; bright: number; dropped: number; flags: string[] };
  card: { work_kind: string; workspace: string; layout: string; objects: string[]; tools: string[]; materials: string[]; workflow: string };
  things: number[]; // the six things as category ids: workspace, layout, objects, tools, materials, workflow
  rep: boolean; source: string; video_key?: string;
};

export type FolderInfo = { prefix: string; videos: number; layout: string; hours_est: number };
export type Failure = { ref: VideoRef; error: string };

export type Progress = {
  // moves the run to a named stage (index into STAGES) with a message; pct overrides the stage's starting percent
  stage: (index: number, message: string, pct?: number) => Promise<void>;
};

export interface PipelineAdapter {
  name: 'mock' | 'real';
  listFolders(bucket: string): Promise<FolderInfo[]>;
  folderExists(bucket: string, prefix: string): Promise<boolean>;
  listVideos(sources: Source[]): Promise<VideoRef[]>;
  // force: ids to read again even if an earlier read is saved (a re-score)
  process(refs: VideoRef[], progress: Progress, opts?: { force?: Set<string> }): Promise<{ episodes: PipelineEpisode[]; failed: Failure[] }>;
}

export const STAGES: [string, number][] = [['Listing the folders', 2], ['Starting workers', 4], ['Extracting keyframes', 6], ['Embedding', 40], ['Gathering fingerprints', 60], ['Describing scenes', 62], ['Labelling from the footage', 70], ['Grouping scenes', 76], ['Building the report', 94], ['Published', 100]];
export const STAGE = { list: 0, workers: 1, keyframes: 2, embed: 3, fingerprints: 4, describe: 5, label: 6, group: 7, build: 8, published: 9 } as const;

export const pipelineMode = (): 'mock' | 'real' => (process.env.PIPELINE === 'real' ? 'real' : 'mock');
