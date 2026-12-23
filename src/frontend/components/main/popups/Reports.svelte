<script lang="ts">
    import { activePopup, activeProject, popupData, projects, shows, usageLog } from "../../../stores"
    import { buildServiceSummaryReport, buildSongActivityReport, buildSongListReport, checkReportSize, sanitizeReportFilename, type ReportTable } from "../../../utils/reports"
    import MaterialButton from "../../inputs/MaterialButton.svelte"

    type ReportTab = "summary" | "activity" | "songs"
    let activeTab: ReportTab = ($popupData?.tab as ReportTab) || "summary"
    let statusMsg = ""

    $: currentProject = $projects[$activeProject || ""] || null
    $: report = computeReport(activeTab, currentProject, $shows, $usageLog?.all || [])

    function computeReport(tab: ReportTab, project: any, showsMap: Record<string, any>, usageEntries: any[]): ReportTable {
        if (tab === "activity") return buildSongActivityReport(usageEntries)
        if (tab === "songs") return buildSongListReport(showsMap)
        return buildServiceSummaryReport(project, showsMap)
    }

    function printReport() {
        statusMsg = ""
        window.print()
    }

    function saveCsv() {
        const sizeCheck = checkReportSize(report.csv)
        if (!sizeCheck.ok) {
            statusMsg = sizeCheck.error || "Report exceeds 10 MB limit."
            return
        }
        const safeName = sanitizeReportFilename(report.filename, "my-worship-report.csv")
        const blob = new Blob([report.csv], { type: "text/csv;charset=utf-8" })
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = safeName
        a.click()
        URL.revokeObjectURL(url)
        statusMsg = `Saved ${safeName}`
    }
</script>

<div class="mw-reports">
    <div class="tabs">
        <button class:active={activeTab === "summary"} on:click={() => (activeTab = "summary")}>Service Summary</button>
        <button class:active={activeTab === "activity"} on:click={() => (activeTab = "activity")}>Song Activity</button>
        <button class:active={activeTab === "songs"} on:click={() => (activeTab = "songs")}>Song List</button>
    </div>

    <div class="table-wrap">
        <h3>{report.title}</h3>
        <table>
            <thead>
                <tr>
                    {#each report.columns as col}
                        <th>{col}</th>
                    {/each}
                </tr>
            </thead>
            <tbody>
                {#if report.rows.length === 0}
                    <tr><td colspan={report.columns.length} class="empty">No data yet.</td></tr>
                {:else}
                    {#each report.rows as row}
                        <tr>
                            {#each row as cell}
                                <td>{cell}</td>
                            {/each}
                        </tr>
                    {/each}
                {/if}
            </tbody>
        </table>
    </div>

    <div class="actions">
        <span class="status">{statusMsg}</span>
        <div class="btns">
            <MaterialButton variant="outlined" on:click={printReport}>Print / Save PDF</MaterialButton>
            <MaterialButton variant="outlined" on:click={saveCsv}>Save CSV</MaterialButton>
            <MaterialButton on:click={() => activePopup.set(null)}>Close</MaterialButton>
        </div>
    </div>
</div>

<style>
    .mw-reports {
        display: flex;
        flex-direction: column;
        gap: 10px;
        min-width: 560px;
        max-height: 70vh;
    }
    .tabs {
        display: flex;
        gap: 4px;
        border-bottom: 1px solid var(--primary-lighter);
    }
    .tabs button {
        padding: 6px 12px;
        border: none;
        border-bottom: 2px solid transparent;
        background: transparent;
        color: var(--text);
        cursor: pointer;
    }
    .tabs button.active {
        border-bottom-color: var(--secondary);
        font-weight: 600;
    }
    .table-wrap {
        flex: 1;
        overflow: auto;
        border: 1px solid var(--primary-lighter);
        border-radius: 4px;
        padding: 8px;
        background: var(--primary-darker);
    }
    h3 {
        margin: 0 0 8px;
        font-size: 13px;
    }
    table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
    }
    th,
    td {
        padding: 5px 8px;
        border-bottom: 1px solid var(--primary-lighter);
        text-align: left;
    }
    .empty {
        opacity: 0.7;
        font-style: italic;
    }
    .actions {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .status {
        font-size: 12px;
        opacity: 0.8;
    }
    .btns {
        display: flex;
        gap: 6px;
    }
</style>
