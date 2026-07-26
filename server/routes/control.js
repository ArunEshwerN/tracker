import { sendJson } from '../lib/http.js';

/**
 * Health probe used by the Windows launcher and by the in-app status pill.
 */
export function mountHealth(server) {
  server.middlewares.use('/api/health', (req, res) => {
    sendJson(res, 200, {
      app: 'whu',
      storage: 'local',
      pid: process.pid,
      startedAt: START_TIME,
      uptimeSeconds: Math.round(process.uptime()),
    });
  });
}

const START_TIME = new Date().toISOString();

/**
 * Local shutdown endpoint.
 *
 * Used by the in-app Quit button and by scripts/stop.bat. The custom header
 * stops an ordinary webpage or form from shutting WHU down, and the Vite
 * server itself is bound only to 127.0.0.1.
 */
export function mountShutdown(server) {
  server.middlewares.use('/api/shutdown', (req, res) => {
    const command = String(
      req.headers['x-whu-command'] || ''
    ).toLowerCase();

    if (req.method !== 'POST' || command !== 'stop') {
      res.setHeader('Allow', 'POST');
      sendJson(res, 403, { error: 'Invalid shutdown request' });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      message: 'WHU is shutting down',
    });

    setTimeout(async () => {
      try {
        await server.close();
      } catch {
        // The fallback stop script can still terminate the listener.
      }

      process.exit(0);
    }, 200);
  });
}
