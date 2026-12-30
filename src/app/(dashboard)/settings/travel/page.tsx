'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { SettingsShell } from '@/components/settings/settings-shell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTravelSetup, useTripMutation } from '@/hooks/useTrips'
import { savePolicy, saveMyTravelProfile, type OrgMember } from '@/lib/api/trips'
import { formatMinor, fromMinor, toMinor } from '@/lib/trips/plan'

const SELECT = 'h-10 w-full rounded-lg border border-input bg-card px-3 text-sm disabled:opacity-60'

function MyProfile({ me }: { me: OrgMember | undefined }) {
    const [city, setCity] = useState('')
    const [airport, setAirport] = useState('')
    useEffect(() => { setCity(me?.home_city ?? ''); setAirport(me?.home_airport ?? '') }, [me?.home_city, me?.home_airport])
    const save = useTripMutation((v: { city: string; airport: string }) => saveMyTravelProfile(me!.user_id, { home_city: v.city, home_airport: v.airport }), 'Travel profile saved')
    return (
        <form onSubmit={(e) => { e.preventDefault(); save.mutate({ city, airport }) }} className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6">
            <div>
                <h2 className="font-semibold">Your travel profile</h2>
                <p className="text-sm text-muted-foreground">Used to fill in where your flights start. You can change it on each trip.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2"><Label htmlFor="home-city">Home city</Label><Input id="home-city" placeholder="Dallas" maxLength={120} value={city} onChange={(e) => setCity(e.target.value)} /></div>
                <div className="space-y-2"><Label htmlFor="home-airport">Home airport (3-letter code)</Label><Input id="home-airport" placeholder="DFW" maxLength={3} value={airport} onChange={(e) => setAirport(e.target.value.toUpperCase())} /></div>
            </div>
            <p className="text-sm text-muted-foreground">
                Your trips are approved by <strong>{me?.supervisor_user_id ? 'your supervisor' : 'nobody yet'}</strong>.{' '}
                {!me?.supervisor_user_id && 'Ask an administrator to set your supervisor before you submit a trip.'}
            </p>
            <Button type="submit" disabled={!me || save.isPending}>{save.isPending ? 'Saving…' : 'Save profile'}</Button>
        </form>
    )
}

function CompanyPolicy({ organizationId, cap, meals, flexible, currency }: { organizationId: string; cap: number; meals: number; flexible: number; currency: string }) {
    const [capText, setCapText] = useState(fromMinor(cap))
    const [mealText, setMealText] = useState(fromMinor(meals))
    const [days, setDays] = useState(String(flexible))
    useEffect(() => { setCapText(fromMinor(cap)); setMealText(fromMinor(meals)); setDays(String(flexible)) }, [cap, meals, flexible])
    const save = useTripMutation(() => {
        const capMinor = toMinor(capText), mealMinor = toMinor(mealText), flex = Number(days)
        if (capMinor === null || mealMinor === null) throw new Error('Enter amounts in dollars, like 200 or 49.50.')
        if (!Number.isInteger(flex) || flex < 0 || flex > 14) throw new Error('Flexible days must be a whole number from 0 to 14.')
        return savePolicy(organizationId, { hotel_nightly_cap_minor: capMinor, meal_daily_minor: mealMinor, flexible_days: flex })
    }, 'Travel policy saved')
    return (
        <form onSubmit={(e) => { e.preventDefault(); save.mutate(undefined) }} className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6">
            <div>
                <h2 className="font-semibold">Company travel policy</h2>
                <p className="text-sm text-muted-foreground">Trips over these limits can still be submitted with a reason; supervisors see what is over.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2"><Label htmlFor="cap">Hotel, per person per night ({currency})</Label><Input id="cap" inputMode="decimal" value={capText} onChange={(e) => setCapText(e.target.value)} /></div>
                <div className="space-y-2"><Label htmlFor="meals">Meals, per person per day ({currency})</Label><Input id="meals" inputMode="decimal" value={mealText} onChange={(e) => setMealText(e.target.value)} /></div>
                <div className="space-y-2"><Label htmlFor="flex">Days allowed before / after the event</Label><Input id="flex" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /></div>
            </div>
            <p className="text-xs text-muted-foreground">Two people sharing a room may spend up to both their limits together: {formatMinor(cap * 2, currency)} a night for a shared room at the current limit.</p>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save policy'}</Button>
        </form>
    )
}

export default function TravelSettingsPage() {
    const { data, isLoading, error } = useTravelSetup()
    return (
        <SettingsShell title="Travel" description="Where you fly from and the company travel policy.">
            {isLoading && <p className="text-sm text-muted-foreground">Loading travel settings…</p>}
            {error && <p role="alert" className="text-sm text-red-600">{error instanceof Error ? error.message : 'Travel settings could not be loaded.'}</p>}
            {data && (
                <>
                    <MyProfile me={data.members.find((m) => m.user_id === data.me)} />
                    {data.isAdmin ? (
                        <>
                            <CompanyPolicy organizationId={data.organization.id} cap={data.policy.hotel_nightly_cap_minor} meals={data.policy.meal_daily_minor} flexible={data.policy.flexible_days} currency={data.policy.currency} />
                            <section className="space-y-2 rounded-xl border border-border bg-card p-5 text-sm sm:p-6">
                                <h2 className="font-semibold">Approvals and payments</h2>
                                <p className="text-muted-foreground">Supervisors and the payer are set with the rest of your team.</p>
                                <Link href="/settings/members" className="font-medium text-indigo-700 hover:underline dark:text-indigo-300">Open Members</Link>
                            </section>
                        </>
                    ) : (
                        <section className="space-y-2 rounded-xl border border-border bg-card p-5 text-sm sm:p-6">
                            <h2 className="font-semibold">Company travel policy</h2>
                            <p>Hotel: up to <strong>{formatMinor(data.policy.hotel_nightly_cap_minor, data.policy.currency)}</strong> per person per night. Meals: up to <strong>{formatMinor(data.policy.meal_daily_minor, data.policy.currency)}</strong> per person per day.</p>
                            <p className="text-muted-foreground">Administrators set the policy. Supervisors and the payer are listed under <Link href="/settings/members" className="font-medium text-indigo-700 hover:underline dark:text-indigo-300">Members</Link>.</p>
                        </section>
                    )}
                </>
            )}
        </SettingsShell>
    )
}
