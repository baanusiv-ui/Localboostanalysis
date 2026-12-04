import { Router } from 'express';
import { aiAdvisorRouter } from './aiAdvisor.js';
import { authRouter } from './auth.js';
import { automationRouter } from './automation.js';
import { customersRouter } from './customers.js';
import { financeRouter } from './finance.js';
import { growthRouter } from './growth.js';
import { healthRouter } from './health.js';
import { intelligenceRouter } from './intelligence.js';
import { inventoryRouter } from './inventory.js';
import { marketingRouter } from './marketing.js';
import { operationsRouter } from './operations.js';
import { whatsappRouter } from './whatsapp.js';

export const v1Router = Router();

v1Router.use(healthRouter);
v1Router.use(authRouter);
v1Router.use(intelligenceRouter);
v1Router.use(financeRouter);
v1Router.use(inventoryRouter);
v1Router.use(operationsRouter);
v1Router.use(customersRouter);
v1Router.use(marketingRouter);
v1Router.use(growthRouter);
v1Router.use(whatsappRouter);
v1Router.use(aiAdvisorRouter);
v1Router.use(automationRouter);
