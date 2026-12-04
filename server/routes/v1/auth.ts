import { Router } from 'express';
import { requireOwnerAuth } from '../../middleware/auth.js';

export const authRouter = Router();

authRouter.get('/auth/me', requireOwnerAuth, (req, res) => {
  res.status(200).json({
    owner: req.owner,
    correlationId: req.correlationId,
  });
});
