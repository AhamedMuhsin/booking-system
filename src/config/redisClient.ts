import { Redis } from "ioredis";
import { env } from "./env.js";

// maxRetriesPerRequest: 1 makes commands fail fast when Redis is down,
// instead of making every HTTP request hang waiting for it
export const redisClient = new Redis(env.redisUrl, { maxRetriesPerRequest: 1 });