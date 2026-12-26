import { createClient } from '@/lib/supabase/client'
import { fetchAllRows } from '@/lib/api/pagination'
import type { ColumnMap, ImportEvent, ImportItem, LibrarySeries, SheetShape } from '@/lib/my-events/import'

// Importing history writes through two database functions that check the caller is an
// administrator and write everything or nothing. Their messages are written for people.

const READABLE = new Set(['42501', '22023', 'P0001', 'P0002'])
function problem(error: { message?: string; code?: string }, fallback: string) {
    return new Error(error.code && READABLE.has(error.code) && error.message ? error.message : fallback)
}

/** Every library event with its years: what tracker rows are matched against. */
export async function fetchLibraryNames(): Promise<LibrarySeries[]> {
    const supabase = createClient()
    const rows = await fetchAllRows<any>((from, to) => supabase.from('event_series').select('id,name,aliases,editions:event_editions(id,name,year)').order('name').order('id').range(from, to))
        .catch(() => { throw new Error('The library could not be loaded. Refresh to try again.') })
    return rows.map((r) => ({ id: r.id, name: r.name, aliases: r.aliases ?? [], editions: r.editions ?? [] }))
}

/** Asks the AI what each column holds. Null when it is unavailable: the header-based reading is used instead. */
export async function suggestColumns(shapes: SheetShape[]): Promise<ColumnMap[] | null> {
    try {
        const response = await fetch('/api/my-events/import/columns', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sheets: shapes.map((s) => ({ name: s.name.slice(0, 120), headers: s.headers.map((h) => h.slice(0, 200)), samples: s.samples.map((v) => v.map((x) => x.slice(0, 80))) })) }),
        })
        if (!response.ok) return null
        const data = await response.json()
        return Array.isArray(data.columns) && data.columns.length === shapes.length ? data.columns : null
    } catch {
        return null
    }
}

export interface DocumentReading { events: ImportEvent[]; dropped: number; summary: string | null; truncated: boolean; pages: number | null }

/**
 * Sends one document to be read. Nothing is stored; the result is only what the document's own words support.
 * `eventName` is the library event the person said the document is about, when they opened the import from that event.
 */
export async function readDocument(file: File, eventName?: string | null): Promise<DocumentReading> {
    const body = new FormData()
    body.append('file', file)
    if (eventName) body.append('event', eventName)
    let response: Response
    try {
        response = await fetch('/api/my-events/import/document', { method: 'POST', body })
    } catch {
        throw new Error('The file could not be sent. Check your connection and try again.')
    }
    const data = await response.json().catch(() => null)
    if (!response.ok || !data || !Array.isArray(data.events)) throw new Error(typeof data?.error === 'string' ? data.error : 'The document could not be read. Try again.')
    return data as DocumentReading
}

export interface ImportResult {
    import_id: string; events: number; participations: number; costs: number; people: number; stays: number; reviews: number; skipped: number
    created_editions: string[]; created_series: string[]
}

export async function applyHistoryImport(fileName: string, items: ImportItem[]): Promise<ImportResult> {
    const { data, error } = await (createClient() as any).rpc('apply_history_import', { p_file_name: fileName, p_items: items })
    if (error) throw problem(error, 'The import could not be saved. Nothing was changed.')
    return data as ImportResult
}

export interface PastImport {
    id: string; file_name: string; created_at: string; undone_at: string | null
    summary: Partial<Omit<ImportResult, 'import_id'>>
}

export async function fetchImports(): Promise<PastImport[]> {
    const { data, error } = await (createClient() as any).from('history_imports').select('id,file_name,created_at,undone_at,summary').order('created_at', { ascending: false }).limit(20)
    if (error) throw new Error('Past imports could not be loaded.')
    return (data ?? []) as PastImport[]
}

export async function undoHistoryImport(importId: string) {
    const { error } = await (createClient() as any).rpc('undo_history_import', { p_import: importId })
    if (error) throw problem(error, 'The import could not be undone. Nothing was changed.')
}
