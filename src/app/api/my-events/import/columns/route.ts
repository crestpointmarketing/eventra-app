import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { guardAI } from '@/lib/api/guard'
import { trackedChatCompletion } from '@/lib/ai/openai-service'
import { cleanColumnMap, type ColumnMap } from '@/lib/my-events/import'
import { COLUMNS_RESPONSE_SCHEMA, COLUMNS_SYSTEM_PROMPT, describeSheets } from '@/lib/my-events/import-prompt'

export const maxDuration = 60

// Says what each column of a tracker spreadsheet holds, from its header and a few example
// values. The model only labels columns; every value that is imported later is read from
// the cells by code, so the model cannot add or change a number, a name or a date.

const bodySchema = z.object({
    sheets: z.array(z.object({
        name: z.string().max(120),
        headers: z.array(z.string().max(200)).max(80),
        samples: z.array(z.array(z.string().max(80)).max(5)).max(80),
    })).min(1).max(12),
})

export async function POST(request: NextRequest) {
    const denied = await guardAI(request)
    if (denied) return denied
    const body = bodySchema.safeParse(await request.json().catch(() => null))
    if (!body.success) return NextResponse.json({ error: 'The file layout could not be read.' }, { status: 400 })

    const described = describeSheets(body.data.sheets)

    let response
    try {
        response = await trackedChatCompletion({
            model: 'gpt-4o-mini',
            temperature: 0,
            response_format: { type: 'json_schema', json_schema: { name: 'tracker_columns', strict: true, schema: COLUMNS_RESPONSE_SCHEMA } },
            max_tokens: 4000,
            messages: [{ role: 'system', content: COLUMNS_SYSTEM_PROMPT }, { role: 'user', content: described }],
        }, { feature: 'document_extraction', maxTokensCap: 4000 })
    } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : 'The AI service is unavailable.' }, { status: 503 })
    }
    let raw: { sheets?: { sheet: number; columns: { index: number; field: string }[] }[] } | null
    try { raw = JSON.parse(response.choices[0]?.message?.content ?? '') } catch { raw = null }
    if (!raw?.sheets) return NextResponse.json({ error: 'The AI returned an unusable answer.' }, { status: 502 })

    const columns: ColumnMap[] = body.data.sheets.map((sheet, s) => {
        const answer = raw.sheets!.find((x) => x.sheet === s)
        return cleanColumnMap(Object.fromEntries((answer?.columns ?? []).map((c) => [c.index, c.field])), sheet.headers.length)
    })
    return NextResponse.json({ columns })
}
