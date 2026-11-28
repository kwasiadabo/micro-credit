import env from './config/env.js';
import logger from './lib/logger.js';
import { sequelize } from './models/index.js';
import { createApp } from './app.js';

await sequelize.authenticate();
const server = createApp().listen(env.PORT, env.HOST, () => logger.info(`API listening on http://${env.HOST}:${env.PORT}`));

const shutdown = async () => {
  server.close();
  await sequelize.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
