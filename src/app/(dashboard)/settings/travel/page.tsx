'use client'

import { useEffect, useState } from 'react'
import { SettingsShell } from '@/components/settings/settings-shell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTravelSetup, useTripMutation } from '@/hooks/useTrips'
import { savePayer, savePolicy, saveMyTravelProfile, saveSupervisor, type OrgMember } from '@/lib/api/trips'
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

function People({ members, payerId, organizationId }: { members: OrgMember[]; payerId: string | null; organizationId: string }) {
    const supervisor = useTripMutation((v: { userId: string; supervisorId: string | null }) => saveSupervisor(v.userId, v.supervisorId), 'Supervisor saved')
    const payer = useTripMutation((id: string | null) => savePayer(organizationId, id), 'Payer saved')
    return (
        <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6">
            <div>
                <h2 className="font-semibold">Approvals and payments</h2>
                <p className="text-sm text-muted-foreground">Each person&apos;s trips go to their supervisor. Approved trips go to the payer, who books them and records what was paid.</p>
            </div>
            <div className="space-y-2">
                <Label htmlFor="payer">Payer for the company</Label>
                <select id="payer" className={SELECT} value={payerId ?? ''} disabled={payer.isPending} onChange={(e) => payer.mutate(e.target.value || null)}>
                    <option value="">Nobody yet</option>
                    {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
                </select>
                {!payerId && <p className="text-xs text-amber-700 dark:text-amber-300">Until a payer is chosen, approved trips are booked by administrators.</p>}
            </div>
            <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-2 pr-3 font-medium">Person</th><th className="py-2 pr-3 font-medium">Role</th><th className="py-2 font-medium">Supervisor</th></tr></thead>
                    <tbody>
                        {members.map((m) => (
                            <tr key={m.user_id} className="border-b border-border/60">
                                <td className="py-2 pr-3"><div className="font-medium">{m.name}</div>{m.name !== m.email && <div className="text-xs text-muted-foreground">{m.email}</div>}</td>
                                <td className="py-2 pr-3 capitalize text-muted-foreground">{m.role}</td>
                                <td className="py-2">
                                    <select aria-label={`Supervisor for ${m.name}`} className={SELECT} value={m.supervisor_user_id ?? ''}
                                        disabled={supervisor.isPending} onChange={(e) => supervisor.mutate({ userId: m.user_id, supervisorId: e.target.value || null })}>
                                        <option value="">Not set (cannot submit trips)</option>
                                        {members.filter((o) => o.user_id !== m.user_id).map((o) => <option key={o.user_id} value={o.user_id}>{o.name}</option>)}
                                    </select>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {members.some((m) => !m.supervisor_user_id) && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                    {members.filter((m) => !m.supervisor_user_id).length} of {members.length} people have no supervisor yet and cannot submit trip requests until one is set.
                </p>
            )}
        </section>
    )
}

export default function TravelSettingsPage() {
    const { data, isLoading, error } = useTravelSetup()
    return (
        <SettingsShell title="Travel" description="Where you fly from, the company travel policy, and who approves and pays for trips.">
            {isLoading && <p className="text-sm text-muted-foreground">Loading travel settings…</p>}
            {error && <p role="alert" className="text-sm text-red-600">{error instanceof Error ? error.message : 'Travel settings could not be loaded.'}</p>}
            {data && (
                <>
                    <MyProfile me={data.members.find((m) => m.user_id === data.me)} />
                    {data.isAdmin ? (
                        <>
                            <CompanyPolicy organizationId={data.organization.id} cap={data.policy.hotel_nightly_cap_minor} meals={data.policy.meal_daily_minor} flexible={data.policy.flexible_days} currency={data.policy.currency} />
                            <People members={data.members} payerId={data.organization.payer_user_id} organizationId={data.organization.id} />
                        </>
                    ) : (
                        <section className="space-y-2 rounded-xl border border-border bg-card p-5 text-sm sm:p-6">
                            <h2 className="font-semibold">Company travel policy</h2>
                            <p>Hotel: up to <strong>{formatMinor(data.policy.hotel_nightly_cap_minor, data.policy.currency)}</strong> per person per night. Meals: up to <strong>{formatMinor(data.policy.meal_daily_minor, data.policy.currency)}</strong> per person per day.</p>
                            <p className="text-muted-foreground">Administrators set the policy, supervisors and the payer.</p>
                        </section>
                    )}
                </>
            )}
        </SettingsShell>
    )
}
