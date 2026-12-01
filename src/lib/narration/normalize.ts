import { pronunciations, units } from "./pronunciations";
import { splitMathChunks } from "./math-chunks";
import type { NarrationWarning } from "./types";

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
const stoichiometricNumbers: Readonly<Record<string, string>> = {
  "0": "zero", "1": "one", "2": "two", "3": "three", "4": "four",
  "5": "five", "6": "six", "7": "seven", "8": "eight", "9": "nine",
  "10": "ten", "11": "eleven", "12": "twelve", "13": "thirteen",
  "14": "fourteen", "15": "fifteen", "16": "sixteen", "17": "seventeen",
  "18": "eighteen", "19": "nineteen", "20": "twenty",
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

const superscriptDigits: Readonly<Record<string, string>> = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
  "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
  "⁺": "+", "⁻": "-", "⁼": "=",
};

const subscriptDigits: Readonly<Record<string, string>> = {
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4",
  "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
};

const elementNames: Readonly<Record<string, string>> = {
  H: "hydrogen", He: "helium", Li: "lithium", Be: "beryllium", B: "boron",
  C: "carbon", N: "nitrogen", O: "oxygen", F: "fluorine", Ne: "neon",
  Na: "sodium", Mg: "magnesium", Al: "aluminum", Si: "silicon", P: "phosphorus",
  S: "sulfur", Cl: "chlorine", Ar: "argon", K: "potassium", Ca: "calcium",
  Sc: "scandium", Ti: "titanium", V: "vanadium", Cr: "chromium", Mn: "manganese",
  Fe: "iron", Co: "cobalt", Ni: "nickel", Cu: "copper", Zn: "zinc",
  Ga: "gallium", Ge: "germanium", As: "arsenic", Se: "selenium", Br: "bromine",
  Kr: "krypton", Rb: "rubidium", Sr: "strontium", Y: "yttrium", Zr: "zirconium",
  Nb: "niobium", Mo: "molybdenum", Tc: "technetium", Ru: "ruthenium", Rh: "rhodium",
  Pd: "palladium", Ag: "silver", Cd: "cadmium", In: "indium", Sn: "tin",
  Sb: "antimony", Te: "tellurium", I: "iodine", Xe: "xenon", Cs: "cesium",
  Ba: "barium", La: "lanthanum", Ce: "cerium", Pr: "praseodymium", Nd: "neodymium",
  Pm: "promethium", Sm: "samarium", Eu: "europium", Gd: "gadolinium", Tb: "terbium",
  Dy: "dysprosium", Ho: "holmium", Er: "erbium", Tm: "thulium", Yb: "ytterbium",
  Lu: "lutetium", Hf: "hafnium", Ta: "tantalum", W: "tungsten", Re: "rhenium",
  Os: "osmium", Ir: "iridium", Pt: "platinum", Au: "gold", Hg: "mercury",
  Tl: "thallium", Pb: "lead", Bi: "bismuth", Po: "polonium", At: "astatine",
  Rn: "radon", Fr: "francium", Ra: "radium", Ac: "actinium", Th: "thorium",
  Pa: "protactinium", U: "uranium", Np: "neptunium", Pu: "plutonium", Am: "americium",
  Cm: "curium", Bk: "berkelium", Cf: "californium", Es: "einsteinium",
  Fm: "fermium", Md: "mendelevium", No: "nobelium", Lr: "lawrencium",
  Rf: "rutherfordium", Db: "dubnium", Sg: "seaborgium", Bh: "bohrium",
  Hs: "hassium", Mt: "meitnerium", Ds: "darmstadtium", Rg: "roentgenium",
  Cn: "copernicium", Nh: "nihonium", Fl: "flerovium", Mc: "moscovium",
  Lv: "livermorium", Ts: "tennessine", Og: "oganesson",
};

const commonMolecules: Readonly<Record<string, string>> = {
  H2O: "water", CO2: "carbon dioxide", CO: "carbon monoxide", CH4: "methane",
  NH3: "ammonia", O2: "oxygen", N2: "nitrogen", H2: "hydrogen",
  NaCl: "sodium chloride", NaOH: "sodium hydroxide", HCl: "hydrogen chloride",
  H2SO4: "sulfuric acid", C6H12O6: "glucose",
};

