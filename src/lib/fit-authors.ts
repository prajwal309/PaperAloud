export function fitAuthors(
  authors: readonly string[],
  availableWidth: number,
  measure: (visibleCount: number) => number,
): number {
  if (authors.length === 0 || availableWidth <= 0) return 0;
  for (let count = authors.length; count > 0; count--) {
    if (measure(count) <= availableWidth) return count;
  }
  return 0;
}
