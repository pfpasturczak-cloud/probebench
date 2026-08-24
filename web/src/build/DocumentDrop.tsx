import { useId, useRef, useState } from 'react'

export interface DocumentDropProps {
  documentHash?: string
  tokenCount?: number
  onUploaded: (hash: string, tokenCount: number) => void
}

interface UploadResponse {
  contentHash: string
  tokenCount: number
}

/**
 * A drop-zone / file-picker. On file selection it POSTs the file as multipart
 * to /api/documents, reads `{ contentHash, tokenCount }`, and reports the hash
 * + token count upward via onUploaded. Shows an empty state until a document is
 * attached, and an inline error if the upload fails.
 */
export function DocumentDrop({
  documentHash,
  tokenCount,
  onUploaded,
}: DocumentDropProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()
  const [fileName, setFileName] = useState<string | null>(null)
  const [uploadedTokens, setUploadedTokens] = useState<number | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const filled = Boolean(documentHash)

  async function upload(file: File) {
    setUploading(true)
    setError(null)
    setFileName(file.name)
    try {
      const body = new FormData()
      body.append('file', file)
      const res = await fetch('/api/documents', { method: 'POST', body })
      if (!res.ok) {
        throw new Error(`Upload failed (${res.status})`)
      }
      const data = (await res.json()) as UploadResponse
      setUploadedTokens(data.tokenCount)
      onUploaded(data.contentHash, data.tokenCount)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file) void upload(file)
  }

  function openPicker() {
    inputRef.current?.click()
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      openPicker()
    }
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault()
    const file = e.dataTransfer.files?.[0]
    if (file) void upload(file)
  }

  const displayCount = tokenCount ?? uploadedTokens ?? 0

  return (
    <div className="field" style={{ margin: 0 }}>
      <div
        className={filled ? 'doc-drop filled' : 'doc-drop'}
        role="button"
        tabIndex={0}
        onClick={openPicker}
        onKeyDown={onKeyDown}
        onDrop={onDrop}
        onDragOver={(e) => e.preventDefault()}
        aria-label="Upload a document for this condition"
      >
        {uploading
          ? 'Uploading…'
          : filled
            ? `📄 ${fileName ?? documentHash} — ${displayCount.toLocaleString()} tokens · attached`
            : '＋ drop a document here, or click to choose a file'}
      </div>
      <input
        ref={inputRef}
        id={inputId}
        data-testid="doc-file-input"
        type="file"
        accept=".md,.txt,.text,text/plain,text/markdown"
        onChange={onFileChange}
        style={{ display: 'none' }}
      />
      {error && (
        <p className="helptext warn" role="alert" style={{ marginTop: 6 }}>
          {error}
        </p>
      )}
    </div>
  )
}
