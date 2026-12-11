import { purgeSecurityEvents } from "./audit";
import { deleteExpiredRateLimitRows } from "./auth/rate-limit-cleanup";

// A file directly in the data layer's folder reaching the cleanups.
export const cleanups = [purgeSecurityEvents, deleteExpiredRateLimitRows];
