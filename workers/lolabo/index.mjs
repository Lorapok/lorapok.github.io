import { DurableObject } from 'cloudflare:workers';
import { runSlot } from './schedule.mjs';
const PORT = 8080;

export class LoLaBoRunner extends DurableObject {
  starting;
  busy = false;

  async ensureReady() {
    const container = this.ctx.container;
    if (!container?.running) {
      if (!this.env.FIREBASE_SERVICE_ACCOUNT || !this.env.GEMINI_API_KEY) {
        throw new Error('LoLaBo runtime secrets are not configured');
      }
      if (!container) throw new Error('LoLaBo container binding is missing');
      container.start({
        image: container.images.base,
        instance: 'lite',
        enableInternet: true,
        env: {
          FIREBASE_SERVICE_ACCOUNT: this.env.FIREBASE_SERVICE_ACCOUNT,
          GEMINI_API_KEY: this.env.GEMINI_API_KEY
        }
      });
    }
    await container.setInactivityTimeout(14 * 60_000);
    const port = container.getTcpPort(PORT);
    for (let i = 0; i < 100; i++) {
      try {
        const response = await port.fetch('http://container/health', { signal: AbortSignal.timeout(800) });
        await response.body?.cancel();
        if (response.ok) return port;
      } catch { /* readiness only; do not retry a started generation */ }
      await scheduler.wait(250);
    }
    throw new Error('LoLaBo container failed its readiness check');
  }

  async run(scheduledTime) {
    if (this.busy) return 'busy';
    this.busy = true;
    try {
      return await runSlot(this.ctx.storage, scheduledTime, async () => {
        this.starting ??= this.ensureReady().finally(() => { this.starting = undefined; });
        const port = await this.starting;
        // Readiness probes can retry; an accepted generation must not be repeated.
        return async () => {
          const res = await port.fetch('http://container/draft', {
            method: 'POST', signal: AbortSignal.timeout(12 * 60_000)
          });
          await res.body?.cancel();
          if (!res.ok) throw new Error('LoLaBo generation failed with HTTP ' + res.status);
        };
      });
    } finally {
      this.busy = false;
    }
  }
}

export default {
  fetch() { return new Response('Not found', { status: 404 }); },
  async scheduled(event, env) {
    if (env.LOLABO_ENABLED !== 'true') return;
    const result = await env.LOLABO.getByName('production').run(event.scheduledTime);
    console.log('LoLaBo scheduled outcome:', result);
  }
};
