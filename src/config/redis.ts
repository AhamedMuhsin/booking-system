import { env } from "./env.js";

const url = new URL(env.redisUrl);

// BullMQ creates and manages its own connections from these options
export const redisConnection = {
  host: url.hostname,
  port: Number(url.port || 6379),
  password: url.password || undefined,
};