'use client'

import { useState } from 'react'
import { SettingsShell } from '@/components/settings/settings-shell'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTravelSetup, useTripMutation } from '@/hooks/useTrips'
import { addMember, removeMember, setMemberRole, type MemberRole } from '@/lib/api/members'
import { savePayer, saveSupervisor, type OrgMember } from '@/lib/api/trips'

const SELECT = 'h-10 w-full rounded-lg border border-input bg-card px-3 text-sm disabled:opacity-60'
const CARD = 'space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6'
const ROLE_LABELS: Record<MemberRole, string> = { member: 'Member', admin: 'Administrator' }
const UNSET = ''
const NO_SUPERVISOR = 'none'

function AddMember({ members }: { members: OrgMember[] }) {
    const [email, setEmail] = useState('')
    const [role, setRole] = useState<MemberRole>('member')
    const [supervisor, setSupervisor] = useState(UNSET)
    const add = useTripMutation((v: { email: string; role: MemberRole; supervisorId: string | null }) => addMember(v), 'Member added')
    const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())
    const ready = emailOk && supervisor !== UNSET

    const submit = (e: React.FormEvent) => {
        e.preventDefault()
        if (!ready) return
        add.mutate({ email, role, supervisorId: supervisor === NO_SUPERVISOR ? null : supervisor }, {
            onSuccess: () => { setEmail(''); setRole('member'); setSupervisor(UNSET) },
        })
    }

    return (
        <form onSubmit={submit} className={CARD}>
            <div>
                <h2 className="font-semibold">Add a member</h2>
                <p className="text-sm text-muted-foreground">
                    The person signs up at the Eventra sign-in page and confirms their email first. Then enter the same email here to give them access.
                    Eventra does not send an invitation email.
                </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                    <Label htmlFor="member-email">Their email</Label>
                    <Input id="member-email" type="email" autoComplete="off" maxLength={254} placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="member-role">Role</Label>
                    <select id="member-role" className={SELECT} value={role} onChange={(e) => setRole(e.target.value as MemberRole)}>
                        <option value="member">Member</option>
                        <option value="admin">Administrator</option>
                    </select>
                </div>
                <div className="space-y-2">
                    <Label htmlFor="member-supervisor">Who approves their trips</Label>
                    <select id="member-supervisor" className={SELECT} value={supervisor} onChange={(e) => setSupervisor(e.target.value)}>
                        <option value={UNSET} disabled>Choose…</option>
                        {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
                        <option value={NO_SUPERVISOR}>Nobody (cannot submit trips)</option>
                    </select>
                </div>
            </div>
            {role === 'admin' && <p className="text-xs text-amber-700 dark:text-amber-300">Administrators can delete anyone&apos;s records, change the travel policy and manage members.</p>}
            <Button type="submit" disabled={!ready || add.isPending}>{add.isPending ? 'Adding…' : 'Add member'}</Button>
        </form>
    )
}

