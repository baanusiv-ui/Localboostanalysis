import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './services/logger.js';

const app = createApp();

app.listen(env.PORT, () => {
  logger.info('Paanagam Intelligence API server started', {
    port: env.PORT,
    nodeEnv: env.NODE_ENV,
    phase: '01',
  });
});
