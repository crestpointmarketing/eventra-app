import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { trackedChatCompletion } from '@/lib/ai/openai-service'
import { documentText, UnreadableDocumentError } from '@/lib/atlas/document-text'
import { DOCUMENT_RESPONSE_SCHEMA, MAX_IMPORT_DOCUMENT_BYTES, MAX_IMPORT_DOCUMENT_CHARS, buildDocumentPrompt, verifyDocumentEvents } from '@/lib/my-events/import-document'

export const maxDuration = 120

// Reads one of the company's own documents (invoice, expense report, post-show report) and
// returns what it says about the company's events, each value with the words it came from.
// Nothing is stored and nothing is written: the administrator reviews the result on the import
// page, and only what they confirm goes through apply_history_import.

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })

export async function POST(request: NextRequest) {
    const db = await createClient()
    const { data: { user }, error: authError } = await db.auth.getUser()
    if (authError || !user) return fail('Unauthorized', 401)
    const { data: admin, error: adminError } = await db.rpc('is_eventra_admin')
    if (adminError) return fail('Access configuration unavailable', 503)
    if (!admin) return fail('Only an administrator can import history.', 403)

    // The form adds a little around the file itself.
    if (Number(request.headers.get('content-length') ?? 0) > MAX_IMPORT_DOCUMENT_BYTES + 64 * 1024) return fail('This file is larger than 4 MB.', 413)
    let file: FormDataEntryValue | null
    let named: FormDataEntryValue | null
    try {
        const form = await request.formData()
        file = form.get('file')
        named = form.get('event')
    } catch { return fail('The file could not be received. Try again.', 400) }
    // The event the administrator opened the import from, if any: one line of plain text.
    const assumedEvent = typeof named === 'string' ? named.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 200) || null : null
    if (!(file instanceof File) || file.size === 0) return fail('Choose a file to read.', 400)
    if (file.size > MAX_IMPORT_DOCUMENT_BYTES) return fail('This file is larger than 4 MB.', 413)

    let read
    try {
        read = await documentText(new Uint8Array(await file.arrayBuffer()), file.type, file.name)
    } catch (error) {
        return fail(error instanceof UnreadableDocumentError ? error.message : 'The file could not be read. Check that it opens on your computer, then try again.', 422)
    }
    if (read.text.replace(/\[\[page \d+\]\]/g, '').trim().length < 40) {
        return fail('No readable text was found. The file may be a scanned image; upload a text PDF instead.', 422)
    }
    const truncated = read.truncated || read.text.length > MAX_IMPORT_DOCUMENT_CHARS
    const text = read.text.slice(0, MAX_IMPORT_DOCUMENT_CHARS)

    // Atomic and shared between instances; fail closed when the quota cannot be checked.
    const { data: allowed, error: quotaError } = await db.rpc('consume_ai_request')
    if (quotaError) return fail('AI quota service unavailable', 503)
    if (!allowed) return NextResponse.json({ error: 'AI request limit reached' }, { status: 429, headers: { 'Retry-After': '60' } })

    let response
    try {
        response = await trackedChatCompletion({
            model: 'gpt-4o-mini',
            temperature: 0,
            response_format: { type: 'json_schema', json_schema: { name: 'company_event_history', strict: true, schema: DOCUMENT_RESPONSE_SCHEMA } },
            max_tokens: 8000,
            messages: buildDocumentPrompt({ fileName: file.name.slice(0, 200), text, assumedEvent }),
        }, { feature: 'document_extraction', maxTokensCap: 8000 })
    } catch (error) {
        return fail(error instanceof Error ? error.message : 'The AI service is unavailable. Try again later.', 503)
    }
    const choice = response.choices[0]
    let raw: unknown
    try { raw = JSON.parse(choice?.message?.content ?? '') } catch { raw = null }
    if (!raw || typeof raw !== 'object') {
        return fail(choice?.finish_reason === 'length'
            ? 'The document has more detail than can be read in one pass. Split it into smaller files and import them separately.'
            : 'The AI returned an unusable answer. Try reading the document again.', 502)
    }
    // Checked against the same text the model saw.
    const reading = verifyDocumentEvents(raw, text, file.name.slice(0, 200), assumedEvent)
    return NextResponse.json({ ...reading, truncated, pages: read.pages })
}
