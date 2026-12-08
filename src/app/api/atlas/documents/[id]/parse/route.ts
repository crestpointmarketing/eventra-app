import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { guardAI } from '@/lib/api/guard'
import { createClient } from '@/lib/supabase/server'
import { trackedChatCompletion } from '@/lib/ai/openai-service'
import { documentText, UnreadableDocumentError } from '@/lib/atlas/document-text'
import { EXTRACTION_JSON_SCHEMA, buildExtractionPrompt, checkDocumentEvent, extractionIsEmpty, parseRawExtraction, verifyExtraction } from '@/lib/atlas/extraction'

export const maxDuration = 120

/** A parse that died mid-way releases its claim after this long. */
const STALE_CLAIM_MS = 5 * 60_000

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const denied = await guardAI(request)
    if (denied) return denied
    const { id } = await params
    if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: 'Invalid document' }, { status: 400 })
    const db = await createClient()

    const staleBefore = new Date(Date.now() - STALE_CLAIM_MS).toISOString()
    const { data: claimed, error: claimError } = await db.from('edition_documents')
        .update({ parse_status: 'parsing', parse_error: null })
        .eq('id', id)
        .or(`parse_status.in.(pending,failed,review),and(parse_status.eq.parsing,updated_at.lt."${staleBefore}")`)
        .select('id,doc_type,mime_type,title,edition:event_editions(name,year,start_date,series:event_series(id,name,aliases)),source:sources(storage_path,title)')
        .maybeSingle()
    if (claimError) return NextResponse.json({ error: 'The document could not be opened.' }, { status: 500 })
    if (!claimed) {
        const { data: exists } = await db.from('edition_documents').select('parse_status').eq('id', id).maybeSingle()
        if (!exists) return NextResponse.json({ error: 'Document not found' }, { status: 404 })
        return NextResponse.json({ error: exists.parse_status === 'parsing' ? 'This document is already being read. Wait a minute and refresh.' : 'This document has already been reviewed.' }, { status: 409 })
    }

    const fail = async (message: string, status = 422) => {
        await db.from('edition_documents').update({ parse_status: 'failed', parse_error: message }).eq('id', id)
        return NextResponse.json({ error: message }, { status })
    }

    const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] ?? null : v)
    const edition = one(claimed.edition as any) as { name: string; year: number; start_date: string | null; series: unknown } | null
    const source = one(claimed.source as any) as { storage_path: string | null; title: string | null } | null
    if (!edition || !source?.storage_path) return fail('The uploaded file is missing. Upload it again.')

    const { data: blob, error: downloadError } = await db.storage.from('atlas-documents').download(source.storage_path)
    if (downloadError || !blob) return fail('The uploaded file could not be read from storage. Upload it again.')

    let text
    try {
        text = await documentText(new Uint8Array(await blob.arrayBuffer()), claimed.mime_type ?? blob.type ?? '', source.title ?? claimed.title ?? '')
    } catch (error) {
        return fail(error instanceof UnreadableDocumentError ? error.message : 'The file could not be read. Check that it opens on your computer, then upload it again.')
    }
    if (text.text.replace(/\[\[page \d+\]\]/g, '').trim().length < 40) {
        return fail('No readable text was found. The file may be a scanned image; upload a text PDF or paste the text instead.')
    }

    let response
    try {
        response = await trackedChatCompletion({
            model: 'gpt-4o-mini',
            temperature: 0,
            response_format: { type: 'json_schema', json_schema: { name: 'event_document_facts', strict: true, schema: EXTRACTION_JSON_SCHEMA } },
            max_tokens: 6000,
            messages: buildExtractionPrompt({ editionName: edition.name, year: edition.year, startDate: edition.start_date, docType: claimed.doc_type, text: text.text }),
        }, { feature: 'document_extraction', maxTokensCap: 6000 })
    } catch (error) {
        return fail(error instanceof Error ? error.message : 'The AI service is unavailable. Try again later.', 503)
    }
    const choice = response.choices[0]
    let raw: unknown
    try { raw = JSON.parse(choice?.message?.content ?? '') } catch { raw = null }
    if (!raw || typeof raw !== 'object') {
        return fail(choice?.finish_reason === 'length'
            ? 'The document has more detail than can be read in one pass. Split it into smaller files and upload them separately.'
            : 'The AI returned an unusable answer. Try reading the document again.', 502)
    }
    const { raw: proposals, invalid } = parseRawExtraction(raw)
    const extraction = verifyExtraction(proposals, text.text, text.truncated, invalid, edition.year, { start: edition.start_date, name: edition.name })

    // A file uploaded to the wrong event's page reads fine and verifies against its own
    // text, so check that it names this event; the review dialog warns when it does not.
    const series = one(edition.series as any) as { id: string; name: string; aliases: string[] | null } | null
    const { data: allSeries } = await db.from('event_series').select('id,name,aliases')
    const event_check = checkDocumentEvent(
        text.text,
        { names: [edition.name, series?.name ?? ''].filter(Boolean), aliases: series?.aliases ?? [] },
        (allSeries ?? []).filter((s) => s.id !== series?.id).map((s) => ({ name: s.name, aliases: s.aliases ?? [] })),
    )
    const { error: saveError } = await db.from('edition_documents').update({
        parse_status: extractionIsEmpty(extraction) ? 'done' : 'review',
        parse_error: extractionIsEmpty(extraction) ? 'Nothing new could be confirmed from this document.' : null,
        extraction: { ...extraction, pages: text.pages, event_check },
        extracted_at: new Date().toISOString(),
    }).eq('id', id)
    if (saveError) return fail('The results could not be saved. Try again.', 500)
    return NextResponse.json({ ok: true, empty: extractionIsEmpty(extraction), dropped: extraction.dropped })
}
