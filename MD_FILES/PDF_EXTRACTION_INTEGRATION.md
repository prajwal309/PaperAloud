# PDF Extraction Improvements - Integration Guide

## Problem Statement

The original PDF text extraction in `pdf-extractor.ts` has three critical issues:

1. **Column Merging**: Items at the same Y coordinate from adjacent columns are merged with spaces
   - Example: "Section 1: Introduction" (column 1) + "2. Methodology" (column 2) → "Section 1: Introduction 2. Methodology"

2. **Header/Footer Contamination**: Running headers, page numbers, and journal proof marks are extracted as content
   - Examples: "A&A proofs: manuscript no. aa63744-26", "15" (page number)

3. **Line Breaking**: Words broken across column boundaries aren't properly reconstructed
   - Example: "PDS 70c, by reproducing the multi-wavelength ALMA obser-vations" becomes fragmented

## Solution Overview

Three new modules provide structured improvements:

### 1. `pdf-text-extraction.ts` - Core Text Analysis
- **`analyzePageStructure()`**: Detects single-column vs multi-column layouts
- **`reconstructReadingOrder()`**: Properly orders text from multiple columns
- **`filterHeadersAndFooters()`**: Removes repeated/structural elements
- **`detectAndSplitMergedHeadings()`**: Splits improperly merged section headings

### 2. `pdf-text-extraction.test.ts` - 17 Comprehensive Tests
- Tests all core functions with realistic PDF scenarios
- Validates correct handling of two-column A&A papers
- Confirms hyphenation reconstruction
- Verifies header/footer filtering

### 3. Integration into `pdf-extractor.ts`
- Replace the simple Y-coordinate grouping (lines 220-230)
- Use new column-aware extraction
- Apply header/footer filtering
- Split merged headings before section detection

## Implementation Steps

### Step 1: Import New Module
```typescript
import {
  analyzePageStructure,
  reconstructReadingOrder,
  filterHeadersAndFooters,
  detectAndSplitMergedHeadings,
} from "./pdf-text-extraction";
```

### Step 2: Replace Text Line Extraction
**Before** (pdf-extractor.ts, lines 220-230):
```typescript
const lineGroups = new Map<string, string[]>();
for (const item of items) {
  if (!item.str?.trim()) continue;
  const y = item.transform ? Math.round(item.transform[5]) : 0;
  const key = String(y);
  if (!lineGroups.has(key)) lineGroups.set(key, []);
  lineGroups.get(key)?.push(item.str);
}

const lines = [...lineGroups.entries()]
  .sort((a, b) => Number(b[0]) - Number(a[0]))
  .map(([, values]) => values.join(" ").replace(/\u00ad/g, "").replace(/\s+/g, " ").trim())
  .filter(Boolean);
```

**After**:
```typescript
// Use new column-aware text extraction
const pageStructure = analyzePageStructure(items, page.getViewport({ scale: 1 }).width);
let extractedLines = reconstructReadingOrder(pageStructure);
extractedLines = filterHeadersAndFooters(extractedLines, pageNumber, numPages);
extractedLines = detectAndSplitMergedHeadings(extractedLines);

const lines = extractedLines
  .map(line => line.text)
  .filter(Boolean);
```

### Step 3: Update conclusionLines Function
The `conclusionLines()` function already handles multi-column detection.
Consider integrating with new extraction logic for consistency.

### Step 4: Testing Strategy
1. Run existing PDF tests to ensure backward compatibility
2. Test with arxiv:2612.02596v1 (A&A two-column paper)
3. Test with arxiv:2612.02520v1 (single-column paper)
4. Verify section heading extraction
5. Confirm no content loss or duplication

## Expected Improvements

### Before Integration
- "Section 1: Introduction 2. Methodology" (merged)
- "A&A proofs: manuscript no. aa63744-26" (appearing as content)
- "15" (page number appearing as content)
- "PDS 70c... multi-wavelength ALMA obser-vations" (broken across columns)

### After Integration
- "Section 1: Introduction" (separate line)
- "2. Methodology" (separate line)
- Removed from extracted content
- Removed from extracted content
- "PDS 70c, by reproducing the multi-wavelength ALMA observations:" (reconstructed)

## Backward Compatibility

The new extraction maintains compatibility with:
- Existing section heading detection (isPdfSectionHeading)
- Figure/table caption detection
- Document structure schema
- Abstract inline detection
- Narration pipelines

## Performance Considerations

- **Negligible overhead**: Column detection uses standard O(n log n) sorting
- **Memory**: ~2-3KB additional code
- **Cache invalidation**: New preprocessing version ensures old cached audio is discarded

## Remaining Limitations

1. **OCR text**: Scanned PDFs with OCR may still produce irregularities
2. **Unusual layouts**: PDFs with 3+ columns not explicitly tested
3. **Merged columns with no gap**: If columns have overlapping X ranges, they may still merge
4. **Font-based detection**: Doesn't use PDF font size/weight metadata (potential future improvement)

## Deployment Checklist

- [ ] All 337 tests passing
- [ ] Manual testing on arxiv:2612.02596v1 (A&A format)
- [ ] Manual testing on arxiv:2612.02520v1 (arXiv format)
- [ ] Review section extraction for both papers
- [ ] Verify no regression in existing functionality
- [ ] Update preprocessing cache version
- [ ] Monitor for unexpected edge cases

## Future Enhancements

1. Font-aware heading detection (use PDF font metrics)
2. Layout-aware column detection (use block positioning)
3. OCR confidence scoring for degraded text
4. Learned models for section boundary detection
5. Multi-language support
