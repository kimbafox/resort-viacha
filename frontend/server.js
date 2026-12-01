import { createServer, request } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';
import { access } from 'node:fs/promises';
import { serveStatic } from '../backend/shared/static.js';
import { authService, postgresAuthService } from '../backend/auth/app.js';
import { bootstrapAdmin } from '../backend/auth/application/bootstrap.js';
import { reservationsService } from '../backend/reservations/app.js';
import { postgresTokenSecret } from '../backend/shared/postgres-secret.js';

const directory = fileURLToPath(new URL('./dist/', import.meta.url));

export function frontendServer({
  auth = process.env.AUTH_URL || 'http://127.0.0.1:3001',
  reservations = process.env.RESERVATIONS_URL || 'http://127.0.0.1:3002',
  staticDir = directory,
} = {}) {
  const targets = { auth: new URL(auth), booking: new URL(reservations) };
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      if (req.method === 'GET' && pathname === '/health') {
        const checks = await Promise.allSettled([
          access(join(staticDir, 'index.html')),
          ...Object.values(targets).map(async (target) => {
            const response = await fetch(new URL('/health', target), { signal: AbortSignal.timeout(2000) });
            await response.body?.cancel();
            if (!response.ok) throw new Error('Backend no disponible');
          }),
        ]);
        const healthy = checks.every(({ status }) => status === 'fulfilled');
        res.writeHead(healthy ? 200 : 503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(JSON.stringify({ status: healthy ? 'ok' : 'unavailable' }));
      }
      if (pathname === '/api-docs' || pathname === '/api-docs/') {
        return res.writeHead(302, { Location: '/api/auth/api-docs' }).end();
      }
      const legacyAuth = /^\/api\/(register|login|profile)$/.test(pathname);
      const legacyBooking = /^\/api\/(availability\/[^/]+|reservations(?:\/\d+)?)$/.test(pathname);
      const scope = /^\/api\/(auth|booking)(?:\/|$)/.exec(pathname)?.[1] || (legacyAuth ? 'auth' : legacyBooking ? 'booking' : null);
      if (!scope) {
        if (pathname.startsWith('/api/')) return res.writeHead(404).end();
        res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; connect-src 'self' https://router.project-osrm.org; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
        return await serveStatic(req, res, staticDir, pathname);
      }
      const target = targets[scope];
      const headers = {};
      for (const name of ['authorization', 'content-type', 'content-length', 'idempotency-key']) {
        if (req.headers[name] !== undefined) headers[name] = req.headers[name];
      }
      const upstream = request({
        hostname: target.hostname, port: target.port, method: req.method, path: legacyAuth || legacyBooking ? req.url.slice(4) : req.url, headers,
        timeout: 15_000,
      }, (reply) => {
        res.writeHead(reply.statusCode, reply.headers);
        reply.on('error', () => res.destroy());
        reply.pipe(res);
      });
      upstream.on('timeout', () => upstream.destroy(new Error('Tiempo de espera')));
      upstream.on('error', () => {
        if (res.headersSent) return res.destroy();
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ success: false, message: 'El servicio no responde. Inténtalo de nuevo.' }));
      });
      req.on('error', () => upstream.destroy());
      res.on('close', () => {
        if (!res.writableFinished) upstream.destroy();
      });
      req.pipe(upstream);
    } catch {
      if (res.headersSent) return res.destroy();
      res.writeHead(400).end();
    }
  });
}

export async function startFrontend({ staticDir = directory } = {}) {
  const services = [];
  const startLocal = async server => {
    services.push(server);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    return `http://127.0.0.1:${server.address().port}`;
  };
  try {
    await access(join(staticDir, 'index.html'));
    let auth = process.env.AUTH_URL;
    let reservations = process.env.RESERVATIONS_URL;
    const secret = process.env.JWT_SECRET || (process.env.DATABASE_URL && (!auth || !reservations)
      ? await postgresTokenSecret(process.env.DATABASE_URL)
      : undefined);
    if (!auth) {
      if (process.env.DATABASE_URL) {
        auth = await startLocal(await postgresAuthService({ connectionString: process.env.DATABASE_URL, secret }));
      } else {
        if (process.env.NODE_ENV === 'production') throw new Error('Configura DATABASE_URL para conectar con PostgreSQL.');
        const path = process.env.AUTH_DB || 'data/auth.sqlite';
        await bootstrapAdmin({ path, email: process.env.ADMIN_BOOTSTRAP_EMAIL, password: process.env.ADMIN_BOOTSTRAP_PASSWORD });
        auth = await startLocal(authService({ path, secret }));
      }
    }
    if (!reservations) {
      console.warn('Las reservas y operaciones locales usan SQLite; no se guardan en PostgreSQL.');
      reservations = await startLocal(reservationsService({ path: process.env.RESERVATIONS_DB || 'data/reservas.sqlite', secret }));
    }
    const server = frontendServer({ auth, reservations, staticDir });
    services.push(server);
    return { server, services };
  } catch (error) {
    for (const service of services) service.close();
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.umask(0o077);
  const { server, services } = await startFrontend();
  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => console.log(`Resort Viacha en http://localhost:${port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      for (const service of services) service.close();
    });
  }
}
