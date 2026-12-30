'use client'

import { createContext, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { MotionConfig, motion, useReducedMotion } from 'framer-motion'
import {
    BarChart3, CalendarDays, CalendarRange, Check, FileText, Library, ListChecks, Mail, MapPin, Pause, Plane, Play, RotateCcw, Search, ShieldCheck,
    Sparkles, Star, Upload, Users,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
    DEMO_EVENT, DEMO_EVIDENCE, DEMO_LEADS, DEMO_RESULTS, DEMO_SCENES, DEMO_SEARCH, DEMO_TRIP, DEMO_YEARS, costPerLead, demoSeconds, demoTotals, leadTier,
    tripTotal, usd, type DemoSceneId,
} from '@/lib/marketing/demo-script'

// The product demo on the home page. It plays like a video (play, pause, jump to a part,
// replay) but is drawn by the page itself: a picture of the product at a fixed size, scaled to
// the space it is given, so it stays sharp, follows light and dark mode and needs no video
// file. What it shows are the product's real screens with made-up data, and it says so.

const STAGE = { width: 832, height: 468 }
const TICK = 100

/** True when a scene is shown as a still picture (the poster), with nothing moving. */
const Still = createContext(false)

/** Becomes true `seconds` into the scene. */
function useAfter(seconds: number) {
    const still = useContext(Still)
    const [reached, setReached] = useState(still)
    useEffect(() => {
        if (still) return
        const timer = setTimeout(() => setReached(true), seconds * 1000)
        return () => clearTimeout(timer)
    }, [seconds, still])
    return reached
}

function Rise({ at = 0, className, children }: { at?: number; className?: string; children: ReactNode }) {
    const still = useContext(Still)
    return (
        <motion.div className={className} initial={still ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, delay: at, ease: 'easeOut' }}>
            {children}
        </motion.div>
    )
}

/** Text that is typed out, starting `at` seconds into the scene. */
function Typed({ text, at = 0, speed = 30 }: { text: string; at?: number; speed?: number }) {
    const still = useContext(Still)
    const reduced = useReducedMotion()
    const whole = still || !!reduced
    const [shown, setShown] = useState(0)
    useEffect(() => {
        if (whole) return
        let typing: ReturnType<typeof setInterval> | undefined
        const start = setTimeout(() => {
            typing = setInterval(() => setShown((n) => { if (n >= text.length) clearInterval(typing); return Math.min(n + 1, text.length) }), speed)
        }, at * 1000)
        return () => { clearTimeout(start); clearInterval(typing) }
    }, [text, at, speed, whole])
    const count = whole ? text.length : shown
    return <>{text.slice(0, count)}{count < text.length && <span className="ml-px inline-block h-[1em] w-px translate-y-[2px] animate-pulse bg-foreground" />}</>
}

const NAV: { label: string; icon: typeof Search }[] = [
    { label: 'Discover', icon: Search }, { label: 'My Events', icon: CalendarRange }, { label: 'Eventra Library', icon: Library }, { label: 'Trips', icon: Plane },
    { label: 'Leads', icon: Users }, { label: 'Tasks', icon: ListChecks }, { label: 'Reports', icon: BarChart3 },
]

