import { buildServer } from './server.js';
import { config } from './config.js';
import { closeDb } from './db.js';

const { app, io } = await buildServer();

try {
  await app.listen({ port: config.port, host: config.host });
  app.log.info(`TurtleSoup listening on http://${config.host}:${config.port}`);
  app.log.info(`Data dir: ${config.dataDir}`);
  app.log.info(`Web dist: ${config.webDist}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info(`Received ${signal}, shutting down...`);
  io.close();
  await app.close();
  closeDb();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
