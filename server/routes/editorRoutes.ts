import { FastifyPluginAsync } from "fastify";
import fs from "fs";
import path from "path";
import { PDFDocument } from "pdf-lib";
import { PdfProcessor, CropCoordinates } from "../services/pdfProcessor.js";
import { DocxService } from "../services/docxService.js";
import { JobsRepository } from "../database/repositories/jobsRepo.js";
import { SettingsRepository } from "../database/repositories/settingsRepo.js";
import { WebSocketService } from "../services/websocket.js";
import { getStorageDir } from "../paths.js";

interface ProcessDocumentBody {
  fileId?: number;
  batchId?: string;
  filename?: string;
  pageRange?: string; // e.g. '1-4, 7'
  crop?: CropCoordinates;
  rotate?: number;
  paperSize?: "A4" | "Legal";
}

export const editorRoutes: FastifyPluginAsync = async (app) => {
  // POST /api/editor/process - Slices PDF pages or crops/rotates images into print-ready PDF
  app.post("/api/editor/process", async (request, reply) => {
    try {
      const body = request.body as ProcessDocumentBody;
      let { fileId, batchId, filename, pageRange, crop, rotate, paperSize = "A4" } = body;

      const db = (await import("../database/connection.js")).getDatabase();
      let jobFile: any = null;

      if (fileId) {
        jobFile = db.prepare("SELECT * FROM job_files WHERE id = ?").get(Number(fileId)) as any;
      }

      let inputPath = "";
      let sourceForSlice = "";
      let batchDir = "";
      let baseFilename = "";

      if (jobFile) {
        // ALWAYS slice from the original stored_path so successive slices don't get truncated!
        sourceForSlice = jobFile.stored_path;
        inputPath = jobFile.processed_path || jobFile.stored_path;
        batchDir = path.dirname(inputPath);
        baseFilename = path.basename(inputPath);
      } else if (batchId && filename) {
        batchDir = path.join(getStorageDir(), "jobs", path.basename(batchId));
        inputPath = path.join(batchDir, path.basename(filename));
        sourceForSlice = inputPath;
        baseFilename = path.basename(filename);
      } else {
        reply.status(400);
        return { success: false, error: "fileId or (batchId and filename) required" };
      }

      if (!fs.existsSync(inputPath)) {
        reply.status(404);
        return { success: false, error: "Source file not found" };
      }

      const ext = path.extname(baseFilename).toLowerCase();
      const outputFilename = `edited_${Date.now()}_${path.basename(baseFilename, ext)}${ext === ".pdf" ? ".pdf" : ".png"}`;
      const outputPath = path.join(batchDir, outputFilename);

      let resultingPages = 1;

      if (ext === ".pdf") {
        if (pageRange) {
          if (pageRange.trim().toLowerCase() === "all" || pageRange.trim() === "*") {
            // Restore original full file!
            fs.copyFileSync(sourceForSlice, outputPath);
            const inputBytes = fs.readFileSync(outputPath);
            const pdfDoc = await PDFDocument.load(inputBytes, { ignoreEncryption: true });
            resultingPages = pdfDoc.getPageCount();
          } else {
            // Slice directly from original full document
            resultingPages = await PdfProcessor.slicePdf(sourceForSlice, pageRange, outputPath);
          }
        } else if (rotate) {
          // Rotate PDF pages
          const inputBytes = fs.readFileSync(inputPath);
          const pdfDoc = await PDFDocument.load(inputBytes, { ignoreEncryption: true });
          const pages = pdfDoc.getPages();
          for (const page of pages) {
            const currentRotation = page.getRotation().angle;
            page.setRotation({ angle: (currentRotation + rotate) % 360 } as any);
          }
          const pdfBytes = await pdfDoc.save();
          fs.writeFileSync(outputPath, pdfBytes);
          resultingPages = pages.length;
        } else {
          fs.copyFileSync(inputPath, outputPath);
        }
      } else {
        // High quality image Crop / Rotate with Sharp
        let pipeline = (await import("sharp")).default(inputPath);
        if (rotate && rotate % 90 === 0) {
          pipeline = pipeline.rotate(rotate);
        }
        if (crop && crop.width > 0 && crop.height > 0) {
          pipeline = pipeline.extract({
            left: Math.max(0, Math.round(crop.x)),
            top: Math.max(0, Math.round(crop.y)),
            width: Math.round(crop.width),
            height: Math.round(crop.height),
          });
        }
        await pipeline.toFile(outputPath);
        resultingPages = 1;
      }

      const stat = fs.statSync(outputPath);

      if (jobFile) {
        JobsRepository.updateJobFile(jobFile.id, {
          processed_path: outputPath,
          page_count: resultingPages,
          file_size_bytes: stat.size,
        });

        // Recalculate job's total pages and total amount in print_jobs table
        const files = db.prepare("SELECT * FROM job_files WHERE job_id = ?").all(jobFile.job_id) as any[];
        const totalPages = files.reduce((acc, f) => acc + (f.page_count || 1), 0);
        
        // Fetch current job to determine its base per-page rate
        const existingJob = db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(jobFile.job_id) as any;
        const settings = db.prepare("SELECT * FROM shop_settings LIMIT 1").get() as any;
        
        // If job already had an effective rate, keep it (e.g. if color was selected)
        let ratePerPage = (existingJob && existingJob.total_pages > 0)
          ? (existingJob.total_amount / existingJob.total_pages)
          : (settings ? (settings.rate_a4_bw || 6) : 6);
        
        // Round rate cleanly (e.g. 5, 6, 7, 20)
        ratePerPage = Math.max(1, Math.round(ratePerPage * 100) / 100);
        const totalAmount = Math.round(totalPages * ratePerPage * 100) / 100;

        db.prepare(`
          UPDATE print_jobs
          SET total_pages = ?, total_amount = ?
          WHERE id = ?
        `).run(totalPages, totalAmount, jobFile.job_id);

        // Broadcast websocket event
        WebSocketService.broadcast("job:updated", {
          jobId: jobFile.job_id,
          totalPages,
          totalAmount,
        });
      }

      return {
        success: true,
        fileId: jobFile ? jobFile.id : undefined,
        originalFilename: baseFilename,
        processedFilename: outputFilename,
        processedPath: outputPath,
        pageCount: resultingPages,
        fileSizeBytes: stat.size,
      };
    } catch (err) {
      reply.status(500);
      return { success: false, error: (err as Error).message };
    }
  });

  // GET /api/editor/file/by-id/:fileId - Serve file directly by job_file id
  app.get("/api/editor/file/by-id/:fileId", async (request, reply) => {
    const { fileId } = request.params as { fileId: string };
    const db = (await import("../database/connection.js")).getDatabase();
    const jobFile = db.prepare("SELECT * FROM job_files WHERE id = ?").get(Number(fileId)) as any;

    if (!jobFile) {
      reply.status(404);
      return { success: false, error: "File record not found" };
    }

    const targetPath = jobFile.processed_path || jobFile.stored_path;
    if (!fs.existsSync(targetPath)) {
      reply.status(404);
      return { success: false, error: "File not found on disk" };
    }

    const ext = path.extname(targetPath).toLowerCase();
    const mimeMap: Record<string, string> = {
      ".pdf": "application/pdf",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
    };

    reply.type(mimeMap[ext] || "application/octet-stream");
    return fs.createReadStream(targetPath);
  });

  // GET /api/editor/file/:batchId/:filename - Preview image or PDF
  app.get("/api/editor/file/:batchId/:filename", async (request, reply) => {
    const { batchId, filename } = request.params as { batchId: string; filename: string };
    const batchDir = path.join(getStorageDir(), "jobs", path.basename(batchId));

    if (!fs.existsSync(batchDir)) {
      reply.status(404);
      return { success: false, error: "Batch not found" };
    }

    // Try exact name, raw_ prefixed name, or find match in directory
    let targetPath = path.join(batchDir, path.basename(filename));
    if (!fs.existsSync(targetPath)) {
      const cleanName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "_");
      targetPath = path.join(batchDir, `raw_${cleanName}`);
    }

    if (!fs.existsSync(targetPath)) {
      // Find case-insensitive or partial match in batch directory
      const files = fs.readdirSync(batchDir);
      const match = files.find((f) => f.includes(path.basename(filename)) || path.basename(filename).includes(f.replace("raw_", "")));
      if (match) {
        targetPath = path.join(batchDir, match);
      }
    }

    if (!fs.existsSync(targetPath)) {
      reply.status(404);
      return { success: false, error: "File not found" };
    }

    const ext = path.extname(targetPath).toLowerCase();
    const mimeMap: Record<string, string> = {
      ".pdf": "application/pdf",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
    };

    reply.type(mimeMap[ext] || "application/octet-stream");
    return fs.createReadStream(targetPath);
  });

  // POST /api/editor/replace/:fileId - Operator replaces/pastes updated document for a job
  app.post("/api/editor/replace/:fileId", async (request, reply) => {
    try {
      const { fileId } = request.params as { fileId: string };
      const data = await request.file();

      if (!data) {
        reply.status(400);
        return { success: false, error: "No replacement file provided" };
      }

      const buffer = await data.toBuffer();
      const ext = path.extname(data.filename).toLowerCase();

      // Find file in DB
      const db = (await import("../database/connection.js")).getDatabase();
      const jobFile = db.prepare("SELECT * FROM job_files WHERE id = ?").get(Number(fileId)) as any;

      if (!jobFile) {
        reply.status(404);
        return { success: false, error: "Job file record not found" };
      }

      const dir = path.dirname(jobFile.stored_path);
      const replacementName = `updated_${Date.now()}_${path.basename(data.filename)}`;
      const replacementPath = path.join(dir, replacementName);

      fs.writeFileSync(replacementPath, buffer);

      let pageCount = 1;
      if (ext === ".pdf") {
        try {
          const doc = await PDFDocument.load(buffer, { ignoreEncryption: true });
          pageCount = doc.getPageCount();
        } catch {
          pageCount = 1;
        }
      }

      // Update in DB
      JobsRepository.updateJobFile(Number(fileId), {
        processed_path: replacementPath,
        page_count: pageCount,
        file_size_bytes: buffer.length,
      });

      // Broadcast update
      WebSocketService.broadcast("job:updated", {
        id: jobFile.job_id,
        fileId: Number(fileId),
        replacementPath,
        pageCount,
      });

      return {
        success: true,
        message: "File updated and linked to order ticket successfully!",
        fileId: Number(fileId),
        replacementPath,
        pageCount,
      };
    } catch (err) {
      reply.status(500);
      return { success: false, error: (err as Error).message };
    }
  });

  // POST /api/editor/cnic-merge - Combine CNIC Front & Back images into an aligned PDF
  app.post("/api/editor/cnic-merge", async (request, reply) => {
    try {
      const body = request.body as {
        jobId?: number;
        frontFileId?: number;
        backFileId?: number;
        batchId?: string;
        frontStoredPath?: string;
        backStoredPath?: string;
        frontFilename?: string;
        backFilename?: string;
        frontRotate?: number;
        backRotate?: number;
        frontCrop?: CropCoordinates;
        backCrop?: CropCoordinates;
        layout?: "2sided" | "1sided";
        flipMode?: "long" | "short";
        offsetXMm?: number;
        offsetYMm?: number;
        scale?: number;
        paperSize?: "A4" | "Legal";
        showCutGuides?: boolean;
      };

      const settings = SettingsRepository.getSettings();
      const layout = body.layout || "2sided";
      const flipMode = body.flipMode || settings.cnic_flip_mode || "long";
      const offsetXMm = body.offsetXMm !== undefined ? Number(body.offsetXMm) : Number(settings.cnic_offset_x_mm || 0);
      const offsetYMm = body.offsetYMm !== undefined ? Number(body.offsetYMm) : Number(settings.cnic_offset_y_mm || 0);
      const scale = body.scale !== undefined ? Number(body.scale) : 1.0;
      const paperSize = body.paperSize || "A4";
      const showCutGuides = body.showCutGuides !== undefined ? body.showCutGuides : true;

      const db = (await import("../database/connection.js")).getDatabase();

      // Mode 1: Post-submit merge inside an existing print job
      if (body.jobId && body.frontFileId && body.backFileId) {
        const frontRecord = db.prepare("SELECT * FROM job_files WHERE id = ? AND job_id = ?").get(Number(body.frontFileId), Number(body.jobId)) as any;
        const backRecord = db.prepare("SELECT * FROM job_files WHERE id = ? AND job_id = ?").get(Number(body.backFileId), Number(body.jobId)) as any;

        if (!frontRecord || !backRecord) {
          reply.status(404);
          return { success: false, error: "Front or Back job file record not found" };
        }

        const frontPath = frontRecord.processed_path && fs.existsSync(frontRecord.processed_path)
          ? frontRecord.processed_path
          : frontRecord.stored_path;
        const backPath = backRecord.processed_path && fs.existsSync(backRecord.processed_path)
          ? backRecord.processed_path
          : backRecord.stored_path;

        if (!fs.existsSync(frontPath) || !fs.existsSync(backPath)) {
          reply.status(404);
          return { success: false, error: "Front or Back image file not found on disk" };
        }

        const batchDir = path.dirname(frontPath);
        const outputFilename = `cnic_merged_${Date.now()}.pdf`;
        const outputPath = path.join(batchDir, outputFilename);

        const merged = await PdfProcessor.combineCnicToPdf({
          front: { inputPath: frontPath, rotate: body.frontRotate || 0, crop: body.frontCrop },
          back: { inputPath: backPath, rotate: body.backRotate || 0, crop: body.backCrop },
          outputPath,
          layout,
          flipMode,
          offsetXMm,
          offsetYMm,
          scale,
          paperSize,
          showCutGuides,
        });

        const stat = fs.statSync(outputPath);

        db.prepare(`
          UPDATE job_files
          SET original_filename = ?, file_type = 'pdf', processed_path = ?, page_count = ?, file_size_bytes = ?
          WHERE id = ?
        `).run(`CNIC_${layout === "2sided" ? "2Sided" : "1Sided"}.pdf`, outputPath, merged.pageCount, stat.size, frontRecord.id);

        if (backRecord.id !== frontRecord.id) {
          db.prepare("DELETE FROM job_files WHERE id = ?").run(backRecord.id);
        }

        const files = db.prepare("SELECT * FROM job_files WHERE job_id = ?").all(Number(body.jobId)) as any[];
        const totalFiles = files.length;
        const totalPages = files.reduce((acc, f) => acc + (f.page_count || 1), 0);

        const existingJob = db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(Number(body.jobId)) as any;
        let ratePerPage = (existingJob && existingJob.total_pages > 0)
          ? (existingJob.total_amount / existingJob.total_pages)
          : (settings.rate_a4_bw || 5);
        ratePerPage = Math.max(1, Math.round(ratePerPage * 100) / 100);
        const totalAmount = Math.round(totalPages * ratePerPage * 100) / 100;
        const note = `CNIC (${layout === "2sided" ? "Front + Back 2-Sided" : "Front + Back 1-Sided"})`;

        db.prepare(`
          UPDATE print_jobs
          SET total_files = ?, total_pages = ?, total_amount = ?, operator_notes = ?
          WHERE id = ?
        `).run(totalFiles, totalPages, totalAmount, note, Number(body.jobId));

        WebSocketService.broadcast("job:updated", {
          id: Number(body.jobId),
          jobId: Number(body.jobId),
          totalPages,
          totalAmount,
          operator_notes: note,
        });

        return {
          success: true,
          jobId: Number(body.jobId),
          fileId: frontRecord.id,
          pageCount: merged.pageCount,
          totalPages,
          totalAmount,
          layout,
          processedPath: outputPath,
        };
      }

      // Mode 2: Pre-submit merge from Customer Portal upload batch
      if (body.batchId && (body.frontStoredPath || body.frontFilename) && (body.backStoredPath || body.backFilename)) {
        const batchDir = path.join(getStorageDir(), "jobs", path.basename(body.batchId));
        if (!fs.existsSync(batchDir)) {
          reply.status(404);
          return { success: false, error: "Upload batch directory not found" };
        }

        const frontName = path.basename(body.frontStoredPath || body.frontFilename || "");
        const backName = path.basename(body.backStoredPath || body.backFilename || "");
        const frontPath = path.join(batchDir, frontName);
        const backPath = path.join(batchDir, backName);

        if (!fs.existsSync(frontPath) || !fs.existsSync(backPath)) {
          reply.status(404);
          return { success: false, error: "Front or Back uploaded image not found" };
        }

        const outputFilename = `cnic_merged_${Date.now()}.pdf`;
        const outputPath = path.join(batchDir, outputFilename);

        const merged = await PdfProcessor.combineCnicToPdf({
          front: { inputPath: frontPath, rotate: body.frontRotate || 0, crop: body.frontCrop },
          back: { inputPath: backPath, rotate: body.backRotate || 0, crop: body.backCrop },
          outputPath,
          layout,
          flipMode,
          offsetXMm,
          offsetYMm,
          scale,
          paperSize,
          showCutGuides,
        });

        const stat = fs.statSync(outputPath);

        return {
          success: true,
          batchId: path.basename(body.batchId),
          originalFilename: `CNIC_${layout === "2sided" ? "2Sided" : "1Sided"}.pdf`,
          storedPath: outputPath,
          processedPath: outputPath,
          fileType: "pdf",
          pageCount: merged.pageCount,
          fileSizeBytes: stat.size,
          layout,
        };
      }

      reply.status(400);
      return { success: false, error: "Provide either (jobId, frontFileId, backFileId) or (batchId, frontStoredPath, backStoredPath)" };
    } catch (err) {
      reply.status(500);
      return { success: false, error: (err as Error).message };
    }
  });

  // GET /api/editor/docx/:fileId - Parse .docx file into editable HTML for live preview
  app.get("/api/editor/docx/:fileId", async (request, reply) => {
    try {
      const { fileId } = request.params as { fileId: string };
      const db = (await import("../database/connection.js")).getDatabase();
      const jobFile = db.prepare("SELECT * FROM job_files WHERE id = ?").get(Number(fileId)) as any;

      if (!jobFile) {
        reply.status(404);
        return { success: false, error: "File record not found" };
      }

      const targetPath = jobFile.stored_path;
      if (!fs.existsSync(targetPath)) {
        reply.status(404);
        return { success: false, error: "DOCX file not found on disk" };
      }

      const html = DocxService.parseDocxToHtml(targetPath);
      return { success: true, fileId: jobFile.id, originalFilename: jobFile.original_filename, html };
    } catch (err) {
      reply.status(500);
      return { success: false, error: (err as Error).message };
    }
  });

  // POST /api/editor/docx/save - Save edited DOCX as print-ready PDF & update job billing
  app.post("/api/editor/docx/save", async (request, reply) => {
    try {
      const body = request.body as {
        fileId?: number;
        pdfBase64?: string;
        plainText?: string;
      };

      if (!body.fileId) {
        reply.status(400);
        return { success: false, error: "fileId is required" };
      }

      const db = (await import("../database/connection.js")).getDatabase();
      const jobFile = db.prepare("SELECT * FROM job_files WHERE id = ?").get(Number(body.fileId)) as any;
      if (!jobFile) {
        reply.status(404);
        return { success: false, error: "Job file record not found" };
      }

      const batchDir = path.dirname(jobFile.stored_path);
      const baseName = path.basename(jobFile.original_filename, path.extname(jobFile.original_filename));
      const outputFilename = `edited_docx_${Date.now()}_${baseName}.pdf`;
      const outputPath = path.join(batchDir, outputFilename);

      let pageCount = 1;
      if (body.pdfBase64) {
        const pdfBuf = Buffer.from(body.pdfBase64, "base64");
        fs.writeFileSync(outputPath, pdfBuf);
        const doc = await PDFDocument.load(pdfBuf, { ignoreEncryption: true });
        pageCount = doc.getPageCount();
      } else {
        pageCount = await DocxService.renderPlainTextToPdf(body.plainText || "", outputPath);
      }

      const stat = fs.statSync(outputPath);
      db.prepare(`
        UPDATE job_files
        SET original_filename = ?, file_type = 'pdf', processed_path = ?, page_count = ?, file_size_bytes = ?
        WHERE id = ?
      `).run(`${baseName}_edited.pdf`, outputPath, pageCount, stat.size, jobFile.id);

      const files = db.prepare("SELECT * FROM job_files WHERE job_id = ?").all(jobFile.job_id) as any[];
      const totalPages = files.reduce((acc, f) => acc + (f.page_count || 1), 0);
      const existingJob = db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(jobFile.job_id) as any;
      const settings = SettingsRepository.getSettings();
      let ratePerPage = (existingJob && existingJob.total_pages > 0)
        ? (existingJob.total_amount / existingJob.total_pages)
        : (settings.rate_a4_bw || 5);
      ratePerPage = Math.max(1, Math.round(ratePerPage * 100) / 100);
      const totalAmount = Math.round(totalPages * ratePerPage * 100) / 100;

      db.prepare("UPDATE print_jobs SET total_pages = ?, total_amount = ? WHERE id = ?")
        .run(totalPages, totalAmount, jobFile.job_id);

      WebSocketService.broadcast("job:updated", {
        id: jobFile.job_id,
        jobId: jobFile.job_id,
        totalPages,
        totalAmount,
      });

      return {
        success: true,
        fileId: jobFile.id,
        pageCount,
        totalPages,
        totalAmount,
        processedPath: outputPath,
      };
    } catch (err) {
      reply.status(500);
      return { success: false, error: (err as Error).message };
    }
  });
};
