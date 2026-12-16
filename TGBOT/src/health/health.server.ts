import { createServer, type Server } from 'node:http';

/** Healthcheck бота (9.4): 200, если аренда экземпляра у нас и цикл обновлений жив. */
export function startHealthServer(port: number, probe: () => { ok: boolean; details: Record<string, unknown> }): Server | null {
  if (port === 0) return null;
  const server = createServer((req, res) => {
    if (req.url !== '/health') {
      res.writeHead(404).end();
      return;
    }
    const state = probe();
    res.writeHead(state.ok ? 200 : 503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: state.ok, ...state.details }));
  });
  server.listen(port, '0.0.0.0');
  return server;
}
