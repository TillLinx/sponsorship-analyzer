import handler from "../../api/ip-brands.js";
import { adaptVercelHandler } from "./_adapter.js";

export const onRequest = adaptVercelHandler(handler);
