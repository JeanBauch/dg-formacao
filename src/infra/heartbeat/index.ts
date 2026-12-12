import { env } from "@/env";
import { httpHeartbeat } from "./http";

// The heartbeat interface (ADR-009, item 1): how a job tells the uptime
// monitor it ran to the end. Without a ping within the period and its grace,
// the monitor alerts (B4.12).
export type Heartbeat = {
  // Resolves once the heartbeat took the ping, and rejects with a
  // HeartbeatPingError when it did not.
  ping(): Promise<void>;
};

// The adapter of an environment with no heartbeat: a ping does nothing.
const noHeartbeat: Heartbeat = { ping: async () => {} };

// The daily job's heartbeat, the adapter the validated configuration chooses:
// production's has its URL, which the other environments refuse, so only
// production's job pings it.
export const dailyJobHeartbeat: Heartbeat = env.DAILY_JOB_HEARTBEAT_URL
  ? httpHeartbeat({ url: env.DAILY_JOB_HEARTBEAT_URL })
  : noHeartbeat;
