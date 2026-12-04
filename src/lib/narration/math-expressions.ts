/**
 * Enhanced mathematical expression parser with support for:
 * - LaTeX expressions (TeX math mode)
 * - Unicode mathematical notation
 * - Plain-text mathematical expressions
 * - Nested expressions
 * - Scientific notation
 * - Subscripts and superscripts (both textual and Unicode)
 *
 * This module preserves scientific meaning while converting to natural speech.
 */

type TexMathParseResult = { spoken: string; consumed: number } | null;

const greek: Readonly<Record<string, string>> = {
  alpha: "alpha", beta: "beta", gamma: "gamma", delta: "delta", epsilon: "epsilon",
  zeta: "zeta", eta: "eta", theta: "theta", iota: "iota", kappa: "kappa",
  lambda: "lambda", mu: "mu", nu: "nu", xi: "xi", pi: "pi", rho: "rho",
  sigma: "sigma", tau: "tau", upsilon: "upsilon", phi: "phi", chi: "chi",
  psi: "psi", omega: "omega", Gamma: "capital gamma", Delta: "capital delta",
  Theta: "capital theta", Lambda: "capital lambda", Xi: "capital xi",
  Pi: "capital pi", Sigma: "capital sigma", Phi: "capital phi", Psi: "capital psi",
  Omega: "capital omega",
};

const greekSymbols: Readonly<Record<string, string>> = {
  "α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "ε": "epsilon",
  "ζ": "zeta", "η": "eta", "θ": "theta", "ι": "iota", "κ": "kappa",
  "λ": "lambda", "μ": "mu", "ν": "nu", "ξ": "xi", "π": "pi", "ρ": "rho",
  "σ": "sigma", "τ": "tau", "υ": "upsilon", "φ": "phi", "χ": "chi",
  "ψ": "psi", "ω": "omega", "Δ": "capital delta", "Θ": "capital theta",
  "Λ": "capital lambda", "Ξ": "capital xi", "Π": "capital pi", "Σ": "capital sigma",
  "Φ": "capital phi", "Ψ": "capital psi", "Ω": "capital omega",
};

const superscriptMap: Readonly<Record<string, string>> = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
  "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
  "⁺": "+", "⁻": "-", "⁼": "=",
};

const subscriptMap: Readonly<Record<string, string>> = {
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4",
  "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
};

const texCommands: Readonly<Record<string, string>> = {
  times: " times ", cdot: " times ", pm: " plus or minus ", le: " less than or equal to ",
  leq: " less than or equal to ", ge: " greater than or equal to ",
  geq: " greater than or equal to ", neq: " not equal to ", approx: " approximately equal to ",
  sim: " approximately ", infty: " infinity ", propto: " is proportional to ",
  to: " approaches ", rightarrow: " approaches ", leftarrow: " comes from ",
  partial: " partial ", prod: " product of ", sum: " sum of ", int: " integral of ",
  nabla: " del ", degree: " degrees ", percent: " percent ",
  ast: " times ", circ: " composed with ",
  sin: " sine ", cos: " cosine ", tan: " tangent ", log: " log ",
  ln: " natural log ", exp: " exponential ", lim: " limit ",
  odot: " sun ", oplus: " Earth ",
};

const texSymbols: Readonly<Record<string, string>> = {
  "=": " equals ", "+": " plus ", "-": " minus ", "−": " minus ",
  "*": " times ", "/": " divided by ", "<": " less than ", ">": " greater than ",
  "≤": " less than or equal to ", "≥": " greater than or equal to ",
  "≠": " not equal to ", "≈": " approximately equal to ", "±": " plus or minus ",
  "×": " times ", "∞": " infinity ", "∝": " is proportional to ",
  "→": " approaches ", "∑": " sum of ", "∫": " integral of ",
  "√": " square root of ", "∂": " partial ", "∇": " del ",
};

function readBracedGroup(source: string, start: number): { value: string; end: number } | null {
  if (source[start] !== "{") return null;
  let depth = 1;
  for (let index = start + 1; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return { value: source.slice(start + 1, index), end: index + 1 };
  }
  return null;
}

function readSingleOrBracedScript(source: string, start: number): { value: string; end: number } | null {
  if (source[start] === "{") return readBracedGroup(source, start);
  
  // Try to read multi-character letter subscripts/superscripts (e.g., eff, obs)
  const multiCharMatch = source.slice(start).match(/^[a-zA-Z]+(?=[^a-zA-Z]|$)/);
  if (multiCharMatch) {
    return { value: multiCharMatch[0], end: start + multiCharMatch[0].length };
  }
  
  // Fall back to single character or number with optional sign
  const match = source.slice(start).match(/^(?:[+-]?\d+|[A-Za-z]|[α-ωΑ-Ω])/);
  return match ? { value: match[0], end: start + match[0].length } : null;
}

