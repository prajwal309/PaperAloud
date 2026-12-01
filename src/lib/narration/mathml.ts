function mathmlNode(node: Element): string | null {
  const children = [...node.children];
  const parts = () => children.map(mathmlNode);
  const joined = () => {
    const values = parts();
    return values.some((value) => value === null) ? null : values.join(" ");
  };
  const pair = (count: number) => {
    if (children.length !== count) return null;
    const values = parts();
    return values.every((value): value is string => value !== null) ? values : null;
  };
  switch (node.localName.toLowerCase()) {
    case "math":
    case "mrow":
    case "mstyle":
    case "mpadded":
    case "mtd":
      return joined();
    case "semantics": {
      const presentation = children.find((child) => !["annotation", "annotation-xml"].includes(child.localName));
      return presentation ? mathmlNode(presentation) : null;
    }
    case "mi":
    case "mn":
      return node.textContent?.trim() || null;
    case "mtext": {
      const value = node.textContent?.trim();
      return value && !/[\\{}]/.test(value) ? `\\text{${value}}` : null;
    }
    case "mo": {
      const value = node.textContent?.trim() ?? "";
      return ({ "∑": "\\sum", "∏": "\\prod", "∫": "\\int", "→": "\\to" } as Record<string, string>)[value] ?? value;
    }
    case "mfrac": {
      const values = pair(2);
      return values ? `\\frac{${values[0]}}{${values[1]}}` : null;
    }
    case "msqrt": {
      const value = joined();
      return value ? `\\sqrt{${value}}` : null;
    }
    case "msub":
    case "msup":
    case "munder":
    case "mover": {
      const values = pair(2);
      if (!values) return null;
      const tag = node.localName.toLowerCase();
      if (tag === "mover") return values[1] === "→" || values[1] === "\\to" ? `\\vec{${values[0]}}` : null;
      if (tag === "munder" && !/^\\(?:sum|prod|int|lim)$/.test(values[0])) return null;
      const operator = tag === "msub" || tag === "munder" ? "_" : "^";
      const base = /^\\(?:sum|prod|int|lim)$/.test(values[0]) ? values[0] : `{${values[0]}}`;
      return `${base}${operator}{${values[1]}}`;
    }
    case "msubsup":
    case "munderover": {
      const values = pair(3);
      if (!values) return null;
      if (node.localName.toLowerCase() === "munderover" && !/^\\(?:sum|prod|int)$/.test(values[0])) return null;
      const base = /^\\(?:sum|prod|int)$/.test(values[0]) ? values[0] : `{${values[0]}}`;
      return `${base}_{${values[1]}}^{${values[2]}}`;
    }
    case "mtable": {
      const rows = children.map((row) => {
        if (!["mtr", "mlabeledtr"].includes(row.localName.toLowerCase())) return null;
        const cells = [...row.children].map(mathmlNode);
        return cells.some((cell) => cell === null) ? null : cells.join(" & ");
      });
      return rows.some((row) => row === null) ? null : `\\begin{matrix}${rows.join(" \\\\ ")}\\end{matrix}`;
    }
    default:
      return null;
  }
}

export function mathmlToTex(math: Element): string | null {
  const annotation = math.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
  return math.getAttribute("alttext")?.trim() || annotation || mathmlNode(math);
}
