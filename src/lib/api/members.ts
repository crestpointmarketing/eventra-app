import { createClient } from '@/lib/supabase/client'

// Member management runs through three database functions that check the caller
// is an administrator of the same company. Their messages are written for people.

const READABLE = new Set(['42501', '23514', 'P0001', 'P0002'])
function problem(error: { message?: string; code?: string }, fallback: string) {
    return new Error(error.code && READABLE.has(error.code) && error.message ? error.message : fallback)
}

export type MemberRole = 'member' | 'admin'

/** Gives an existing, confirmed account access to the company. */
export async function addMember(input: { email: string; role: MemberRole; supervisorId: string | null }) {
    const { error } = await createClient().rpc('add_org_member', { p_email: input.email.trim(), p_role: input.role, p_supervisor: input.supervisorId })
    if (error) throw problem(error, 'The member could not be added. Try again.')
}

export async function setMemberRole(userId: string, role: MemberRole) {
    const { error } = await createClient().rpc('set_org_member_role', { p_user: userId, p_role: role })
    if (error) throw problem(error, 'The role could not be changed. Try again.')
}

export async function removeMember(userId: string) {
    const { error } = await createClient().rpc('remove_org_member', { p_user: userId })
    if (error) throw problem(error, 'The member could not be removed. Try again.')
}
