import { pool } from "../../config/db.js";
import { AppError } from "../../utils/AppError.js";

interface EventDto {
  id: number;
  title: string;
  description: string | null;
  venue: string;
  startsAt: Date;
  totalSeats: number;
  availableSeats: number;
  price: number;
  createdBy: number;
  createdAt: Date;
}

// pg returns BIGINT and NUMERIC as strings, so convert at the boundary
function toDto(r: Record<string, any>): EventDto {
  return {
    id: Number(r.id),
    title: r.title,
    description: r.description,
    venue: r.venue,
    startsAt: r.starts_at,
    totalSeats: r.total_seats,
    availableSeats: r.available_seats,
    price: Number(r.price),
    createdBy: Number(r.created_by),
    createdAt: r.created_at,
  };
}

export async function createEvent(
  input: {
    title: string;
    description?: string;
    venue: string;
    startsAt: Date;
    totalSeats: number;
    price: number;
  },
  adminId: number
) {
  const { rows } = await pool.query(
    `INSERT INTO events
       (title, description, venue, starts_at, total_seats, available_seats, price, created_by)
     VALUES ($1, $2, $3, $4, $5, $5, $6, $7)
     RETURNING *`,
    [input.title, input.description ?? null, input.venue, input.startsAt, input.totalSeats, input.price, adminId]
  );
  return toDto(rows[0]);
}

export async function listEvents(query: {
  page: number;
  limit: number;
  q?: string;
  from: Date;
  to?: Date;
}) {
  const conditions = ["starts_at >= $1"];
  const params: unknown[] = [query.from];

  if (query.to) {
    params.push(query.to);
    conditions.push(`starts_at <= $${params.length}`);
  }
  if (query.q) {
    params.push(`%${query.q}%`);
    conditions.push(`title ILIKE $${params.length}`);
  }
  const where = conditions.join(" AND ");

  const countResult = await pool.query(`SELECT COUNT(*) FROM events WHERE ${where}`, params);
  const total = Number(countResult.rows[0].count);

  const offset = (query.page - 1) * query.limit;
  const { rows } = await pool.query(
    `SELECT * FROM events WHERE ${where}
     ORDER BY starts_at ASC, id ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, offset]
  );

  return {
    data: rows.map(toDto),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

export async function getEvent(id: number) {
  const { rows } = await pool.query("SELECT * FROM events WHERE id = $1", [id]);
  if (!rows[0]) throw new AppError(404, "Event not found");
  return toDto(rows[0]);
}

const columnFor: Record<string, string> = {
  title: "title",
  description: "description",
  venue: "venue",
  startsAt: "starts_at",
  price: "price",
};

export async function updateEvent(id: number, input: Record<string, unknown>) {
  const sets: string[] = [];
  const params: unknown[] = [];

  for (const [key, column] of Object.entries(columnFor)) {
    if (input[key] !== undefined) {
      params.push(input[key]);
      sets.push(`${column} = $${params.length}`);
    }
  }

  // Changing total seats shifts available seats by the same amount
  if (input.totalSeats !== undefined) {
    params.push(input.totalSeats);
    const n = params.length;
    sets.push(`available_seats = available_seats + ($${n} - total_seats)`);
    sets.push(`total_seats = $${n}`);
  }

  params.push(id);
  try {
    const { rows } = await pool.query(
      `UPDATE events SET ${sets.join(", ")} WHERE id = $${params.length} RETURNING *`,
      params
    );
    if (!rows[0]) throw new AppError(404, "Event not found");
    return toDto(rows[0]);
  } catch (err) {
    // CHECK constraint violation: new total is lower than seats already booked
    if ((err as { code?: string }).code === "23514") {
      throw new AppError(409, "totalSeats cannot be lower than the seats already booked");
    }
    throw err;
  }
}

export async function deleteEvent(id: number) {
  try {
    const result = await pool.query("DELETE FROM events WHERE id = $1", [id]);
    if (result.rowCount === 0) throw new AppError(404, "Event not found");
  } catch (err) {
    // FOREIGN KEY violation: bookings reference this event
    if ((err as { code?: string }).code === "23503") {
      throw new AppError(409, "Event has bookings and cannot be deleted");
    }
    throw err;
  }
}