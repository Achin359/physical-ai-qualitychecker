import { body, json, route } from '@/lib/api';
import { changeModel, currentBuyerConfig, modelSummary, type ModelChange } from '@/lib/model';

// the buyer model every submission shares: the fitted line, the scored deliveries behind it, the style input
export const GET = route('viewer', async () => json(modelSummary(await currentBuyerConfig())));

// {card:{label, scored, client, share}} adds (or replaces) a scored delivery and re-fits the line;
// {remove: label} takes one out; {style: points | null, from?} sets or clears the measured style score
export const POST = route('admin', async (req, user) => json(await changeModel(await body<ModelChange>(req), user.email)), 'change buyer model');
