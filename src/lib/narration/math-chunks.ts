type MathChunk = { text: string; math: boolean };

function groupEnd(text: string, start: number): number | undefined {
  if (text[start] !== "{") return undefined;
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    if (text[index] === "{") depth += 1;
    else if (text[index] === "}" && --depth === 0) return index + 1;
  }
}

export function splitMathChunks(text: string): MathChunk[] {
  const chunks: MathChunk[] = [];
  const start = /(?<!\\)\$\$?|<math\b[^>]*>|(?<!\w)[A-Za-z][A-Za-z0-9]*[_^]\{|\\(?:\(|\[|begin\{|[A-Za-z]+)/gi;
  let cursor = 0;
  for (let match = start.exec(text); match; match = start.exec(text)) {
    const position = match.index;
    const token = match[0];
    if (position > cursor) chunks.push({ text: text.slice(cursor, position), math: false });
    let end: number;
    if (token.startsWith("$") || token === "\\(" || token === "\\[") {
      const delimiter = token.startsWith("$") ? token.trim() : token === "\\(" ? "\\)" : "\\]";
      const closing = text.indexOf(delimiter, position + token.length);
      end = closing < 0 ? text.length : closing + delimiter.length;
    } else if (token.toLowerCase().startsWith("<math")) {
      const closing = text.toLowerCase().indexOf("</math>", position + token.length);
      end = closing < 0 ? text.length : closing + "</math>".length;
    } else if (token === "\\begin{") {
      const nameEnd = text.indexOf("}", position + token.length);
      const name = nameEnd < 0 ? "" : text.slice(position + token.length, nameEnd);
      const closing = name ? text.indexOf(`\\end{${name}}`, nameEnd + 1) : -1;
      end = closing < 0 ? text.length : closing + `\\end{${name}}`.length;
    } else {
      end = token.endsWith("{")
        ? groupEnd(text, position + token.length - 1) ?? text.length
        : position + token.length;
      while (true) {
        let next = end;
        while (/\s/.test(text[next] ?? "")) next += 1;
        if (text[next] === "{") {
          end = groupEnd(text, next) ?? text.length;
        } else if ((text[next] === "_" || text[next] === "^") && text[next + 1]) {
          end = text[next + 1] === "{"
            ? groupEnd(text, next + 1) ?? text.length
            : next + 2;
        } else break;
      }
    }
    chunks.push({ text: text.slice(position, end), math: true });
    cursor = end;
    start.lastIndex = end;
  }
  if (cursor < text.length) chunks.push({ text: text.slice(cursor), math: false });
  return chunks;
}
