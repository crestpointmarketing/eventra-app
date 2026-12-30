import { FIELDS, FIELD_KEYS } from '@/lib/my-events/import'

// What the AI is asked when a tracker spreadsheet is imported: only to say what each
// column holds. It never sees more than the headings and a few example values.

export const COLUMNS_RESPONSE_SCHEMA = {
    type: 'object', additionalProperties: false, required: ['sheets'],
    properties: {
        sheets: {
            type: 'array',
            items: {
                type: 'object', additionalProperties: false, required: ['sheet', 'columns'],
                properties: {
                    sheet: { type: 'integer' },
                    columns: {
                        type: 'array',
                        items: {
                            type: 'object', additionalProperties: false, required: ['index', 'field'],
                            properties: { index: { type: 'integer' }, field: { type: 'string', enum: FIELD_KEYS } },
                        },
                    },
                },
            },
        },
    },
}

export const COLUMNS_SYSTEM_PROMPT = [
    "You label the columns of a company's event tracker spreadsheet. The company records the trade shows and conferences it went to: costs, who went, lodging and results.",
    'For every column of every sheet, choose the one field that describes what the column holds. Judge by the header and the example values together.',
    'Fields:',
    ...FIELD_KEYS.map((key) => `- ${key}: ${FIELDS[key]}`),
    'Rules:',
    '- event_name is the name of the event. A sheet without one cannot be imported: label all its columns ignore.',
    '- cost: a column whose every value is money spent on one kind of thing (booth fee, sponsorship, travel, shipping). Several columns may be cost.',
    '- cost_item + cost_amount: only when each row is a single expense, with one column naming it and another holding the amount.',
    '- A total or subtotal column that adds up other cost columns is ignore, so nothing is counted twice. A budget or estimate is ignore: only money actually spent is a cost.',
    '- attendees holds names of people from the company who went. A head-count, or the size of the event audience, is ignore.',
    '- participation_type says how the company took part (sponsor, exhibitor, attendee, speaker, declined).',
    '- hotel_name is the name of a hotel; lodging_total is what lodging cost.',
    '- leads, meetings, pipeline, rating, go_again, went_well, to_improve and notes are results and lessons after the event.',
    '- Use each field at most once per sheet, except cost and ignore. When unsure, choose ignore.',
].join('\n')

export function describeSheets(sheets: { name: string; headers: string[]; samples: string[][] }[]) {
    return sheets.map((sheet, s) => [
        `Sheet ${s}: "${sheet.name}"`,
        ...sheet.headers.map((header, i) => `  column ${i}: header "${header}" — examples: ${(sheet.samples[i] ?? []).map((v) => `"${v}"`).join(', ') || '(empty)'}`),
    ].join('\n')).join('\n\n')
}
