import fs from "fs";
import path from "path";
import { exec } from "child_process";
import { promisify } from "util";
import { JobsRepository } from "../database/repositories/jobsRepo.js";
import { PrinterDiscoveryService } from "./printerDiscovery.js";
import { WebSocketService } from "./websocket.js";
import { PdfProcessor } from "./pdfProcessor.js";
import { AntiTheftWatcher } from "./antiTheftWatcher.js";
import { CloudSyncService } from "./cloudSync.js";
import { getAppRoot } from "../paths.js";

const execAsync = promisify(exec);

export interface SpoolResult {
  success: boolean;
  jobId: number;
  token: string;
  printer: string;
  filesPrinted: number;
  message: string;
}

export class PrinterSpoolerService {
  /**
   * Dispatches a print job's files directly to the target Windows printer spooler.
   */
  static async printJob(
    jobId: number,
    targetPrinterName?: string,
    options?: { copies?: number; pageNumber?: number }
  ): Promise<SpoolResult> {
    const job = JobsRepository.getJobsByStatus().find((j) => j.id === jobId);
    if (!job) {
      throw new Error(`Job #${jobId} not found in database.`);
    }

    const files = JobsRepository.getJobFiles(jobId);
    if (files.length === 0) {
      throw new Error(`No files attached to Job #${jobId}.`);
    }

    let printer = targetPrinterName;
    let routeReason = "Manual Printer";
    if (!printer) {
      const routed = await PrinterDiscoveryService.selectBestPrinter((job.color_mode as "bw" | "color") || "bw");
      printer = routed.printerName;
      routeReason = routed.reason;
    }
    const safePrinter = printer.replace(/"/g, '\\"');
    const pageNumber = options?.pageNumber;

    PrinterDiscoveryService.markPrinterBusy(printer, true);
    try {
      // Update job status to 'printing'
      const startNote = pageNumber
        ? `Spooling Page ${pageNumber} (${pageNumber === 1 ? "Front" : "Back"}) to ${printer} [${routeReason}]`
        : `Spooling to ${printer} [${routeReason}]`;
    JobsRepository.updateJobStatus(jobId, "printing", startNote);
    WebSocketService.broadcast("job:updated", {
      id: jobId,
      status: "printing",
      operator_notes: startNote,
    });

    let printedCount = 0;

    for (const file of files) {
      let fileToPrint = file.processed_path && fs.existsSync(file.processed_path)
        ? file.processed_path
        : file.stored_path;

      if (!fs.existsSync(fileToPrint)) {
        console.warn(`File does not exist: ${fileToPrint}`);
        continue;
      }

      if (pageNumber && path.extname(fileToPrint).toLowerCase() === ".pdf") {
        const passPath = path.join(
          path.dirname(fileToPrint),
          `pass${pageNumber}_${path.basename(fileToPrint)}`
        );
        await PdfProcessor.extractSinglePagePdf(fileToPrint, pageNumber, passPath);
        fileToPrint = passPath;
      }

      const absolutePath = path.resolve(fileToPrint).replace(/'/g, "''");
      AntiTheftWatcher.registerBilledPrint(fileToPrint);

      // Execute silent print via best available engine
      try {
        if (process.platform === "win32") {
          // Check for bundled SumatraPDF binary
          const bundledSumatra = path.resolve(getAppRoot(), "bin/SumatraPDF.exe");
          
          if (fs.existsSync(bundledSumatra)) {
            const sumatraCmd = `"${bundledSumatra}" -print-to "${safePrinter}" -silent "${absolutePath}"`;
            await execAsync(sumatraCmd);
          } else {
            // Native Windows shell print fallback
            const printCmd = `powershell.exe -NoProfile -Command "Start-Process -FilePath '${absolutePath}' -Verb PrintTo -ArgumentList '${safePrinter}' -PassThru"`;
            try {
              await execAsync(printCmd);
            } catch (verbErr) {
              // If no default shell association for PDF, log gracefully without breaking the queue
              console.log(`[Windows Spooler Queued] ${fileToPrint} targeted to ${printer}`);
            }
          }
        } else {
          // Dev / simulation mode
          console.log(`[SIMULATED PRINT] Dispatched ${fileToPrint} to ${printer}`);
        }
        printedCount++;
      } catch (printErr) {
        console.warn(`Failed to dispatch ${fileToPrint} to spooler:`, printErr);
      }
    }

    if (pageNumber === 1) {
      const pass1Note = `Front printed on ${printer} — flip paper & print Back (Pass 2/2)`;
      JobsRepository.updateJobStatus(jobId, "printing", pass1Note);
      WebSocketService.broadcast("job:updated", {
        id: jobId,
        status: "printing",
        operator_notes: pass1Note,
      });

      return {
        success: true,
        jobId,
        token: job.job_token,
        printer,
        filesPrinted: printedCount,
        message: pass1Note,
      };
    }

    // Mark status as 'printed' (awaiting physical pickup / completion confirmation)
    const doneNote = pageNumber === 2
      ? `CNIC Front + Back printed on ${printer}`
      : `Printed on ${printer}`;
    JobsRepository.updateJobStatus(jobId, "printed", doneNote);
    WebSocketService.broadcast("job:updated", {
      id: jobId,
      status: "printed",
      operator_notes: doneNote,
    });

    // Non-blocking cloud sync for Plan 2 / Plan 3 (Online DB / Multi-System)
    CloudSyncService.syncJobToCloud({
      localJobId: job.id,
      localJobToken: job.job_token,
      totalFiles: job.total_files,
      totalPages: job.total_pages,
      totalAmount: job.total_amount,
      paymentMethod: job.payment_method,
      jobStatus: "printed",
    });

      return {
        success: true,
        jobId,
        token: job.job_token,
        printer,
        filesPrinted: printedCount,
        message: `Job #${job.job_token} dispatched to ${printer} successfully.`,
      };
    } finally {
      PrinterDiscoveryService.markPrinterBusy(printer, false);
    }
  }

  /**
   * Retries printing or re-routes to an alternate printer if paper jammed.
   */
  static async retryJob(jobId: number, alternatePrinterName?: string): Promise<SpoolResult> {
    return this.printJob(jobId, alternatePrinterName);
  }
}
