import { leadForAI } from '@/lib/leads/model'
import { guardAI } from '@/lib/api/guard'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { MissingCompanyProfileError, assessLeadQualification } from '@/lib/ai/lead-qualification-service'

export async function POST(request: NextRequest) {
    const denied = await guardAI(request)
    if (denied) return denied
    try {
        const supabase = await createClient()

        // Optional: Verify authentication
        const { data: { user }, error: authError } = await supabase.auth.getUser()
        if (authError || !user) {
            console.warn('Lead qualification API called without authentication')
        }

        const { leadId } = await request.json()

        if (!leadId) {
            return NextResponse.json(
                { error: 'Lead ID is required' },
                { status: 400 }
            )
        }

        // Fetch lead details
        const { data: leadRow, error: leadError } = await supabase
            .from('leads')
            .select('*')
            .eq('id', leadId)
            .single()

        const lead = leadRow ? leadForAI(leadRow) : null
        if (leadError || !lead) {
            return NextResponse.json(
                { error: 'Lead not found' },
                { status: 404 }
            )
        }

        // Assess qualification
        const qualification = await assessLeadQualification(lead)

        return NextResponse.json({
            qualification,
            leadId,
            leadName: lead.name,
            analyzedAt: new Date().toISOString()
        })

    } catch (error) {
        if (error instanceof MissingCompanyProfileError) return NextResponse.json({ error: error.message }, { status: 409 })
        console.error('Error in qualify-lead API:', error)
        return NextResponse.json(
            { error: 'Failed to qualify lead' },
            { status: 500 }
        )
    }
}
