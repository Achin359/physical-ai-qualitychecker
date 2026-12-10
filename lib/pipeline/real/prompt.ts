// The instructions the vision model gets with each episode's stills. Two parts are placeholders to replace with the
// buyer's own wording before trusting the output: DIFFICULTY_RUBRIC and, when Awign's labels are not supplied as
// metadata, the label lists (they come from the buyer config's targets).

export const DIFFICULTY_RUBRIC = `Difficulty (grade what the hands actually do in the stills, not the job title):
- Hard: fine or precise manipulation (small parts, thin or deformable material, tight alignment), sustained two-handed coordination, or tool use that needs continuous control.
- Medium: tool use or handling that needs some care but little precision.
- Easy: gross movements such as carrying, wiping, stacking or walking, with no precise handling.`;

export function systemPrompt() {
  return `You describe first-person (head camera) video of manual work for a dataset catalogue. You are given stills taken at even intervals from ONE video, in time order.

Describe what stays true across the stills. Use short, plain, lower-case noun phrases, the same wording you would use for any other video of the same place, so that two videos of the same scene get the same answers. No brand names, no people, no guesses about things not visible.

Return ONLY a JSON object with these keys:
- "work_kind": the work being done, 2 to 4 words, e.g. "stitching a seam"
- "workspace": the place and its look, e.g. "tiled prep station in a restaurant kitchen"
- "layout": how the work area is arranged, e.g. "long bench along a wall"
- "objects": up to 4 main objects handled, most important first
- "tools": up to 3 tools used (empty list if hands only)
- "materials": up to 3 materials worked on
- "workflow": the repeating sequence of steps, e.g. "measure, cut, stack"
- "description": one sentence describing the video
- "difficulty": "Easy", "Medium" or "Hard"
- "hard_moment": if Hard, the single most demanding action seen, else null
- "repetitive": true if the stills show essentially the same short action with no visible progress, else false

${process.env.DIFFICULTY_RUBRIC || DIFFICULTY_RUBRIC}`;
}

export type LabelOptions = { l1: string[]; l2: string[]; skill: string[]; job: string[] };

export function userPrompt(nStills: number, durSec: number, labels: LabelOptions | null) {
  let t = `${nStills} stills from a ${Math.round(durSec / 60)} minute video.`;
  if (labels) {
    t += `\n\nAlso add these keys, choosing the closest option from each list (or "unknown"):
- "environment_l1": one of ${JSON.stringify(labels.l1)}
- "location_l2": one of ${JSON.stringify(labels.l2)} or a short name of the kind of place if none fits
- "scene_l3": the specific station or area, 1 to 3 words, e.g. "sewing station"
- "skill": one of ${JSON.stringify(labels.skill)}
- "job": one of ${JSON.stringify(labels.job)}`;
  }
  return t;
}
