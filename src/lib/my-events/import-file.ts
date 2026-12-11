import type { Cell, RawSheet } from '@/lib/my-events/import'

// Browser side of importing: turn the chosen file into grids of cells. The file
// itself is not uploaded; only what the person confirms is written.

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024
const MAX_ROWS = 5000
const MAX_COLUMNS = 80

export class UnreadableFileError extends Error {}

const day = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`

function cellValue(value: unknown): Cell {
    if (value === null || value === undefined) return null
    if (typeof value === 'number') return Number.isFinite(value) ? value : null
    if (typeof value === 'string') return value.trim() || null
    if (typeof value === 'boolean') return value ? 'Yes' : 'No'
    // Excel stores a date-only cell as midnight UTC.
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : day(value)
    if (typeof value === 'object') {
        const o = value as { text?: unknown; result?: unknown; richText?: { text: string }[]; error?: unknown }
        if (o.richText) return o.richText.map((r) => r.text).join('').trim() || null
        if (o.error) return null
        // A formula: its last calculated result. A link: its visible text.
        if ('result' in o) return cellValue(o.result)
        if ('text' in o) return cellValue(o.text)
    }
    return null
}

/** RFC 4180: quoted fields may hold commas, line breaks and doubled quotes. */
export function parseCsv(content: string): Cell[][] {
    const rows: Cell[][] = []
    let row: Cell[] = [], field = '', quoted = false
    const input = content.replace(/^﻿/, '')
    const delimiter = (input.split('\n', 1)[0].match(/;/g)?.length ?? 0) > (input.split('\n', 1)[0].match(/,/g)?.length ?? 0) ? ';' : ','
    const end = () => { row.push(field.trim() || null); field = '' }
    for (let i = 0; i < input.length; i++) {
        const c = input[i]
        if (quoted) {
            if (c === '"' && input[i + 1] === '"') { field += '"'; i++ }
            else if (c === '"') quoted = false
            else field += c
        } else if (c === '"' && field === '') quoted = true
        else if (c === delimiter) end()
        else if (c === '\n' || c === '\r') {
            if (c === '\r' && input[i + 1] === '\n') i++
            end()
            rows.push(row)
            row = []
        } else field += c
    }
    if (field !== '' || row.length) { end(); rows.push(row) }
    return rows.filter((r) => r.some((c) => c !== null))
}

export async function readSpreadsheet(file: File): Promise<RawSheet[]> {
    if (file.size > MAX_IMPORT_BYTES) throw new UnreadableFileError('This file is larger than 10 MB. Remove the sheets you do not need and try again.')
    const name = file.name.toLowerCase()
    let sheets: RawSheet[]
    if (name.endsWith('.csv') || file.type === 'text/csv') {
        sheets = [{ name: file.name.replace(/\.csv$/i, ''), rows: parseCsv(await file.text()) }]
    } else if (name.endsWith('.xlsx')) {
        const ExcelJS = (await import('exceljs')).default
        const workbook = new ExcelJS.Workbook()
        try {
            await workbook.xlsx.load(await file.arrayBuffer())
        } catch {
            throw new UnreadableFileError('This file could not be opened. It may be damaged or password-protected.')
        }
        sheets = []
        workbook.eachSheet((sheet) => {
            if (sheet.state !== 'visible') return
            const rows: Cell[][] = []
            sheet.eachRow({ includeEmpty: false }, (row) => {
                const cells = (row.values as unknown[]).slice(1, MAX_COLUMNS + 1).map(cellValue)
                if (cells.some((c) => c !== null)) rows.push(cells)
            })
            if (rows.length > 1) sheets.push({ name: sheet.name, rows })
        })
    } else {
        throw new UnreadableFileError('Choose an Excel file (.xlsx) or a CSV file. Older .xls files need to be saved as .xlsx first.')
    }
    if (!sheets.length) throw new UnreadableFileError('No rows were found in this file.')
    if (sheets.some((s) => s.rows.length > MAX_ROWS)) throw new UnreadableFileError(`A sheet has more than ${MAX_ROWS.toLocaleString()} rows. Split the file and import it in parts.`)
    return sheets
}
