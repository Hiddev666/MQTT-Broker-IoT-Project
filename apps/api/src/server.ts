import { createApiApp } from './app.js';
import { loadApiConfig } from './config/index.js';
import { createLogger } from './logger.js';
import { PrismaBackendRepository } from './repository/prisma.js';

const config = loadApiConfig();
const logger = createLogger('api');
const repository = new PrismaBackendRepository(config.databaseUrl);
const app = createApiApp({ repository, config, logger });

const server = app.listen(config.port, () => {
  logger.info('api.listening', { port: config.port, nodeEnv: config.nodeEnv });
});

function shutdown(signal: string): void {
  logger.info('api.shutdown', { signal });
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
