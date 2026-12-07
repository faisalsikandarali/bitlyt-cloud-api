import { FastifyPluginAsync } from "fastify";
import mysql from "mysql2/promise";
import { getPool } from "../db.js";
import { hashPassword, requireAuth, requireRole, signJwt, verifyPassword } from "../auth.js";

export const authRoutes: FastifyPluginAsync = async (app) => {
  // POST /api/cloud/auth/register - Register a new Shop Owner + Shop
  app.post("/api/cloud/auth/register", async (request, reply) => {
    const body = request.body as {
      name?: string;
      email?: string;
      phone?: string;
      password?: string;
      shopName?: string;
      city?: string;
    };

    if (!body.name || !body.email || !body.password || !body.shopName) {
      return reply.status(400).send({
        success: false,
        error: "name, email, password, and shopName are required",
      });
    }

    const db = getPool();
    const email = body.email.trim().toLowerCase();
    const [existing] = await db.query<mysql.RowDataPacket[]>(
      "SELECT id FROM users WHERE email = ? LIMIT 1",
      [email]
    );
    if (existing.length > 0) {
      return reply.status(409).send({ success: false, error: "Email already registered" });
    }

    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [userRes] = await conn.query<mysql.ResultSetHeader>(
        `INSERT INTO users (name, email, phone, password_hash, role, is_active)
         VALUES (?, ?, ?, ?, 'owner', 1)`,
        [body.name.trim(), email, (body.phone || "").trim(), hashPassword(body.password)]
      );
      const ownerId = userRes.insertId;

      const [shopRes] = await conn.query<mysql.ResultSetHeader>(
        `INSERT INTO shops (owner_id, shop_name, phone, city) VALUES (?, ?, ?, ?)`,
        [ownerId, body.shopName.trim(), (body.phone || "").trim(), (body.city || "").trim()]
      );
      const shopId = shopRes.insertId;

      await conn.query("UPDATE users SET owner_id = ?, shop_id = ? WHERE id = ?", [
        ownerId,
        shopId,
        ownerId,
      ]);
      await conn.commit();

      const token = signJwt({
        userId: ownerId,
        email,
        role: "owner",
        ownerId,
        shopId,
      });

      return {
        success: true,
        token,
        user: { id: ownerId, name: body.name.trim(), email, role: "owner", ownerId, shopId },
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  });

  // POST /api/cloud/auth/login - Login for Super Admin, Shop Owner, or Employee
  app.post("/api/cloud/auth/login", async (request, reply) => {
    const body = request.body as { email?: string; password?: string };
    if (!body.email || !body.password) {
      return reply.status(400).send({ success: false, error: "email and password are required" });
    }

    const db = getPool();
    const email = body.email.trim().toLowerCase();
    const [rows] = await db.query<mysql.RowDataPacket[]>(
      "SELECT * FROM users WHERE email = ? LIMIT 1",
      [email]
    );
    const user = rows[0];
    if (!user || !verifyPassword(body.password, user.password_hash)) {
      return reply.status(401).send({ success: false, error: "Invalid email or password" });
    }
    if (!user.is_active) {
      return reply.status(403).send({ success: false, error: "Account is disabled" });
    }

    await db.query("UPDATE users SET last_login_at = NOW() WHERE id = ?", [user.id]);

    const ownerId = user.role === "owner" ? user.id : user.owner_id || user.id;
    const token = signJwt({
      userId: user.id,
      email: user.email,
      role: user.role,
      ownerId,
      shopId: user.shop_id || null,
    });

    return {
      success: true,
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        ownerId,
        shopId: user.shop_id || null,
      },
    };
  });

  // GET /api/cloud/auth/me
  app.get("/api/cloud/auth/me", async (request, reply) => {
    const auth = await requireAuth(request, reply);
    if (!auth) return;
    const db = getPool();
    const [rows] = await db.query<mysql.RowDataPacket[]>(
      "SELECT id, name, email, phone, role, owner_id, shop_id, is_active FROM users WHERE id = ? LIMIT 1",
      [auth.userId]
    );
    return { success: true, user: rows[0] || null };
  });

  // GET /api/cloud/owner/employees - Owner lists their employees
  app.get("/api/cloud/owner/employees", async (request, reply) => {
    const auth = await requireRole(request, reply, ["owner", "super_admin"]);
    if (!auth) return;
    const db = getPool();
    const [rows] = await db.query<mysql.RowDataPacket[]>(
      `SELECT id, name, email, phone, shop_id, is_active, last_login_at, created_at
       FROM users WHERE role = 'employee' AND owner_id = ? ORDER BY id DESC`,
      [auth.ownerId]
    );
    return { success: true, employees: rows };
  });

  // POST /api/cloud/owner/employees - Owner creates an employee login (enforces plan max_employees)
  app.post("/api/cloud/owner/employees", async (request, reply) => {
    const auth = await requireRole(request, reply, ["owner"]);
    if (!auth) return;
    const body = request.body as { name?: string; email?: string; phone?: string; password?: string; shopId?: number };
    if (!body.name || !body.email || !body.password) {
      return reply.status(400).send({ success: false, error: "name, email, and password are required" });
    }

    const db = getPool();
    // Check active license max_employees
    const [licRows] = await db.query<mysql.RowDataPacket[]>(
      `SELECT p.max_employees FROM licenses l
       JOIN plans p ON p.id = l.plan_id
       WHERE l.owner_id = ? AND l.status = 'active'
       ORDER BY l.id DESC LIMIT 1`,
      [auth.ownerId]
    );
    const maxEmployees = licRows[0]?.max_employees ?? 1;
    const [countRows] = await db.query<mysql.RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM users WHERE role = 'employee' AND owner_id = ? AND is_active = 1",
      [auth.ownerId]
    );
    if ((countRows[0]?.cnt || 0) >= maxEmployees) {
      return reply.status(403).send({
        success: false,
        error: `Plan limit reached: max ${maxEmployees} active employee(s) allowed on your current plan.`,
      });
    }

    const email = body.email.trim().toLowerCase();
    const [existing] = await db.query<mysql.RowDataPacket[]>(
      "SELECT id FROM users WHERE email = ? LIMIT 1",
      [email]
    );
    if (existing.length > 0) {
      return reply.status(409).send({ success: false, error: "Email already in use" });
    }

    const [res] = await db.query<mysql.ResultSetHeader>(
      `INSERT INTO users (name, email, phone, password_hash, role, owner_id, shop_id, is_active)
       VALUES (?, ?, ?, ?, 'employee', ?, ?, 1)`,
      [body.name.trim(), email, (body.phone || "").trim(), hashPassword(body.password), auth.ownerId, body.shopId || auth.shopId]
    );

    return { success: true, employeeId: res.insertId };
  });

  // PATCH /api/cloud/owner/employees/:id/status - Enable/Disable employee
  app.patch("/api/cloud/owner/employees/:id/status", async (request, reply) => {
    const auth = await requireRole(request, reply, ["owner"]);
    if (!auth) return;
    const { id } = request.params as { id: string };
    const { isActive } = request.body as { isActive: boolean };
    const db = getPool();
    await db.query(
      "UPDATE users SET is_active = ? WHERE id = ? AND owner_id = ? AND role = 'employee'",
      [isActive ? 1 : 0, Number(id), auth.ownerId]
    );
    return { success: true };
  });
};
