import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { runAtlasCrawl } from '@/lib/atlas/crawl-worker'

export const maxDuration = 300

/** Hourly: visits the official sites of upcoming editions that are due for a check. */
export async function GET(req: NextRequest) {
    const expected = process.env.CRON_SECRET ? `Bearer ${process.env.CRON_SECRET}` : ''
    const actual = req.headers.get('authorization') ?? ''
    if (!expected || Buffer.byteLength(actual) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    try {
        const results = await runAtlasCrawl()
        return NextResponse.json({ ok: true, editions: results.length, failed: results.filter((r) => r.error).length })
    } catch {
        return NextResponse.json({ error: 'Atlas crawler unavailable' }, { status: 503 })
    }
}
