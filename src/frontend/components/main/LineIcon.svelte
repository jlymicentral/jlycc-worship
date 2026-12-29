<script context="module" lang="ts">
    // one stroke weight for the whole shell, drawn inline so it works offline
    const paths = {
        new: "M6 3h8l4 4v14H6z M14 3v4h4 M12 11v6 M9 14h6",
        open: "M3 6h6l2 2h10v11H3z",
        save: "M5 4h11l3 3v13H5z M8 4v5h7V4 M8 20v-6h8v6",
        search: "M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14z M20 20l-4-4",
        remote: "M4 9a12 12 0 0 1 16 0 M7 12.5a8 8 0 0 1 10 0 M10 16a3 3 0 0 1 4 0 M12 19h.01",
        views: "M3 5h11v14H3z M16 9h5v10h-5z",
        listen: "M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z M6 11a6 6 0 0 0 12 0 M12 17v4 M9 21h6",
        autopilot: "M12 3l2 7l7 2l-7 2l-2 7l-2-7l-7-2l7-2z",
        chat: "M4 5h16v11H11l-5 4v-4H4z",
        alerts: "M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z M10 21h4",
        undo: "M9 7L4 12l5 5 M4 12h10a6 6 0 0 1 6 6",
        redo: "M15 7l5 5l-5 5 M20 12H10a6 6 0 0 0-6 6",
        lock: "M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4",
        unlock: "M5 11h14v10H5z M8 11V7a4 4 0 0 1 7.5-2",
        options: "M4 7h16 M4 12h16 M4 17h10",
        more: "M5 12h.01 M12 12h.01 M19 12h.01",
        settings:
            "M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33a1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
        refresh: "M21 12a9 9 0 0 1-15.5 6.36L3 16 M3 21v-5h5 M3 12a9 9 0 0 1 15.5-6.36L21 8 M21 3v5h-5",
        show: "M3 5h18v12H3z M8 21h8 M12 17v4",
        songs: "M9 18V6l10-2v12 M6 15a3 3 0 1 0 0 6a3 3 0 0 0 0-6z M16 13a3 3 0 1 0 0 6a3 3 0 0 0 0-6z",
        scripture: "M5 4h14v16H7a2 2 0 0 1-2-2z M5 18a2 2 0 0 1 2-2h12",
        media: "M3 5h18v14H3z M3 17l5-5l4 4l3-3l6 6 M9 9h.01",
        stage: "M12 3l9 5l-9 5l-9-5z M3 12l9 5l9-5 M3 16l9 5l9-5"
    }
</script>

<script lang="ts">
    export let id: keyof typeof paths
</script>

<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width={id === "more" ? 2.6 : 1.65} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d={paths[id]} />
</svg>
