export const MAX_REPORT_BYTES = 10 * 1024 * 1024 // 10 MB

export interface ReportTable {
    title: string
    columns: string[]
    rows: string[][]
    csv: string
    filename: string
}

export function sanitizeReportFilename(rawName: string, fallback = "my-worship-report.csv"): string {
    const raw = String(rawName || "").trim()
    // Strip both POSIX and Windows directory prefixes (basename)
    const base = raw.split(/[\\/]/).pop() || ""
    const cleaned = base.replace(/[\x00-\x1f<>:"|?*]/g, "_").replace(/^\.+/, "").trim()
    return cleaned.slice(0, 120) || fallback
}

export function checkReportSize(content: string): { ok: boolean; bytes: number; error?: string } {
    const bytes = new TextEncoder().encode(String(content || "")).byteLength
    if (bytes > MAX_REPORT_BYTES) {
        return { ok: false, bytes, error: `Report exceeds maximum size (${MAX_REPORT_BYTES} bytes).` }
    }
    return { ok: true, bytes }
}

export function escapeCsvCell(value: unknown): string {
    let str = String(value ?? "")
    // Neutralize spreadsheet formula injection
    if (/^[=+\-@\t\r]/.test(str)) str = "'" + str
    if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`
    return str
}

export function toCsv(columns: string[], rows: string[][]): string {
    const header = columns.map(escapeCsvCell).join(",")
    const body = rows.map((row) => row.map(escapeCsvCell).join(","))
    return [header, ...body].join("\n") + "\n"
}

export function buildServiceSummaryReport(project: any, showsMap: Record<string, any>): ReportTable {
    const columns = ["#", "Title", "Type", "Category"]
    const items = Array.isArray(project?.shows) ? project.shows : []
    const rows = items.map((item: any, idx: number) => {
        const show = showsMap?.[item.id] || {}
        return [String(idx + 1), String(item.name || show.name || item.id || "Untitled"), String(item.type || "show"), String(show.category || "")]
    })
    const title = `Service Summary${project?.name ? ` — ${project.name}` : ""}`
    const csv = toCsv(columns, rows)
    return { title, columns, rows, csv, filename: sanitizeReportFilename(`${project?.name || "service"}-summary.csv`) }
}

export function buildSongActivityReport(usageEntries: any[]): ReportTable {
    const columns = ["Date", "Song Title", "Times Shown"]
    const counts = new Map<string, { date: string; title: string; count: number }>()

    for (const entry of Array.isArray(usageEntries) ? usageEntries : []) {
        const rawTime = entry?.time || entry?.timestamp || entry?.date
        const d = rawTime ? new Date(rawTime) : null
        const dateStr = d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : "Unknown"
        const title = String(entry?.name || entry?.title || entry?.id || "Untitled").trim() || "Untitled"
        const key = `${dateStr}\0${title}`
        const cur = counts.get(key)
        if (cur) cur.count += 1
        else counts.set(key, { date: dateStr, title, count: 1 })
    }

    const sorted = [...counts.values()].sort((a, b) => (a.date === b.date ? b.count - a.count || a.title.localeCompare(b.title) : b.date.localeCompare(a.date)))
    const rows = sorted.map((r) => [r.date, r.title, String(r.count)])
    const csv = toCsv(columns, rows)
    return { title: "Song Activity Report", columns, rows, csv, filename: "song-activity-report.csv" }
}

export function buildSongListReport(showsMap: Record<string, any>): ReportTable {
    const columns = ["Title", "Author", "Copyright", "Category"]
    const rows = Object.values(showsMap || {})
        .filter((s: any) => s && typeof s === "object" && (s.category === "song" || s.category === "songs" || !s.category))
        .map((s: any) => [String(s.name || "Untitled"), String(s.meta?.author || ""), String(s.meta?.copyright || ""), String(s.category || "")])
        .sort((a, b) => a[0].localeCompare(b[0]))
    const csv = toCsv(columns, rows)
    return { title: "Song List Report", columns, rows, csv, filename: "song-list-report.csv" }
}
