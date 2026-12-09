import { FastifyPluginAsync } from "fastify";
import crypto from "crypto";
import mysql from "mysql2/promise";
import { getPool } from "../db.js";
import { requireRole } from "../auth.js";

function generateLicenseKey(): string {
  const seg = () => crypto.randomBytes(2).toString("hex").toUpperCase();
  return `BLTX-${seg()}-${seg()}-${seg()}-${seg()}`;
}

export const adminRoutes: FastifyPluginAsync = async (app) => {
  // Public: GET /api/cloud/plans - 3 Pricing Plans
  app.get("/api/cloud/plans", async () => {
    const db = getPool();
    const [plans] = await db.query<mysql.RowDataPacket[]>(
      "SELECT * FROM plans WHERE is_active = 1 ORDER BY price_monthly ASC"
    );
    return { success: true, plans };
  });

  // Owner: POST /api/cloud/payments - Submit payment reference (JazzCash/EasyPaisa/Bank)
  app.post("/api/cloud/payments", async (request, reply) => {
    const auth = await requireRole(request, reply, ["owner"]);
    if (!auth) return;
    const body = request.body as { planId?: number; amount?: number; method?: string; trxRef?: string };
    if (!body.planId || !body.amount || !body.trxRef) {
      return reply.status(400).send({ success: false, error: "planId, amount, and trxRef are required" });
    }

    const db = getPool();
    const [res] = await db.query<mysql.ResultSetHeader>(
      `INSERT INTO payments (owner_id, plan_id, amount, method, trx_ref, status)
       VALUES (?, ?, ?, ?, ?, 'pending')`,
      [auth.ownerId, body.planId, body.amount, body.method || "easypaisa", body.trxRef.trim()]
    );
    return { success: true, paymentId: res.insertId, status: "pending" };
  });

  // Super Admin: GET /api/cloud/admin/overview - Global stats, customers, payments, licenses
  app.get("/api/cloud/admin/overview", async (request, reply) => {
    const auth = await requireRole(request, reply, ["super_admin"]);
    if (!auth) return;
    const db = getPool();

    const [[stats]] = await db.query<mysql.RowDataPacket[]>(`
      SELECT
        (SELECT COUNT(*) FROM users WHERE role = 'owner') AS total_owners,
        (SELECT COUNT(*) FROM licenses WHERE status = 'active') AS active_licenses,
        (SELECT COUNT(*) FROM devices WHERE is_blocked = 0) AS active_devices,
        (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'verified') AS total_revenue,
        (SELECT COUNT(*) FROM payments WHERE status = 'pending') AS pending_payments
    `);

    const [licenses] = await db.query<mysql.RowDataPacket[]>(`
      SELECT l.*, p.name AS plan_name, p.code AS plan_code, u.name AS owner_name, u.email AS owner_email,
             (SELECT COUNT(*) FROM devices d WHERE d.license_id = l.id AND d.is_blocked = 0) AS used_pcs
      FROM licenses l
      JOIN plans p ON p.id = l.plan_id
      JOIN users u ON u.id = l.owner_id
      ORDER BY l.id DESC LIMIT 100
    `);

    const [payments] = await db.query<mysql.RowDataPacket[]>(`
      SELECT py.*, p.name AS plan_name, u.name AS owner_name, u.email AS owner_email
      FROM payments py
      JOIN plans p ON p.id = py.plan_id
      JOIN users u ON u.id = py.owner_id
      ORDER BY py.id DESC LIMIT 100
    `);

    return { success: true, stats, licenses, payments };
  });

  // Super Admin: PUT /api/cloud/admin/plans/:id - Update any of the 3 pricing plans
  app.put("/api/cloud/admin/plans/:id", async (request, reply) => {
    const auth = await requireRole(request, reply, ["super_admin"]);
    if (!auth) return;
    const { id } = request.params as { id: string };
    const body = request.body as {
      name?: string;
      price_monthly?: number;
      max_pcs?: number;
      max_employees?: number;
      allow_cloud_sync?: boolean;
      allow_owner_dashboard?: boolean;
      allow_anti_theft?: boolean;
    };

    const db = getPool();
    await db.query(
      `UPDATE plans SET
        name = COALESCE(?, name),
        price_monthly = COALESCE(?, price_monthly),
        max_pcs = COALESCE(?, max_pcs),
        max_employees = COALESCE(?, max_employees),
        allow_cloud_sync = COALESCE(?, allow_cloud_sync),
        allow_owner_dashboard = COALESCE(?, allow_owner_dashboard),
        allow_anti_theft = COALESCE(?, allow_anti_theft)
      WHERE id = ?`,
      [
        body.name ?? null,
        body.price_monthly ?? null,
        body.max_pcs ?? null,
        body.max_employees ?? null,
        body.allow_cloud_sync !== undefined ? (body.allow_cloud_sync ? 1 : 0) : null,
        body.allow_owner_dashboard !== undefined ? (body.allow_owner_dashboard ? 1 : 0) : null,
        body.allow_anti_theft !== undefined ? (body.allow_anti_theft ? 1 : 0) : null,
        Number(id),
      ]
    );
    return { success: true };
  });

  // Super Admin: POST /api/cloud/admin/payments/:id/verify - Verify payment & auto-issue License Key
  app.post("/api/cloud/admin/payments/:id/verify", async (request, reply) => {
    const auth = await requireRole(request, reply, ["super_admin"]);
    if (!auth) return;
    const { id } = request.params as { id: string };
    const body = (request.body || {}) as { approve?: boolean; durationDays?: number };
    const approve = body.approve !== false;
    const durationDays = Number(body.durationDays || 30);

    const db = getPool();
    const [pRows] = await db.query<mysql.RowDataPacket[]>(
      "SELECT * FROM payments WHERE id = ? LIMIT 1",
      [Number(id)]
    );
    const payment = pRows[0];
    if (!payment) {
      return reply.status(404).send({ success: false, error: "Payment not found" });
    }

    if (!approve) {
      await db.query(
        "UPDATE payments SET status = 'rejected', verified_by = ?, verified_at = NOW() WHERE id = ?",
        [auth.userId, payment.id]
      );
      return { success: true, status: "rejected" };
    }

    const [planRows] = await db.query<mysql.RowDataPacket[]>(
      "SELECT * FROM plans WHERE id = ? LIMIT 1",
      [payment.plan_id]
    );
    const plan = planRows[0];
    const key = generateLicenseKey();

    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [licRes] = await conn.query<mysql.ResultSetHeader>(
        `INSERT INTO licenses (license_key, owner_id, plan_id, status, max_pcs, issued_by, expires_at, notes)
         VALUES (?, ?, ?, 'active', ?, ?, DATE_ADD(NOW(), INTERVAL ? DAY), ?)`,
        [key, payment.owner_id, payment.plan_id, plan.max_pcs, auth.userId, durationDays, `Issued from Payment #${payment.id}`]
      );

      await conn.query(
        `UPDATE payments SET status = 'verified', license_id = ?, verified_by = ?, verified_at = NOW()
         WHERE id = ?`,
        [licRes.insertId, auth.userId, payment.id]
      );
      await conn.commit();

      return { success: true, licenseKey: key, licenseId: licRes.insertId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  });

  // Super Admin: POST /api/cloud/admin/licenses - Issue a direct key manually
  app.post("/api/cloud/admin/licenses", async (request, reply) => {
    const auth = await requireRole(request, reply, ["super_admin"]);
    if (!auth) return;
    const body = request.body as { ownerId?: number; planId?: number; durationDays?: number; notes?: string };
    if (!body.ownerId || !body.planId) {
      return reply.status(400).send({ success: false, error: "ownerId and planId are required" });
    }

    const db = getPool();
    const [planRows] = await db.query<mysql.RowDataPacket[]>(
      "SELECT * FROM plans WHERE id = ? LIMIT 1",
      [body.planId]
    );
    const plan = planRows[0];
    if (!plan) return reply.status(404).send({ success: false, error: "Plan not found" });

    const key = generateLicenseKey();
    const durationDays = Number(body.durationDays || 30);
    const [res] = await db.query<mysql.ResultSetHeader>(
      `INSERT INTO licenses (license_key, owner_id, plan_id, status, max_pcs, issued_by, expires_at, notes)
       VALUES (?, ?, ?, 'active', ?, ?, DATE_ADD(NOW(), INTERVAL ? DAY), ?)`,
      [key, body.ownerId, body.planId, plan.max_pcs, auth.userId, durationDays, body.notes || "Manual Admin Issue"]
    );

    return { success: true, licenseKey: key, licenseId: res.insertId };
  });

  // Super Admin: PATCH /api/cloud/admin/licenses/:id/status - Suspend / Activate license
  app.patch("/api/cloud/admin/licenses/:id/status", async (request, reply) => {
    const auth = await requireRole(request, reply, ["super_admin"]);
    if (!auth) return;
    const { id } = request.params as { id: string };
    const { status } = request.body as { status: "active" | "suspended" | "expired" };
    const db = getPool();
    await db.query("UPDATE licenses SET status = ? WHERE id = ?", [status, Number(id)]);
    return { success: true };
  });

  // Super Admin: GET /api/cloud/admin/expiring - List licenses expiring in <=3 days or overdue
  app.get("/api/cloud/admin/expiring", async (request, reply) => {
    const auth = await requireRole(request, reply, ["super_admin"]);
    if (!auth) return;
    const db = getPool();
    const [rows] = await db.query<mysql.RowDataPacket[]>(`
      SELECT l.*, DATEDIFF(l.expires_at, NOW()) AS days_left,
             u.name AS owner_name, u.email AS owner_email, u.phone AS owner_phone,
             p.name AS plan_name, p.price_monthly
      FROM licenses l
      JOIN users u ON u.id = l.owner_id
      JOIN plans p ON p.id = l.plan_id
      WHERE l.expires_at IS NOT NULL AND DATEDIFF(l.expires_at, NOW()) <= 3
      ORDER BY l.expires_at ASC
    `);
    return { success: true, expiring: rows };
  });

  // Super Admin: POST /api/cloud/admin/licenses/:id/notify - Send renewal reminder (3rd notify auto-restricts if requested)
  app.post("/api/cloud/admin/licenses/:id/notify", async (request, reply) => {
    const auth = await requireRole(request, reply, ["super_admin"]);
    if (!auth) return;
    const { id } = request.params as { id: string };
    const body = (request.body || {}) as { message?: string; autoRestrictOnThird?: boolean };

    const db = getPool();
    const [rows] = await db.query<mysql.RowDataPacket[]>(
      "SELECT * FROM licenses WHERE id = ? LIMIT 1",
      [Number(id)]
    );
    const lic = rows[0];
    if (!lic) return reply.status(404).send({ success: false, error: "License not found" });

    const nextCount = Number(lic.reminder_count || 0) + 1;
    const msg =
      body.message ||
      `Renewal Reminder (${nextCount}/3): Aapki BitLyt license expire hone wali/ho chuki hai. Please payment bhej kar renew karwayein.`;
    const shouldRestrict = body.autoRestrictOnThird !== false && nextCount >= 3;

    await db.query(
      `UPDATE licenses
       SET reminder_count = ?, last_reminded_at = NOW(), last_reminder_msg = ?,
           status = CASE WHEN ? = 1 THEN 'suspended' ELSE status END
       WHERE id = ?`,
      [nextCount, msg, shouldRestrict ? 1 : 0, lic.id]
    );

    return { success: true, reminderCount: nextCount, restricted: shouldRestrict, message: msg };
  });

  // Super Admin: POST /api/cloud/admin/licenses/:id/renew - Extend license by 30 days & reset reminders
  app.post("/api/cloud/admin/licenses/:id/renew", async (request, reply) => {
    const auth = await requireRole(request, reply, ["super_admin"]);
    if (!auth) return;
    const { id } = request.params as { id: string };
    const body = (request.body || {}) as { days?: number };
    const days = Number(body.days || 30);

    const db = getPool();
    await db.query(
      `UPDATE licenses
       SET status = 'active', reminder_count = 0, last_reminder_msg = '',
           expires_at = DATE_ADD(GREATEST(COALESCE(expires_at, NOW()), NOW()), INTERVAL ? DAY)
       WHERE id = ?`,
      [days, Number(id)]
    );
    return { success: true };
  });

  // Owner: POST /api/cloud/support - Submit customer support / help request
  app.post("/api/cloud/support", async (request, reply) => {
    const auth = await requireRole(request, reply, ["owner"]);
    if (!auth) return;
    const body = request.body as { subject?: string; message?: string };
    if (!body.subject || !body.message) {
      return reply.status(400).send({ success: false, error: "subject and message are required" });
    }
    const db = getPool();
    const [res] = await db.query<mysql.ResultSetHeader>(
      "INSERT INTO support_tickets (owner_id, subject, message) VALUES (?, ?, ?)",
      [auth.ownerId, body.subject.trim(), body.message.trim()]
    );
    return { success: true, ticketId: res.insertId };
  });

  // Owner: GET /api/cloud/support - View own support tickets & admin replies
  app.get("/api/cloud/support", async (request, reply) => {
    const auth = await requireRole(request, reply, ["owner"]);
    if (!auth) return;
    const db = getPool();
    const [tickets] = await db.query<mysql.RowDataPacket[]>(
      "SELECT * FROM support_tickets WHERE owner_id = ? ORDER BY id DESC LIMIT 50",
      [auth.ownerId]
    );
    return { success: true, tickets };
  });

  // Super Admin: GET /api/cloud/admin/support - View all customer support tickets
  app.get("/api/cloud/admin/support", async (request, reply) => {
    const auth = await requireRole(request, reply, ["super_admin"]);
    if (!auth) return;
    const db = getPool();
    const [tickets] = await db.query<mysql.RowDataPacket[]>(`
      SELECT t.*, u.name AS owner_name, u.email AS owner_email, u.phone AS owner_phone
      FROM support_tickets t
      JOIN users u ON u.id = t.owner_id
      ORDER BY t.id DESC LIMIT 100
    `);
    return { success: true, tickets };
  });

  // Super Admin: POST /api/cloud/admin/support/:id/reply - Reply to customer support ticket
  app.post("/api/cloud/admin/support/:id/reply", async (request, reply) => {
    const auth = await requireRole(request, reply, ["super_admin"]);
    if (!auth) return;
    const { id } = request.params as { id: string };
    const body = request.body as { reply?: string; close?: boolean };
    if (!body.reply) return reply.status(400).send({ success: false, error: "reply is required" });
    const db = getPool();
    await db.query(
      `UPDATE support_tickets
       SET admin_reply = ?, replied_by = ?, replied_at = NOW(), status = ?
       WHERE id = ?`,
      [body.reply.trim(), auth.userId, body.close ? "closed" : "replied", Number(id)]
    );
    return { success: true };
  });
};
