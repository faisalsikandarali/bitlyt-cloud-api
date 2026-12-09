import { FastifyPluginAsync } from "fastify";
import { PrinterDiscoveryService } from "../services/printerDiscovery.js";
import { PrinterSpoolerService } from "../services/printerSpooler.js";

export const printerRoutes: FastifyPluginAsync = async (app) => {
  // GET /api/printers - List all installed Windows printers + configured routing roles
  app.get("/api/printers", async () => {
    const printers = await PrinterDiscoveryService.getInstalledPrinters();
    const configured = PrinterDiscoveryService.listConfiguredPrinters();
    const defaultPrinter = await PrinterDiscoveryService.getDefaultPrinterName();
    const maxPrinters = PrinterDiscoveryService.getPlanMaxPrinters();
    return {
      success: true,
      count: printers.length,
      defaultPrinter,
      maxPrinters,
      printers,
      configured,
    };
  });

  // PATCH /api/printers/:id - Configure printer Color/B&W, Enable/Disable, Priority
  app.patch("/api/printers/:id", async (request, reply) => {
    try {
      const { id } = request.params as { id: string };
      const body = request.body as {
        is_color?: number;
        is_duplex?: number;
        is_enabled?: number;
        priority?: number;
        display_name?: string;
      };
      const updated = PrinterDiscoveryService.updatePrinterConfig(Number(id), body);
      return { success: true, printer: updated };
    } catch (err) {
      reply.status(400);
      return { success: false, error: (err as Error).message };
    }
  });

  // POST /api/jobs/:id/print - Dispatches job to local printer spooler
  app.post("/api/jobs/:id/print", async (request, reply) => {
    try {
      const { id } = request.params as { id: string };
      const body = (request.body || {}) as { printerName?: string; copies?: number; pageNumber?: number };

      const result = await PrinterSpoolerService.printJob(Number(id), body.printerName, {
        copies: body.copies,
        pageNumber: body.pageNumber,
      });

      return result;
    } catch (err) {
      reply.status(500);
      return { success: false, error: (err as Error).message };
    }
  });

  // POST /api/jobs/:id/retry - Retries printing in case of paper jam or printer error
  app.post("/api/jobs/:id/retry", async (request, reply) => {
    try {
      const { id } = request.params as { id: string };
      const body = (request.body || {}) as { alternatePrinterName?: string };

      const result = await PrinterSpoolerService.retryJob(Number(id), body.alternatePrinterName);
      return result;
    } catch (err) {
      reply.status(500);
      return { success: false, error: (err as Error).message };
    }
  });
};
