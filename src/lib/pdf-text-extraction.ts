/**
 * Advanced PDF text extraction with proper multi-column support
 * Fixes: column merging, header/footer detection, line continuation
 */

type TextItem = { str: string; hasEOL?: boolean; transform?: number[]; width?: number; height?: number; fontName?: string; fontSize?: number };

export interface ExtractedLine {
  text: string;
  y: number;
  x: number;
  x_end: number;
  column: number;
  fontName?: string;
  fontSize?: number;
  items: TextItem[];
}

export interface PageStructure {
  width: number;
  height: number;
  lines: ExtractedLine[];
  columnBoundaries: number[];
  isMultiColumn: boolean;
}

/**
 * Analyze page structure to detect columns and headers/footers
 */
export function analyzePageStructure(items: TextItem[], pageWidth: number): PageStructure {
  if (!items.length) {
    return { width: pageWidth, height: 0, lines: [], columnBoundaries: [], isMultiColumn: false };
  }

  // Group items by Y position with tolerance for slight variations
  const Y_TOLERANCE = 2; // pixels
  const lineMap = new Map<number, TextItem[]>();

  for (const item of items) {
    if (!item.str?.trim() || !item.transform) continue;

    if (Math.abs(item.transform[1]) > Math.abs(item.transform[0])) continue;
    const y = item.transform[5];
    const roundedY = Math.round(y / Y_TOLERANCE) * Y_TOLERANCE;

    if (!lineMap.has(roundedY)) {
      lineMap.set(roundedY, []);
    }
    lineMap.get(roundedY)!.push(item);
  }

  // Sort lines by Y (top to bottom for analysis)
  const sortedYs = [...lineMap.keys()].sort((a, b) => b - a);
  const pageHeight = sortedYs.length > 0 ? sortedYs[0] : 0;

  const middle = pageWidth / 2;
  const rows = sortedYs.map((y) => ({
    y,
    items: lineMap.get(y)!.sort((a, b) => a.transform![4] - b.transform![4]),
  }));
  const end = (item: TextItem) => item.transform![4] + (item.width ?? 0);
  const paired = rows.filter(({ items: row }) => {
    const right = row.findIndex((item) => item.transform![4] >= middle);
    return right > 0 && row[0].transform![4] < pageWidth * 0.25 &&
      row[right].transform![4] < middle + pageWidth * 0.08 &&
      Math.max(...row.slice(0, right).map(end)) + pageWidth * 0.02 <= row[right].transform![4];
  });
  const isMultiColumn = paired.length >= 2 || (paired.length === 1 && rows.length <= 2);
  const firstColumnY = paired[0]?.y ?? Number.NEGATIVE_INFINITY;
  const lines: ExtractedLine[] = [];

  function addLine(y: number, column: number, row: TextItem[]) {
    if (!row.length) return;
    lines.push({
      text: reconstructLine(row),
      y,
      x: row[0].transform![4],
      x_end: Math.max(...row.map(end)),
      column,
      fontName: row[0].fontName,
      fontSize: row[0].fontSize ?? row[0].height,
      items: row,
    });
  }

  for (const { y, items: row } of rows) {
    if (!isMultiColumn) {
      addLine(y, 0, row);
    } else if (y > firstColumnY || row.some((item) => item.transform![4] < middle && end(item) > middle + pageWidth * 0.045)) {
      addLine(y, -1, row);
    } else {
      addLine(y, 0, row.filter((item) => item.transform![4] < middle));
      addLine(y, 1, row.filter((item) => item.transform![4] >= middle));
    }
  }

  return { width: pageWidth, height: pageHeight, lines, columnBoundaries: isMultiColumn ? [0, middle] : [0], isMultiColumn };
}

function reconstructLine(items: TextItem[]): string {
  return items.map((item, index) => {
    const previous = items[index - 1];
    const next = items[index + 1];
    if (item.str === "-" && previous && next &&
      /\p{L}$/u.test(previous.str) && /^\p{Ll}/u.test(next.str) &&
      item.transform![4] - previous.transform![4] - (previous.width ?? 0) < 1 &&
      next.transform![4] - item.transform![4] - (item.width ?? 0) < 1) return "";
    const gap = previous ? item.transform![4] - previous.transform![4] - (previous.width ?? 0) : 0;
    const space = gap > Math.max(1, (item.height ?? 10) * 0.12) && !/^[.,;:!?)]/.test(item.str) ? " " : "";
    return space + item.str;
  }).join("").replace(/\u00ad/g, "").replace(/\s+/g, " ").trim();
}

