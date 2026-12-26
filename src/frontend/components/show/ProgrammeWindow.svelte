<script lang="ts">
    // Operator-only programme window. Mounted by MainLayout, so it is never part of an output window.
    // Clicking an item only selects it in the lineup; sending stays with Go Live.
    import { get } from "svelte/store"
    import { onDestroy, tick } from "svelte"
    import { activePage, activeProject, activeShow, mainView, outputs, projects, projectView, resized, showsCache, special } from "../../stores"
    import type { ProgrammeItem } from "../../utils/programme"
    import { activeProgramme, readActiveLiveProgramme } from "../../utils/programmeStore"
    import { placeWindow, programmeJumpIndex, slidePair, type WindowBox } from "../../utils/programmeWindow"
    import { loadShows } from "../helpers/setShow"
    import { getFirstActiveOutput } from "../helpers/output"
    import { getLayoutRef } from "../helpers/show"
    import { blackoutActive, failSafeActive } from "../output/failSafe"
    import OpenProgrammeModal from "./OpenProgrammeModal.svelte"
    import { openProjectItem } from "./project"

    let width = window.innerWidth
    let height = window.innerHeight
    let pickerOpen = false
    let element: HTMLElement

    $: saved = $special.programmeWindow as WindowBox | undefined
    $: box = placeWindow(saved, { width, height }, $resized.rightPanel)
    function save(changes: Partial<WindowBox>) {
        special.update((a) => ({ ...a, programmeWindow: { ...a.programmeWindow, ...changes } }))
    }
    const remember = (next: { x: number; y: number; w: number; h: number }) => save({ ...next, vw: width, vh: height })

    // the programme whose lineup still exists
    $: loaded = $activeProgramme && $projects[$activeProgramme.projectId] && !$projects[$activeProgramme.projectId].deleted ? $activeProgramme : null
    $: lineup = loaded ? $projects[loaded.projectId].shows || [] : []

    $: outSlide = getFirstActiveOutput($outputs)?.out?.slide
    $: liveId = outSlide?.id || ""
    // same "current item" the musicians see
    let current = -1
    $: {
        void [$activeProgramme, $activeProject, $activeShow]
        current = readActiveLiveProgramme(liveId || null)?.current ?? -1
    }

    // slides of the song on screen, else of the selected one
    $: selectedId = !$activeShow?.type || $activeShow.type === "show" ? $activeShow?.id || "" : ""
    $: showId = liveId && $showsCache[liveId] ? liveId : selectedId
    $: show = $showsCache[showId]
    $: ref = show ? getLayoutRef(showId, $showsCache) : []
    $: pair = slidePair(ref, showId === liveId ? (outSlide?.index ?? null) : null)
    $: monitors = [
        { label: $blackoutActive || $failSafeActive ? "Screen blacked out" : "On screen", text: slideText(pair.now) },
        { label: "Next slide", text: slideText(pair.next) }
    ]
    function slideText(index: number | null) {
        if (index === null) return []
        return (show?.slides?.[ref[index]?.id]?.items || []).flatMap((item) => (item.lines || []).map((line) => (line.text || []).map((t) => t.value).join("")))
    }

    $: rows = (loaded?.items || []).map((item: ProgrammeItem, i) => ({ item, i, at: programmeJumpIndex(loaded!, lineup, i) }))

    let list: HTMLElement
    $: if (current >= 0) void tick().then(() => list?.querySelector(".now")?.scrollIntoView({ block: "nearest" }))

    async function jump(at: number) {
        if (at < 0 || !loaded) return
        const entry = lineup[at]
        activePage.set("show")
        mainView.set("show")
        projectView.set(false)
        activeProject.set(loaded.projectId)
        if ((entry.type || "show") === "show") await loadShows([entry.id])
        openProjectItem(loaded.projectId, at)
    }

    // drag by the header
    let drag: { dx: number; dy: number } | null = null
    function startDrag(e: PointerEvent) {
        if ((e.target as HTMLElement).closest("button")) return
        drag = { dx: e.clientX - box.x, dy: e.clientY - box.y }
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    }
    function move(e: PointerEvent) {
        if (!drag) return
        remember({ w: box.w, h: box.h, x: Math.max(0, Math.min(e.clientX - drag.dx, width - box.w)), y: Math.max(0, Math.min(e.clientY - drag.dy, height - box.h)) })
    }

    // native resize handle: keep what the operator made it
    let observer: ResizeObserver | null = null
    $: if (element && !observer) {
        observer = new ResizeObserver(() => {
            const w = element.offsetWidth
            const h = element.offsetHeight
            if (w && h && (Math.abs(w - box.w) > 1 || Math.abs(h - box.h) > 1)) remember({ x: get(special).programmeWindow?.x ?? box.x, y: get(special).programmeWindow?.y ?? box.y, w, h })
        })
        observer.observe(element)
    } else if (!element && observer) {
        observer.disconnect()
        observer = null
    }
    onDestroy(() => observer?.disconnect())
</script>

<svelte:window bind:innerWidth={width} bind:innerHeight={height} />

