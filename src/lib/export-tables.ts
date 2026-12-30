// Export content as plain tables, built without the browser so it can be tested.
// A sheet becomes one worksheet in Excel or one table in Markdown.

export type Cell = string | number | null
export interface Column { key: string; label: string; width?: number; money?: boolean }
export interface Sheet { name: string; columns: Column[]; rows: Record<string, Cell>[] }

/** Text that is safe inside a Markdown table cell. Empty stays empty: nothing is invented. */
export function markdownCell(value: Cell) {
    if (value === null || value === '') return ''
    return String(value).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>')
}

export function sheetToMarkdown(sheet: Sheet) {
    const head = `| ${sheet.columns.map((c) => markdownCell(c.label)).join(' | ')} |`
    const rule = `| ${sheet.columns.map(() => '---').join(' | ')} |`
    const body = sheet.rows.map((row) => `| ${sheet.columns.map((c) => markdownCell(row[c.key] ?? null)).join(' | ')} |`)
    return [head, rule, ...body].join('\n')
}

/** A file name part: letters, digits and dashes only. */
export function slug(text: string) {
    return text.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 60) || 'export'
}
