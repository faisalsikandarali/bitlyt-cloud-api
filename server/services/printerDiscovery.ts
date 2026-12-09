import { exec } from "child_process";
import { promisify } from "util";
import { getDatabase } from "../database/connection.js";
import { CloudSyncService } from "./cloudSync.js";

const execAsync = promisify(exec);

export interface DetectedPrinter {
  name: string;
  isDefault: boolean;
  isNetwork: boolean;
  driverName: string;
  status: "idle" | "printing" | "offline" | "error";
}

export interface PrinterRecord {
  id: number;
  printer_name: string;
  display_name: string;
  paper_types: string;
  is_color: number;
  is_duplex: number;
  is_default: number;
  is_enabled: number;
  priority: number;
  status: "idle" | "printing" | "offline" | "error";
}

export class PrinterDiscoveryService {
  private static busyPrinters = new Set<string>();

  static markPrinterBusy(printerName: string, busy: boolean): void {
    if (busy) {
      this.busyPrinters.add(printerName);
    } else {
      this.busyPrinters.delete(printerName);
    }
    try {
      const db = getDatabase();
      db.prepare("UPDATE printers SET status = ? WHERE printer_name = ?").run(
        busy ? "printing" : "idle",
        printerName
      );
    } catch {
      // ignore
    }
  }

  static getPlanMaxPrinters(): number {
    const plan = CloudSyncService.getSession().planCode || "local";
    if (plan === "multi") return 20;
    if (plan === "online") return 3;
    return 2; // Starter Local DB supports 2 printers (e.g. 1 B&W + 1 Color)
  }

  private static mapWinStatus(printerStatus: number, workOffline: boolean): DetectedPrinter["status"] {
    if (workOffline || printerStatus === 7) return "offline";
    if (printerStatus === 4 || printerStatus === 5) return "printing";
    if (printerStatus === 6) return "error";
    return "idle";
  }

  /**
   * Queries Windows WMI/CIM for all installed local and network printers + live busy/offline status.
   */
  static async getInstalledPrinters(): Promise<DetectedPrinter[]> {
    try {
      if (process.platform !== "win32") {
        const sim: DetectedPrinter[] = [
          { name: "Default Virtual Printer", isDefault: true, isNetwork: false, driverName: "Generic / Text Only", status: "idle" },
        ];
        this.syncWithDatabase(sim);
        return sim;
      }

      const psCommand = `powershell.exe -NoProfile -Command "Get-CimInstance Win32_Printer | Select-Object Name, Default, Network, DriverName, PrinterStatus, WorkOffline | ConvertTo-Json"`;
      const { stdout } = await execAsync(psCommand, { timeout: 6000 });

      if (!stdout || stdout.trim() === "") {
        return [];
      }

      const parsed = JSON.parse(stdout);
      const list = Array.isArray(parsed) ? parsed : [parsed];

      const printers: DetectedPrinter[] = list.map((item: any) => {
        const name = item.Name || "Unknown Printer";
        let status = this.mapWinStatus(Number(item.PrinterStatus || 3), Boolean(item.WorkOffline));
        if (this.busyPrinters.has(name) && status === "idle") {
          status = "printing";
        }
        return {
          name,
          isDefault: Boolean(item.Default),
          isNetwork: Boolean(item.Network),
          driverName: item.DriverName || "Generic",
          status,
        };
      });

      this.syncWithDatabase(printers);
      return printers;
    } catch (err) {
      console.warn("Could not query Windows printers:", err);
      return [];
    }
  }

  private static syncWithDatabase(printers: DetectedPrinter[]): void {
    const db = getDatabase();

    const insertOrUpdate = db.prepare(`
      INSERT INTO printers (printer_name, display_name, is_default, is_color, status)
      VALUES (@name, @name, @isDefault, @isColor, @status)
      ON CONFLICT(printer_name) DO UPDATE SET
        is_default = excluded.is_default,
        status = excluded.status
    `);

    for (const p of printers) {
      // Auto-guess color capability from driver/name on initial insert
      const guessedColor = /color|inkjet|ecotank|pixma|l3|l8|officejet|deskjet/i.test(`${p.name} ${p.driverName}`) ? 1 : 0;
      insertOrUpdate.run({
        name: p.name,
        isDefault: p.isDefault ? 1 : 0,
        isColor: guessedColor,
        status: p.status,
      });
    }
  }

