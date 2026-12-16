import handler from "../../api/potential-brands.js";
import { adaptVercelHandler } from "./_adapter.js";

export const onRequest = adaptVercelHandler(handler);
