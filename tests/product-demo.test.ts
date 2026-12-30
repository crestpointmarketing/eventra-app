import test from 'node:test'
import assert from 'node:assert/strict'
import { DEMO_EVIDENCE, DEMO_LEADS, DEMO_RESULTS, DEMO_SCENES, DEMO_YEARS, costPerLead, demoSeconds, demoTotals, leadTier, tripTotal } from '../src/lib/marketing/demo-script'

test('the home page demo is five short scenes, each with one sentence to say', () => {
    assert.deepEqual(DEMO_SCENES.map((s) => s.id), ['discover', 'history', 'import', 'trip', 'leads'])
    assert.equal(demoSeconds(), 40)
    assert.equal(new Set(DEMO_SCENES.map((s) => s.label)).size, DEMO_SCENES.length)
    for (const scene of DEMO_SCENES) {
        assert.ok(scene.seconds >= 6 && scene.seconds <= 10, `${scene.id} is long enough to read and short enough to watch`)
        assert.ok(scene.caption.length <= 110 && /[.!]$/.test(scene.caption), `${scene.id} caption fits two lines`)
    }
})

test('the figures the demo shows add up', () => {
    // Totals and cost per lead are worked out from the rows, as the product does.
    assert.deepEqual(demoTotals(), { years: 3, total: '$76,150', people: 9, rating: '4.3' })
    assert.deepEqual(DEMO_YEARS.map(costPerLead), ['$274', '$300', '$333'])
    assert.equal(tripTotal(), '$1,580')
    // The newest year first, like the history page.
    assert.deepEqual(DEMO_YEARS.map((y) => y.year), [2026, 2025, 2024])
    // The import scene reads the same lead count the history scene shows, in the document's own words.
    const leads = DEMO_EVIDENCE.find((e) => e.label === 'Leads')!
    assert.equal(leads.value, String(DEMO_YEARS[0].leads))
    for (const item of DEMO_EVIDENCE) assert.ok(item.quote.includes(item.value.split(',')[0].replace(' USD', '').trim()) || item.label === 'Went', `${item.label} is in its quote`)
    // The tiers are the product's: 80 and over is hot.
    assert.deepEqual(DEMO_LEADS.map((l) => leadTier(l.score)), ['Hot', 'Warm', 'Cold'])
    assert.equal(DEMO_RESULTS.filter((r) => r.verified).length, 2)
})
