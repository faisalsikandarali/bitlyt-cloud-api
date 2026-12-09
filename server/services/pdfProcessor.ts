import fs from "fs";
import { PDFDocument, rgb } from "pdf-lib";
import sharp from "sharp";

export interface CropCoordinates {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImageProcessingOptions {
  inputPath: string;
  outputPath: string;
  crop?: CropCoordinates;
  rotate?: number; // 0, 90, 180, 270
  paperSize?: "A4" | "Legal";
}

export interface CnicSideOptions {
  inputPath: string;
  rotate?: number; // 0, 90, 180, 270
  crop?: CropCoordinates;
}

export interface CnicMergeOptions {
  front: CnicSideOptions;
  back: CnicSideOptions;
  outputPath: string;
  layout?: "2sided" | "1sided";
  flipMode?: "long" | "short";
  offsetXMm?: number;
  offsetYMm?: number;
  scale?: number;
  paperSize?: "A4" | "Legal";
  showCutGuides?: boolean;
}

export class PdfProcessor {
  // Dimensions in PostScript points (72 points = 1 inch)
  private static readonly SIZES = {
    A4: { width: 595.28, height: 841.89 },
    Legal: { width: 612.0, height: 1008.0 },
  };

  /**
   * Parses string like '1-3, 5, 8' into 0-based unique page indices.
   */
  static parsePageRanges(rangeStr: string, totalPages: number): number[] {
    if (!rangeStr || rangeStr.trim().toLowerCase() === "all") {
      return Array.from({ length: totalPages }, (_, i) => i);
    }

    const indices = new Set<number>();
    const parts = rangeStr.split(",");

    for (const part of parts) {
      const clean = part.trim();
      if (!clean) continue;

      if (clean.includes("-")) {
        const [startStr, endStr] = clean.split("-");
        const start = parseInt(startStr, 10);
        const end = parseInt(endStr, 10);

        if (!isNaN(start) && !isNaN(end)) {
          const from = Math.max(1, Math.min(start, end));
          const to = Math.min(totalPages, Math.max(start, end));
          for (let p = from; p <= to; p++) {
            indices.add(p - 1);
          }
        }
      } else {
        const p = parseInt(clean, 10);
        if (!isNaN(p) && p >= 1 && p <= totalPages) {
          indices.add(p - 1);
        }
      }
    }

    const sorted = Array.from(indices).sort((a, b) => a - b);
    return sorted.length > 0 ? sorted : Array.from({ length: totalPages }, (_, i) => i);
  }

  /**
   * Slices selected pages from a source PDF and writes them to outputPath.
   */
  static async slicePdf(inputPath: string, pageRangeStr: string, outputPath: string): Promise<number> {
    const inputBytes = fs.readFileSync(inputPath);
    const srcDoc = await PDFDocument.load(inputBytes, { ignoreEncryption: true });
    const totalPages = srcDoc.getPageCount();

    const selectedIndices = this.parsePageRanges(pageRangeStr, totalPages);

    const outDoc = await PDFDocument.create();
    const copiedPages = await outDoc.copyPages(srcDoc, selectedIndices);

    for (const page of copiedPages) {
      outDoc.addPage(page);
    }

    const outBytes = await outDoc.save();
    fs.writeFileSync(outputPath, outBytes);

    return selectedIndices.length;
  }

  /**
   * Crops, rotates, and places an image cleanly centered on an A4 or Legal PDF page.
   */
  static async processImageToPdf(opts: ImageProcessingOptions): Promise<string> {
    const { inputPath, outputPath, crop, rotate = 0, paperSize = "A4" } = opts;

    let pipeline = sharp(inputPath);

    // Apply rotation
    if (rotate && rotate % 90 === 0) {
      pipeline = pipeline.rotate(rotate);
    }

    // Apply crop if provided
    if (crop && crop.width > 0 && crop.height > 0) {
      pipeline = pipeline.extract({
        left: Math.max(0, Math.round(crop.x)),
        top: Math.max(0, Math.round(crop.y)),
        width: Math.round(crop.width),
        height: Math.round(crop.height),
      });
    }

    // Export as high-quality PNG buffer
    const processedImageBuffer = await pipeline.png({ quality: 95 }).toBuffer();

    // Create PDF page
    const pdfDoc = await PDFDocument.create();
    const pageDims = this.SIZES[paperSize] || this.SIZES.A4;
    const page = pdfDoc.addPage([pageDims.width, pageDims.height]);

    const embeddedImage = await pdfDoc.embedPng(processedImageBuffer);
    const imgWidth = embeddedImage.width;
    const imgHeight = embeddedImage.height;

    // Scale image to fit inside page with 24pt margins
    const margin = 24;
    const availableWidth = pageDims.width - margin * 2;
    const availableHeight = pageDims.height - margin * 2;

    const scaleFactor = Math.min(1, Math.min(availableWidth / imgWidth, availableHeight / imgHeight));
    const renderWidth = imgWidth * scaleFactor;
    const renderHeight = imgHeight * scaleFactor;

    // Center on page
    const xPos = (pageDims.width - renderWidth) / 2;
    const yPos = (pageDims.height - renderHeight) / 2;

    page.drawImage(embeddedImage, {
      x: xPos,
      y: yPos,
      width: renderWidth,
      height: renderHeight,
    });

    const pdfBytes = await pdfDoc.save();
    fs.writeFileSync(outputPath, pdfBytes);

    return outputPath;
  }

