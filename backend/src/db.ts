import mysql from "mysql2/promise";
import { hashPassword } from "./auth.js";

let pool: mysql.Pool | null = null;

export function getPool(): mysql.Pool {
  if (pool) return pool;

  pool = mysql.createPool({
    host: process.env.MYSQL_HOST || process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.MYSQL_PORT || process.env.DB_PORT || 3306),
    user: process.env.MYSQL_USER || process.env.DB_USER || "root",
    password: process.env.MYSQL_PASSWORD || process.env.DB_PASSWORD || "",
    database: process.env.MYSQL_DATABASE || process.env.DB_NAME || "bitlyt_cloud",
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    timezone: "Z",
  });

  return pool;
}

export async function seedSuperAdminIfMissing(): Promise<void> {
  try {
    const db = getPool();
    const [rows] = await db.query<mysql.RowDataPacket[]>(
      "SELECT id FROM users WHERE role = 'super_admin' LIMIT 1"
    );
    if (rows.length > 0) return;

    const email = process.env.SUPER_ADMIN_EMAIL || "admin@bitlyt.pk";
    const name = process.env.SUPER_ADMIN_NAME || "BitLyt Super Admin";
    const rawPass = process.env.SUPER_ADMIN_PASSWORD || "ChangeMeStrongPassword123!";
    const passwordHash = hashPassword(rawPass);

    await db.query(
      `INSERT INTO users (name, email, phone, password_hash, role, is_active)
       VALUES (?, ?, '', ?, 'super_admin', 1)`,
      [name, email, passwordHash]
    );
    console.log(`Seeded initial Super Admin: ${email}`);
  } catch (err) {
    // If users table doesn't exist, don't fail the server
    if ((err as any).code === 'ER_NO_SUCH_TABLE') {
      console.warn('Users table does not exist yet, skipping super admin seed');
      return;
    }
    throw err;
  }
}