/**
 * Convert script content (superscript or subscript) to spoken text
 */
function speakScript(value: string, type: "power" | "subscript", baseAtom?: string): string | null {
  // Normalize Unicode to ASCII digits
  const normalized = value.replace(/[₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]/g, (digit) =>
    subscriptMap[digit] ?? superscriptMap[digit] ?? digit);

  const spoken = parseTexMathCore(value, { isNested: true });
  if (!spoken) return null;

  if (type === "subscript") {
    // For subscripts, check if it's a simple multi-character identifier
    if (/^[a-zA-Z]+$/.test(normalized)) {
      return `sub ${normalized.toLowerCase()}`;
    }
    return `sub ${spoken}`;
  }

  if (/^\\(?:text|mathrm|textrm)\s*\{/.test(value)) return `superscript ${spoken}`;
  
  // Only use squared/cubed for simple variables like x^2, not for numbers like 10^2
  if (normalized === "2" && baseAtom && !/^\d+$/.test(baseAtom)) return "squared";
  if (normalized === "3" && baseAtom && !/^\d+$/.test(baseAtom)) return "cubed";
  
  // For other exponents, format as "to the power of [value]"
  const prefix = /^[+-]/.test(normalized) ? "" : "";
  const exponent = signedNumber(normalized);
  return `to the power of ${prefix}${exponent}`;
}

/**
 * Extract the last atomic term from accumulated output
 */
function previousAtom(output: string): { prefix: string; atom: string } | null {
  const match = output.match(/^(.*?)([A-Za-z]+ sub [A-Za-z0-9]+|[A-Za-z]+|[0-9]+|[)])\s*$/);
  return match ? { prefix: match[1], atom: match[2] } : null;
}

/**
 * Identify differential expressions (d/dx, ∂/∂x)
 */
function parseDifferential(source: string): { kind: "partial" | "ordinary"; expression: string } | null {
  const value = source.trim();
  const partial = value.match(/^\\partial\s*(.+)$/);
  if (partial) return { kind: "partial", expression: partial[1] };
  const ordinary = value.match(/^d(?:\s+(.+)|\{(.+)\}|([A-Za-z]))$/);
  return ordinary ? { kind: "ordinary", expression: ordinary[1] ?? ordinary[2] ?? ordinary[3] } : null;
}

function signedNumber(value: string): string {
  if (value.startsWith("−") || value.startsWith("-")) return `minus ${value.slice(1)}`;
  if (value.startsWith("+")) return `plus ${value.slice(1)}`;
  return value;
}

function normalizeSignedExponent(value: string): string {
  // Convert "negative two" back to "-2", "minus two" to "-2", etc.
  const negationMatch = value.match(/^(?:minus|negative|−|-)\s+(.+)$/);
  if (negationMatch) {
    return `-${negationMatch[1]}`;
  }
  return value;
}

/**
 * Core TeX math parser (without caching)
 * Handles nested expressions recursively
 */
