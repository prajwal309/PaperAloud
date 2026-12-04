/**
 * PDF extraction analysis tool
 * Analyzes the raw PDF text extraction to understand reading order and structure issues
 */
import * as fs from "fs";
import * as path from "path";

type TextItem = { str: string; hasEOL?: boolean; transform?: number[]; width?: number; height?: number };

interface TextLine {
  y: number;
  x: number;
  text: string;
  width: number;
  items: TextItem[];
}

/**
 * Extracts detailed text information from PDF to analyze reading order
 */
export async function analyzePdfExtraction(pdfPath: string) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";

  const pdfData = fs.readFileSync(pdfPath);
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(pdfData),
    stopAtErrors: false,
  });
  const pdf = await loadingTask.promise;

  console.log(`\n${'='.repeat(80)}`);
  console.log(`PDF Analysis: ${path.basename(pdfPath)}`);
  console.log(`Total pages: ${pdf.numPages}`);
  console.log(`${'='.repeat(80)}\n`);

  // Analyze first 5 pages
  for (let pageNumber = 1; pageNumber <= Math.min(5, pdf.numPages); pageNumber += 1) {
    console.log(`\n${'─'.repeat(80)}`);
    console.log(`PAGE ${pageNumber}`);
    console.log(`${'─'.repeat(80)}`);

    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const text = await page.getTextContent();
    const items = text.items as TextItem[];

    console.log(`Viewport: ${viewport.width} x ${viewport.height}`);
    console.log(`Total text items: ${items.length}`);

    // Collect all lines with their positions
    const lines: TextLine[] = [];
    for (const item of items) {
      if (!item.str?.trim()) continue;
      const y = item.transform ? Math.round(item.transform[5]) : 0;
      const x = item.transform ? Math.round(item.transform[4]) : 0;
      const width = item.width ?? 0;

      // Find if this item belongs to an existing line
      const existingLine = lines.find(line => Math.abs(line.y - y) < 2);
      if (existingLine) {
        existingLine.items.push(item);
        existingLine.text += " " + item.str;
        existingLine.width += width;
      } else {
        lines.push({
          y,
          x,
          text: item.str,
          width,
          items: [item],
        });
      }
    }

    // Sort by Y position (top to bottom)
    lines.sort((a, b) => b.y - a.y);

    console.log(`\nExtracted lines (top to bottom):\n`);
    console.log(`Y-Pos  | X-Pos | Text (first 80 chars)`);
    console.log(`-------|-------|${'-'.repeat(80)}`);

    for (const line of lines.slice(0, 30)) {
      const ypos = String(line.y).padEnd(6, ' ');
      const xpos = String(line.x).padEnd(6, ' ');
      const text = line.text.substring(0, 80).padEnd(80, ' ');
      console.log(`${ypos}| ${xpos}| ${text}`);
    }

    // Detect column structure
    console.log(`\n\nColumn Detection:`);
    const xs = [...new Set(lines.map(l => Math.round(l.x / 50) * 50))].sort((a, b) => a - b);
    console.log(`Detected X-position clusters: ${xs.join(', ')}`);

    if (xs.length >= 2 && viewport.width > 400) {
      const col1Threshold = (xs[0] + xs[1]) / 2;
      const col1Lines = lines.filter(l => l.x < col1Threshold);
      const col2Lines = lines.filter(l => l.x >= col1Threshold);

      console.log(`\nColumn 1 (${col1Lines.length} lines):`);
      col1Lines.slice(0, 10).forEach((line, i) => {
        console.log(`  ${i + 1}. ${line.text.substring(0, 70)}`);
      });

      console.log(`\nColumn 2 (${col2Lines.length} lines):`);
      col2Lines.slice(0, 10).forEach((line, i) => {
        console.log(`  ${i + 1}. ${line.text.substring(0, 70)}`);
      });
    }

    // Identify potential headings
    console.log(`\n\nPotential Headings (all-caps or numbered):`);
    const potentialHeadings = lines.filter(line =>
      /^(\d+(?:\.\d+)*\.?\s+|[A-Z][A-Z0-9 ]+)/.test(line.text) &&
      line.text.length < 100 &&
      !/\.$/.test(line.text)
    );

    potentialHeadings.forEach(line => {
      console.log(`  Y:${line.y.toString().padEnd(5)} | ${line.text}`);
    });
  }

  console.log(`\n${'='.repeat(80)}\n`);
}

// Run analysis
(async () => {
  try {
    await analyzePdfExtraction("/tmp/test_paper_2612.02596v1.pdf");
  } catch (error) {
    console.error("Error:", error);
  }
  process.exit(0);
})();
