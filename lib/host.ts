// The scoring host. Mock: a state machine in Postgres with real timings (boot, idle stop). A real deployment
// replaces start/stop with EC2 StartInstances / StopInstances and keeps the same states.
import { one, q } from './db';

export const HOST_CFG = {
  boot: Number(process.env.HOST_BOOT_SECONDS ?? 15),
  stop: Number(process.env.HOST_STOP_SECONDS ?? 5),
  idleMin: Number(process.env.HOST_IDLE_MINUTES ?? 10),
  type: process.env.HOST_TYPE || 'mock.gpu (g6.8xlarge in production)',
};

type Row = { state: string; type: string; started_at: Date | null; started_by: string | null; stopped_at: Date | null; stop_reason: string | null; hold_until: Date | null; last_busy: Date | null };

export async function tickHost() {
  const h = (await one<Row>('select * from host where id = 1'))!;
  const now = Date.now();
  const busy = (await one<{ n: string }>("select count(*) n from runs where state in ('queued','running')"))!.n !== '0';
  if (h.state === 'starting' && h.started_at && now - +h.started_at >= HOST_CFG.boot * 1000) {
    await q("update host set state = 'on', last_busy = now() where id = 1");
  } else if (h.state === 'on') {
    if (busy) await q('update host set last_busy = now() where id = 1');
    else {
      const idleAt = Math.max(+(h.last_busy || h.started_at || new Date()) + HOST_CFG.idleMin * 60000, +(h.hold_until || 0));
      if (now >= idleAt) await q("update host set state = 'stopping', stopped_at = now(), stop_reason = $1 where id = 1", [`idle for ${HOST_CFG.idleMin} min`]);
    }
  } else if (h.state === 'stopping' && h.stopped_at && now - +h.stopped_at >= HOST_CFG.stop * 1000) {
    await q("update host set state = 'off' where id = 1");
  }
}

export async function hostInfo() {
  await tickHost();
  const h = (await one<Row>('select * from host where id = 1'))!;
  const runs = await q<{ slug: string; stage: string; state: string; pct: number }>("select slug, stage, state, pct from runs where state = 'running'");
  const idleStop = h.state === 'on' && !runs.length ? new Date(Math.max(+(h.last_busy || new Date()) + HOST_CFG.idleMin * 60000, +(h.hold_until || 0))).toISOString() : null;
  return {
    state: h.state, type: HOST_CFG.type, switchable: true, mirrored: false,
    started_at: h.started_at, started_by: h.started_by, launch_time: h.started_at, stopped_at: h.stopped_at, stop_reason: h.stop_reason,
    hold_until: h.hold_until && +h.hold_until > Date.now() ? h.hold_until : null, idle_stop_at: idleStop, runs, now: new Date().toISOString(),
  };
}

export async function startHost(by: string) {
  await tickHost();
  const h = (await one<Row>('select state from host where id = 1'))!;
  if (h.state === 'stopping') return { ok: false, error: 'The host is shutting down; start it again once it is off.' };
  if (h.state === 'off') await q("update host set state = 'starting', started_at = now(), started_by = $1, stop_reason = null where id = 1", [by]);
  return { ok: true };
}

export async function holdHost(hours: number) {
  await q("update host set hold_until = now() + ($1 || ' hours')::interval where id = 1 and state = 'on'", [String(Math.min(12, Math.max(1, hours)))]);
}

export async function stopHost(reason: string) {
  const running = (await one<{ n: string }>("select count(*) n from runs where state = 'running'"))!.n !== '0';
  if (running) return { ok: false, error: 'A run is in progress; the host turns off when it finishes.' };
  await q("update host set state = 'stopping', stopped_at = now(), stop_reason = $1 where id = 1 and state in ('on','starting')", [reason]);
  return { ok: true };
}

export async function hostIsOn() {
  await tickHost();
  return (await one<{ state: string }>('select state from host where id = 1'))!.state === 'on';
}