export function reconstructReadingOrder(structure: PageStructure): ExtractedLine[] {
  const ordered: ExtractedLine[] = [];
  let left: ExtractedLine[] = [];
  let right: ExtractedLine[] = [];
  for (const line of structure.lines) {
    if (line.column === -1) {
      ordered.push(...left, ...right, line);
      left = [];
      right = [];
    } else {
      (line.column === 0 ? left : right).push(line);
    }
  }
  return ordered.concat(left, right);
}

/**
 * Detect and filter out running headers and footers
 * Uses heuristics: repeated text, special formatting, page markers
 */
export function filterHeadersAndFooters(lines: ExtractedLine[], pageNumber: number, totalPages: number): ExtractedLine[] {
  if (lines.length < 1) return lines;

  const filtered: ExtractedLine[] = [];
  const textCounts = new Map<string, number>();

  // Count text occurrences
  for (const line of lines) {
    const normalizedText = line.text.toLowerCase().trim();
    textCounts.set(normalizedText, (textCounts.get(normalizedText) || 0) + 1);
  }

  for (const line of lines) {
    const normalizedText = line.text.toLowerCase().trim();
    const count = textCounts.get(normalizedText) || 0;

    // Filter out likely headers/footers
    const isHeader = isLikelyHeader(line, count, pageNumber, totalPages);
    const isFooter = isLikelyFooter(line, count);

    if (!isHeader && !isFooter) {
      filtered.push(line);
    }
  }

  return filtered;
}

function isLikelyHeader(line: ExtractedLine, count: number, pageNumber: number, totalPages: number): boolean {
  const text = line.text;

  // Repeated text that appears on multiple pages (likely header)
  if (count > 2) return true;

  // Known journal header patterns
  if (/^Page \d+|^Manuscript No\.|^arXiv:|^Article number, page \d+/i.test(text)) {
    return true;
  }

  // "A &A proofs: manuscript no." pattern
  if (/^A\s*&\s*A\s+proof/i.test(text)) {
    return true;
  }

  return false;
}

function isLikelyFooter(line: ExtractedLine, count: number): boolean {
  const text = line.text.trim();
  const textLower = text.toLowerCase();

  // Page numbers: standalone digits
  // This needs to be very permissive to catch "15", "42", etc.
  if (line.y < 100 && /^\d{1,3}$/.test(text)) {
    return true;
  }

  // Page numbers with prefixes
  if (/^p(?:\.|\s+age\s+)?\d{1,3}$|^page\s+\d{1,3}$|^p\.\s+\d{1,3}$/i.test(text)) {
    return true;
  }

  // Repeated text
  if (count > 2) return true;

  // Footer-like text
  if (/^©|^copyright|^doi:|^published|^received|^accepted/i.test(textLower)) {
    return true;
  }

  return false;
}

/**
 * Detect merged lines that should be split
 * E.g., "Section 1: Introduction 2. Methodology" should become two lines
 */
export function detectAndSplitMergedHeadings(lines: ExtractedLine[]): ExtractedLine[] {
  const result: ExtractedLine[] = [];

  for (const line of lines) {
    // Pattern: text ending with capital word, then numbered section
    // "Introduction 2. Methodology" or "Section 1: Introduction 2. Methodology"
    const pattern = /^(.+?[A-Z][a-z]*)\s+(\d+(?:\.\d+)*\.?\s+[A-Z].*)$/;
    const match = line.text.match(pattern);

    if (match && match[2] && /^\d+/.test(match[2])) {
      // This looks like a merged heading
      // But first check if the second part really looks like a heading
      const secondPart = match[2];
      if (/^\d+(?:\.\d+)*\.?\s+[A-Z][A-Za-z]/.test(secondPart)) {
        // Split the line
        const part1 = match[1].trim();
        
        result.push({
          ...line,
          text: part1,
        });

        result.push({
          ...line,
          text: secondPart,
          y: line.y - 1, // Slightly higher to maintain order
        });
      } else {
        result.push(line);
      }
    } else {
      result.push(line);
    }
  }

  return result;
}
