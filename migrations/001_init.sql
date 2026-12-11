CREATE TABLE users (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE events (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title           TEXT NOT NULL,
  description     TEXT,
  venue           TEXT NOT NULL,
  starts_at       TIMESTAMPTZ NOT NULL,
  total_seats     INT NOT NULL CHECK (total_seats > 0),
  available_seats INT NOT NULL,
  price           NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  created_by      BIGINT NOT NULL REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (available_seats >= 0 AND available_seats <= total_seats)
);

CREATE TABLE bookings (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         BIGINT NOT NULL REFERENCES users(id),
  event_id        BIGINT NOT NULL REFERENCES events(id),
  seat_count      INT NOT NULL CHECK (seat_count > 0),
  status          TEXT NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING', 'CONFIRMED', 'CANCELLED', 'EXPIRED')),
  expires_at      TIMESTAMPTZ NOT NULL,
  idempotency_key TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);

CREATE TABLE payments (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id   BIGINT NOT NULL REFERENCES bookings(id),
  amount       NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
  status       TEXT NOT NULL CHECK (status IN ('SUCCESS', 'FAILED')),
  provider_ref TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_bookings_user ON bookings (user_id);
CREATE INDEX idx_bookings_event_status ON bookings (event_id, status);
CREATE INDEX idx_bookings_status_expires ON bookings (status, expires_at);
CREATE INDEX idx_events_starts_at ON events (starts_at);
CREATE INDEX idx_payments_booking ON payments (booking_id);