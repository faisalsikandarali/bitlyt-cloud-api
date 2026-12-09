import fs from "fs";
import os from "os";
import path from "path";
import { LicensingService } from "./licensing.js";
import { getStorageDir } from "../paths.js";

export interface CloudSession {
  cloudApiUrl: string;
  token?: string;
  user?: {
    id: number;
    name: string;
    email: string;
    role: "super_admin" | "owner" | "employee";
    ownerId: number;
    shopId: number | null;
  };
  deviceId?: number;
  licenseKey?: string;
  planCode?: "local" | "online" | "multi";
  planName?: string;
  allowCloudSync?: boolean;
  allowAntiTheft?: boolean;
  expiresAt?: string;
}

const SESSION_FILE = path.join(getStorageDir(), "cloud_session.json");

export class CloudSyncService {
  static getSession(): CloudSession {
    const defaultUrl = process.env.CLOUD_API_URL || "http://127.0.0.1:3000";
    try {
      if (fs.existsSync(SESSION_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(SESSION_FILE, "utf8")) as Partial<CloudSession>;
        return { ...parsed, cloudApiUrl: parsed.cloudApiUrl || defaultUrl };
      }
    } catch {
      // Fallback to default
    }
    return { cloudApiUrl: defaultUrl, planCode: "local", allowCloudSync: false, allowAntiTheft: false };
  }

  static saveSession(next: CloudSession): CloudSession {
    const dir = path.dirname(SESSION_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(SESSION_FILE, JSON.stringify(next, null, 2));
    return next;
  }

  static clearAuth(): CloudSession {
    const cur = this.getSession();
    const next: CloudSession = {
      cloudApiUrl: cur.cloudApiUrl,
      deviceId: cur.deviceId,
      licenseKey: cur.licenseKey,
      planCode: cur.planCode,
      planName: cur.planName,
      allowCloudSync: cur.allowCloudSync,
      allowAntiTheft: cur.allowAntiTheft,
      expiresAt: cur.expiresAt,
    };
    return this.saveSession(next);
  }

  static async login(cloudApiUrl: string, email: string, password: string) {
    const base = cloudApiUrl.trim().replace(/\/+$/, "");
    const res = await fetch(`${base}/api/cloud/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = (await res.json()) as any;
    if (!data.success) throw new Error(data.error || "Cloud login failed");

    const cur = this.getSession();
    const updated = this.saveSession({
      ...cur,
      cloudApiUrl: base,
      token: data.token,
      user: data.user,
    });
    return updated;
  }

  static async activateLicense(cloudApiUrl: string, licenseKey: string) {
    const base = cloudApiUrl.trim().replace(/\/+$/, "");
    const machineCode = LicensingService.getMachineCode();
    const res = await fetch(`${base}/api/cloud/license/activate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        licenseKey: licenseKey.trim(),
        machineCode,
        pcName: os.hostname(),
        osInfo: `${os.platform()} ${os.release()}`,
      }),
    });
    const data = (await res.json()) as any;
    if (!data.success) throw new Error(data.error || "License activation failed");

    const cur = this.getSession();
    const updated = this.saveSession({
      ...cur,
      cloudApiUrl: base,
      deviceId: data.deviceId,
      licenseKey: data.license.licenseKey,
      planCode: data.license.planCode,
      planName: data.license.planName,
      allowCloudSync: data.license.allowCloudSync,
      allowAntiTheft: data.license.allowAntiTheft,
      expiresAt: data.license.expiresAt,
    });
    return updated;
  }

  static async syncJobToCloud(payload: {
    localJobId: number;
    localJobToken: string;
    totalFiles: number;
    totalPages: number;
    totalAmount: number;
    paymentMethod?: string;
    jobStatus?: string;
  }): Promise<void> {
    const session = this.getSession();
    if (!session.token || !session.allowCloudSync) return;

    try {
      await fetch(`${session.cloudApiUrl}/api/cloud/sync/job`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          deviceId: session.deviceId,
          ...payload,
        }),
      });
    } catch (err) {
      console.warn("Cloud job sync skipped (offline?):", (err as Error).message);
    }
  }

  static async syncAuditToCloud(payload: {
    osJobId: string;
    osDocName: string;
    osUser: string;
    printerName: string;
    pagesPrinted: number;
    isBilled: boolean;
    alertType: "matched" | "unbilled_bypass" | "counter_mismatch";
  }): Promise<void> {
    const session = this.getSession();
    if (!session.token || !session.allowAntiTheft) return;

    try {
      await fetch(`${session.cloudApiUrl}/api/cloud/sync/audit`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          deviceId: session.deviceId,
          ...payload,
        }),
      });
    } catch (err) {
      console.warn("Cloud audit sync skipped:", (err as Error).message);
    }
  }
}
