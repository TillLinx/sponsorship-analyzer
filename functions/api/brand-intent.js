import handler from "../../api/brand-intent.js";
import { adaptVercelHandler } from "./_adapter.js";

export const onRequest = adaptVercelHandler(handler);
