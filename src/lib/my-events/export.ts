import { PARTICIPATION_LABELS, PAYMENT_LABELS, STAGE_LABELS, editionDateLabel, editionLocationLabel } from '@/lib/atlas/types'
import { formatMinor } from '@/lib/trips/plan'
import { sheetToMarkdown, type Cell, type Column, type Sheet } from '@/lib/export-tables'
import {
    ATTENDEE_STATUS_LABELS,
    GO_AGAIN_LABELS,
    ROLE_LABELS,
    editionSummary,
    moneyLabel,
    newestFirst,
    seriesSummary,
    stayNights,
    type HistorySeries,
    type Money,
} from './history'

// What My Events exports: the company's own record, for the events and years on
// screen. Demo rows are left out unless asked for, so placeholders do not leave
// the app looking like real history.

export interface HistoryExportOptions { includeDemo: boolean }

/** The same data without placeholder rows. Totals are then worked out from real rows only. */
export function withoutDemo(series: HistorySeries[]): HistorySeries[] {
    return series.map((s) => ({
        ...s,
        editions: s.editions.map((e) => e.participation ? {
            ...e,
            participation: {
                ...e.participation,
                costs: e.participation.costs.filter((c) => !c.is_demo),
                attendees: e.participation.attendees.filter((a) => !a.is_demo).map((a) => ({ ...a, stays: a.stays.filter((st) => !st.is_demo) })),
                review: e.participation.review?.is_demo ? null : e.participation.review,
            },
        } : e),
    }))
}

export function hasDemo(series: HistorySeries[]) {
    return series.some((s) => s.editions.some((e) => editionSummary(e).hasDemo))
}

const major = (minor: number | null) => (minor === null ? null : minor / 100)
/** One currency → a number Excel can add up. Several → the amounts written out. None → empty. */
function amount(money: Money): { value: Cell; currency: Cell } {
    if (money.length === 0) return { value: null, currency: null }
    if (money.length === 1) return { value: money[0].minor / 100, currency: money[0].currency }
    return { value: moneyLabel(money), currency: 'mixed' }
}

type Row = Record<string, Cell>