/** The product's window: its sidebar, with the current section marked, and the page beside it. */
function Window({ section, children }: { section: string; children: ReactNode }) {
    return (
        <div className="flex h-full w-full bg-background text-[13px] leading-5 text-foreground">
            <div className="flex w-[158px] shrink-0 flex-col gap-0.5 border-r border-border bg-muted/50 px-2.5 py-4">
                <p className="mb-3 px-2 text-[15px] font-semibold tracking-tight">Eventra</p>
                {NAV.map(({ label, icon: Icon }) => (
                    <p key={label} className={cn('flex items-center gap-2 rounded-lg px-2 py-1.5', label === section ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground')}>
                        <Icon className="h-3.5 w-3.5" />{label}
                    </p>
                ))}
            </div>
            <div className="min-w-0 flex-1 px-6 py-5">{children}</div>
        </div>
    )
}

const pill = 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium'
const card = 'rounded-xl border border-border bg-card'

function Discover() {
    const searching = useAfter(1.9)
    const found = useAfter(2.7)
    const added = useAfter(5.8)
    return (
        <Window section="Discover">
            <Rise><h3 className="text-[19px] font-semibold tracking-tight">Discover events</h3></Rise>
            <Rise at={0.15} className={cn(card, 'mt-3 flex items-center gap-2 px-3 py-2.5')}>
                <Search className="h-4 w-4 text-muted-foreground" />
                <p className="flex-1"><Typed text={DEMO_SEARCH} at={0.4} /></p>
                <span className="rounded-lg bg-primary px-3 py-1 text-[12px] font-medium text-primary-foreground">Search</span>
            </Rise>
            <p className="mt-3 h-5 text-[12px] text-muted-foreground">
                {found ? `${DEMO_RESULTS.length} of 38 events shown, the Eventra Library first` : searching ? 'Searching the web and the Eventra Library…' : ''}
            </p>
            <div className="mt-1 space-y-2.5">
                {found && DEMO_RESULTS.map((event, i) => (
                    <Rise key={event.name} at={i * 0.45} className={cn(card, 'flex items-center justify-between gap-4 px-4 py-3')}>
                        <div className="min-w-0">
                            <p className="font-medium">{event.name}</p>
                            <p className="mt-0.5 flex items-center gap-3 text-[12px] text-muted-foreground">
                                <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />{event.when}</span>
                                <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{event.where}</span>
                            </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                            {event.verified
                                ? <span className={cn(pill, 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200')}><ShieldCheck className="h-3 w-3" />Official site checked</span>
                                : <span className={cn(pill, 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200')}>Dates not announced</span>}
                            {i === 1 && (added
                                ? <span className={cn(pill, 'border border-border py-1')}><Check className="h-3 w-3" />In My Events</span>
                                : <span className="rounded-lg bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground">Add to My Events</span>)}
                        </div>
                    </Rise>
                ))}
            </div>
        </Window>
    )
}

function History() {
    const totals = demoTotals()
    const stats = [['Years taken part', String(totals.years)], ['Total recorded', totals.total], ['People sent, all years', String(totals.people)], ['Average rating', totals.rating]]
    return (
        <Window section="My Events">
            <Rise><p className="text-[12px] text-muted-foreground">← My Events</p><h3 className="text-[19px] font-semibold tracking-tight">{DEMO_EVENT}</h3></Rise>
            <div className="mt-3 grid grid-cols-4 gap-2.5">
                {stats.map(([label, value], i) => (
                    <Rise key={label} at={0.3 + i * 0.15} className={cn(card, 'px-3 py-2.5')}>
                        <p className="text-[11px] text-muted-foreground">{label}</p>
                        <p className="mt-0.5 flex items-center gap-1 text-[16px] font-semibold">{label === 'Average rating' && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}{value}</p>
                    </Rise>
                ))}
            </div>
            <Rise at={1.1} className={cn(card, 'mt-3 overflow-hidden')}>
                <div className="grid grid-cols-[44px_2.3fr_1fr_0.6fr_1.2fr_0.6fr_1.1fr_0.6fr] border-b border-border px-4 py-2 text-[11px] text-muted-foreground">
                    <span>Year</span><span>When and where</span><span>We</span><span className="text-right">People</span><span className="text-right">Total recorded</span><span className="text-right">Leads</span><span className="text-right">Cost per lead</span><span className="text-right">Rating</span>
                </div>
                {DEMO_YEARS.map((row, i) => (
                    <Rise key={row.year} at={1.5 + i * 0.5} className="grid grid-cols-[44px_2.3fr_1fr_0.6fr_1.2fr_0.6fr_1.1fr_0.6fr] items-center border-b border-border/60 px-4 py-2.5 last:border-0">
                        <span className="font-semibold tabular-nums">{row.year}</span>
                        <span className="whitespace-nowrap text-muted-foreground">{row.when} · {row.where}</span>
                        <span><span className={cn(pill, row.took === 'Exhibitor' ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200' : 'bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-200')}>{row.took}</span></span>
                        <span className="text-right tabular-nums">{row.people}</span>
                        <span className="text-right tabular-nums">{usd(row.costMinor)}</span>
                        <span className="text-right tabular-nums">{row.leads}</span>
                        <span className="text-right tabular-nums">{costPerLead(row)}</span>
                        <span className="flex items-center justify-end gap-1 tabular-nums"><Star className="h-3 w-3 fill-amber-400 text-amber-400" />{row.rating}</span>
                    </Rise>
                ))}
            </Rise>
            <Rise at={3.8} className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-2.5 dark:border-indigo-900 dark:bg-indigo-950/40">
                <p className="text-[12px] font-semibold">What you said after {DEMO_YEARS[0].year}</p>
                <p className="mt-0.5"><span className="font-medium">Go again.</span> <span className="text-muted-foreground">Next time:</span> book the corner booth earlier.</p>
            </Rise>
        </Window>
    )
}

function Import() {
    const read = useAfter(1.9)
    const imported = useAfter(6)
    return (
        <Window section="My Events">
            <Rise><p className="text-[12px] text-muted-foreground">← My Events</p><h3 className="text-[19px] font-semibold tracking-tight">Import event history</h3></Rise>
            <div className="mt-3 grid grid-cols-[230px_1fr] gap-4">
                <Rise at={0.2} className={cn(card, 'self-start border-dashed px-4 py-5 text-center')}>
                    <Upload className="mx-auto h-5 w-5 text-muted-foreground" />
                    <p className="mt-2 inline-flex items-center gap-1.5 font-medium"><FileText className="h-3.5 w-3.5" />post-show-report.pdf</p>
                    <p className="mt-1 text-[12px] text-muted-foreground">{read ? 'Read. Nothing is stored.' : 'Reading the document…'}</p>
                    {read && <Rise at={2.4} className="mt-3 rounded-lg bg-muted px-2.5 py-1.5 text-left text-[11px] text-muted-foreground">2 proposed values were left out: the words quoted did not support them.</Rise>}
                </Rise>
                <div>
                    {read && (
                        <>
                            <Rise className="flex items-center justify-between">
                                <p className="font-medium">{DEMO_EVENT} {DEMO_YEARS[0].year}</p>
                                <span className={cn(pill, 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200')}>Exhibitor</span>
                            </Rise>
                            <p className="mt-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">What the document says</p>
                            <div className="mt-1.5 space-y-2">
                                {DEMO_EVIDENCE.map((item, i) => (
                                    <Rise key={item.label} at={0.3 + i * 0.65} className={cn(card, 'px-3.5 py-2.5')}>
                                        <p><span className="font-medium">{item.label}:</span> {item.value}</p>
                                        <p className="text-[12px] text-muted-foreground">“{item.quote}” — page {item.page}</p>
                                    </Rise>
                                ))}
                            </div>
                            <Rise at={2.6} className="mt-3 flex items-center justify-end gap-3">
                                {imported && <span className="whitespace-nowrap text-[12px] text-muted-foreground">Nothing was overwritten.</span>}
                                {imported
                                    ? <span className={cn(pill, 'whitespace-nowrap bg-emerald-50 px-3 py-1.5 text-[12px] text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200')}><Check className="h-3.5 w-3.5" />Imported · Undo</span>
                                    : <span className="rounded-lg bg-primary px-3 py-1.5 text-[12px] font-medium text-primary-foreground">Import 1 event</span>}
                            </Rise>
                        </>
                    )}
                </div>
            </div>
        </Window>
    )
}

function Trip() {
    const submitted = useAfter(2.9)
    const approved = useAfter(4.5)
    const steps = [['Planned', true], ['Submitted', submitted], ['Approved', approved]] as const
    return (
        <Window section="Trips">
            <Rise><p className="text-[12px] text-muted-foreground">← Trips</p><h3 className="text-[19px] font-semibold tracking-tight">Trip to {DEMO_EVENT} 2027</h3></Rise>
            <Rise at={0.2} className={cn(card, 'mt-3 px-5 py-4')}>
                <div className="flex items-center justify-between">
                    <p><span className="font-medium">{DEMO_TRIP.traveler}</span> <span className="text-muted-foreground">· {DEMO_TRIP.dates}</span></p>
                    <div className="flex items-center gap-1.5">
                        {steps.map(([label, done], i) => (
                            <span key={label} className="flex items-center gap-1.5">
                                {i > 0 && <span className={cn('h-px w-5', done ? 'bg-emerald-500' : 'bg-border')} />}
                                <span className={cn(pill, 'transition-colors duration-500', done ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'border border-dashed border-border text-muted-foreground')}>
                                    {done && <Check className="h-3 w-3" />}{label}
                                </span>
                            </span>
                        ))}
                    </div>
                </div>
                <div className="mt-3 divide-y divide-border/60">
                    <Rise at={0.8} className="flex items-center justify-between py-2.5">
                        <span className="inline-flex items-center gap-2"><Plane className="h-3.5 w-3.5 text-muted-foreground" />{DEMO_TRIP.route}</span>
                        <span className="tabular-nums">{usd(DEMO_TRIP.flightMinor)} <span className="text-[12px] text-muted-foreground">estimate</span></span>
                    </Rise>
                    <Rise at={1.3} className="flex items-center justify-between py-2.5">
                        <span className="inline-flex items-center gap-2"><MapPin className="h-3.5 w-3.5 text-muted-foreground" />Hotel, {DEMO_TRIP.nights} nights</span>
                        <span className="tabular-nums">{usd(DEMO_TRIP.hotelMinor)} <span className="text-[12px] text-muted-foreground">estimate</span></span>
                    </Rise>
                    <Rise at={1.9} className="flex items-center justify-between py-2.5 font-semibold">
                        <span>Planned total</span><span className="tabular-nums">{tripTotal()}</span>
                    </Rise>
                </div>
            </Rise>
            {approved && (
                <Rise at={1} className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
                    <Check className="h-4 w-4" />{DEMO_TRIP.traveler} is on the 2027 record of {DEMO_EVENT}.
                </Rise>
            )}
        </Window>
    )
}

function Leads() {
    const scored = useAfter(1.8)
    const drafting = useAfter(3.4)
    return (
        <Window section="Leads">
            <Rise><h3 className="text-[19px] font-semibold tracking-tight">Leads from {DEMO_EVENT} {DEMO_YEARS[0].year}</h3></Rise>
            <div className="mt-3 grid grid-cols-[1.15fr_1fr] gap-4">
                <div className="space-y-2">
                    {DEMO_LEADS.map((lead, i) => {
                        const tier = leadTier(lead.score)
                        return (
                            <Rise key={lead.name} at={0.3 + i * 0.35} className={cn(card, 'flex items-center justify-between gap-3 px-3.5 py-2.5')}>
                                <div className="min-w-0">
                                    <p className="font-medium">{lead.name}</p>
                                    <p className="truncate text-[12px] text-muted-foreground">{lead.role}</p>
                                </div>
                                {scored && (
                                    <Rise at={i * 0.3} className="shrink-0">
                                        <span className={cn(pill, tier === 'Hot' ? 'bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-200' : tier === 'Warm' ? 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200' : 'bg-muted text-muted-foreground')}>
                                            <Sparkles className="h-3 w-3" />{lead.score} · {tier}
                                        </span>
                                    </Rise>
                                )}
                            </Rise>
                        )
                    })}
                </div>
                {drafting && (
                    <Rise className={cn(card, 'px-4 py-3')}>
                        <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground"><Mail className="h-3.5 w-3.5" />Follow-up draft to {DEMO_LEADS[0].name}</p>
                        <p className="mt-2 font-medium"><Typed text="Following up from Meridian" at={0.4} /></p>
                        <p className="mt-1.5 text-muted-foreground"><Typed text="Hi Priya, thanks for stopping by our booth on Wednesday. You asked how we handle power planning across sites; here is the short overview I promised." at={1.2} speed={10} /></p>
                        <Rise at={3} className="mt-3 flex justify-end"><span className="rounded-lg border border-border px-2.5 py-1 text-[12px] font-medium">Review and send</span></Rise>
                    </Rise>
                )}
            </div>
        </Window>
    )
}

const SCENES: Record<DemoSceneId, () => ReactNode> = { discover: Discover, history: History, import: Import, trip: Trip, leads: Leads }
const clock = (seconds: number) => `0:${String(Math.floor(seconds)).padStart(2, '0')}`

type Phase = 'poster' | 'playing' | 'paused' | 'ended'
interface Player {
    phase: Phase
    index: number
    /** Milliseconds into the current scene. */
    elapsed: number
    /** Changes whenever a scene is started again, so that it is drawn from its beginning. */
    run: number
}
type Action = { type: 'tick' } | { type: 'start'; index: number } | { type: 'toggle' } | { type: 'pause' }

function player(state: Player, action: Action): Player {
    switch (action.type) {
        case 'start': return { phase: 'playing', index: action.index, elapsed: 0, run: state.run + 1 }
        case 'pause': return state.phase === 'playing' ? { ...state, phase: 'paused' } : state
        case 'toggle':
            if (state.phase === 'playing') return { ...state, phase: 'paused' }
            if (state.phase === 'paused') return { ...state, phase: 'playing' }
            return { phase: 'playing', index: 0, elapsed: 0, run: state.run + 1 }
        case 'tick': {
            if (state.phase !== 'playing') return state
            const elapsed = state.elapsed + TICK
            if (elapsed < DEMO_SCENES[state.index].seconds * 1000) return { ...state, elapsed }
            return state.index < DEMO_SCENES.length - 1 ? { ...state, index: state.index + 1, elapsed: 0, run: state.run + 1 } : { ...state, phase: 'ended', elapsed }
        }
    }
}

export function ProductDemo() {
    const total = demoSeconds()
    const frame = useRef<HTMLDivElement>(null)
    const [scale, setScale] = useState(1)
    const [{ phase: state, index, elapsed, run }, dispatch] = useReducer(player, { phase: 'poster', index: 0, elapsed: 0, run: 0 })

    // The picture is drawn at one size and scaled to the room it has, like a video.
    useEffect(() => {
        const node = frame.current
        if (!node) return
        const observer = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / STAGE.width))
        observer.observe(node)
        return () => observer.disconnect()
    }, [])

    useEffect(() => {
        if (state !== 'playing') return
        const timer = setInterval(() => dispatch({ type: 'tick' }), TICK)
        return () => clearInterval(timer)
    }, [state])

    // Scrolled out of sight, it waits.
    useEffect(() => {
        const node = frame.current
        if (!node || state !== 'playing') return
        const observer = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) dispatch({ type: 'pause' }) }, { threshold: 0.2 })
        observer.observe(node)
        return () => observer.disconnect()
    }, [state])

    const length = DEMO_SCENES[index].seconds * 1000
    const start = (at: number) => dispatch({ type: 'start', index: at })
    const toggle = () => dispatch({ type: 'toggle' })

    const scene = DEMO_SCENES[index]
    const Scene = SCENES[state === 'poster' ? 'history' : scene.id]
    const before = DEMO_SCENES.slice(0, index).reduce((sum, s) => sum + s.seconds, 0)
    const position = state === 'ended' ? total : state === 'poster' ? 0 : before + Math.min(elapsed, length) / 1000

    return (
        <MotionConfig reducedMotion="user">
            <figure className="space-y-3">
                <div ref={frame} className="relative aspect-video overflow-hidden rounded-xl border border-border bg-background shadow-lg">
                    {/* The picture itself says nothing a screen reader needs: the captions below carry it. */}
                    <div aria-hidden="true" className="pointer-events-none absolute left-0 top-0 origin-top-left select-none" style={{ width: STAGE.width, height: STAGE.height, transform: `scale(${scale})` }}>
                        <Still.Provider value={state === 'poster'}>
                            <Scene key={state === 'poster' ? 'poster' : `${scene.id}-${run}`} />
                        </Still.Provider>
                        <span className="absolute bottom-2 right-3 rounded-md bg-background/80 px-1.5 py-0.5 text-[10px] text-muted-foreground">Example data</span>
                    </div>

                    {(state === 'playing' || state === 'paused') && (
                        <button type="button" onClick={toggle} aria-label={state === 'playing' ? 'Pause the demo' : 'Play the demo'} className="absolute inset-0 focus-visible:outline-none">
                            {state === 'paused' && <span className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-background/90 shadow-md"><Play className="h-6 w-6 text-indigo-600" /></span>}
                        </button>
                    )}

                    {state === 'poster' && (
                        <button type="button" onClick={() => start(0)} className="group absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background/70 backdrop-blur-[2px] focus-visible:outline-none">
                            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-background shadow-md ring-1 ring-border transition-transform group-hover:scale-110 group-focus-visible:ring-2 group-focus-visible:ring-indigo-600 sm:h-20 sm:w-20"><Play className="h-7 w-7 text-indigo-600 sm:h-8 sm:w-8" /></span>
                            <span className="text-sm font-medium text-foreground">Watch how Eventra works</span>
                            <span className="text-xs text-muted-foreground">{total} seconds · no sound · example data</span>
                        </button>
                    )}

                    {state === 'ended' && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-background/90 px-6 text-center backdrop-blur-[2px]">
                            <p className="text-lg font-semibold text-foreground sm:text-2xl">Know what every event returned.</p>
                            <div className="flex items-center gap-3">
                                <Button asChild><Link href="/login">Get Started</Link></Button>
                                <Button variant="outline" onClick={() => start(0)}><RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" />Watch again</Button>
                            </div>
                        </div>
                    )}
                </div>

                <div className="flex items-center gap-3">
                    <button type="button" onClick={toggle} aria-label={state === 'playing' ? 'Pause the demo' : 'Play the demo'}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-background text-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">
                        {state === 'playing' ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                    </button>
                    <ol className="flex min-w-0 flex-1 gap-1.5">
                        {DEMO_SCENES.map((part, i) => {
                            const done = state === 'ended' || (state !== 'poster' && i < index)
                            const current = state !== 'poster' && state !== 'ended' && i === index
                            return (
                                <li key={part.id} className="min-w-0 flex-1">
                                    <button type="button" onClick={() => start(i)} aria-label={`Play the part on ${part.label}`} aria-current={current ? 'step' : undefined}
                                        className="group block w-full rounded-md py-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">
                                        <span className="block h-1 overflow-hidden rounded-full bg-border">
                                            <span className="block h-full rounded-full bg-indigo-600 dark:bg-indigo-400" style={{ width: `${done ? 100 : current ? Math.min(100, (elapsed / length) * 100) : 0}%`, transition: current ? `width ${TICK}ms linear` : undefined }} />
                                        </span>
                                        <span className={cn('mt-1 hidden truncate text-xs sm:block', current ? 'font-medium text-foreground' : 'text-muted-foreground group-hover:text-foreground')}>{part.label}</span>
                                    </button>
                                </li>
                            )
                        })}
                    </ol>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{clock(position)} / {clock(total)}</span>
                </div>

                <figcaption className="min-h-[2.5rem] text-center text-sm text-muted-foreground" aria-live="polite">
                    {state === 'poster' ? 'A short tour of Eventra: finding events, their history year by year, importing past records, trips and leads.' : state === 'ended' ? '' : scene.caption}
                </figcaption>
            </figure>
        </MotionConfig>
    )
}
