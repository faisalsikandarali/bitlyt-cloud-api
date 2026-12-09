import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs";
import path from "path";
import { CloudSyncService } from "./cloudSync.js";
import { WebSocketService } from "./websocket.js";
import { getStorageDir } from "../paths.js";

const execAsync = promisify(exec);

export interface AuditAlertRecord {
  id: string;
  osJobId: string;
  osDocName: string;
  osUser: string;
  printerName: string;
  pagesPrinted: number;
  isBilled: boolean;
  alertType: "matched" | "unbilled_bypass" | "counter_mismatch";
  detectedAt: string;
}

const ALERTS_FILE = path.join(getStorageDir(), "audit_alerts.json");

export class AntiTheftWatcher {
  private static recentBilledFiles: Array<{ basename: string; expiresAt: number }> = [];
  private static lastRecordId = 0;
  private static timer: NodeJS.Timeout | null = null;
  private static initialized = false;

  /**
   * Called by PrinterSpoolerService whenever BitLyt dispatches a legitimate billed print.
   */
  static registerBilledPrint(filePath: string): void {
    const basename = path.basename(filePath).toLowerCase();
    this.recentBilledFiles.push({
      basename,
      expiresAt: Date.now() + 2 * 60 * 1000, // 2-minute matching window
    });
  }

  private static isMatchedBilledDoc(docName: string): boolean {
    const now = Date.now();
    this.recentBilledFiles = this.recentBilledFiles.filter((f) => f.expiresAt > now);
    const clean = (docName || "").toLowerCase();
    const idx = this.recentBilledFiles.findIndex((f) => clean.includes(f.basename));
    if (idx !== -1) {
      this.recentBilledFiles.splice(idx, 1);
      return true;
    }
    return false;
  }

  static getLocalAlerts(): AuditAlertRecord[] {
    try {
      if (fs.existsSync(ALERTS_FILE)) {
        return JSON.parse(fs.readFileSync(ALERTS_FILE, "utf8")) as AuditAlertRecord[];
      }
    } catch {
      // ignore
    }
    return [];
  }

  private static saveAlert(alert: AuditAlertRecord): void {
    const dir = path.dirname(ALERTS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const list = this.getLocalAlerts();
    list.unshift(alert);
    fs.writeFileSync(ALERTS_FILE, JSON.stringify(list.slice(0, 200), null, 2));
  }

  /**
   * Reads Windows PrintService Event ID 307 (document printed) and detects unbilled OS prints.
   */
  static async pollOnce(): Promise<void> {
    if (process.platform !== "win32") return;

    const psCmd = `powershell.exe -NoProfile -Command "try { Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-PrintService/Operational'; Id=307} -MaxEvents 10 -ErrorAction Stop | Select-Object RecordId, @{N='Doc';E={$_.Properties[1].Value}}, @{N='User';E={$_.Properties[2].Value}}, @{N='Printer';E={$_.Properties[4].Value}}, @{N='Pages';E={$_.Properties[7].Value}} | ConvertTo-Json -Compress } catch { '[]' }"`;

    try {
      const { stdout } = await execAsync(psCmd, { timeout: 5000 });
      const trimmed = (stdout || "").trim();
      if (!trimmed || trimmed === "[]") return;

      const parsed = JSON.parse(trimmed);
      const events: Array<{ RecordId: number; Doc?: string; User?: string; Printer?: string; Pages?: number }> =
        Array.isArray(parsed) ? parsed : [parsed];

      // On first run, baseline the latest RecordId so old history isn't flagged as new bypass
      if (!this.initialized) {
        this.lastRecordId = Math.max(0, ...events.map((e) => Number(e.RecordId || 0)));
        this.initialized = true;
        return;
      }

      const fresh = events
        .filter((e) => Number(e.RecordId || 0) > this.lastRecordId)
        .sort((a, b) => Number(a.RecordId) - Number(b.RecordId));

      for (const ev of fresh) {
        this.lastRecordId = Math.max(this.lastRecordId, Number(ev.RecordId));
        const docName = String(ev.Doc || "Unknown Document");
        const pages = Math.max(1, Number(ev.Pages || 1));
        const matched = this.isMatchedBilledDoc(docName);
        const alertType = matched ? "matched" : "unbilled_bypass";

        const record: AuditAlertRecord = {
          id: `${ev.RecordId}`,
          osJobId: String(ev.RecordId),
          osDocName: docName,
          osUser: String(ev.User || ""),
          printerName: String(ev.Printer || ""),
          pagesPrinted: pages,
          isBilled: matched,
          alertType,
          detectedAt: new Date().toISOString(),
        };

        if (!matched) {
          this.saveAlert(record);
          WebSocketService.broadcast("audit:bypass", record as unknown as Record<string, unknown>);
        }

        await CloudSyncService.syncAuditToCloud({
          osJobId: record.osJobId,
          osDocName: record.osDocName,
          osUser: record.osUser,
          printerName: record.printerName,
          pagesPrinted: record.pagesPrinted,
          isBilled: record.isBilled,
          alertType: record.alertType,
        });
      }
    } catch {
      // Silently ignore if PrintService Operational log is disabled on Windows
    }
  }

  static startBackgroundWatcher(intervalMs = 15000): void {
    if (this.timer || process.platform !== "win32") return;
    this.pollOnce();
    this.timer = setInterval(() => {
      this.pollOnce();
    }, intervalMs);
  }
}
