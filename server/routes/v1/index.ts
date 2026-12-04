import { Router } from 'express';
import { authRouter } from './auth.js';
import { healthRouter } from './health.js';
import { intelligenceRouter } from './intelligence.js';

export const v1Router = Router();

v1Router.use(healthRouter);
v1Router.use(authRouter);
v1Router.use(intelligenceRouter);
