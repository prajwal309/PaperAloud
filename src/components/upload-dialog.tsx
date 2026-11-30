"use client";

import { Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cacheUploadedPdf } from "@/lib/document-cache";

export function UploadDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");
  const router = useRouter();

  if (!open) return null;

  const acceptFile = async (file?: File) => {
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setMessage("Please choose a PDF document.");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setMessage("PDF size must be 25 MB or less.");
      return;
    }
    const id = `upload-${crypto.randomUUID()}`;
    await cacheUploadedPdf(id, file);
    setMessage(`${file.name} was stored locally.`);
    router.push(`/reading/upload/${encodeURIComponent(id)}`);
    onClose();
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="upload-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="eyebrow">Document ingestion</p>
            <h2 id="upload-title" className="mt-2 text-2xl font-medium">Upload a paper</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close upload dialog"><X size={18} /></button>
        </div>
        <div
          className="mt-6 flex min-h-44 cursor-pointer flex-col items-center justify-center border border-dashed border-[var(--line-strong)] px-6 text-center"
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            acceptFile(event.dataTransfer.files[0]);
          }}
        >
          <Upload size={24} strokeWidth={1.5} />
          <p className="mt-3 text-sm font-medium">Drop a PDF here or choose a file</p>
          <p className="mt-1 text-xs text-[var(--muted)]">PDF only, up to 25 MB</p>
          <input
            ref={inputRef}
            className="hidden"
            type="file"
            accept="application/pdf,.pdf"
            onChange={(event) => acceptFile(event.target.files?.[0])}
          />
        </div>
        {message && <p className="mt-4 text-sm text-[var(--muted)]" role="status">{message}</p>}
      </section>
    </div>
  );
}