  private static async prepareCnicImageBuffer(side: CnicSideOptions): Promise<Buffer> {
    let pipeline = sharp(side.inputPath).rotate(); // Auto-orient from EXIF first
    if (side.rotate && side.rotate % 90 === 0) {
      pipeline = pipeline.rotate(side.rotate);
    }
    if (side.crop && side.crop.width > 0 && side.crop.height > 0) {
      pipeline = pipeline.extract({
        left: Math.max(0, Math.round(side.crop.x)),
        top: Math.max(0, Math.round(side.crop.y)),
        width: Math.round(side.crop.width),
        height: Math.round(side.crop.height),
      });
    }
    return pipeline.png({ quality: 95 }).toBuffer();
  }

  /**
   * Combines Pakistani CNIC front and back images into an aligned print-ready PDF.
   * - 2sided: 2-page PDF (Page 1 = Front, Page 2 = Back mirrored for physical paper flip)
   * - 1sided: 1-page PDF (Front on top, Back below on the same side)
   */
  static async combineCnicToPdf(
    opts: CnicMergeOptions
  ): Promise<{ outputPath: string; pageCount: number }> {
    const {
      front,
      back,
      outputPath,
      layout = "2sided",
      flipMode = "long",
      offsetXMm = 0,
      offsetYMm = 0,
      scale = 1.0,
      paperSize = "A4",
      showCutGuides = true,
    } = opts;

    const MM_TO_PT = 72 / 25.4;
    const safeScale = Math.max(0.8, Math.min(1.5, scale || 1.0));
    const cardW = 85.6 * MM_TO_PT * safeScale;
    const cardH = 53.98 * MM_TO_PT * safeScale;

    const pageDims = this.SIZES[paperSize] || this.SIZES.A4;
    const topMargin = 20 * MM_TO_PT;
    const frontX = (pageDims.width - cardW) / 2;
    const frontY = pageDims.height - topMargin - cardH;

    const [frontBuf, backBuf] = await Promise.all([
      this.prepareCnicImageBuffer(front),
      this.prepareCnicImageBuffer(back),
    ]);

    const pdfDoc = await PDFDocument.create();
    const frontImg = await pdfDoc.embedPng(frontBuf);
    const backImg = await pdfDoc.embedPng(backBuf);

    const drawCard = (
      page: ReturnType<PDFDocument["addPage"]>,
      img: typeof frontImg,
      x: number,
      y: number
    ) => {
      page.drawImage(img, { x, y, width: cardW, height: cardH });
      if (showCutGuides) {
        page.drawRectangle({
          x,
          y,
          width: cardW,
          height: cardH,
          borderColor: rgb(0.75, 0.78, 0.82),
          borderWidth: 0.6,
        });
      }
    };

    const page1 = pdfDoc.addPage([pageDims.width, pageDims.height]);
    drawCard(page1, frontImg, frontX, frontY);

    let pageCount = 1;
    if (layout === "2sided") {
      const page2 = pdfDoc.addPage([pageDims.width, pageDims.height]);
      const offsetXPt = (offsetXMm || 0) * MM_TO_PT;
      const offsetYPt = (offsetYMm || 0) * MM_TO_PT;

      const backX =
        flipMode === "short"
          ? frontX + offsetXPt
          : pageDims.width - frontX - cardW + offsetXPt;
      const backY =
        flipMode === "short"
          ? pageDims.height - frontY - cardH - offsetYPt
          : frontY - offsetYPt;

      drawCard(page2, backImg, backX, backY);
      pageCount = 2;
    } else {
      const gapPt = 14 * MM_TO_PT;
      drawCard(page1, backImg, frontX, frontY - gapPt - cardH);
    }

    const pdfBytes = await pdfDoc.save();
    fs.writeFileSync(outputPath, pdfBytes);
    return { outputPath, pageCount };
  }

  /**
   * Extracts a single 1-based page from a PDF into a temporary 1-page PDF for 2-pass manual printing.
   */
  static async extractSinglePagePdf(
    inputPdfPath: string,
    pageNumber1Based: number,
    outputPath: string
  ): Promise<string> {
    const inputBytes = fs.readFileSync(inputPdfPath);
    const srcDoc = await PDFDocument.load(inputBytes, { ignoreEncryption: true });
    const totalPages = srcDoc.getPageCount();
    const pageIndex = Math.max(0, Math.min(totalPages - 1, pageNumber1Based - 1));

    const outDoc = await PDFDocument.create();
    const [copied] = await outDoc.copyPages(srcDoc, [pageIndex]);
    outDoc.addPage(copied);

    const outBytes = await outDoc.save();
    fs.writeFileSync(outputPath, outBytes);
    return outputPath;
  }
}