const knownJoinedWords = new Set([
  "exoplanet", "exoplanets", "atmosphere", "atmospheres", "atmospheric",
  "spectroscopy", "spectroscopic", "wavelength", "wavelengths", "transmission",
  "observation", "observations", "planetary", "temperature", "temperatures",
  "photometry", "astronomy", "astrophysics", "stellar", "composition",
  "compositions", "measurement", "measurements", "simulation", "simulations",
  "classification", "classifications", "interstellar", "electromagnetic",
  "thermodynamic", "thermodynamics", "mathematical", "computational",
]);

export function canRepairBrokenWord(left: string, right: string): boolean {
  const first = left.match(/([\p{L}]+)-$/u)?.[1];
  const last = right.match(/^\s*([\p{Ll}]+)/u)?.[1];
  return Boolean(first && last && knownJoinedWords.has(`${first}${last}`.toLowerCase()));
}

function speakChemical(formula: string): string | null {
  const normalized = formula.replace(/[₀-₉]/g, (digit) => subscriptDigits[digit]);
  const parts = [...normalized.matchAll(/([A-Z][a-z]?)(\d*)/g)];
  if (!parts.length || parts.map((part) => part[0]).join("") !== normalized ||
      parts.some((part) => !elementNames[part[1]])) return null;
  const compact = normalized;
  if (commonMolecules[compact]) return commonMolecules[compact];
  return parts.map((part) => {
    const count = part[2] ? ` ${stoichiometricNumbers[part[2]] ?? part[2]}` : "";
    return elementNames[part[1]] + count;
  }).join(" ");
}

function readGroup(source: string, start: number): { value: string; end: number } | null {
  if (source[start] !== "{") return null;
  let depth = 1;
  for (let index = start + 1; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return { value: source.slice(start + 1, index), end: index + 1 };
  }
  return null;
}

function readScript(source: string, start: number): { value: string; end: number } | null {
  if (source[start] === "{") return readGroup(source, start);
  const match = source.slice(start).match(/^(?:[+-]?\d+|[A-Za-z])/);
  return match ? { value: match[0], end: start + match[0].length } : null;
}

function speakScript(value: string, type: "power" | "subscript"): string | null {
  const clean = value.replace(/[₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]/g, (digit) =>
    subscriptDigits[digit] ?? superscriptDigits[digit] ?? digit);
  const spoken = parseTexMath(value);
  if (!spoken) return null;
  if (type === "subscript") return `sub ${spoken}`;
  if (/^\\(?:text|mathrm|textrm)\s*\{/.test(value)) return `superscript ${spoken}`;
  if (clean === "2") return "squared";
  if (clean === "3") return "cubed";
  return `to the power of ${spoken.replace(/^-(?=\d)/, "minus ").replace(/^\+(?=\d)/, "plus ")}`;
}

function previousAtom(value: string): { prefix: string; atom: string } | null {
  const match = value.match(/^(.*?)([A-Za-z]+ sub [A-Za-z0-9]+|[A-Za-z]+|[0-9]+|[)])\s*$/);
  return match ? { prefix: match[1], atom: match[2] } : null;
}

function differential(source: string): { kind: "partial" | "ordinary"; expression: string } | null {
  const value = source.trim();
  const partial = value.match(/^\\partial\s*(.+)$/);
  if (partial) return { kind: "partial", expression: partial[1] };
  const ordinary = value.match(/^d(?:\s+(.+)|\{(.+)\}|([A-Za-z]))$/);
  return ordinary ? { kind: "ordinary", expression: ordinary[1] ?? ordinary[2] ?? ordinary[3] } : null;
}

