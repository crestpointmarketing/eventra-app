import { sheetToMarkdown, type Cell, type Sheet } from '@/lib/export-tables'
import { FORMAT_LABELS, MODE_LABELS, STATUS_LABELS, categoryLabel, editionDateLabel, type AtlasEdition, type AtlasSeries } from './types'

// What the library exports: facts about the events themselves. Nothing about
// whether any company takes part, so the file can be passed on freely.

export type LibraryExportRow = Pick<AtlasEdition, 'name' | 'year' | 'start_date' | 'end_date' | 'date_precision' | 'city' | 'country' | 'venue' | 'attendance_mode' | 'status' | 'accepts_exhibitors' | 'accepts_sponsors' | 'edition_url'> & {
    series: Pick<AtlasSeries, 'name' | 'organizer' | 'categories' | 'format'> | null
    missing: string[]
}

const yesNo = (value: boolean | null) => (value === null ? null : value ? 'Yes' : 'No')

export function librarySheets(rows: LibraryExportRow[]): Sheet[] {
    return [{
        name: 'Events',
        columns: [
            { key: 'name', label: 'Event', width: 40 }, { key: 'series', label: 'Series', width: 26 }, { key: 'organizer', label: 'Organizer', width: 26 }, { key: 'year', label: 'Year', width: 8 },
            { key: 'dates', label: 'Dates', width: 26 }, { key: 'start_date', label: 'Start date', width: 12 }, { key: 'end_date', label: 'End date', width: 12 },
            { key: 'city', label: 'City', width: 18 }, { key: 'country', label: 'Country', width: 16 }, { key: 'venue', label: 'Venue', width: 30 }, { key: 'mode', label: 'In person or online', width: 14 },
            { key: 'format', label: 'Format', width: 16 }, { key: 'categories', label: 'Categories', width: 28 }, { key: 'status', label: 'Status', width: 12 },
            { key: 'exhibitors', label: 'Takes exhibitors', width: 12 }, { key: 'sponsors', label: 'Takes sponsors', width: 12 }, { key: 'url', label: 'Website', width: 40 },
            { key: 'missing', label: 'Required details still missing', width: 14 },
        ],
        rows: rows.map((r): Record<string, Cell> => ({
            name: r.name, series: r.series?.name ?? null, organizer: r.series?.organizer ?? null, year: r.year,
            dates: editionDateLabel(r),
            // Exact dates only: a month-level or unannounced date is not written as a day.
            start_date: r.date_precision === 'exact' ? r.start_date : null, end_date: r.date_precision === 'exact' ? r.end_date : null,
            city: r.city, country: r.country, venue: r.venue, mode: r.attendance_mode ? MODE_LABELS[r.attendance_mode] : null,
            format: r.series?.format ? FORMAT_LABELS[r.series.format] : null, categories: (r.series?.categories ?? []).map(categoryLabel).join(', ') || null,
            status: r.status ? STATUS_LABELS[r.status] : null, exhibitors: yesNo(r.accepts_exhibitors), sponsors: yesNo(r.accepts_sponsors), url: r.edition_url,
            missing: r.missing.length || null,
        })),
    }]
}

const MARKDOWN_COLUMNS = ['name', 'organizer', 'dates', 'city', 'country', 'venue', 'mode', 'categories', 'status', 'url']

export function libraryMarkdown(rows: LibraryExportRow[], today: string) {
    const [sheet] = librarySheets(rows)
    const columns = sheet.columns.filter((c) => MARKDOWN_COLUMNS.includes(c.key))
    return ['# Eventra Library', '', `Exported ${today}. ${rows.length} ${rows.length === 1 ? 'edition' : 'editions'}. An empty cell means not known.`, '', sheetToMarkdown({ ...sheet, columns }), ''].join('\n')
}
