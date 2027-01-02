/**
 * @file backend/src/features/Mortgage/router.ts
 * @description Express router for the Mortgage Payoff Calculator vertical slice.
 */

import { Router, Request, Response } from 'express';
import { MortgageService } from './service.js';
import { asyncHandler } from '../../shared/middleware/errorHandler.js';

export const mortgageRouter = Router();
const service = new MortgageService();

mortgageRouter.get('/', asyncHandler(async (req: Request, res: Response) => {
  void req;
  const payload = await service.getMortgageData();
  res.json(payload);
}));
