import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { Server as SocketServer } from 'socket.io';
import { config } from './config.js';
import { getStats, listSoups } from './db.js';
import { registerRoomHandlers, type IO } from './rooms.js';

export async function buildServer(): Promise<{ app: ReturnType<typeof Fastify>; io: IO }> {
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL ?? 'info' },
    bodyLimit: 64 * 1024,
  });

  const origins = config.corsOrigin
    ? config.corsOrigin.split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  if (origins.length > 0) {
    await app.register(cors, { origin: origins, credentials: true });
  }

  app.get('/api/health', async () => ({ ok: true, uptime: Math.round(process.uptime()) }));
  app.get('/api/soups', async () => ({ soups: listSoups() }));
  app.get('/api/stats', async () => getStats());

  const webDist = path.resolve(config.webDist);
  if (fs.existsSync(path.join(webDist, 'index.html'))) {
    await app.register(fastifyStatic, { root: webDist, prefix: '/' });
    app.setNotFoundHandler((req, reply) => {
      const url = req.raw.url ?? '';
      if (url.startsWith('/api/') || url.startsWith('/socket.io') || url.startsWith('/assets/')) {
        return reply.code(404).send({ error: 'Not Found' });
      }
      return reply.type('text/html').sendFile('index.html');
    });
  }

  const io: IO = new SocketServer(app.server, {
    path: '/socket.io',
    serveClient: false,
    maxHttpBufferSize: 100 * 1024,
    pingInterval: 25_000,
    pingTimeout: 20_000,
    ...(origins.length > 0 ? { cors: { origin: origins, credentials: true } } : {}),
  });

  registerRoomHandlers(io);
  return { app, io };
}
