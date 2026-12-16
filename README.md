"# booking-system" 
# Event Booking API

![CI](https://github.com/AhamedMuhsin/booking-system/actions/workflows/ci.yml/badge.svg)

A backend for booking seats at events, built to answer one question properly: **what happens when 100 people try to book the last 10 seats at the same moment?**

**Live demo:** https://booking-system-akz4.onrender.com/docs (interactive API docs)

> The demo runs on free hosting that sleeps when idle, so the first request can take up to a minute to wake up.

## What it does

- Users register and log in (JWT) and browse events. Admins create and manage events.
- Booking holds seats for 10 minutes. The user pays to confirm, or cancels, or the hold expires automatically and the seats go back on sale.
- Confirmation emails are sent through a background queue with retries.

## Why it's interesting

**It never oversells.** Seats are taken with a single conditional SQL update inside a transaction:

```sql
UPDATE events SET available_seats = available_seats - $1
WHERE id = $2 AND available_seats >= $1
```

Postgres locks the row, so concurrent requests queue up and each one re-checks the remaining seats. A `CHECK (available_seats >= 0)` constraint backs this up at the database level.

**It's safe to retry.** Booking requests need an `Idempotency-Key`. Sending the same request twice, or twenty times at once, creates one booking.

**It cleans up after itself.** Each booking schedules a delayed job that releases unpaid seats. A sweeper runs every minute as a safety net, so even if Redis loses its jobs, nothing stays held forever.

**It's protected.** Redis-backed rate limiting: strict on failed logins, per-user on bookings.

## Proof: concurrency test

`npm run test:concurrency` fires simultaneous requests at a real running server, then checks the database directly. Results from a local run:

| Scenario | Result |
|---|---|
| 100 users each book 1 seat, event has 10 seats | exactly **10 succeed**, 90 rejected with 409, in about 310 ms |
| 40 users each book 2 seats, event has 15 seats | exactly **7 succeed**, 14 of 15 seats booked, no partial bookings |
| 1 user sends the same request 20 times at once | **1 booking** created, 19 get that booking back |

This test runs in CI on every push.

## Architecture

```mermaid
flowchart LR
    C[Client or Swagger UI] --> A[Express API]
    A -->|reads and writes| P[(Postgres)]
    A -->|rate limit counters and job enqueue| R[(Redis)]
    R --> W[BullMQ workers]
    W -->|expire holds and send emails| P
```

```mermaid
sequenceDiagram
    participant U as User
    participant A as API
    participant D as Postgres
    participant Q as Redis queue
    participant W as Worker
    U->>A: POST /events/1/bookings with Idempotency-Key
    A->>D: BEGIN, atomic seat update, insert booking, COMMIT
    A->>Q: schedule expiry job for 10 minutes later
    A-->>U: 201 PENDING booking
    alt user pays in time
        U->>A: POST /bookings/id/pay
        A->>D: lock booking row, record payment, set CONFIRMED
        A->>Q: enqueue confirmation email
    else hold expires
        Q->>W: expiry job fires
        W->>D: if still PENDING, release seats, set EXPIRED
    end
```

## Tech stack

Node.js, TypeScript, Express, PostgreSQL, Redis, BullMQ, Zod, JWT, Docker, GitHub Actions. Hosted on Render (API), Neon (Postgres), and Render Key Value (Redis).

## API overview

Full interactive docs at `/docs`.

| Method | Path | Access |
|---|---|---|
| POST | `/auth/register`, `/auth/login` | public |
| GET | `/auth/me` | user |
| GET | `/events`, `/events/:id` | public |
| POST, PATCH, DELETE | `/events`, `/events/:id` | admin |
| POST | `/events/:id/bookings` | user |
| GET | `/bookings` | user |
| POST | `/bookings/:id/pay`, `/bookings/:id/cancel` | user |

## Run it locally

Requires Node.js 24, Docker, and Git.

```bash
git clone https://github.com/AhamedMuhsin/booking-system.git
cd booking-system
npm install
cp .env.example .env        # on Windows: copy .env.example .env
# edit .env: set JWT_SECRET to a long random string

docker compose up -d        # Postgres and Redis
npm run migrate
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=choose-one npm run seed:admin

npm run dev                 # API on http://localhost:3000
npm run worker              # in a second terminal: background jobs
```

Or run everything in containers: `docker compose --profile app up --build`.

## Tests

```bash
npm run smoke               # book, pay, and email flow against a running server
npm run test:concurrency    # needs RATE_LIMIT_ENABLED=false in .env
```

## Design notes and limitations

- Payments are simulated and emails are logged rather than sent. The queue, retries, and idempotency around them are real.
- Auth uses a 1-hour access token with no refresh token. Role changes apply after the next login.
- Pagination is offset-based. Keyset pagination would scale better for very large tables.
- On free hosting, the queue workers run inside the API process (`RUN_WORKERS_IN_API=true`). Locally and in Docker they run as a separate process.