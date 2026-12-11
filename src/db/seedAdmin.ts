import bcrypt from "bcryptjs";
import { pool } from "../config/db.js";

const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;

if (!email || !password) {
  console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD before running this script.");
  process.exit(1);
}

const hash = await bcrypt.hash(password, 10);

// Safe to run repeatedly: creates the admin, or promotes and resets an existing user
await pool.query(
  `INSERT INTO users (name, email, password_hash, role)
   VALUES ('Admin', $1, $2, 'admin')
   ON CONFLICT (email) DO UPDATE
     SET role = 'admin', password_hash = EXCLUDED.password_hash`,
  [email.toLowerCase(), hash]
);

console.log(`Admin ready: ${email}`);
await pool.end();