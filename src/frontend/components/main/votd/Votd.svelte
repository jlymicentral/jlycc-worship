<script lang="ts">
    import { onDestroy } from "svelte"
    import { setActiveScripture } from "../../../converters/bible"
    import { parseEngScriptureRefToNumbers } from "../../../converters/bibleReference"
    import { activeDrawerTab, activePage, activeProject, activeScripture, drawer, drawerTabsData, openScripture, scriptures } from "../../../stores"
    import { createScriptureShow, formatBibleText, loadJsonBible, openBibleCatalog } from "../../drawer/bible/scripture"
    import { history } from "../../helpers/history"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import { VERSES } from "./verses"
    import { getBibleOrder, getVerses, votdFor } from "./votd"

    let reference = votdFor(new Date())
    let isToday = true
    // the app can stay open past midnight
    const interval = setInterval(() => isToday && (reference = votdFor(new Date())), 60 * 1000)
    onDestroy(() => clearInterval(interval))

    let verse: { bibleId: string; label: string; text: string } | null = null
    let hasBible = false

    $: ref = parseEngScriptureRefToNumbers(reference)!
    $: bibleIds = getBibleOrder($scriptures, $drawerTabsData.scripture?.activeSubTab || "").join()
    $: loadVerse(reference, bibleIds)
    async function loadVerse(currentReference: string, ids: string) {
        let result: typeof verse = null
        for (const id of ids.split(",").filter(Boolean)) {
            const bible = await loadJsonBible(id)
            const content = bible && getVerses(bible.data, ref)
            if (!content) continue
            const text = new DOMParser().parseFromString(formatBibleText(content.text), "text/html").body.textContent || ""
            result = { bibleId: id, label: `${content.bookName} ${currentReference.split(" ").at(-1)}`, text }
            break
        }
        if (currentReference !== reference || ids !== bibleIds) return // changed while loading
        verse = result
        hasBible = !!ids
    }

    function nextVerse() {
        isToday = false
        const others = VERSES.filter((a) => a !== reference)
        reference = others[Math.floor(Math.random() * others.length)]
    }

    function selectBible() {
        const tabId = $drawerTabsData.scripture?.activeSubTab || ""
        const versions = $scriptures[tabId]?.collection?.versions || [tabId]
        if (versions[0] !== verse!.bibleId) setActiveScripture(verse!.bibleId)
    }

    // selects the verse in the Scripture tab, the operator still has to play it
    function showInPreview() {
        selectBible()
        activePage.set("show")
        activeDrawerTab.set("scripture")
        if ($drawer.height <= 40) drawer.set({ height: $drawer.stored || 300, stored: null })
        openScripture.set({ book: ref.book, chapter: ref.chapter, verses: [ref.verses], play: false })
    }

    function addToSchedule() {
        selectBible()
        if (!$activeProject) history({ id: "UPDATE", location: { page: "show", id: "project" } })
        activeScripture.set({ id: verse!.bibleId, reference: { book: ref.book, chapters: [ref.chapter], verses: [ref.verses] } })
        createScriptureShow()
    }
</script>

<section class="votd" aria-label="Verse of the day">
    {#if verse}
        <p class="text" title={verse.text}>{verse.text}</p>
    {/if}
    <p class="reference">{isToday ? "Verse of the day · " : ""}{verse?.label || reference}</p>

    <div class="actions">
        {#if verse}
            <MaterialButton small title="Opens in preview. Nothing goes live." on:click={showInPreview}>Open in preview</MaterialButton>
            <MaterialButton small on:click={addToSchedule}>Add to schedule</MaterialButton>
        {:else if !hasBible}
            <MaterialButton small icon="download" on:click={openBibleCatalog}>Download a Bible</MaterialButton>
        {/if}
        <MaterialButton small on:click={nextVerse}>Next verse</MaterialButton>
    </div>
</section>

<style>
    /* hidden when the start screen is too short for it */
    .votd {
        display: none;
        width: min(520px, 100%);
        margin-top: 18px;
        padding: 0 10px;
        font-size: 0.85em;
    }

    .text {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 3;
        line-clamp: 3;
        overflow: hidden;
        white-space: normal;
        font-style: italic;
        opacity: 0.75;
    }

    .reference {
        margin-top: 3px;
        font-weight: bold;
        white-space: normal;
        opacity: 0.75;
    }

    .actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 4px;
        margin-top: 4px;
    }
    .actions :global(button) {
        padding: 3px 10px;
        font-size: 0.95em;
        font-weight: normal;
        opacity: 0.8;
    }

    @media screen and (max-width: 800px) {
        .votd {
            margin-top: 8px;
            font-size: 0.75em;
        }
    }
    @container splash (min-height: 400px) {
        .votd {
            display: block;
        }
    }
    @container splash (min-height: 310px) and (max-width: 520px) {
        .votd {
            display: block;
        }
    }
</style>
