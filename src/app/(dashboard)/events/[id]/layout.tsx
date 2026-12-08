'use client'

import { use, useState, useEffect } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEvent } from '@/hooks/useEvent'
import { LibraryLink } from '@/components/atlas/library-link'
import { useEventTasks } from '@/hooks/useTasks'
import { createClient } from '@/lib/supabase/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
    ChevronDown,
    Share2,
    LayoutGrid,
    ListChecks,
    Users,
    FileText,
    Mail,
    AlertTriangle,
    Activity,
    BarChart3,
    Check,
} from 'lucide-react'
import { toast } from 'sonner'
import { insertOwnedEvent } from '@/lib/events/write'
import { refreshEventData } from '@/lib/query-refresh'
import { useQueryClient } from '@tanstack/react-query'
import { formatEventDateRange } from '@/lib/utils/event-status'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'

export default function EventLayout({
    children,
    params
}: {
    children: React.ReactNode
    params: Promise<{ id: string }>
}) {
    const { id } = use(params)
    const { data: event, isLoading, error } = useEvent(id)
    const { data: eventTasks } = useEventTasks(id)
    const pathname = usePathname()
    const searchParams = useSearchParams()
    const currentView = searchParams.get('view')
    const router = useRouter()
    const queryClient = useQueryClient()
    const [duplicating, setDuplicating] = useState(false)
    const supabase = createClient()

    // Determine active tab
    const isOverview = pathname.endsWith(`/${id}`) && (!currentView || currentView === 'overview')
    const isTasks = pathname.endsWith(`/${id}`) && currentView === 'tasks'
    const isNotes = pathname.endsWith(`/${id}`) && currentView === 'notes'
    const isInsights = pathname.endsWith(`/${id}`) && currentView === 'insights'
    const isEmail = pathname.endsWith(`/${id}`) && currentView === 'email'
    const isLeads = pathname.includes('/leads')
    const isAssets = pathname.includes('/assets')

    const tabs = [
        { name: 'Overview', icon: LayoutGrid, href: `/events/${id}`, active: isOverview },
        { name: 'Tasks', icon: ListChecks, href: `/events/${id}?view=tasks`, count: eventTasks?.length, active: isTasks },
        { name: 'Leads', icon: Users, href: `/events/${id}/leads`, count: event?.leads?.length, active: isLeads },
        { name: 'Email', icon: Mail, href: `/events/${id}?view=email`, active: isEmail },
        { name: 'Assets', icon: FileText, href: `/events/${id}/assets`, active: isAssets },
        { name: 'Risks', icon: AlertTriangle, href: `/events/${id}?view=notes`, active: isNotes },
        { name: 'Insights', icon: BarChart3, href: `/events/${id}?view=insights`, active: isInsights },
    ]

    const handleDuplicate = async () => {
        if (!event || duplicating) return
        setDuplicating(true)
        try {
            const data = await insertOwnedEvent(supabase, {
                ...event,
                name: `${event.name} (Copy)`,
            })
            await queryClient.invalidateQueries({ queryKey: ['events'] })
            await queryClient.invalidateQueries({ queryKey: ['eventpulse-events'] })
            router.push(`/events/${data.id}`)
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Unable to duplicate event. Please try again.')
        } finally {
            setDuplicating(false)
        }
    }

    const handleExportPDF = () => {
        if (!event) return
        // Minimal PDF export for now, can copy full logic if needed or import a utility
        // For brevity in layout, assuming basic export is fine or we should verify if this is critical here.
        // The previous page.tsx had a full implementation. I'll include a simplified version or the full one.
        // Copying the logic from page.tsx to ensure no regression.
        try {
            const doc = new jsPDF()
            doc.setFontSize(20)
            doc.text(event.name, 14, 22)
            const rows = [
                ['Dates', formatEventDateRange(event.start_date, event.end_date)],
                ['Location', [event.venue, event.location].filter(Boolean).join(', ')],
                ['Type', event.event_type],
                ['Engagement', event.engagement_type],
                ['Status', event.status],
                ['Website', event.website_url || event.url],
                ['Budget', event.total_budget ? `$${Number(event.total_budget).toLocaleString()}` : ''],
                ['Target leads', event.target_leads ? String(event.target_leads) : ''],
                ['Target audience', event.target_audience],
                ['Goal', event.goal_statement],
                ['Description', event.description],
            ].filter(([, value]) => value) as [string, string][]
            autoTable(doc, { startY: 30, head: [['Field', 'Value']], body: rows, styles: { fontSize: 10, cellWidth: 'wrap' }, columnStyles: { 0: { cellWidth: 40 } } })
            doc.save(`event-${(event.name || 'event').toLowerCase().replace(/\s+/g, '-')}.pdf`)
        } catch (error) {
            console.error('Error exporting PDF:', error)
        }
    }

    const [sharing, setSharing] = useState(false)
    const [copied, setCopied] = useState(false)
    const [deleting, setDeleting] = useState(false)

    const handleDelete = async () => {
        if (!event || !confirm(`Delete "${event.name}"? Its tasks and leads links will be removed. This cannot be undone.`)) return
        setDeleting(true)
        try {
            const res = await fetch('/api/events/bulk-delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids: [id] }),
            })
            const body = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(body.error ?? 'Failed to delete event')
            queryClient.removeQueries({ queryKey: ['event', id] })
            refreshEventData(queryClient)
            toast.success('Event deleted')
            router.push('/discover')
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Failed to delete event')
            setDeleting(false)
        }
    }

    const handleShare = async () => {
        setSharing(true)
        try {
            const res = await fetch(`/api/events/${id}/share`, { method: 'POST' })
            const { token, error } = await res.json()
            if (error) throw new Error(error)
            const shareUrl = `${window.location.origin}/share/${token}`
            await navigator.clipboard.writeText(shareUrl)
            setCopied(true)
            toast.success('Share link copied to clipboard')
            setTimeout(() => setCopied(false), 3000)
        } catch (err) {
            toast.error(err instanceof Error && err.message ? err.message : 'Failed to generate share link')
        } finally {
            setSharing(false)
        }
    }

    const handleExport = () => {
        if (!event) return
        try {
            const exportData = { ...event, exported_at: new Date().toISOString() }
            const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' })
            const url = window.URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `event-${(event.name || 'event').toLowerCase().replace(/\s+/g, '-')}.json`
            document.body.appendChild(a)
            a.click()
            window.URL.revokeObjectURL(url)
            document.body.removeChild(a)
        } catch (error) {
            console.error('Error exporting event:', error)
        }
    }

    if (isLoading) {
        return (
            <div className="min-h-screen bg-background px-4 py-6 sm:px-8">
                <div className="max-w-[1600px] mx-auto">
                    <p className="text-zinc-600 dark:text-zinc-400">Loading event...</p>
                </div>
            </div>
        )
    }

    if (error || !event) {
        return (
            <div className="min-h-screen bg-background px-4 py-6 sm:px-8">
                <div className="max-w-[1600px] mx-auto">
                    <p className="text-red-500">Event not found</p>
                    <Link href="/discover">
                        <Button className="mt-4">Back to EventPulse</Button>
                    </Link>
                </div>
            </div>
        )
    }

    const eventUrl = event.website_url ?? event.url

    return (
        <div className="min-h-screen bg-background px-4 py-6 sm:px-8">
            <div className="max-w-[1600px] mx-auto">
                {/* Breadcrumb */}
                <nav className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 uppercase mb-6">
                    <span>WORKSPACE</span>
                    <span>/</span>
                    <Link href="/discover" className="hover:text-zinc-900 dark:hover:text-white transition-colors">
                        EVENTPULSE
                    </Link>
                    <span>/</span>
                    <span className="text-zinc-900 dark:text-white font-medium">EVENT WORKSPACE</span>
                </nav>

                {/* Header */}
                <div className="flex items-start justify-between mb-8">
                    <div className="flex-1">
                        <div className="flex items-center gap-3 mb-3">
                            <Badge className="bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 px-3 py-1">
                                <span className="w-2 h-2 bg-green-500 rounded-full inline-block mr-2"></span>
                                ACTIVE
                            </Badge>
                            <h1 className="text-3xl font-semibold text-zinc-900 dark:text-white">
                                {event.name}
                            </h1>
                        </div>
                        <div className="flex items-center gap-2">
                            <Badge variant="outline" className="text-xs font-normal">
                                Date: {formatEventDateRange(event.start_date, event.end_date).toUpperCase()}
                            </Badge>
                            <Badge variant="outline" className="text-xs font-normal">
                                Location: {(event.location || 'NO LOCATION').toUpperCase()}
                            </Badge>
                            <Badge variant="outline" className="text-xs font-normal">
                                Owner: {(event.owner?.name ? event.owner.name.substring(0, 2) : 'NO').toUpperCase()}
                            </Badge>
                            {eventUrl && (
                                <a
                                    href={eventUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-xs font-normal px-2 py-1 border border-zinc-200 dark:border-zinc-700 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1"
                                >
                                    Website
                                    <Share2 className="w-3 h-3" />
                                </a>
                            )}
                            <LibraryLink eventId={id} />
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="outline" className="uppercase text-xs font-medium">
                                    ACTIONS
                                    <ChevronDown className="w-4 h-4 ml-2" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem asChild>
                                    <Link href={`/events/${id}/edit`}>Edit Event</Link>
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={handleDuplicate} disabled={duplicating}>
                                    Duplicate
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={handleExport}>
                                    Export JSON
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={handleExportPDF}>
                                    Export PDF
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem className="text-red-600 focus:text-red-600" onSelect={handleDelete} disabled={deleting}>
                                    {deleting ? 'Deleting…' : 'Delete'}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                        <Button
                            onClick={handleShare}
                            disabled={sharing}
                            className="bg-lime-400 hover:bg-[#b8e33d] text-zinc-900 uppercase text-xs font-medium flex items-center gap-2"
                        >
                            {copied
                                ? <><Check className="w-3.5 h-3.5" /> COPIED!</>
                                : <><Share2 className="w-3.5 h-3.5" /> SHARE VIEW</>
                            }
                        </Button>
                    </div>
                </div>

                {/* Tabs Navigation */}
                <div className="w-full flex justify-start bg-white dark:bg-zinc-800 border-b border-zinc-200 dark:border-zinc-700 rounded-none mb-8 overflow-x-auto">
                    {tabs.map((tab) => (
                        <Link
                            key={tab.name}
                            href={tab.href}
                            className={`flex items-center px-4 py-3 text-sm font-medium transition-colors whitespace-nowrap ${tab.active
                                    ? 'border-b-2 border-[#CBFB45] text-zinc-900 dark:text-white'
                                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white border-b-2 border-transparent hover:border-zinc-200 dark:hover:border-zinc-600'
                                }`}
                        >
                            <tab.icon className="w-4 h-4 mr-2" />
                            {tab.name}
                            {tab.count !== undefined && (
                                <Badge variant="secondary" className="ml-2">
                                    {tab.count}
                                </Badge>
                            )}
                        </Link>
                    ))}
                </div>

                {children}
            </div>
        </div>
    )
}
