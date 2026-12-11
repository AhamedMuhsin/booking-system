import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { pool } from "../../config/db.js";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/AppError.js";

type Role = "user" | "admin";

interface PublicUser {
  id: number;
  name: string;
  email: string;
  role: Role;
}

function signToken(user: PublicUser): string {
  return jwt.sign({ role: user.role }, env.jwtSecret, {
    subject: String(user.id),
    expiresIn: env.jwtExpiresInSeconds,
  });
}

export async function register(input: { name: string; email: string; password: string }) {
  const passwordHash = await bcrypt.hash(input.password, 10);

  try {
    const { rows } = await pool.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, role`,
      [input.name, input.email, passwordHash]
    );
    const user: PublicUser = { ...rows[0], id: Number(rows[0].id) };
    return { user, token: signToken(user) };
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      throw new AppError(409, "Email already registered");
    }
    throw err;
  }
}

export async function login(input: { email: string; password: string }) {
  const { rows } = await pool.query(
    "SELECT id, name, email, role, password_hash FROM users WHERE email = $1",
    [input.email]
  );
  const row = rows[0];
  const passwordOk = row ? await bcrypt.compare(input.password, row.password_hash) : false;

  if (!row || !passwordOk) {
    throw new AppError(401, "Invalid email or password");
  }

  const user: PublicUser = {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    role: row.role,
  };
  return { user, token: signToken(user) };
}

export async function getUserById(id: number): Promise<PublicUser> {
  const { rows } = await pool.query(
    "SELECT id, name, email, role FROM users WHERE id = $1",
    [id]
  );
  if (!rows[0]) throw new AppError(404, "User not found");
  return { ...rows[0], id: Number(rows[0].id) };
}