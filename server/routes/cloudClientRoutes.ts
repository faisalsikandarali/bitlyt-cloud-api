import { FastifyPluginAsync } from "fastify";
import { CloudSyncService } from "../services/cloudSync.js";
import { AntiTheftWatcher } from "../services/antiTheftWatcher.js";
import { LicensingService } from "../services/licensing.js";

export const cloudClientRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/cloud-client/status", async () => {
    const session = CloudSyncService.getSession();
    return {
      success: true,
      machineCode: LicensingService.getMachineCode(),
      session: {
        cloudApiUrl: session.cloudApiUrl,
        user: session.user || null,
        isLoggedIn: Boolean(session.token && session.user),
        deviceId: session.deviceId || null,
        licenseKey: session.licenseKey || null,
        planCode: session.planCode || "local",
        planName: session.planName || "Starter (Local DB)",
        allowCloudSync: Boolean(session.allowCloudSync),
        allowAntiTheft: Boolean(session.allowAntiTheft),
        expiresAt: session.expiresAt || null,
      },
    };
  });

  app.post("/api/cloud-client/login", async (request, reply) => {
    try {
      const body = request.body as { cloudApiUrl?: string; email?: string; password?: string };
      if (!body.email || !body.password) {
        return reply.status(400).send({ success: false, error: "email and password required" });
      }
      const cur = CloudSyncService.getSession();
      const session = await CloudSyncService.login(
        body.cloudApiUrl || cur.cloudApiUrl,
        body.email,
        body.password
      );
      return { success: true, user: session.user };
    } catch (err) {
      return reply.status(401).send({ success: false, error: (err as Error).message });
    }
  });

  app.post("/api/cloud-client/logout", async () => {
    CloudSyncService.clearAuth();
    return { success: true };
  });

  app.post("/api/cloud-client/activate", async (request, reply) => {
    try {
      const body = request.body as { cloudApiUrl?: string; licenseKey?: string };
      if (!body.licenseKey) {
        return reply.status(400).send({ success: false, error: "licenseKey required" });
      }
      const cur = CloudSyncService.getSession();
      const session = await CloudSyncService.activateLicense(
        body.cloudApiUrl || cur.cloudApiUrl,
        body.licenseKey
      );
      return { success: true, session };
    } catch (err) {
      return reply.status(400).send({ success: false, error: (err as Error).message });
    }
  });

  app.get("/api/cloud-client/alerts", async () => {
    return { success: true, alerts: AntiTheftWatcher.getLocalAlerts() };
  });
};