  static listConfiguredPrinters(): PrinterRecord[] {
    const db = getDatabase();
    return db
      .prepare("SELECT * FROM printers ORDER BY is_enabled DESC, priority ASC, is_default DESC, id ASC")
      .all() as PrinterRecord[];
  }

  static updatePrinterConfig(
    id: number,
    data: Partial<Pick<PrinterRecord, "is_color" | "is_duplex" | "is_enabled" | "priority" | "display_name">>
  ): PrinterRecord {
    const db = getDatabase();
    const existing = db.prepare("SELECT * FROM printers WHERE id = ?").get(id) as PrinterRecord | undefined;
    if (!existing) throw new Error("Printer not found");

    if (data.is_enabled === 1 && existing.is_enabled !== 1) {
      const maxP = this.getPlanMaxPrinters();
      const activeCount = (
        db.prepare("SELECT COUNT(*) as cnt FROM printers WHERE is_enabled = 1").get() as { cnt: number }
      ).cnt;
      if (activeCount >= maxP) {
        throw new Error(`Plan limit reached: max ${maxP} active printer(s) allowed. Upgrade to Enterprise Multi-System for unlimited printers.`);
      }
    }

    db.prepare(`
      UPDATE printers SET
        display_name = COALESCE(@display_name, display_name),
        is_color = COALESCE(@is_color, is_color),
        is_duplex = COALESCE(@is_duplex, is_duplex),
        is_enabled = COALESCE(@is_enabled, is_enabled),
        priority = COALESCE(@priority, priority)
      WHERE id = @id
    `).run({
      id,
      display_name: data.display_name ?? null,
      is_color: data.is_color ?? null,
      is_duplex: data.is_duplex ?? null,
      is_enabled: data.is_enabled ?? null,
      priority: data.priority ?? null,
    });

    return db.prepare("SELECT * FROM printers WHERE id = ?").get(id) as PrinterRecord;
  }

  /**
   * Smart Multi-Printer Router:
   * - Color job -> routes to an idle Color printer; if busy, fails over to another idle Color printer.
   * - B&W job   -> routes to an idle B&W printer; if busy, fails over to another idle B&W printer.
   * - Respects plan maxPrinters limit & skips offline/error printers.
   */
  static async selectBestPrinter(colorMode: "bw" | "color" = "bw"): Promise<{
    printerName: string;
    reason: string;
  }> {
    await this.getInstalledPrinters();
    const maxP = this.getPlanMaxPrinters();
    const configured = this.listConfiguredPrinters()
      .filter((p) => p.is_enabled === 1)
      .slice(0, maxP);

    const online = configured.filter((p) => p.status !== "offline" && p.status !== "error");
    const wantColor = colorMode === "color" ? 1 : 0;

    // 1. Exact color match + idle
    const idleExact = online.find(
      (p) => p.is_color === wantColor && p.status === "idle" && !this.busyPrinters.has(p.printer_name)
    );
    if (idleExact) {
      return {
        printerName: idleExact.printer_name,
        reason: `Smart Routed (${wantColor ? "Color" : "B&W"} Idle)`,
      };
    }

    // 2. Exact color match even if busy (all matching printers busy)
    const busyExact = online.find((p) => p.is_color === wantColor);
    if (busyExact) {
      return {
        printerName: busyExact.printer_name,
        reason: `Smart Routed (${wantColor ? "Color" : "B&W"} Queue)`,
      };
    }

    // 3. Fallback: any idle online printer
    const anyIdle = online.find((p) => p.status === "idle" && !this.busyPrinters.has(p.printer_name));
    if (anyIdle) {
      return { printerName: anyIdle.printer_name, reason: "Fallback Idle Printer" };
    }

    if (online[0]) {
      return { printerName: online[0].printer_name, reason: "Fallback Active Printer" };
    }

    const fallback = await this.getDefaultPrinterName();
    return { printerName: fallback, reason: "System Default" };
  }

  static async getDefaultPrinterName(): Promise<string> {
    const printers = await this.getInstalledPrinters();
    const def = printers.find((p) => p.isDefault);
    return def ? def.name : printers[0]?.name || "Microsoft Print to PDF";
  }
}
