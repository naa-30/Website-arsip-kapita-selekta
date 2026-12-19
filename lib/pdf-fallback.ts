import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { Material } from "./types";

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

export function isValidPdfBuffer(buffer: Uint8Array): boolean {
  const limit = Math.min(buffer.length, 1024);
  for (let i = 0; i <= limit - PDF_MAGIC.length; i++) {
    let matched = true;
    for (let j = 0; j < PDF_MAGIC.length; j++) {
      if (buffer[i + j] !== PDF_MAGIC[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

export async function countPdfPages(buffer: Uint8Array): Promise<number> {
  const pdf = await PDFDocument.load(buffer, { ignoreEncryption: true });
  return Math.max(1, pdf.getPageCount());
}

function sanitizePdfText(text: string): string {
  // Standard PDF Helvetica/WinAnsi encoding only supports basic Latin characters reliably.
  return text
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wrapLines(text: string, maxChars: number): string[] {
  const clean = sanitizePdfText(text);
  if (!clean) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function generateFallbackPdfBuffer(
  material: Pick<
    Material,
    "title" | "subject" | "grade" | "ownerName" | "description" | "previewContent"
  >,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const marginX = 52;
  const maxChars = 76;

  const pages =
    material.previewContent?.pages && material.previewContent.pages.length > 0
      ? material.previewContent.pages
      : [
          {
            pageNumber: 1,
            title: material.title,
            subtitle: `${material.subject} Kelas ${material.grade}`,
            content: [
              material.description ||
                "Materi pembelajaran tambahan SDN 5 Way Galih.",
            ],
            points: [],
            exercise: "",
          },
        ];

  pages.forEach((p, index) => {
    const page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - 60;

    // Header badge
    page.drawText("ARSIP MATERI TAMBAHAN SDN 5 WAY GALIH", {
      x: marginX,
      y,
      size: 9,
      font: fontBold,
      color: rgb(0.06, 0.42, 1),
    });
    y -= 24;

    // Title on page 1 or section title
    const titleLines = wrapLines(
      index === 0 ? material.title : p.title,
      54,
    );
    for (const line of titleLines) {
      page.drawText(line, {
        x: marginX,
        y,
        size: 18,
        font: fontBold,
        color: rgb(0.08, 0.12, 0.2),
      });
      y -= 22;
    }

    const metaLine = sanitizePdfText(
      `${material.subject} | Kelas ${material.grade} | Penyusun: ${material.ownerName}`,
    );
    page.drawText(metaLine, {
      x: marginX,
      y,
      size: 10,
      font: fontRegular,
      color: rgb(0.35, 0.42, 0.52),
    });
    y -= 18;

    page.drawLine({
      start: { x: marginX, y },
      end: { x: pageWidth - marginX, y },
      thickness: 1,
      color: rgb(0.85, 0.88, 0.94),
    });
    y -= 24;

    if (index > 0 || p.subtitle) {
      const sub = wrapLines(p.subtitle || p.title, maxChars);
      for (const line of sub) {
        page.drawText(line, {
          x: marginX,
          y,
          size: 12,
          font: fontBold,
          color: rgb(0.12, 0.2, 0.35),
        });
        y -= 18;
      }
      y -= 6;
    }

    for (const paragraph of p.content || []) {
      const lines = wrapLines(paragraph, maxChars);
      for (const line of lines) {
        if (y < 80) break;
        page.drawText(line, {
          x: marginX,
          y,
          size: 11,
          font: fontRegular,
          color: rgb(0.15, 0.2, 0.28),
        });
        y -= 16;
      }
      y -= 8;
    }

    if (p.points && p.points.length > 0 && y > 120) {
      page.drawText("Rangkuman Konsep:", {
        x: marginX,
        y,
        size: 11,
        font: fontBold,
        color: rgb(0.06, 0.32, 0.72),
      });
      y -= 18;
      for (const pt of p.points) {
        const lines = wrapLines(`- ${pt}`, maxChars);
        for (const line of lines) {
          if (y < 80) break;
          page.drawText(line, {
            x: marginX + 8,
            y,
            size: 10.5,
            font: fontRegular,
            color: rgb(0.15, 0.2, 0.28),
          });
          y -= 15;
        }
      }
      y -= 8;
    }

    if (p.exercise && y > 90) {
      const exLines = wrapLines(`Latihan: ${p.exercise}`, maxChars);
      for (const line of exLines) {
        if (y < 70) break;
        page.drawText(line, {
          x: marginX,
          y,
          size: 10.5,
          font: fontBold,
          color: rgb(0.55, 0.35, 0.05),
        });
        y -= 15;
      }
    }

    page.drawText(`Halaman ${index + 1} dari ${pages.length}`, {
      x: marginX,
      y: 36,
      size: 9,
      font: fontRegular,
      color: rgb(0.45, 0.5, 0.58),
    });
  });

  return pdfDoc.save();
}
