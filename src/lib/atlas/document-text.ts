import 'server-only'

/** Enough for a long prospectus or exhibitor manual; the rest is reported as not read. */
export const MAX_DOCUMENT_CHARS = 150_000

export interface DocumentText {
    text: string
    pages: number | null
    truncated: boolean
}

export class UnreadableDocumentError extends Error {}

function clip(text: string, pages: number | null): DocumentText {
    const clean = text.replace(/\u0000/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    return clean.length > MAX_DOCUMENT_CHARS
        ? { text: clean.slice(0, MAX_DOCUMENT_CHARS), pages, truncated: true }
        : { text: clean, pages, truncated: false }
}

async function pdfText(bytes: Uint8Array) {
    const { extractText, getDocumentProxy } = await import('unpdf')
    let pdf
    try {
        pdf = await getDocumentProxy(bytes)
    } catch {
        throw new UnreadableDocumentError('This PDF could not be opened. It may be damaged or password-protected.')
    }
    const { totalPages, text } = await extractText(pdf, { mergePages: false })
    // Page markers let each extracted value point back to its page.
    return clip(text.map((page, i) => `[[page ${i + 1}]]\n${page}`).join('\n\n'), totalPages)
}

async function docxText(bytes: Uint8Array) {
    const mammoth = await import('mammoth')
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) })
    return clip(value, null)
}

async function xlsxText(bytes: Uint8Array) {
    const ExcelJS = (await import('exceljs')).default
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer)
    const parts: string[] = []
    workbook.eachSheet((sheet) => {
        parts.push(`# Sheet: ${sheet.name}`)
        sheet.eachRow({ includeEmpty: false }, (row) => {
            const cells = (row.values as unknown[]).slice(1).map((v) => {
                if (v === null || v === undefined) return ''
                if (v instanceof Date) return v.toISOString().slice(0, 10)
                if (typeof v === 'object') {
                    const o = v as { text?: string; result?: unknown; richText?: { text: string }[] }
                    return o.richText ? o.richText.map((r) => r.text).join('') : String(o.text ?? o.result ?? '')
                }
                return String(v)
            })
            if (cells.some(Boolean)) parts.push(cells.join('\t'))
        })
    })
    return clip(parts.join('\n'), null)
}

/** Plain text from an uploaded organizer document. Images and scans have no text layer. */
export async function documentText(bytes: Uint8Array, mimeType: string, fileName: string): Promise<DocumentText> {
    const name = fileName.toLowerCase()
    if (mimeType === 'application/pdf' || name.endsWith('.pdf')) return pdfText(bytes)
    if (mimeType.includes('wordprocessingml') || name.endsWith('.docx')) return docxText(bytes)
    if (mimeType.includes('spreadsheetml') || name.endsWith('.xlsx')) return xlsxText(bytes)
    if (mimeType.startsWith('text/') || mimeType === 'message/rfc822' || /\.(txt|csv|eml)$/.test(name)) {
        return clip(new TextDecoder('utf-8', { fatal: false }).decode(bytes), null)
    }
    if (mimeType.startsWith('image/')) {
        throw new UnreadableDocumentError('Images are stored but not read automatically yet. Upload the PDF or paste the text instead.')
    }
    throw new UnreadableDocumentError('This file type cannot be read. Upload a PDF, Word, Excel or text file.')
}