function parseTexMathCore(source: string, options: { isNested?: boolean } = {}): string | null {
  // Preprocess Unicode superscripts and subscripts
  let processed = source;
  
  // Convert Unicode superscripts with digits: X⁺² -> X^{+2}
  processed = processed.replace(/([A-Za-zα-ωΑ-Ω])((?:[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)+)/g, (match, base, superscript) => {
    const converted = [...superscript]
      .map(char => superscriptMap[char] ?? char)
      .join("");
    return `${base}^{${converted}}`;
  });

  // Convert Unicode subscripts with digits: X₁ -> X_{1}
  processed = processed.replace(/([A-Za-zα-ωΑ-Ω])((?:[₀₁₂₃₄₅₆₇₈₉]+)+)/g, (match, base, subscript) => {
    const converted = [...subscript]
      .map(char => subscriptMap[char] ?? char)
      .join("");
    return `${base}_{${converted}}`;
  });

  source = processed;
  
  const output: string[] = [];
  let index = 0;

  while (index < source.length) {
    const character = source[index];

    // Skip whitespace and tildes
    if (/\s/.test(character) || character === "~") {
      index += 1;
      continue;
    }

    // Handle LaTeX commands
    if (character === "\\") {
      const commandMatch = source.slice(index + 1).match(/^[A-Za-z]+/);
      if (!commandMatch) {
        const escaped = source[index + 1];
        if ("{}%,;:! ".includes(escaped ?? "")) {
          if (escaped === "{") output.push(" open brace ");
          if (escaped === "}") output.push(" close brace ");
          if (escaped === "%") output.push(" percent ");
          index += 2;
          continue;
        }
        return null;
      }

      const command = commandMatch[0];
      index += command.length + 1;

      // Skip spacing and styling commands
      if (["left", "right", "displaystyle", "textstyle", "limits", "\\", ",", ":", ";", "!", "quad", "qquad", "enspace"].includes(command)) {
        continue;
      }

      // Handle matrix environments
      if (command === "begin") {
        const environment = readBracedGroup(source, index);
        if (!environment || !/^(?:matrix|pmatrix|bmatrix|vmatrix|Bmatrix)$/.test(environment.value)) return null;
        const endMarker = `\\end{${environment.value}}`;
        const end = source.indexOf(endMarker, environment.end);
        if (end < 0) return null;
        const rows = source.slice(environment.end, end).split(/\\\\/);
        const spokenRows = rows.map((row, rowIndex) => {
          const cells = row.split("&").map((cell) => parseTexMathCore(cell.trim(), { isNested: true }));
          if (cells.some((cell) => !cell)) return null;
          return `row ${rowIndex + 1}: ${cells.join(", ")}`;
        });
        if (spokenRows.some((row) => !row)) return null;
        output.push(` matrix, ${spokenRows.join("; ")}; end matrix `);
        index = end + endMarker.length;
        continue;
      }

      // Handle fractions
      if (command === "frac" || command === "dfrac" || command === "tfrac") {
        while (/\s/.test(source[index] ?? "")) index += 1;
        const numerator = readBracedGroup(source, index);
        let next = numerator?.end ?? index;
        while (/\s/.test(source[next] ?? "")) next += 1;
        const denominator = numerator && readBracedGroup(source, next);
        if (!numerator || !denominator) return null;

        const top = parseTexMathCore(numerator.value, { isNested: true });
        const bottom = parseTexMathCore(denominator.value, { isNested: true });
        if (!top || !bottom) return null;

        // Try to detect derivatives
        const derivative = parseDifferential(numerator.value);
        const variable = parseDifferential(denominator.value);
        if (derivative && variable && derivative.kind === variable.kind) {
          const functionName = parseTexMathCore(derivative.expression, { isNested: true });
          const variableName = parseTexMathCore(variable.expression, { isNested: true });
          if (!functionName || !variableName) return null;
          output.push(`${derivative.kind === "ordinary" ? "derivative" : "partial derivative"} of ${functionName} with respect to ${variableName}`);
        } else if (/[+\-=]|\\(?:frac|dfrac|tfrac)/.test(numerator.value + denominator.value)) {
          output.push(`fraction with numerator ${top} and denominator ${bottom}, end fraction`);
        } else {
          output.push(`${top} divided by ${bottom}`);
        }
        index = denominator.end;
        continue;
      }

      // Handle square root
      if (command === "sqrt") {
        while (/\s/.test(source[index] ?? "")) index += 1;
        if (source[index] === "[") return null; // nth root not supported
        const radicand = readBracedGroup(source, index);
        const spoken = radicand && parseTexMathCore(radicand.value, { isNested: true });
        if (!radicand || !spoken) return null;
        output.push(`square root of ${spoken}`);
        index = radicand.end;
        continue;
      }

      // Handle accents (vec, hat, bar, etc.)
      if (["vec", "hat", "bar", "overline", "tilde"].includes(command)) {
        while (/\s/.test(source[index] ?? "")) index += 1;
        const group = readBracedGroup(source, index);
        const spoken = group && parseTexMathCore(group.value, { isNested: true });
        if (!group || !spoken) return null;
        output.push(command === "vec" ? `vector ${spoken}` : `${spoken} ${command === "overline" ? "bar" : command}`);
        index = group.end;
        continue;
      }

      // Handle text and chemical formulas
      if (["text", "mathrm", "textrm", "operatorname", "mathbf", "mathit", "mathsf", "mathtt", "ce"].includes(command)) {
        const group = readBracedGroup(source, index);
        if (!group) return null;
        const formula = group.value.replace(/_\{?(\d+)\}?/g, "$1").replace(/[{}]/g, "");
        const content = parseTexMathCore(group.value, { isNested: true });
        if (!content) return null;
        output.push(` ${content} `);
        index = group.end;
        continue;
      }

      // Handle Greek letters
      if (greek[command]) {
        output.push(` ${greek[command]} `);
        continue;
      }

      // Handle summations, products, integrals, limits
      if (["sum", "prod", "int", "lim"].includes(command)) {
        let lower: string | undefined;
        let upper: string | undefined;
        const limits = source.slice(index).match(/^\s*\\limits(?![A-Za-z])/);
        if (limits) index += limits[0].length;

        while (true) {
          while (/\s/.test(source[index] ?? "")) index += 1;
          const marker = source[index];
          if (marker !== "_" && marker !== "^") break;
          const script = readSingleOrBracedScript(source, index + 1);
          const spoken = script && parseTexMathCore(script.value, { isNested: true });
          if (!script || !spoken || (marker === "_" ? lower : upper)) return null;
          if (marker === "_") lower = spoken;
          else upper = spoken;
          index = script.end;
        }

        if (command === "lim") {
          if (upper) return null;
          output.push(` limit${lower ? ` as ${lower}` : ""} of `);
        } else {
          const name = command === "sum" ? "sum" : command === "prod" ? "product" : "integral";
          output.push(` ${name}${lower ? ` from ${lower}` : ""}${upper ? ` to ${upper}` : ""} of `);
        }
        continue;
      }

      if (texCommands[command]) {
        output.push(texCommands[command]);
        continue;
      }

      if (command === "cdotp") {
        output.push(" times ");
        continue;
      }

      return null;
    }

    // Handle superscripts and subscripts
    if (character === "^" || character === "_") {
      const script = readSingleOrBracedScript(source, index + 1);
      const atom = previousAtom(output.join(""));
      if (!script || !atom) return null;

      const spokenScript = speakScript(script.value, character === "^" ? "power" : "subscript", atom.atom);
      if (!spokenScript) return null;

      output.length = 0;
      output.push(
        atom.prefix,
        atom.atom === "10" && character === "^" ? "ten" : atom.atom,
        " ",
        spokenScript,
        " ",
      );
      index = script.end;
      continue;
    }

    // Handle braced groups
    if (character === "{") {
      const group = readBracedGroup(source, index);
      const spoken = group && parseTexMathCore(group.value, { isNested: true });
      if (!group || !spoken) return null;
      output.push(spoken);
      index = group.end;
      continue;
    }

    if (character === "}") return null;

    // Handle mathematical symbols
    if (texSymbols[character]) {
      output.push(texSymbols[character]);
      index += 1;
      continue;
    }

    // Handle scientific notation (e.g., 1.5e-3)
    const scientific = source.slice(index).match(/^(\d+(?:\.\d+)?)[eE]([+-]?\d+)(?![A-Za-z0-9])/);
    if (scientific) {
      output.push(`${scientific[1]} times ten to the power of ${signedNumber(scientific[2])}`);
      index += scientific[0].length;
      continue;
    }

    // Handle regular characters and numbers
    if (/[A-Za-z0-9.,:;()[\]]/.test(character)) {
      output.push(character);
      index += 1;
      continue;
    }

    // Handle Greek Unicode symbols
    if (greekSymbols[character]) {
      output.push(` ${greekSymbols[character]} `);
      index += 1;
      continue;
    }

    return null;
  }

  return output.join("").replace(/\s+/g, " ").trim();
}

const mathCache = new Map<string, string | null>();

/**
 * Parse and normalize mathematical expressions
 * Supports LaTeX ($...$, \(...\), \[...\], \begin{...}\end{...}),
 * MathML (<math>...</math>), and Unicode notation
 */
export function parseMathematicalExpression(expression: string): string | null {
  if (mathCache.has(expression)) return mathCache.get(expression) ?? null;

  if (/^<math\b/i.test(expression)) return null; // MathML requires separate handler
  
  // Check for incomplete delimiters
  if ((expression.startsWith("$") && !expression.endsWith(expression.startsWith("$$") ? "$$" : "$")) ||
      (expression.startsWith("\\(") && !expression.endsWith("\\)")) ||
      (expression.startsWith("\\[") && !expression.endsWith("\\]"))) {
    return null;
  }

  // Remove delimiters
  const unwrapped = expression
    .replace(/^\$\$?|\\\(|\\\[|\\begin\{(?:equation|align|gather)\*?\}/, "")
    .replace(/\$\$?$|\\\)|\\\]|\\end\{(?:equation|align|gather)\*?\}$/, "");

  const spoken = parseTexMathCore(unwrapped);
  
  // Cache and return
  if (mathCache.size >= 256) mathCache.delete(mathCache.keys().next().value!);
  mathCache.set(expression, spoken);
  return spoken;
}

export function clearMathCache(): void {
  mathCache.clear();
}
