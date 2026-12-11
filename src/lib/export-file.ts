import type { Sheet } from '@/lib/export-tables'

// Browser side of exporting: turn tables into a file and hand it to the user.

function download(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
}

export function downloadText(content: string, filename: string, type = 'text/markdown;charset=utf-8') {
    download(new Blob([content], { type }), filename)
}

/** One worksheet per sheet. Text is written as text, so a value starting with "=" is never run as a formula. */
export async function downloadWorkbook(sheets: Sheet[], filename: string) {
    const ExcelJS = (await import('exceljs')).default
    const workbook = new ExcelJS.Workbook()
    for (const sheet of sheets) {
        const ws = workbook.addWorksheet(sheet.name)
        ws.columns = sheet.columns.map((c) => ({ header: c.label, key: c.key, width: c.width ?? 18 }))
        ws.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }]
        const header = ws.getRow(1)
        header.height = 32
        header.eachCell({ includeEmpty: true }, (cell) => {
            cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 }
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3F3F46' } }
            cell.alignment = { wrapText: true, vertical: 'middle' }
        })
        for (const data of sheet.rows) {
            const row = ws.addRow(sheet.columns.reduce<Record<string, string | number | null>>((acc, c) => ({ ...acc, [c.key]: data[c.key] ?? null }), {}))
            row.eachCell({ includeEmpty: true }, (cell, index) => {
                cell.alignment = { wrapText: true, vertical: 'top' }
                cell.font = { size: 10 }
                if (sheet.columns[index - 1]?.money && typeof cell.value === 'number') cell.numFmt = '#,##0.00'
            })
        }
    }
    const buffer = await workbook.xlsx.writeBuffer()
    download(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename)
}
