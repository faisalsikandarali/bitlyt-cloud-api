import { FastifyPluginAsync } from "fastify";
import mysql from "mysql2/promise";
import { getPool } from "../db.js";
import { requireAuth, requireRole } from "../auth.js";

export const syncRoutes: FastifyPluginAsync = async (app) => {
  // POST /api/cloud/sync/job - Desktop .exe syncs completed/printed jobs to MySQL
  app.post("/api/cloud/sync/job", async (request, reply) => {
    const auth = await requireAuth(request, reply);
    if (!auth) return;

    const body = request.body as {
      deviceId?: number;
      localJobId?: number;
      localJobToken?: string;
      totalFiles?: number;
      totalPages?: number;
      totalAmount?: number;
      paymentMethod?: string;
      jobStatus?: string;
    };

    if (!body.localJobId || !body.localJobToken) {
      return reply.status(400).send({ success: false, error: "localJobId and localJobToken required" });
    }

    const db = getPool();
    await db.query(
      `INSERT INTO print_jobs_sync
        (owner_id, shop_id, device_id, employee_id, local_job_id, local_job_token, total_files, total_pages, total_amount, payment_method, job_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         total_pages = VALUES(total_pages),
         total_amount = VALUES(total_amount),
         job_status = VALUES(job_status)`,
      [
        auth.ownerId,
        auth.shopId,
        body.deviceId || null,
        auth.userId,
        body.localJobId,
        body.localJobToken,
        body.totalFiles || 1,
        body.totalPages || 1,
        body.totalAmount || 0,
        body.paymentMethod || "cash",
        body.jobStatus || "printed",
      ]
    );

    return { success: true };
  });

  // POST /api/cloud/sync/audit - Desktop .exe reports OS Event ID 307 / Unbilled Bypass Prints
  app.post("/api/cloud/sync/audit", async (request, reply) => {
    const auth = await requireAuth(request, reply);
    if (!auth) return;

    const body = request.body as {
      deviceId?: number;
      osJobId?: string;
      osDocName?: string;
      osUser?: string;
      printerName?: string;
      pagesPrinted?: number;
      isBilled?: boolean;
      alertType?: "matched" | "unbilled_bypass" | "counter_mismatch";
    };

    const db = getPool();
    await db.query(
      `INSERT INTO print_audit_logs
        (owner_id, shop_id, device_id, employee_id, os_job_id, os_doc_name, os_user, printer_name, pages_printed, is_billed, alert_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        auth.ownerId,
        auth.shopId,
        body.deviceId || null,
        auth.userId,
        body.osJobId || "",
        body.osDocName || "Unknown Document",
        body.osUser || "",
        body.printerName || "",
        body.pagesPrinted || 1,
        body.isBilled ? 1 : 0,
        body.alertType || "unbilled_bypass",
      ]
    );

    return { success: true };
  });

  // GET /api/cloud/owner/dashboard - Owner remote portal (Ghar se live sales & anti-theft alerts)
  app.get("/api/cloud/owner/dashboard", async (request, reply) => {
    const auth = await requireRole(request, reply, ["owner", "super_admin"]);
    if (!auth) return;

    const db = getPool();
    const ownerId = auth.ownerId;

    const [[todayStats]] = await db.query<mysql.RowDataPacket[]>(
      `SELECT
        COUNT(*) AS today_jobs,
        COALESCE(SUM(total_pages), 0) AS today_pages,
        COALESCE(SUM(total_amount), 0) AS today_revenue,
        COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total_amount ELSE 0 END), 0) AS today_cash,
        COALESCE(SUM(CASE WHEN payment_method != 'cash' THEN total_amount ELSE 0 END), 0) AS today_digital
       FROM print_jobs_sync
       WHERE owner_id = ? AND DATE(printed_at) = CURDATE()`,
      [ownerId]
    );

    const [[auditStats]] = await db.query<mysql.RowDataPacket[]>(
      `SELECT
        COUNT(*) AS bypass_count,
        COALESCE(SUM(pages_printed), 0) AS bypass_pages
       FROM print_audit_logs
       WHERE owner_id = ? AND alert_type != 'matched' AND DATE(detected_at) = CURDATE()`,
      [ownerId]
    );

    const [devices] = await db.query<mysql.RowDataPacket[]>(
      `SELECT d.id, d.pc_name, d.machine_code, d.os_info, d.last_seen_at, d.is_blocked
       FROM devices d
       JOIN licenses l ON l.id = d.license_id
       WHERE l.owner_id = ? ORDER BY d.last_seen_at DESC`,
      [ownerId]
    );

    const [recentJobs] = await db.query<mysql.RowDataPacket[]>(
      `SELECT j.*, u.name AS employee_name, d.pc_name
       FROM print_jobs_sync j
       LEFT JOIN users u ON u.id = j.employee_id
       LEFT JOIN devices d ON d.id = j.device_id
       WHERE j.owner_id = ? ORDER BY j.id DESC LIMIT 30`,
      [ownerId]
    );

    const [bypassAlerts] = await db.query<mysql.RowDataPacket[]>(
      `SELECT a.*, d.pc_name, u.name AS employee_name
       FROM print_audit_logs a
       LEFT JOIN devices d ON d.id = a.device_id
       LEFT JOIN users u ON u.id = a.employee_id
       WHERE a.owner_id = ? AND a.alert_type != 'matched'
       ORDER BY a.id DESC LIMIT 30`,
      [ownerId]
    );

    const [licenses] = await db.query<mysql.RowDataPacket[]>(
      `SELECT l.license_key, l.status, l.max_pcs, l.expires_at, l.reminder_count, l.last_reminder_msg,
              DATEDIFF(l.expires_at, NOW()) AS days_left,
              p.code AS plan_code, p.name AS plan_name
       FROM licenses l
       JOIN plans p ON p.id = l.plan_id
       WHERE l.owner_id = ? ORDER BY l.id DESC LIMIT 5`,
      [ownerId]
    );

    return {
      success: true,
      todayStats,
      auditStats,
      devices,
      recentJobs,
      bypassAlerts,
      licenses,
    };
  });
};
