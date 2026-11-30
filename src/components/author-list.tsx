export function AuthorList({ authors }: { authors: string[] }) {
  if (authors.length === 0) return null;

  return (
    <div className="author-list-container mt-2">
      <span className="author-list-text">{authors.join(", ")}</span>
    </div>
  );
}
