import { purgeSecurityEvents } from "./data/audit";
import { deleteExpiredRateLimitRows } from "./data/auth/rate-limit-cleanup";

// A file at the root of src, such as the proxy, reaching the cleanups.
export const cleanups = [purgeSecurityEvents, deleteExpiredRateLimitRows];
