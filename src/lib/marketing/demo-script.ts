// The script of the product demo on the home page: what each scene shows and says, and the
// example figures in it. Everything here is made up (company, events, people); the figures
// that depend on others (totals, cost per lead) are worked out, so the demo cannot show
// numbers that do not add up.

export type DemoSceneId = 'discover' | 'history' | 'import' | 'trip' | 'leads'
export interface DemoScene {
    id: DemoSceneId
    /** Shown under its part of the progress bar. */
    label: string
    /** One sentence, shown while the scene plays. */
    caption: string
    seconds: number
}

export const DEMO_SCENES: DemoScene[] = [
    { id: 'discover', label: 'Discover', seconds: 8, caption: 'Describe the events you are looking for. Each result is checked against its official site.' },
    { id: 'history', label: 'My Events', seconds: 8, caption: 'Every event keeps its history: who went, what it cost and what came back.' },
    { id: 'import', label: 'Import', seconds: 8, caption: 'Bring in past records from spreadsheets and documents. Each value shows the words it came from.' },
    { id: 'trip', label: 'Trips', seconds: 8, caption: 'Plan the trip and get it approved. The traveler joins the event’s record.' },
    { id: 'leads', label: 'Leads', seconds: 8, caption: 'Score the leads you bring home and draft the follow-up.' },
]
export const demoSeconds = (scenes: DemoScene[] = DEMO_SCENES) => scenes.reduce((sum, s) => sum + s.seconds, 0)

export const DEMO_EVENT = 'Meridian Data Center Expo'
export const DEMO_SEARCH = 'AI infrastructure events in North America, 2027'
export const DEMO_RESULTS = [
    { name: 'Northlight AI Infrastructure Summit', when: 'Mar 9–11, 2027', where: 'Austin, TX', verified: true },
    { name: DEMO_EVENT, when: 'May 18–20, 2027', where: 'Chicago, IL', verified: true },
    { name: 'Cobalt Cloud & Edge Forum', when: 'September 2027', where: 'Toronto, ON', verified: false },
]

export interface DemoYear { year: number; when: string; where: string; took: 'Exhibitor' | 'Attendee'; people: number; costMinor: number; leads: number; rating: number }
export const DEMO_YEARS: DemoYear[] = [
    { year: 2026, when: 'May 19–21', where: 'Chicago, IL', took: 'Exhibitor', people: 4, costMinor: 3_890_000, leads: 142, rating: 5 },
    { year: 2025, when: 'May 13–15', where: 'Chicago, IL', took: 'Exhibitor', people: 3, costMinor: 3_125_000, leads: 104, rating: 4 },
    { year: 2024, when: 'May 14–16', where: 'Dallas, TX', took: 'Attendee', people: 2, costMinor: 600_000, leads: 18, rating: 4 },
]
export const usd = (minor: number) => `$${Math.round(minor / 100).toLocaleString('en-US')}`
export const costPerLead = (row: Pick<DemoYear, 'costMinor' | 'leads'>) => usd(row.costMinor / row.leads)
export function demoTotals(rows: DemoYear[] = DEMO_YEARS) {
    return {
        years: rows.length,
        total: usd(rows.reduce((sum, r) => sum + r.costMinor, 0)),
        people: rows.reduce((sum, r) => sum + r.people, 0),
        rating: (rows.reduce((sum, r) => sum + r.rating, 0) / rows.length).toFixed(1),
    }
}

/** What the import scene reads from its document, each value with the words that state it. */
export const DEMO_EVIDENCE = [
    { label: 'Cost: Exhibit space', value: '18,500.00 USD', quote: 'Exhibit space rental (10x20) USD 18,500.00', page: 2 },
    { label: 'Went', value: 'Ana Li, Bo Chen', quote: 'Team on site: Ana Li and Bo Chen.', page: 1 },
    { label: 'Leads', value: String(DEMO_YEARS[0].leads), quote: `We scanned ${DEMO_YEARS[0].leads} leads at the booth`, page: 1 },
]

export const DEMO_TRIP = { traveler: 'Ana Li', route: 'Dallas (DFW) → Chicago (ORD)', dates: 'May 17–21, 2027', flightMinor: 42_000, nights: 4, hotelMinor: 116_000 }
export const tripTotal = (trip = DEMO_TRIP) => usd(trip.flightMinor + trip.hotelMinor)

export const DEMO_LEADS = [
    { name: 'Priya Nair', role: 'Head of Infrastructure, Lumen Grid', score: 92 },
    { name: 'Marcus Hale', role: 'CTO, Fernway Systems', score: 74 },
    { name: 'Elena Rossi', role: 'Operations Director, Quarry Labs', score: 41 },
]
export const leadTier = (score: number) => (score >= 80 ? 'Hot' : score >= 60 ? 'Warm' : 'Cold')
