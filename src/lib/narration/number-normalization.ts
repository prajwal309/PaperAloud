/**
 * Context-aware numerical normalization
 *
 * Converts numbers to natural speech based on context:
 * - Ordinary numbers: 150 -> "one hundred fifty"
 * - Decimal numbers: 0.025 -> "zero point zero two five"
 * - Scientific notation: 3.2×10⁻⁵ -> "three point two times ten to the power of negative five"
 * - Years: 2026 -> "twenty twenty-six"
 * - Ranges: 10–20 km -> "ten to twenty kilometers"
 * - Uncertainties: 500 ± 20 K -> "five hundred plus or minus twenty kelvin"
 * - Percentages: 25% -> "twenty-five percent"
 */

function convertOnesPlace(digit: number): string {
  const ones = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
  return ones[digit] ?? "";
}

function convertTensPlace(digit: number): string {
  const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  return tens[digit] ?? "";
}

function convertTeen(num: number): string {
  const teens = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen",
    "sixteen", "seventeen", "eighteen", "nineteen"];
  return teens[num - 10];
}

/**
 * Convert an integer portion to spoken text
 * Handles 0-999,999,999
 */
function convertIntegerPortion(num: number): string {
  if (num === 0) return "zero";
  if (num < 0) return `minus ${convertIntegerPortion(-num)}`;

  const parts: string[] = [];

  // Billions
  if (num >= 1_000_000_000) {
    const billions = Math.floor(num / 1_000_000_000);
    if (billions > 0) {
      parts.push(`${convertIntegerPortion(billions)} billion`);
      num %= 1_000_000_000;
    }
  }

  // Millions
  if (num >= 1_000_000) {
    const millions = Math.floor(num / 1_000_000);
    if (millions > 0) {
      parts.push(`${convertIntegerPortion(millions)} million`);
      num %= 1_000_000;
    }
  }

  // Thousands
  if (num >= 1000) {
    const thousands = Math.floor(num / 1000);
    if (thousands > 0) {
      parts.push(`${convertIntegerPortion(thousands)} thousand`);
      num %= 1000;
    }
  }

  // Hundreds
  if (num >= 100) {
    const hundreds = Math.floor(num / 100);
    if (hundreds > 0) {
      parts.push(`${convertIntegerPortion(hundreds)} hundred`);
      num %= 100;
    }
  }

  // Tens and ones
  if (num >= 20) {
    const tens = Math.floor(num / 10);
    const ones = num % 10;
    parts.push(convertTensPlace(tens) + (ones > 0 ? ` ${convertOnesPlace(ones)}` : ""));
  } else if (num >= 10) {
    parts.push(convertTeen(num));
  } else if (num > 0) {
    parts.push(convertOnesPlace(num));
  }

  return parts.join(" ");
}

/**
 * Detect if a number string represents a year
 */
function isLikelyYear(numStr: string): boolean {
  if (numStr.length !== 4) return false;
  const num = parseInt(numStr, 10);
  // Years are typically 1900-2100 range in academic papers
  return num >= 1900 && num <= 2100;
}

/**
 * Convert a number string to spoken form
 * Handles integers, decimals, years, negative numbers
 */
export function convertNumberToSpeech(numStr: string): string {
  // Handle negative numbers
  if (numStr.startsWith("−") || numStr.startsWith("-")) {
    return `minus ${convertNumberToSpeech(numStr.slice(1))}`;
  }

  // Handle positive prefix
  if (numStr.startsWith("+")) {
    return convertNumberToSpeech(numStr.slice(1));
  }

  // Handle years
  if (isLikelyYear(numStr)) {
    const year = parseInt(numStr, 10);
    const hundred = Math.floor(year / 100);
    const remainder = year % 100;
    
    // Years are always read as two parts (e.g., "twenty twenty-six", "twenty zero")
    // Even round hundreds are read as the first two digits plus "zero"
    return `${convertIntegerPortion(hundred)} ${convertIntegerPortion(remainder)}`;
  }

  // Handle decimal numbers
  if (numStr.includes(".")) {
    const parts = numStr.split(".");
    const integerPart = parseInt(parts[0] || "0", 10);
    const decimalPart = parts[1] ?? "";

    const wholePortion = integerPart === 0 ? "zero" : convertIntegerPortion(integerPart);
    
    if (decimalPart === "") return wholePortion;

    // Read decimal digits individually for precision
    const decimalDigits = [...decimalPart]
      .map(digit => convertOnesPlace(parseInt(digit, 10)) || "zero")
      .join(" ");

    return `${wholePortion} point ${decimalDigits}`;
  }

  // Handle regular integers
  const num = parseInt(numStr, 10);
  if (isNaN(num)) return numStr; // Fallback to original if not a valid number
  return convertIntegerPortion(num);
}

