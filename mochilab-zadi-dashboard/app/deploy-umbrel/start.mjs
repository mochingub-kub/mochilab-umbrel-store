import {constants, accessSync} from 'node:fs';
import {createServer} from 'node:http';
import {resolveAuthConfig} from './access.mjs';
import {startProductionServer} from './server.mjs';

export function startUmbrelServer(env = process.env) {
  let ready;
  try {
    resolveAuthConfig(env);
    // Preserve the empty destination until the administrator copies in a snapshot.
    accessSync(env.ZADI_DB_PATH, constants.R_OK | constants.W_OK);
    ready = true;
  } catch {
    ready = false;
  }

  if (ready) return startProductionServer(env);

  const server = createServer((_req, res) => {
    res.writeHead(403, {'Cache-Control': 'private, no-store'});
    res.end('Owner authorization required');
  });
  server.listen(Number(env.ZADI_PORT ?? 8787), env.ZADI_BIND ?? '127.0.0.1');
  console.error('ZADI setup requires Access settings and a writable local snapshot. Restart after setup.');
  return {server, close: () => new Promise(resolve => server.close(resolve))};
}

if (import.meta.url === 'file://' + process.argv[1]) startUmbrelServer();
