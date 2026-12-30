'use client'

import { useState } from 'react'
import { Download } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

export type ExportFormat = 'xlsx' | 'md'

/**
 * "Export" with a choice of format. `what` says what will be in the file
 * ("3 selected events", "all 12 events shown") so nobody has to guess.
 * Demo data is left out unless the person ticks the box.
 */
export function ExportMenu({ what, count, demoAvailable = false, onExport }: {
    what: string
    count: number
    demoAvailable?: boolean
    onExport: (format: ExportFormat, includeDemo: boolean) => Promise<void> | void
}) {
    const [includeDemo, setIncludeDemo] = useState(false)
    const [busy, setBusy] = useState(false)
    const run = async (format: ExportFormat) => {
        setBusy(true)
        try {
            await onExport(format, demoAvailable && includeDemo)
            toast.success(`Exported ${what}`)
        } catch {
            toast.error('The file could not be created. Try again.')
        } finally {
            setBusy(false)
        }
    }
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="outline" disabled={busy || count === 0}><Download className="mr-1.5 h-4 w-4" aria-hidden="true" />{busy ? 'Exporting…' : 'Export'}</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel className="font-normal text-muted-foreground">Export {what}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => run('xlsx')}>Excel workbook (.xlsx)</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => run('md')}>Markdown document (.md)</DropdownMenuItem>
                {demoAvailable && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuCheckboxItem checked={includeDemo} onCheckedChange={(v) => setIncludeDemo(v === true)} onSelect={(e) => e.preventDefault()}>
                            Include demo data
                        </DropdownMenuCheckboxItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

/** Tick box beside a list row. Kept outside the row's link so ticking never navigates. */
export function RowCheckbox({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
    return (
        <label className="flex shrink-0 cursor-pointer items-start pt-5">
            <input type="checkbox" className="size-4 accent-indigo-600" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
        </label>
    )
}

/** "3 selected · Clear", shown only while something is ticked. */
export function SelectionBar({ selected, shown, onAll, onClear }: { selected: number; shown: number; onAll: () => void; onClear: () => void }) {
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span>{selected > 0 ? `${selected} selected` : `${shown} shown`}</span>
            {selected < shown && <button type="button" className="font-medium text-indigo-700 hover:underline dark:text-indigo-300" onClick={onAll}>Select all {shown}</button>}
            {selected > 0 && <button type="button" className="font-medium text-indigo-700 hover:underline dark:text-indigo-300" onClick={onClear}>Clear selection</button>}
        </div>
    )
}
