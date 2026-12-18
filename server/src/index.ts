// Starts the API server. The web app (web/) talks to it at API_URL; browsers never reach it directly in the default setup.
import { serve } from '@hono/node-server';
import { app } from './app';

try { process.loadEnvFile('.env'); } catch {}
const port = Number(process.env.API_PORT || process.env.PORT || 4000);
serve({ fetch: app.fetch, port, hostname: process.env.API_HOST || '0.0.0.0' }, (i) => console.log(`api: listening on ${i.port}`));