function People({ members, me, isAdmin }: { members: OrgMember[]; me: string; isAdmin: boolean }) {
    const role = useTripMutation((v: { userId: string; role: MemberRole }) => setMemberRole(v.userId, v.role), 'Role changed')
    const supervisor = useTripMutation((v: { userId: string; supervisorId: string | null }) => saveSupervisor(v.userId, v.supervisorId), 'Supervisor saved')
    const remove = useTripMutation((userId: string) => removeMember(userId), 'Member removed')
    const busy = role.isPending || supervisor.isPending || remove.isPending
    const admins = members.filter((m) => m.role === 'admin').length
    const name = (id: string | null) => members.find((m) => m.user_id === id)?.name ?? null
    const withoutSupervisor = members.filter((m) => !m.supervisor_user_id).length

    const confirmRole = (m: OrgMember, next: MemberRole) => {
        const question = next === 'admin'
            ? `Make ${m.name} an administrator? They will be able to delete anyone's records, change the travel policy and manage members.`
            : m.user_id === me
                ? 'Stop being an administrator? You will not be able to undo this yourself.'
                : `Change ${m.name} to a member? They will no longer manage members or the travel policy.`
        if (window.confirm(question)) role.mutate({ userId: m.user_id, role: next })
    }
    const confirmRemove = (m: OrgMember) => {
        if (window.confirm(`Remove ${m.name}? They lose access to Eventra straight away. Events, tasks and trips they created stay, and people they supervise will have no supervisor.`)) remove.mutate(m.user_id)
    }

    return (
        <section className={CARD}>
            <div>
                <h2 className="font-semibold">People ({members.length})</h2>
                <p className="text-sm text-muted-foreground">Each person&apos;s trips go to their supervisor for approval.</p>
            </div>
            <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                    <thead>
                        <tr className="border-b border-border text-left text-xs text-muted-foreground">
                            <th scope="col" className="py-2 pr-3 font-medium">Person</th>
                            <th scope="col" className="py-2 pr-3 font-medium">Role</th>
                            <th scope="col" className="py-2 pr-3 font-medium">Supervisor</th>
                            {isAdmin && <th scope="col" className="py-2 font-medium"><span className="sr-only">Remove</span></th>}
                        </tr>
                    </thead>
                    <tbody>
                        {members.map((m) => {
                            const lastAdmin = m.role === 'admin' && admins === 1
                            return (
                                <tr key={m.user_id} className="border-b border-border/60 last:border-0">
                                    <th scope="row" className="py-2 pr-3 text-left font-normal">
                                        <div className="font-medium">{m.name}{m.user_id === me && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}</div>
                                        {m.name !== m.email && <div className="text-xs text-muted-foreground">{m.email}</div>}
                                    </th>
                                    <td className="py-2 pr-3">
                                        {isAdmin ? (
                                            <select aria-label={`Role for ${m.name}`} className={SELECT} value={m.role} disabled={busy || lastAdmin}
                                                title={lastAdmin ? 'A company needs at least one administrator' : undefined}
                                                onChange={(e) => confirmRole(m, e.target.value as MemberRole)}>
                                                <option value="member">Member</option>
                                                <option value="admin">Administrator</option>
                                            </select>
                                        ) : ROLE_LABELS[m.role]}
                                    </td>
                                    <td className="py-2 pr-3">
                                        {isAdmin ? (
                                            <select aria-label={`Supervisor for ${m.name}`} className={SELECT} value={m.supervisor_user_id ?? ''} disabled={busy}
                                                onChange={(e) => supervisor.mutate({ userId: m.user_id, supervisorId: e.target.value || null })}>
                                                <option value="">Not set (cannot submit trips)</option>
                                                {members.filter((o) => o.user_id !== m.user_id).map((o) => <option key={o.user_id} value={o.user_id}>{o.name}</option>)}
                                            </select>
                                        ) : name(m.supervisor_user_id) ?? <span className="text-muted-foreground">Not set</span>}
                                    </td>
                                    {isAdmin && (
                                        <td className="py-2 text-right">
                                            {m.user_id !== me && <Button type="button" variant="ghost" size="sm" className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950" disabled={busy} onClick={() => confirmRemove(m)}>Remove</Button>}
                                        </td>
                                    )}
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
            </div>
            {withoutSupervisor > 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                    {withoutSupervisor} of {members.length} people have no supervisor and cannot submit trip requests until one is set.
                </p>
            )}
        </section>
    )
}

function Payer({ members, payerId, organizationId }: { members: OrgMember[]; payerId: string | null; organizationId: string }) {
    const payer = useTripMutation((id: string | null) => savePayer(organizationId, id), 'Payer saved')
    return (
        <section className={CARD}>
            <div>
                <h2 className="font-semibold">Who pays for trips</h2>
                <p className="text-sm text-muted-foreground">Approved trips go to this person, who books them and records what was paid.</p>
            </div>
            <div className="max-w-sm space-y-2">
                <Label htmlFor="payer">Payer for the company</Label>
                <select id="payer" className={SELECT} value={payerId ?? ''} disabled={payer.isPending} onChange={(e) => payer.mutate(e.target.value || null)}>
                    <option value="">Nobody yet</option>
                    {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
                </select>
                {!payerId && <p className="text-xs text-amber-700 dark:text-amber-300">Until a payer is chosen, approved trips are booked by administrators.</p>}
            </div>
        </section>
    )
}

export default function MembersSettingsPage() {
    const { data, isLoading, error } = useTravelSetup()
    return (
        <SettingsShell title="Members" description="Who has access to your company's Eventra, what they can do, and who approves and pays for their trips.">
            {isLoading && <p className="text-sm text-muted-foreground">Loading members…</p>}
            {error && <p role="alert" className="text-sm text-red-600">{error instanceof Error ? error.message : 'Members could not be loaded.'}</p>}
            {data && (
                <>
                    {!data.isAdmin && <p className="rounded-xl border border-border bg-muted/40 p-4 text-sm">Only administrators can add or remove people and change roles. Ask one of the administrators below if something needs to change.</p>}
                    {data.isAdmin && <AddMember members={data.members} />}
                    <People members={data.members} me={data.me} isAdmin={data.isAdmin} />
                    {data.isAdmin && <Payer members={data.members} payerId={data.organization.payer_user_id} organizationId={data.organization.id} />}
                </>
            )}
        </SettingsShell>
    )
}