/**
 * Context identifier for different number types
 */
export enum NumberContext {
  Ordinary = "ordinary",           // General numbers: 150
  Year = "year",                   // Years: 2026
  Decimal = "decimal",             // Decimal numbers: 0.025
  ScientificNotation = "scientific", // 3.2×10⁻⁵
  ObjectIdentifier = "identifier",  // HAT-P-1b, TESS-123
  Percentage = "percentage",        // 25%
  Range = "range",                  // 10–20 km
  Uncertainty = "uncertainty",      // 500 ± 20 K
  YearRange = "year-range",        // 2010–2020
  SectionNumber = "section-number", // 2.1.3
  EquationNumber = "equation-number", // (1)
  Citation = "citation",            // [1], [1-3]
}

/**
 * Detect the context of a number within surrounding text
 */
export function detectNumberContext(text: string, numberStart: number, numberEnd: number): NumberContext {
  const numberText = text.slice(numberStart, numberEnd);
  
  // Check for percentage
  if (numberEnd < text.length && text[numberEnd] === "%") {
    return NumberContext.Percentage;
  }

  // Check for uncertainty (± pattern)
  if (/[±]/.test(text.slice(Math.max(0, numberStart - 5), Math.min(text.length, numberEnd + 10)))) {
    return NumberContext.Uncertainty;
  }

  // Check for citation [...]
  if (text[numberStart - 1] === "[" && text[numberEnd] === "]") {
    return NumberContext.Citation;
  }

  // Check for equation numbers (...) at end of sentence
  if (/^\(\d+\)\s*\.?\s*$/.test(text.slice(numberStart - 1, numberEnd + 2))) {
    return NumberContext.EquationNumber;
  }

  // Check for object identifiers (HAT-P, TESS, etc.) BEFORE year detection
  const beforeWindow = text.slice(Math.max(0, numberStart - 10), numberStart);
  if (/(?:HAT-P|TESS|KOI|TOI|Kepler|WASP)-\s*$/.test(beforeWindow)) {
    return NumberContext.ObjectIdentifier;
  }

  // Check for years (4-digit numbers 1900-2100) BEFORE section numbers
  if (numberText.length === 4 && Number(numberText) >= 1900 && Number(numberText) <= 2100) {
    return NumberContext.Year;
  }

  // Check for range (–, -, or "to") - BEFORE section numbers, as ranges can look like section numbers
  const contextWindow = text.slice(Math.max(0, numberStart - 10), Math.min(text.length, numberEnd + 10));
  if (/(?:^|\s)(\d+)\s*[–-]\s*(\d+)|to\s+\d+/.test(contextWindow)) {
    return NumberContext.Range;
  }

  // Check for section numbers (1, 1.1, 1.2.3) - BEFORE decimals, as it's more specific
  // But NOT decimals (which have multiple digits after the dot like 3.14)
  if (/^\d+(?:\.\d+)*$/.test(numberText)) {
    // Reject if it looks like a decimal: has only one dot with 2+ digits after
    if (!/^\d+\.\d{2,}$/.test(numberText)) {
      // Check if preceded by section-related keywords or at start of string
      const beforeWindow = text.slice(Math.max(0, numberStart - 20), numberStart);
      const isSectionContext = /(?:Section|Sec\.|subsection|§)\s*$/.test(beforeWindow) || numberStart === 0;
      
      if (isSectionContext) {
        return NumberContext.SectionNumber;
      }
    }
  }

  // Check for decimal numbers (after section number check)
  if (numberText.includes(".")) {
    return NumberContext.Decimal;
  }

  // Check for scientific notation in context
  if (text.slice(numberEnd, numberEnd + 10).match(/^[eE][+-]?\d+/)) {
    return NumberContext.ScientificNotation;
  }

  return NumberContext.Ordinary;
}
