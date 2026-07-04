import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DocumentDrop } from './DocumentDrop'

const uploaded = { contentHash: 'abc123def456', tokenCount: 1200 }

describe('DocumentDrop', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => uploaded,
      })),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('shows the empty state when no document is attached', () => {
    render(<DocumentDrop onUploaded={() => {}} />)
    expect(screen.getByText(/drop a document/i)).toBeInTheDocument()
  })

  it('uploads a selected file as multipart and calls onUploaded with hash + tokens', async () => {
    const user = userEvent.setup()
    const onUploaded = vi.fn()
    render(<DocumentDrop onUploaded={onUploaded} />)

    const file = new File(['hello world'], 'notes.md', { type: 'text/markdown' })
    const input = screen.getByTestId('doc-file-input') as HTMLInputElement
    await user.upload(input, file)

    await waitFor(() => {
      expect(onUploaded).toHaveBeenCalledWith('abc123def456', 1200)
    })

    // POSTed multipart to /api/documents.
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call[0]).toBe('/api/documents')
    expect(call[1].method).toBe('POST')
    expect(call[1].body).toBeInstanceOf(FormData)
    expect((call[1].body as FormData).get('file')).toBe(file)
  })

  it('renders the filled state with the token count', () => {
    render(
      <DocumentDrop
        documentHash="abc123def456"
        tokenCount={1200}
        onUploaded={() => {}}
      />,
    )
    expect(screen.getByText(/1,?200/)).toBeInTheDocument()
    expect(screen.getByText(/tokens/i)).toBeInTheDocument()
  })

  it('shows an inline error message when the upload fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
    )
    const user = userEvent.setup()
    render(<DocumentDrop onUploaded={() => {}} />)

    const file = new File(['x'], 'bad.md', { type: 'text/markdown' })
    await user.upload(screen.getByTestId('doc-file-input') as HTMLInputElement, file)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/failed|error/i)
    })
  })
})