function parseTexMath(source: string): string | null {
  const output: string[] = [];
  const commands: Readonly<Record<string, string>> = {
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
  const symbols: Readonly<Record<string, string>> = {
    "=": " equals ", "+": " plus ", "-": " minus ", "−": " minus ",
    "*": " times ", "/": " divided by ", "<": " less than ", ">": " greater than ",
    "≤": " less than or equal to ", "≥": " greater than or equal to ",
    "≠": " not equal to ", "≈": " approximately equal to ", "±": " plus or minus ",
    "×": " times ", "∞": " infinity ", "∝": " is proportional to ",
    "→": " approaches ", "∑": " sum of ", "∫": " integral of ",
    "√": " square root of ", "∂": " partial ", "∇": " del ",
  };
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (/\s/.test(character) || character === "~") { index += 1; continue; }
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
      if (["left", "right", "displaystyle", "textstyle", "limits"].includes(command)) continue;
      if (["\\", ",", ":", ";", "!", "quad", "qquad", "enspace"].includes(command)) continue;
      if (command === "begin") {
        const environment = readGroup(source, index);
        if (!environment || !/^(?:matrix|pmatrix|bmatrix|vmatrix|Bmatrix)$/.test(environment.value)) return null;
        const endMarker = `\\end{${environment.value}}`;
        const end = source.indexOf(endMarker, environment.end);
        if (end < 0) return null;
        const rows = source.slice(environment.end, end).split(/\\\\/);
        const spokenRows = rows.map((row, rowIndex) => {
          const cells = row.split("&").map((cell) => parseTexMath(cell.trim()));
          if (cells.some((cell) => !cell)) return null;
          return `row ${rowIndex + 1}: ${cells.join(", ")}`;
        });
        if (spokenRows.some((row) => !row)) return null;
        output.push(` matrix, ${spokenRows.join("; ")}; end matrix `);
        index = end + endMarker.length;
        continue;
      }
      if (command === "frac" || command === "dfrac" || command === "tfrac") {
        while (/\s/.test(source[index] ?? "")) index += 1;
        const numerator = readGroup(source, index);
        let next = numerator?.end ?? index;
        while (/\s/.test(source[next] ?? "")) next += 1;
        const denominator = numerator && readGroup(source, next);
        if (!numerator || !denominator) return null;
        const top = parseTexMath(numerator.value);
        const bottom = parseTexMath(denominator.value);
        if (!top || !bottom) return null;
        const derivative = differential(numerator.value);
        const variable = differential(denominator.value);
        if (derivative && variable && derivative.kind === variable.kind) {
          const functionName = parseTexMath(derivative.expression);
          const variableName = parseTexMath(variable.expression);
          if (!functionName || !variableName) return null;
          output.push(`${derivative.kind === "ordinary" ? "derivative" : "partial derivative"} of ${functionName} with respect to ${variableName}`);
        } else if (/[+\-=]|\\(?:frac|dfrac|tfrac)/.test(numerator.value + denominator.value)) {
          output.push(`fraction with numerator ${top} and denominator ${bottom}, end fraction`);
        } else output.push(`${top} divided by ${bottom}`);
        index = denominator.end;
        continue;
      }
      if (command === "sqrt") {
        while (/\s/.test(source[index] ?? "")) index += 1;
        if (source[index] === "[") return null;
        const radicand = readGroup(source, index);
        const spoken = radicand && parseTexMath(radicand.value);
        if (!radicand || !spoken) return null;
        output.push(`square root of ${spoken}`);
        index = radicand.end;
        continue;
      }
      if (["vec", "hat", "bar", "overline", "tilde"].includes(command)) {
        while (/\s/.test(source[index] ?? "")) index += 1;
        const group = readGroup(source, index);
        const spoken = group && parseTexMath(group.value);
        if (!group || !spoken) return null;
        output.push(command === "vec" ? `vector ${spoken}` : `${spoken} ${command === "overline" ? "bar" : command}`);
        index = group.end;
        continue;
      }
      if (["text", "mathrm", "textrm", "operatorname", "mathbf", "mathit", "mathsf", "mathtt", "ce"].includes(command)) {
        const group = readGroup(source, index);
        if (!group) return null;
        const formula = group.value.replace(/_\{?(\d+)\}?/g, "$1").replace(/[{}]/g, "");
        const content = command === "ce" || (command === "mathrm" && /\d/.test(formula))
          ? speakChemical(formula) ?? parseTexMath(group.value)
          : parseTexMath(group.value);
        if (!content) return null;
        output.push(` ${content} `);
        index = group.end;
        continue;
      }
      if (greek[command]) { output.push(` ${greek[command]} `); continue; }
      if (["sum", "prod", "int", "lim"].includes(command)) {
        let lower: string | undefined;
        let upper: string | undefined;
        const limits = source.slice(index).match(/^\s*\\limits(?![A-Za-z])/);
        if (limits) index += limits[0].length;
        while (true) {
          while (/\s/.test(source[index] ?? "")) index += 1;
          const marker = source[index];
          if (marker !== "_" && marker !== "^") break;
          const script = readScript(source, index + 1);
          const spoken = script && parseTexMath(script.value);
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
      if (commands[command]) {
        output.push(commands[command]);
        continue;
      }
      if (command === "cdotp") { output.push(" times "); continue; }
      return null;
    }
    if (character === "^" || character === "_") {
      const script = readScript(source, index + 1);
      const atom = previousAtom(output.join(""));
      if (!script || !atom) return null;
      const spokenScript = speakScript(script.value, character === "^" ? "power" : "subscript");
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
    if (character === "{") {
      const group = readGroup(source, index);
      const spoken = group && parseTexMath(group.value);
      if (!group || !spoken) return null;
      output.push(spoken);
      index = group.end;
      continue;
    }
    if (character === "}") return null;
    if (symbols[character]) { output.push(symbols[character]); index += 1; continue; }
    const scientific = source.slice(index).match(/^(\d+(?:\.\d+)?)[eE]([+-]?\d+)(?![A-Za-z0-9])/);
    if (scientific) {
      output.push(`${scientific[1]} times ten to the power of ${signedNumber(scientific[2])}`);
      index += scientific[0].length;
      continue;
    }
    if (/[A-Za-z0-9.,:;()[\]]/.test(character)) {
      output.push(character);
      index += 1;
      continue;
    }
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

function normalizeMath(expression: string): string | null {
  if (mathCache.has(expression)) return mathCache.get(expression) ?? null;
  if (/^<math\b/i.test(expression)) return null;
  if ((expression.startsWith("$") && !expression.endsWith(expression.startsWith("$$") ? "$$" : "$")) ||
      (expression.startsWith("\\(") && !expression.endsWith("\\)")) ||
      (expression.startsWith("\\[") && !expression.endsWith("\\]"))) return null;
  const unwrapped = expression
    .replace(/^\$\$?|\\\(|\\\[|\\begin\{(?:equation|align|gather)\*?\}/, "")
    .replace(/\$\$?$|\\\)|\\\]|\\end\{(?:equation|align|gather)\*?\}$/, "");
  const spoken = parseTexMath(unwrapped);
  const withUnits = spoken?.replace(
    /(\bten to the power of (?:minus |plus )?\d+)\s+(km\/s|m\/s|Mpc|Gpc|keV|MeV|GeV|GHz|MHz|kHz|µm|μm|nm|AU|pc|km|cm|mm|Hz|eV|kg|erg|yr|K|g|s|m)\b/g,
    (_match, power: string, unit: string) => `${power}, ${units[unit]?.plural ?? unit}`,
  );
  const result = withUnits && !/[\\${}]/.test(withUnits)
    ? normalizePlainText(withUnits).replace(/\s+([,.;:)])/g, "$1").replace(/([(])\s+/g, "$1")
    : null;
  if (mathCache.size >= 256) mathCache.delete(mathCache.keys().next().value!);
  mathCache.set(expression, result);
  return result;
}

function removeCitations(text: string, citations: readonly string[]): string {
  let result = text;
  for (const citation of citations) {
    const cleaned = citation.trim();
    if (cleaned && (cleaned.startsWith("[") || cleaned.startsWith("("))) {
      result = result.replaceAll(cleaned, "");
    }
  }
  return result
    .replace(/\[(?:\s*\d+\s*(?:[-–,;]\s*\d+\s*)*)\]/g, "")
    .replace(/\((?=[^()]{0,100}\b(?:19|20)\d{2}[a-z]?\b)[^()]*\b(?:19|20)\d{2}[a-z]?\b[^()]*\)/gi, "")
    .replace(/\bdoi\s*:\s*10\.\d{4,9}\/\S+/gi, "")
    .replace(/https?:\/\/\S+|www\.\S+/gi, "");
}

function cleanProse(input: string): string {
  return input
    .replace(/\u00ad/g, "")
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .replace(/\u00a0/g, " ")
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, "")
    .replace(/\bORCID(?: iD)?\s*:?\s*\d{4}-\d{4}-\d{4}-\d{3}[\dX]\b/gi, "")
    .replace(/(?:\\,|\\;|\\!|\\quad|\\qquad)/g, " ")
    .replace(/\\(alpha|beta|gamma|delta|epsilon|theta|lambda|mu|nu|pi|rho|sigma|tau|phi|chi|psi|omega|Delta|Sigma|Omega)\b/g,
      (_match, command: string) => ` ${greek[command]} `)
    .replace(/\\(?:textit|textbf|emph|mathrm|textrm)\s*\{([^{}]*)\}/g, "$1")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function signedNumber(value: string): string {
  if (value.startsWith("-") || value.startsWith("−")) return `minus ${value.slice(1)}`;
  if (value.startsWith("+")) return `plus ${value.slice(1)}`;
  return value;
}

function normalizePlainText(input: string): string {
  let result = input.replace(/([+-]?\d+(?:\.\d+)?)\s*(µm|μm)(?![\w/])/g,
    (_match, value: string) => `${value} ${Number(value) === 1 ? "micrometer" : "micrometers"}`);
  result = result.replace(/(?<![\w.])([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*(km\/s|m\/s|cm|mm|Mpc|Gpc|nm|µm|μm|°C|keV|MeV|GeV|GHz|MHz|kHz|Hz|eV|AU|pc|kg|erg|yr|km|K|g|s|m)(?![\w/])/g,
    (_match, value: string, unit: string) => {
      const measure = units[unit];
      if (!measure) return `${value} ${unit}`;
      const label = Number(value) === 1 ? measure.singular : measure.plural;
      return `${value} ${label}`;
    });
  result = result.replace(/(?<![\w.])([+-]?\d+(?:\.\d+)?)[eE]([+-]?\d+)(?![\w.])/g,
    (_match, coefficient: string, exponent: string) =>
      `${signedNumber(coefficient)} times ten to the power of ${signedNumber(exponent)}`);
  result = result.replace(/(?<![\w.])10\s*\^\s*(?:\(([+−-]?\d+)\)|([+−-]?\d+))/g,
    (_match, parenthesized: string | undefined, plain: string | undefined) =>
      `ten to the power of ${signedNumber(parenthesized ?? plain ?? "")}`);
  result = result.replace(/(?<![\w.])10\s*[−-]\s*(\d+)(?![\w.])/g,
    (_match, exponent: string) => `ten to the power of minus ${exponent}`);
  result = result.replace(/\b([A-Za-z][A-Za-z0-9]*|\d+)\s*\^\s*(?:\(([+-]?\d+)\)|([+-]?\d+))/g,
    (_match, base: string, parenthesized: string | undefined, plain: string | undefined) =>
      `${base === "10" ? "ten" : base} ${speakScript(parenthesized ?? plain ?? "", "power")}`);
  result = result.replace(/(?<![\w.])10([⁺⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_match, exponent: string) => {
    const numeric = [...exponent].map((character) => superscriptDigits[character]).join("");
    return `ten to the power of ${signedNumber(numeric)}`;
  });
  result = result.replace(/(?<![\p{L}\d])(H[2₂]O|CO[2₂])(?![\p{L}\d⁺⁻+-])/gu,
    (formula) => commonMolecules[formula.replace(/[₂]/g, "2")] ?? formula);
  result = result.replace(/\b(H2O|CO2|NaCl|NaOH|HCl)([⁺⁻])/g,
    (_match, formula: string, charge: string) =>
      `${commonMolecules[formula] ?? formula} ${charge === "⁺" ? "positive" : "negative"} ion`);
  result = result.replace(/\b(?:NaCl|NaOH|HCl|H2SO4|C6H12O6)\b/g,
    (formula) => commonMolecules[formula] ?? formula);
  result = result.replace(/(?<![A-Za-z0-9])(?:[A-Z][a-z]?[0-9₀-₉]*){1,}(?![A-Za-z0-9⁺⁻+-])/g, (formula) => {
    if (!/[0-9₀-₉]/.test(formula)) return formula;
    return speakChemical(formula) ?? formula;
  });
  result = result.replace(/(?<![\p{L}])([\p{Ll}])([²³])(?![⁺⁻])/gu,
    (_match, variable: string, exponent: string) => `${variable} ${exponent === "²" ? "squared" : "cubed"}`);
  result = result.replace(/(?<![A-Za-z0-9])([A-Za-zα-ωΑ-Ω][₀-₉]+|[a-zA-Z]_[a-zA-Z0-9]+)/g, (term) => {
    const parts = term.match(/^([A-Za-zα-ωΑ-Ω]+)(?:_?([₀-₉]+|[a-zA-Z0-9]+))$/);
    if (!parts) return term;
    const subscript = [...parts[2]].map((digit) => subscriptDigits[digit] ?? digit).join("");
    return `${parts[1]} sub ${subscript}`;
  });
  result = result.replace(/(?<![A-Za-z0-9])(?:JWST|TESS|NASA|ESA|FWHM|PSF|AGN|CMB|MCMC|FFT|SNR|API|CPU|GPU|RAM)\b/g,
    (term) => pronunciations[term]);
  result = result.replace(/\bAGNs\b/g, "active galactic nuclei");
  result = result.replace(/\bS\/N\b/g, "signal-to-noise ratio");
  result = result.replace(/[α-ωΑ-Ω]/g, (symbol) => greekSymbols[symbol] ?? symbol);
  result = result.replace(/\bHAT-P-(\d+)\s+([b-j])\b/gi, "Hat P $1 $2");
  result = result.replace(/\bFig(?:ure)?\.?\s*(\d+[A-Za-z]?)\b/gi, "Figure $1")
    .replace(/\bEq(?:uation)?\.?\s*\(?(\d+[A-Za-z]?)\)?/gi, "Equation $1");
  result = result.replace(/M⊙/g, "solar mass").replace(/R⊕/g, "Earth radius");
  result = result.replace(/[±×≤≥≠≈∞−∑∫√∂∇∝→]/g, (symbol) => ({
    "±": " plus or minus ", "×": " times ", "≤": " less than or equal to ",
    "≥": " greater than or equal to ", "≠": " not equal to ", "≈": " approximately equal to ",
    "∞": " infinity ", "−": " minus ", "∑": " sum of ", "∫": " integral of ",
    "√": " square root of ", "∂": " partial ", "∇": " del ",
    "∝": " is proportional to ", "→": " approaches ",
  })[symbol] ?? symbol);
  result = result.replace(/<=/g, " less than or equal to ")
    .replace(/>=/g, " greater than or equal to ")
    .replace(/!=/g, " not equal to ")
    .replace(/(?<![<>=!])=(?!=|>)/g, " equals ")
    .replace(/(?<=\s)<(?=\s)/g, " less than ")
    .replace(/(?<=\s)>(?=\s)/g, " greater than ")
    .replace(/(?<=\s)\+(?=\s)/g, " plus ")
    .replace(/(?<!\w)([a-z])\s*\/\s*([a-z])(?!\w)/g, "$1 divided by $2")
    .replace(/(?<!\w)-(?=\d)/g, "minus ");
  result = result.replace(/\\[A-Za-z]+/g, " ").replace(/\\\S?/g, " ").replace(/[{}$]/g, " ");
  return result.replace(/\s+/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim();
}

export function normalizeScientificText(
  original: string,
  citations: readonly string[] = [],
  sourceId?: string,
): { text: string; warnings: NarrationWarning[] } {
  const warnings: NarrationWarning[] = [];
  const chunks = splitMathChunks(original);
  const text = chunks.map(({ text: chunk, math }) => {
    if (math) {
      const normalized = normalizeMath(chunk);
      if (normalized) return normalized;
      warnings.push({
        code: "unsupported-expression",
        message: "An equation could not be safely converted; narration uses a neutral reference instead.",
        sourceId,
        expression: chunk,
      });
      return "the equation";
    }

    let result = cleanProse(chunk).replace(/\b([A-Za-z]+)-\r?\n\s*([a-z]+)\b/g, (match, first: string, last: string) => {
      if (knownJoinedWords.has(`${first}${last}`.toLowerCase())) return first + last;
      warnings.push({
        code: "uncertain-word-break",
        message: "A hyphenated line break may be a broken word; review the original.",
        sourceId,
        expression: match,
      });
      return match.replace(/\s+/g, " ");
    });
    result = result.replace(/\s+/g, " ");
    result = removeCitations(result, citations);
    result = normalizePlainText(result);
    return result;
  }).join(" ");

  return {
    text: text.replace(/\s+/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim(),
    warnings,
  };
}
