import fs from "fs";
import zlib from "zlib";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * Extracts an entry by name from a ZIP buffer (used for .docx archives with zero external deps).
 */
function extractZipEntry(zipBuffer: Buffer, targetName: string): Buffer | null {
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= Math.max(0, zipBuffer.length - 65557); i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const cdSize = zipBuffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  let ptr = cdOffset;
  const cdEnd = cdOffset + cdSize;

  while (ptr < cdEnd && ptr + 46 <= zipBuffer.length) {
    if (zipBuffer.readUInt32LE(ptr) !== 0x02014b50) break;
    const compression = zipBuffer.readUInt16LE(ptr + 10);
    const compressedSize = zipBuffer.readUInt32LE(ptr + 20);
    const nameLen = zipBuffer.readUInt16LE(ptr + 28);
    const extraLen = zipBuffer.readUInt16LE(ptr + 30);
    const commentLen = zipBuffer.readUInt16LE(ptr + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(ptr + 42);
    const name = zipBuffer.toString("utf8", ptr + 46, ptr + 46 + nameLen);

    if (name === targetName) {
      const lfhNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
      const lfhExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
      const compressedData = zipBuffer.subarray(dataStart, dataStart + compressedSize);
      if (compression === 0) return Buffer.from(compressedData);
      if (compression === 8) return zlib.inflateRawSync(compressedData);
      return null;
    }
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

export class DocxService {
  /**
   * Parses a .docx file into clean editable HTML (headings, paragraphs, bold/italic/underline, tables).
   */
  static parseDocxToHtml(filePath: string): string {
    const buf = fs.readFileSync(filePath);
    const xmlBuf = extractZipEntry(buf, "word/document.xml");
    if (!xmlBuf) {
      throw new Error("Invalid .docx file: word/document.xml not found");
    }
    const xml = xmlBuf.toString("utf8");

    const renderParagraph = (pXml: string): string => {
      const styleMatch = pXml.match(/<w:pStyle[^>]*w:val="([^"]+)"/);
      const styleVal = styleMatch ? styleMatch[1] : "";
      const alignMatch = pXml.match(/<w:jc[^>]*w:val="([^"]+)"/);
      const align = alignMatch ? alignMatch[1] : "";
      const alignStyle = align && ["center", "right", "justify"].includes(align) ? ` style="text-align:${align};"` : "";

      const runs = [...pXml.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)];
      let inner = "";
      for (const r of runs) {
        const rXml = r[1];
        const rPr = (rXml.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/) || ["", ""])[1];
        const isBold = /<w:b\b(?![^>]*w:val="0")/.test(rPr);
        const isItalic = /<w:i\b(?![^>]*w:val="0")/.test(rPr);
        const isUnderline = /<w:u\b(?![^>]*w:val="none")/.test(rPr);

        const texts = [...rXml.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)]
          .map((t) => escapeHtml(decodeXmlEntities(t[1])))
          .join("");
        const hasBreak = /<w:br\b/.test(rXml);
        let chunk = texts + (hasBreak ? "<br/>" : "");
        if (!chunk) continue;
        if (isBold) chunk = `<strong>${chunk}</strong>`;
        if (isItalic) chunk = `<em>${chunk}</em>`;
        if (isUnderline) chunk = `<u>${chunk}</u>`;
        inner += chunk;
      }

      if (!inner.trim()) return "<p><br/></p>";
      if (/Heading1|Title/i.test(styleVal)) return `<h1${alignStyle}>${inner}</h1>`;
      if (/Heading2|Subtitle/i.test(styleVal)) return `<h2${alignStyle}>${inner}</h2>`;
      if (/Heading3/i.test(styleVal)) return `<h3${alignStyle}>${inner}</h3>`;
      return `<p${alignStyle}>${inner}</p>`;
    };

    // Walk top-level body children (<w:p> and <w:tbl>)
    const bodyMatch = xml.match(/<w:body>([\s\S]*)<\/w:body>/);
    const bodyXml = bodyMatch ? bodyMatch[1] : xml;
    const blocks: string[] = [];
    const tokenRegex = /<w:tbl\b[\s\S]*?<\/w:tbl>|<w:p\b[\s\S]*?<\/w:p>/g;
    let m: RegExpExecArray | null;

    while ((m = tokenRegex.exec(bodyXml)) !== null) {
      const chunk = m[0];
      if (chunk.startsWith("<w:tbl")) {
        const rows = [...chunk.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)];
        const rowHtml = rows
          .map((row) => {
            const cells = [...row[0].matchAll(/<w:tc\b[\s\S]*?<\/w:tc>/g)];
            const cellsHtml = cells
              .map((cell) => {
                const ps = [...cell[0].matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)];
                return `<td style="border:1px solid #CBD5E1;padding:6px 8px;vertical-align:top;">${ps.map((p) => renderParagraph(p[0])).join("")}</td>`;
              })
              .join("");
            return `<tr>${cellsHtml}</tr>`;
          })
          .join("");
        blocks.push(`<table style="width:100%;border-collapse:collapse;margin:10px 0;">${rowHtml}</table>`);
      } else {
        blocks.push(renderParagraph(chunk));
      }
    }

    return blocks.join("\n") || "<p></p>";
  }

  /**
   * Fallback plain-text PDF generator using pdf-lib when Chromium printToPDF is unavailable.
   */
  static async renderPlainTextToPdf(text: string, outputPath: string): Promise<number> {
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const pageW = 595.28;
    const pageH = 841.89;
    const margin = 48;
    const fontSize = 11;
    const lineHeight = 16;
    const maxWidth = pageW - margin * 2;

    const lines: string[] = [];
    for (const rawLine of text.split(/\r?\n/)) {
      if (!rawLine.trim()) {
        lines.push("");
        continue;
      }
      const words = rawLine.split(/\s+/);
      let current = "";
      for (const word of words) {
        const test = current ? `${current} ${word}` : word;
        if (font.widthOfTextAtSize(test, fontSize) <= maxWidth) {
          current = test;
        } else {
          if (current) lines.push(current);
          current = word;
        }
      }
      if (current) lines.push(current);
    }

    let page = pdfDoc.addPage([pageW, pageH]);
    let y = pageH - margin;
    for (const line of lines) {
      if (y < margin + lineHeight) {
        page = pdfDoc.addPage([pageW, pageH]);
        y = pageH - margin;
      }
      if (line) {
        page.drawText(line, { x: margin, y, size: fontSize, font, color: rgb(0.06, 0.09, 0.16) });
      }
      y -= lineHeight;
    }

    const pdfBytes = await pdfDoc.save();
    fs.writeFileSync(outputPath, pdfBytes);
    return pdfDoc.getPageCount();
  }
}
