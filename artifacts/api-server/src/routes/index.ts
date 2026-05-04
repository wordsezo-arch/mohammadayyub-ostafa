import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import marketRouter from "./market";
import walletRouter from "./wallet";
import tradesRouter from "./trades";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(marketRouter);
router.use(walletRouter);
router.use(tradesRouter);

export default router;
