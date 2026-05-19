import { Router, type IRouter } from "express";
import healthRouter from "./health";
import projectsRouter from "./projects";
import generationsRouter from "./generations";
import regulationsRouter from "./regulations";
import seoRouter from "./seo";
import statsRouter from "./stats";

const router: IRouter = Router();

router.use(healthRouter);
router.use(projectsRouter);
router.use(generationsRouter);
router.use(regulationsRouter);
router.use(seoRouter);
router.use(statsRouter);

export default router;