export function historySheets(input: HistorySeries[], options: HistoryExportOptions): Sheet[] {
    const series = options.includeDemo ? input : withoutDemo(input)
    const mark = (flag: boolean): Row => (options.includeDemo ? { demo: flag ? 'yes' : null } : {})
    const years: Row[] = [], costs: Row[] = [], people: Row[] = [], stays: Row[] = [], reviews: Row[] = []
    for (const s of series) {
        for (const e of newestFirst(s.editions)) {
            const p = e.participation
            const sum = editionSummary(e)
            const total = amount(sum.total)
            years.push({
                event: s.name, organizer: s.organizer, year: e.year, dates: editionDateLabel(e), location: editionLocationLabel(e),
                participation: p ? PARTICIPATION_LABELS[p.participation_type] : 'Not tracked', stage: p ? STAGE_LABELS[p.stage] : null,
                owners: p?.owner_names ?? null, package: p?.package_name ?? null, booth: p?.booth_number ?? null,
                people: sum.tookPart ? sum.people : null, nights: sum.tookPart ? sum.nights : null,
                fees: amount(sum.fees).value, lodging: amount(sum.lodging).value, total: total.value, currency: total.currency,
                unknown: sum.unknownAmounts || null,
                leads: sum.leads, meetings: p?.review?.meetings_held ?? null, cost_per_lead: major(sum.costPerLead?.minor ?? null),
                rating: sum.rating, go_again: sum.goAgain ? GO_AGAIN_LABELS[sum.goAgain] : null,
                decision_notes: p?.decision_notes ?? null, outcome: p?.outcome ?? null,
                ...mark(sum.hasDemo),
            })
            if (!p) continue
            for (const c of p.costs) costs.push({ event: s.name, year: e.year, item: c.item, vendor: c.vendor, amount: c.amount, currency: c.currency, payment: PAYMENT_LABELS[c.payment_status], ...mark(c.is_demo) })
            for (const a of p.attendees) {
                people.push({ event: s.name, year: e.year, name: a.name, role: ROLE_LABELS[a.role], status: ATTENDEE_STATUS_LABELS[a.status], notes: a.notes, ...mark(a.is_demo) })
                for (const st of a.stays) stays.push({
                    event: s.name, year: e.year, person: a.name, hotel: st.hotel_name, check_in: st.check_in, check_out: st.check_out, nights: stayNights(st),
                    occupants: st.occupants, nightly: major(st.nightly_rate_minor), total: major(st.total_minor), currency: st.currency, confirmation: st.confirmation_number, notes: st.notes,
                    ...mark(st.is_demo),
                })
            }
            const r = p.review
            if (r) reviews.push({
                event: s.name, year: e.year, rating: r.rating, go_again: r.go_again ? GO_AGAIN_LABELS[r.go_again] : null, leads: r.leads_captured, meetings: r.meetings_held,
                pipeline: major(r.pipeline_minor), currency: r.pipeline_minor === null ? null : r.currency, went_well: r.went_well, to_improve: r.to_improve, summary: r.summary,
                ...mark(r.is_demo),
            })
        }
    }
    const flag: Column[] = options.includeDemo ? [{ key: 'demo', label: 'Demo data', width: 11 }] : []
    const event: Column = { key: 'event', label: 'Event', width: 34 }
    const year: Column = { key: 'year', label: 'Year', width: 8 }
    const currency: Column = { key: 'currency', label: 'Currency', width: 10 }
    return [
        { name: 'By year', rows: years, columns: [
            event, { key: 'organizer', label: 'Organizer', width: 24 }, year, { key: 'dates', label: 'Dates', width: 24 }, { key: 'location', label: 'Location', width: 24 },
            { key: 'participation', label: 'We', width: 14 }, { key: 'stage', label: 'Stage', width: 14 }, { key: 'owners', label: 'Owners', width: 24 },
            { key: 'package', label: 'Package', width: 22 }, { key: 'booth', label: 'Booth', width: 10 }, { key: 'people', label: 'People', width: 9 }, { key: 'nights', label: 'Hotel nights', width: 12 },
            { key: 'fees', label: 'Costs', width: 14, money: true }, { key: 'lodging', label: 'Lodging', width: 14, money: true }, { key: 'total', label: 'Total recorded', width: 16, money: true }, currency,
            { key: 'unknown', label: 'Stays without an amount', width: 14 }, { key: 'leads', label: 'Leads', width: 9 }, { key: 'meetings', label: 'Meetings', width: 10 },
            { key: 'cost_per_lead', label: 'Cost per lead', width: 14, money: true }, { key: 'rating', label: 'Rating (1-5)', width: 11 }, { key: 'go_again', label: 'Next year', width: 16 },
            { key: 'decision_notes', label: 'Decision notes', width: 40 }, { key: 'outcome', label: 'Outcome', width: 40 }, ...flag,
        ] },
        { name: 'Costs', rows: costs, columns: [event, year, { key: 'item', label: 'Item', width: 36 }, { key: 'vendor', label: 'Vendor', width: 24 }, { key: 'amount', label: 'Amount', width: 14, money: true }, currency, { key: 'payment', label: 'Payment', width: 14 }, ...flag] },
        { name: 'People', rows: people, columns: [event, year, { key: 'name', label: 'Name', width: 26 }, { key: 'role', label: 'Role', width: 14 }, { key: 'status', label: 'Status', width: 14 }, { key: 'notes', label: 'Notes', width: 40 }, ...flag] },
        { name: 'Lodging', rows: stays, columns: [
            event, year, { key: 'person', label: 'Person', width: 26 }, { key: 'hotel', label: 'Hotel', width: 30 }, { key: 'check_in', label: 'Check-in', width: 12 }, { key: 'check_out', label: 'Check-out', width: 12 },
            { key: 'nights', label: 'Nights', width: 8 }, { key: 'occupants', label: 'People in room', width: 10 }, { key: 'nightly', label: 'Rate per night', width: 14, money: true }, { key: 'total', label: 'Total paid', width: 14, money: true },
            currency, { key: 'confirmation', label: 'Confirmation', width: 18 }, { key: 'notes', label: 'Notes', width: 36 }, ...flag,
        ] },
        { name: 'Reviews', rows: reviews, columns: [
            event, year, { key: 'rating', label: 'Rating (1-5)', width: 11 }, { key: 'go_again', label: 'Next year', width: 16 }, { key: 'leads', label: 'Leads', width: 9 }, { key: 'meetings', label: 'Meetings', width: 10 },
            { key: 'pipeline', label: 'Pipeline created', width: 16, money: true }, currency,
            { key: 'went_well', label: 'What went well', width: 44 }, { key: 'to_improve', label: 'What to do differently', width: 44 }, { key: 'summary', label: 'Summary', width: 44 }, ...flag,
        ] },
    ]
}

const line = (label: string, value: string | number | null | undefined | false) => (value === null || value === undefined || value === '' || value === false ? null : `- **${label}:** ${String(value).replace(/\r?\n/g, ' ')}`)
const lines = (...items: (string | null)[]) => items.filter((l): l is string => !!l)

