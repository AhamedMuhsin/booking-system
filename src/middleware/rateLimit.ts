import { rateLimit } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { env } from "../config/env.js";
import { redisClient } from "../config/redisClient.js";

function makeStore(prefix: string) {
  return new RedisStore({
    prefix: `rl:${prefix}:`,
    sendCommand: (command: string, ...args: string[]) =>
      redisClient.call(command, ...args) as Promise<any>,
  });
}

const common = {
  standardHeaders: "draft-7" as const, // sends RateLimit headers and Retry-After
  legacyHeaders: false,
  skip: () => !env.rateLimitEnabled,
  // If Redis is unreachable, let traffic through rather than taking the API down
  passOnStoreError: true,
};

const tooMany = { error: "Too many requests, please try again later" };

export const globalLimiter = rateLimit({
  ...common,
  windowMs: 60_000,
  limit: 300,
  message: tooMany,
  store: makeStore("global"),
});

// Counts only FAILED logins (4xx/5xx), so real users aren't punished for logging in
export const loginLimiter = rateLimit({
  ...common,
  windowMs: 15 * 60_000,
  limit: 10,
  skipSuccessfulRequests: true,
  message: tooMany,
  store: makeStore("login"),
});

export const registerLimiter = rateLimit({
  ...common,
  windowMs: 60 * 60_000,
  limit: 20,
  message: tooMany,
  store: makeStore("register"),
});

// Must run AFTER authenticate: it keys on the user, not the IP
export const bookingLimiter = rateLimit({
  ...common,
  windowMs: 60_000,
  limit: 20,
  message: tooMany,
  keyGenerator: (req) => `user:${req.user!.id}`,
  store: makeStore("booking"),
});