{#if saved?.open}
    <section class="programme-window" aria-label="Programme" bind:this={element} style="left: {box.x}px; top: {box.y}px; width: {box.w}px; height: {box.h}px;">
        <header on:pointerdown={startDrag} on:pointermove={move} on:pointerup={() => (drag = null)} on:pointercancel={() => (drag = null)}>
            <b>{loaded ? loaded.title : "Programme"}</b>
            {#if loaded?.date}<span class="dim">{loaded.date}</span>{/if}
            <button type="button" aria-label="Close programme window" on:click={() => save({ open: false })}>×</button>
        </header>

        {#if !loaded}
            <div class="empty">
                <p>No programme is open.</p>
                <button type="button" on:click={() => (pickerOpen = true)}>Open programme</button>
            </div>
        {:else}
            <ol bind:this={list}>
                {#each rows as { item, i, at }}
                    <li class:now={i === current} class:next={current >= 0 && i === current + 1}>
                        <button type="button" disabled={at < 0} title={at < 0 ? "Not in your library or lineup" : "Show in the lineup (does not go live)"} on:click={() => jump(at)}>
                            <span class="time">{item.time}</span>
                            <span class="what">
                                <span class="title">
                                    {item.type === "song" ? "♪ " : ""}{item.type === "song" ? item.songTitle || item.title : item.title}
                                    {#if i === current}<em>NOW</em>{:else if current >= 0 && i === current + 1}<em>NEXT</em>{/if}
                                </span>
                                {#if item.leader || item.key}
                                    <span class="dim">{[item.leader, item.key ? `Key ${item.key}` : ""].filter(Boolean).join(" · ")}</span>
                                {/if}
                                {#if item.note}<span class="dim">{item.note}</span>{/if}
                                {#if item.noteLights}<span class="dim">Lights: {item.noteLights}</span>{/if}
                                {#if item.noteSound}<span class="dim">Sound: {item.noteSound}</span>{/if}
                                {#if item.type === "song" && at < 0}<span class="missing">Not in library</span>{/if}
                            </span>
                        </button>
                    </li>
                {/each}
            </ol>
        {/if}

        <div class="monitors">
            {#each monitors as monitor}
                <figure>
                    <figcaption>{monitor.label}</figcaption>
                    <div>
                        {#each monitor.text as line}
                            <span>{line}</span>
                        {:else}
                            <span class="dim">–</span>
                        {/each}
                    </div>
                </figure>
            {/each}
        </div>
    </section>
{/if}

<OpenProgrammeModal bind:open={pickerOpen} />

<style>
    .programme-window {
        position: fixed;
        z-index: 200; /* over the floating slide toolbar (199), under popups */
        display: flex;
        flex-direction: column;
        overflow: hidden;
        resize: both;
        min-width: 260px;
        min-height: 240px;
        max-width: 100vw;
        max-height: 100vh;
        border: 1px solid var(--line-strong);
        border-radius: 8px;
        background: var(--primary);
        color: var(--text);
        box-shadow: 0 8px 30px rgba(0, 0, 0, 0.5);
        font-size: 13px;
    }
    header {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px 10px;
        border-bottom: 1px solid var(--line);
        background: var(--primary-darker);
        cursor: move;
        user-select: none;
        touch-action: none;
    }
    header b {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }
    header button {
        margin-inline-start: auto;
    }
    button {
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        cursor: pointer;
    }
    button:disabled {
        cursor: default;
    }
    .empty {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
    }
    .empty button {
        padding: 6px 12px;
    }
    ol {
        flex: 1;
        min-height: 0;
        margin: 0;
        padding: 4px;
        overflow-y: auto;
        list-style: none;
    }
    li button {
        display: flex;
        gap: 8px;
        width: 100%;
        padding: 5px 8px;
        border: 1px solid transparent;
        background: none;
        text-align: start;
    }
    li button:hover:not(:disabled) {
        border-color: var(--line-strong);
    }
    li.now button {
        border-color: var(--secondary);
        background: var(--secondary-opacity);
    }
    li.next button {
        border: 1px dashed var(--secondary);
    }
    .time {
        min-width: 40px;
        font-variant-numeric: tabular-nums;
        color: var(--text-muted);
    }
    .what {
        display: flex;
        flex-direction: column;
        min-width: 0;
        overflow-wrap: anywhere;
    }
    .title {
        font-weight: bold;
    }
    em {
        margin-inline-start: 6px;
        font-size: 10px;
        font-style: normal;
        color: var(--secondary);
    }
    .dim {
        font-size: 12px;
        color: var(--text-muted);
    }
    .missing {
        font-size: 12px;
        color: var(--danger);
    }
    .monitors {
        display: flex;
        gap: 6px;
        padding: 6px 8px 14px; /* room for the resize handle */
        border-top: 1px solid var(--line);
    }
    figure {
        flex: 1;
        min-width: 0;
        margin: 0;
    }
    figcaption {
        margin-bottom: 2px;
        font-size: 10px;
        text-transform: uppercase;
        color: var(--text-muted);
    }
    figure div {
        display: flex;
        flex-direction: column;
        justify-content: center;
        aspect-ratio: 16 / 9;
        overflow: hidden;
        padding: 4px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: #000;
        font-size: 10px;
        font-weight: bold;
        text-align: center;
    }
</style>
