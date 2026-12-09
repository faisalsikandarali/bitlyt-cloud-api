import { FastifyPluginAsync } from "fastify";
import mysql from "mysql2/promise";
import { getPool } from "../db.js";

function evaluateExpiry(expiresAt: string | Date | null, reminderCount = 0) {
  if (!expiresAt) {
    return { daysLeft: 999, isExpiringSoon: false, isInGracePeriod: false, isHardExpired: false, warningMessage: "" };
  }
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  const isExpiringSoon = daysLeft >= 0 && daysLeft <= 3;
  const isInGracePeriod = daysLeft < 0 && daysLeft >= -5 && reminderCount < 3;
  const isHardExpired = daysLeft < -5 || (daysLeft < 0 && reminderCount >= 3);

  let warningMessage = "";
  if (isExpiringSoon) {
    warningMessage = `⚠️ Aapki license key ${daysLeft === 0 ? "aaj" : `${daysLeft} din mein`} expire hone wali hai. Please renew karwayein!`;
  } else if (isInGracePeriod) {
    const graceLeft = 5 + daysLeft;
    warningMessage = `🚨 License expire ho chuki hai! ${graceLeft} din grace period baqi hai (${reminderCount}/3 reminders). Paise bhej kar renew karein.`;
  } else if (isHardExpired) {
    warningMessage = `⛔ License restricted: Expiry + grace/3-reminders poore ho chuke hain. Payment verify karwa kar renew karein.`;
  }

  return { daysLeft, isExpiringSoon, isInGracePeriod, isHardExpired, warningMessage };
}

