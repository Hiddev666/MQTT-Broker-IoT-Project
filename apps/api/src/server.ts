import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiApp } from './app.js';
import { loadApiConfig } from './config/index.js';
import { createLogger } from './logger.js';
import { PrismaBackendRepository } from './repository/prisma.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultStaticDir = path.resolve(__dirname, '../../web/dist');

const config = loadApiConfig();
const logger = createLogger('api');
const repository = new PrismaBackendRepository(config.databaseUrl);
const app = createApiApp({
  repository,
  config,
  logger,
  staticDir: process.env.WEB_DIST_DIR ?? defaultStaticDir,
});

const server = app.listen(config.port, () => {
  logger.info('api.listening', { port: config.port, nodeEnv: config.nodeEnv });
});

function shutdown(signal: string): void {
  logger.info('api.shutdown', { signal });
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
