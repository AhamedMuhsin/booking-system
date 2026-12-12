import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing env var: ${name}`);
  return value;
}

export const env = {
  port: Number(process.env.PORT ?? 3000),
  rateLimitEnabled: process.env.RATE_LIMIT_ENABLED !== "false",
  runWorkersInApi: process.env.RUN_WORKERS_IN_API === "true",
  trustProxy: Number(process.env.TRUST_PROXY ?? 0),
  databaseUrl:
    process.env.DATABASE_URL ??
    "postgres://booking:booking@localhost:5432/booking",
  jwtSecret: required("JWT_SECRET"),
  jwtExpiresInSeconds: Number(process.env.JWT_EXPIRES_IN_SECONDS ?? 3600),
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  bookingHoldSeconds: Number(process.env.BOOKING_HOLD_SECONDS ?? 600),
};