export const licenseRoutes: FastifyPluginAsync = async (app) => {
  // POST /api/cloud/license/activate - Bind Shop PC machineCode to a License Key (enforces max_pcs)
  app.post("/api/cloud/license/activate", async (request, reply) => {
    const body = request.body as {
      licenseKey?: string;
      machineCode?: string;
      pcName?: string;
      osInfo?: string;
    };

    if (!body.licenseKey || !body.machineCode) {
      return reply.status(400).send({
        success: false,
        error: "licenseKey and machineCode are required",
      });
    }

    const db = getPool();
    const cleanKey = body.licenseKey.trim().toUpperCase();
    const [rows] = await db.query<mysql.RowDataPacket[]>(
      `SELECT l.*, p.code AS plan_code, p.name AS plan_name, p.allow_cloud_sync,
              p.allow_owner_dashboard, p.allow_anti_theft, p.max_employees
       FROM licenses l
       JOIN plans p ON p.id = l.plan_id
       WHERE l.license_key = ? LIMIT 1`,
      [cleanKey]
    );
    const lic = rows[0];
    if (!lic) {
      return reply.status(404).send({ success: false, error: "Invalid License Key" });
    }
    if (lic.status === "suspended") {
      return reply.status(403).send({ success: false, error: "License is suspended/restricted. Paise jama karwa kar renew karein." });
    }
    const exp = evaluateExpiry(lic.expires_at, lic.reminder_count || 0);
    if (exp.isHardExpired) {
      await db.query("UPDATE licenses SET status = 'expired' WHERE id = ?", [lic.id]);
      return reply.status(403).send({ success: false, error: exp.warningMessage });
    }

    // Check if this machineCode is already registered on this license
    const [devRows] = await db.query<mysql.RowDataPacket[]>(
      "SELECT * FROM devices WHERE license_id = ? AND machine_code = ? LIMIT 1",
      [lic.id, body.machineCode]
    );

    let deviceId: number;
    if (devRows.length > 0) {
      if (devRows[0].is_blocked) {
        return reply.status(403).send({ success: false, error: "This PC has been blocked by the Owner." });
      }
      deviceId = devRows[0].id;
      await db.query("UPDATE devices SET last_seen_at = NOW(), pc_name = ? WHERE id = ?", [
        body.pcName || devRows[0].pc_name,
        deviceId,
      ]);
    } else {
      const [countRows] = await db.query<mysql.RowDataPacket[]>(
        "SELECT COUNT(*) AS cnt FROM devices WHERE license_id = ? AND is_blocked = 0",
        [lic.id]
      );
      if ((countRows[0]?.cnt || 0) >= lic.max_pcs) {
        return reply.status(403).send({
          success: false,
          error: `Device limit reached (${lic.max_pcs} PC max for ${lic.plan_name}). Upgrade plan for more PCs.`,
        });
      }

      const [shopRows] = await db.query<mysql.RowDataPacket[]>(
        "SELECT id FROM shops WHERE owner_id = ? ORDER BY id ASC LIMIT 1",
        [lic.owner_id]
      );
      const shopId = shopRows[0]?.id || null;

      const [ins] = await db.query<mysql.ResultSetHeader>(
        `INSERT INTO devices (license_id, shop_id, machine_code, pc_name, os_info)
         VALUES (?, ?, ?, ?, ?)`,
        [lic.id, shopId, body.machineCode, body.pcName || "", body.osInfo || "Windows"]
      );
      deviceId = ins.insertId;
    }

    await db.query(
      "UPDATE licenses SET status = 'active', activated_at = COALESCE(activated_at, NOW()) WHERE id = ?",
      [lic.id]
    );

    return {
      success: true,
      deviceId,
      license: {
        licenseKey: lic.license_key,
        ownerId: lic.owner_id,
        planCode: lic.plan_code,
        planName: lic.plan_name,
        maxPcs: lic.max_pcs,
        maxEmployees: lic.max_employees,
        allowCloudSync: Boolean(lic.allow_cloud_sync),
        allowOwnerDashboard: Boolean(lic.allow_owner_dashboard),
        allowAntiTheft: Boolean(lic.allow_anti_theft),
        expiresAt: lic.expires_at,
        daysLeft: exp.daysLeft,
        isExpiringSoon: exp.isExpiringSoon,
        isInGracePeriod: exp.isInGracePeriod,
        warningMessage: exp.warningMessage || lic.last_reminder_msg || "",
      },
    };
  });

  // POST /api/cloud/license/verify - Periodic heartbeat from .exe
  app.post("/api/cloud/license/verify", async (request, reply) => {
    const body = request.body as { licenseKey?: string; machineCode?: string };
    if (!body.licenseKey || !body.machineCode) {
      return reply.status(400).send({ success: false, error: "licenseKey and machineCode required" });
    }

    const db = getPool();
    const [rows] = await db.query<mysql.RowDataPacket[]>(
      `SELECT l.status, l.expires_at, l.reminder_count, l.last_reminder_msg,
              p.code AS plan_code, p.allow_cloud_sync, p.allow_anti_theft, d.id AS device_id, d.is_blocked
       FROM licenses l
       JOIN plans p ON p.id = l.plan_id
       JOIN devices d ON d.license_id = l.id AND d.machine_code = ?
       WHERE l.license_key = ? LIMIT 1`,
      [body.machineCode, body.licenseKey.trim().toUpperCase()]
    );
    const row = rows[0];
    if (!row) {
      return reply.status(404).send({ success: false, valid: false, error: "Device or license not found" });
    }
    if (row.is_blocked || row.status === "suspended") {
      return {
        success: true,
        valid: false,
        status: row.status,
        blocked: Boolean(row.is_blocked),
        warningMessage: "⛔ License suspended/restricted. Payment verify karwa kar unlock karein.",
      };
    }

    const exp = evaluateExpiry(row.expires_at, row.reminder_count || 0);
    if (exp.isHardExpired) {
      await db.query("UPDATE licenses SET status = 'expired' WHERE license_key = ?", [body.licenseKey.trim().toUpperCase()]);
      return { success: true, valid: false, status: "expired", warningMessage: exp.warningMessage };
    }

    await db.query("UPDATE devices SET last_seen_at = NOW() WHERE id = ?", [row.device_id]);
    return {
      success: true,
      valid: true,
      planCode: row.plan_code,
      allowCloudSync: Boolean(row.allow_cloud_sync),
      allowAntiTheft: Boolean(row.allow_anti_theft),
      expiresAt: row.expires_at,
      daysLeft: exp.daysLeft,
      isExpiringSoon: exp.isExpiringSoon,
      isInGracePeriod: exp.isInGracePeriod,
      reminderCount: row.reminder_count || 0,
      warningMessage: exp.warningMessage || row.last_reminder_msg || "",
    };
  });
};