/** A readable report: one section per event, one subsection per year. */
export function historyMarkdown(input: HistorySeries[], options: HistoryExportOptions, today: string) {
    const series = options.includeDemo ? input : withoutDemo(input)
    const tag = (flag: boolean) => (options.includeDemo && flag ? ' *(demo)*' : '')
    const out: string[] = ['# My Events: history by event', '', `Exported ${today}. ${series.length} ${series.length === 1 ? 'event' : 'events'}. Amounts are as recorded; anything not shown is not known.`]
    if (options.includeDemo && hasDemo(series)) out.push('', '> Entries marked *(demo)* are placeholders, not real records.')
    for (const s of series) {
        const sum = seriesSummary(s, today)
        const total = moneyLabel(sum.total)
        out.push('', `## ${s.name}`, '', ...lines(
            line('Organizer', s.organizer),
            line('Years taken part', sum.years.length ? [...sum.years].reverse().join(', ') : 'None'),
            line('Total recorded', total && `${total}${sum.unknownAmounts ? ` (plus ${sum.unknownAmounts} ${sum.unknownAmounts === 1 ? 'stay' : 'stays'} without an amount)` : ''}`),
            line('People sent, all years', sum.years.length ? sum.people : null),
            line('Average rating', sum.averageRating === null ? null : `${sum.averageRating} / 5`),
        ))
        for (const e of newestFirst(s.editions)) {
            const p = e.participation
            const es = editionSummary(e)
            out.push('', `### ${e.year}: ${p ? PARTICIPATION_LABELS[p.participation_type] : 'Not tracked'}`, '', ...lines(
                line('When and where', `${editionDateLabel(e)} · ${editionLocationLabel(e)}`),
                line('Stage', p && STAGE_LABELS[p.stage]),
                line('Owners', p?.owner_names),
                line('Package', [p?.package_name, p?.booth_number && `Booth ${p.booth_number}`].filter(Boolean).join(' · ')),
                line('Decision notes', p?.decision_notes),
                line('Outcome', p?.outcome),
                line('Total recorded', moneyLabel(es.total)),
                line('Not in the total', es.unknownAmounts > 0 && `${es.unknownAmounts} ${es.unknownAmounts === 1 ? 'stay' : 'stays'} without an amount`),
            ))
            if (!p) continue
            if (p.costs.length) {
                out.push('', '**Costs**', '', sheetToMarkdown({
                    name: 'Costs',
                    columns: [{ key: 'item', label: 'Item' }, { key: 'vendor', label: 'Vendor' }, { key: 'amount', label: 'Amount' }, { key: 'payment', label: 'Payment' }],
                    rows: p.costs.map((c) => ({ item: `${c.item}${tag(c.is_demo)}`, vendor: c.vendor, amount: formatMinor(Math.round(c.amount * 100), c.currency), payment: PAYMENT_LABELS[c.payment_status] })),
                }))
            }
            if (p.attendees.length) {
                out.push('', '**People and lodging**', '')
                for (const a of p.attendees) {
                    out.push(`- ${a.name}${tag(a.is_demo)}: ${ROLE_LABELS[a.role]}, ${ATTENDEE_STATUS_LABELS[a.status].toLowerCase()}`)
                    for (const st of a.stays) {
                        const nights = stayNights(st)
                        const parts = [st.check_in && st.check_out ? `${st.check_in} to ${st.check_out}` : 'dates unknown', nights !== null && `${nights} ${nights === 1 ? 'night' : 'nights'}`, st.total_minor === null ? 'amount unknown' : formatMinor(st.total_minor, st.currency)]
                        out.push(`  - ${st.hotel_name}${tag(st.is_demo)}: ${parts.filter(Boolean).join(', ')}`)
                    }
                }
            }
            const r = p.review
            if (r) {
                out.push('', `**Review**${tag(r.is_demo)}`, '', ...lines(
                    line('Rating', r.rating === null ? null : `${r.rating} / 5`), line('Next year', r.go_again && GO_AGAIN_LABELS[r.go_again]),
                    line('Leads', r.leads_captured), line('Meetings', r.meetings_held), line('Pipeline created', r.pipeline_minor === null ? null : formatMinor(r.pipeline_minor, r.currency)),
                    line('Cost per lead', es.costPerLead && formatMinor(es.costPerLead.minor, es.costPerLead.currency)),
                    line('Summary', r.summary), line('What went well', r.went_well), line('What to do differently', r.to_improve),
                ))
            }
        }
    }
    return out.join('\n') + '\n'
}
