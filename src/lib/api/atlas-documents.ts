import { createClient } from '@/lib/supabase/client'
import type { EventCheck, Extraction } from '@/lib/atlas/extraction'

export const DOCUMENT_TYPES = {
    prospectus: 'Sponsorship prospectus',
    exhibitor_manual: 'Exhibitor manual',
    order_form: 'Price list / order form',
    deadline_list: 'Deadline list',
    floor_plan: 'Floor plan',
    organizer_email: 'Organizer email',
    media_kit: 'Media kit',
    past_report: 'Past-edition report',
    contract: 'Contract',
    invoice: 'Invoice',
    other: 'Other',
} as const
export type DocumentType = keyof typeof DOCUMENT_TYPES

/** Contracts and invoices are company records: stored, never parsed into the public atlas. */
export const UNPARSED_TYPES: DocumentType[] = ['contract', 'invoice', 'floor_plan']

const SOURCE_TYPE: Record<DocumentType, string> = {
    prospectus: 'prospectus', exhibitor_manual: 'exhibitor_manual', organizer_email: 'organizer_email',
    order_form: 'upload_other', deadline_list: 'upload_other', floor_plan: 'upload_other', media_kit: 'upload_other',
    past_report: 'upload_other', contract: 'upload_other', invoice: 'upload_other', other: 'upload_other',
}
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024
const ALLOWED: Record<string, string> = {
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    txt: 'text/plain', csv: 'text/csv', eml: 'message/rfc822',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
}
export const ACCEPT = Object.keys(ALLOWED).map((e) => `.${e}`).join(',')

export class DuplicateDocumentError extends Error {
    constructor(public existingTitle: string) { super(`This file was already uploaded for this event as "${existingTitle}".`) }
}

/** The bucket's MIME type for a file, judged by extension first because browsers often report none for .eml or .docx. */
export function documentMimeType(file: { name: string; type: string }) {
    const ext = file.name.toLowerCase().split('.').pop() ?? ''
    return ALLOWED[ext] ?? (Object.values(ALLOWED).includes(file.type) ? file.type : null)
}

export function uploadProblem(file: { name: string; type: string; size: number }) {
    if (!documentMimeType(file)) return 'This file type is not supported. Upload a PDF, Word (.docx), Excel (.xlsx), text, email (.eml) or image file.'
    if (file.size > MAX_UPLOAD_BYTES) return 'This file is larger than 25 MB. Compress it or split it into smaller files.'
    if (file.size === 0) return 'This file is empty.'
    return null
}

function safeName(name: string) {
    const cleaned = name.normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').slice(-120)
    return cleaned || 'document'
}

async function sha256(blob: Blob) {
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function uploadDocument(input: { editionId: string; file: File; docType: DocumentType; title?: string; allowDuplicate?: boolean }) {
    const problem = uploadProblem(input.file)
    if (problem) throw new Error(problem)
    const supabase = createClient()
    const mime = documentMimeType(input.file)!
    const hash = await sha256(input.file)

    if (!input.allowDuplicate) {
        const { data: sameSources } = await supabase.from('sources').select('id,title').eq('content_hash', hash).limit(50)
        if (sameSources?.length) {
            const { data: same } = await supabase.from('edition_documents').select('title')
                .eq('edition_id', input.editionId).in('source_id', sameSources.map((s) => s.id)).limit(1)
            if (same?.length) throw new DuplicateDocumentError(same[0].title || sameSources[0].title || 'an earlier upload')
        }
    }

    const { data: auth } = await supabase.auth.getUser()
    const path = `${input.editionId}/${crypto.randomUUID()}-${safeName(input.file.name)}`
    const { error: uploadError } = await supabase.storage.from('atlas-documents').upload(path, input.file, { contentType: mime, upsert: false })
    if (uploadError) throw new Error('The file could not be uploaded. Check your connection and try again.')

    const title = input.title?.trim() || input.file.name
    const { data: source, error: sourceError } = await supabase.from('sources').insert({
        source_type: SOURCE_TYPE[input.docType], storage_path: path, title: input.file.name, visibility: 'internal',
        content_hash: hash, fetched_at: new Date().toISOString(), uploaded_by: auth.user?.id ?? null,
    }).select('id').single()
    if (sourceError || !source) throw new Error('The file was uploaded but could not be recorded. Try again.')

    const { data: doc, error: docError } = await supabase.from('edition_documents').insert({
        edition_id: input.editionId, source_id: source.id, doc_type: input.docType, title,
        mime_type: mime, file_size: input.file.size,
        parse_status: UNPARSED_TYPES.includes(input.docType) || mime.startsWith('image/') ? 'done' : 'pending',
    }).select('id,parse_status').single()
    if (docError || !doc) throw new Error('The file was uploaded but could not be recorded. Try again.')
    return doc as { id: string; parse_status: string }
}

/** Pasted email or notes are stored as a text file so they are handled like any other document. */
export async function uploadPastedText(input: { editionId: string; text: string; title: string; docType: DocumentType }) {
    const text = input.text.trim()
    if (text.length < 40) throw new Error('Paste at least a few lines of text.')
    if (text.length > 200_000) throw new Error('The pasted text is too long. Paste the relevant part only.')
    const file = new File([text], `${safeName(input.title || 'pasted-text')}.txt`, { type: 'text/plain' })
    return uploadDocument({ editionId: input.editionId, file, docType: input.docType, title: input.title || 'Pasted text' })
}

export async function parseDocument(documentId: string) {
    const response = await fetch(`/api/atlas/documents/${documentId}/parse`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.error || 'The document could not be read. Try again.')
    return body as { ok: true; empty: boolean; dropped: number }
}

export async function documentDownloadUrl(storagePath: string) {
    const { data, error } = await createClient().storage.from('atlas-documents').createSignedUrl(storagePath, 3600)
    if (error || !data) throw new Error('The file could not be opened.')
    return data.signedUrl
}

export interface AcceptPayload {
    edition: Record<string, unknown>
    audience: Record<string, unknown>
    logistics: Record<string, unknown>
    facts: { field_key: string; value: unknown; quote: string; page: number | null }[]
    packages: unknown[]
    deadlines: unknown[]
    tickets: unknown[]
    contacts: unknown[]
    hotels: unknown[]
}

export async function acceptExtraction(documentId: string, payload: AcceptPayload) {
    const { error } = await createClient().rpc('apply_atlas_document', { p_document: documentId, p: payload })
    if (!error) return
    if (error.code === '40001') throw new Error('This document was already reviewed. Reload to see the latest data.')
    if (error.code === '23514') throw new Error('One of the selected values conflicts with existing data (for example an end date before the start date). Untick it and try again.')
    throw new Error('The selected details could not be saved. Nothing was changed.')
}

export async function discardExtraction(documentId: string) {
    const { data: auth } = await createClient().auth.getUser()
    const { data, error } = await createClient().from('edition_documents')
        .update({ parse_status: 'done', reviewed_at: new Date().toISOString(), reviewed_by: auth.user?.id ?? null })
        .eq('id', documentId).eq('parse_status', 'review').select('id')
    if (error || !data?.length) throw new Error('This document was already reviewed. Reload to see the latest data.')
}

/** event_check is absent on documents read before the check existed. */
export type StoredExtraction = Extraction & { pages: number | null; event_check?: EventCheck }
