<script lang="ts">
    // Font, style and animation of a saved song in one place. Everything here is a preview until Apply.
    import { get } from "svelte/store"
    import { activePopup, popupData, showsCache, special } from "../../../stores"
    import { transitionTypes } from "../../../utils/transitions"
    import { hasOwnStyle, withSongAnimation, withSongFont, type SongAnimation, type SongFont } from "../../../show/songFont"
    import type { Show } from "../../../../types/Show"
    import { history } from "../../helpers/history"
    import { getLayoutRef } from "../../helpers/show"
    import { loadShows } from "../../helpers/setShow"
    import { translateText } from "../../../utils/language"
    import SongFontPicker from "../../songs/SongFontPicker.svelte"
    import SongPreview from "../../songs/SongPreview.svelte"

    const id: string = $popupData.id
    void loadShows([id])

    let tab: "font" | "animation" = "font"
    let index = 0
    // undefined: not touched, so Apply leaves it as it is
    let font: SongFont | null | undefined = undefined
    let animation: SongAnimation | null | undefined = undefined
    let hover: string | null = null
    let thisSlide = false
    let replaceOwn = false
    let replay = 0

    $: show = $showsCache[id] as Show | undefined
    $: ids = show ? [...new Set(getLayoutRef(id).map((a: any) => a.id as string))].filter((slideId) => show!.slides[slideId]) : []
    $: slideId = ids[index] || ""
    $: scope = thisSlide ? { slideIds: [slideId] } : { replaceOwn }

    $: currentFont = font === undefined ? show?.settings?.songFont || null : font
    $: hovered = hover === null ? currentFont : { ...(currentFont || { size: 100 }), family: hover }
    $: previewed = show && (font !== undefined || hover !== null) ? withSongFont(show, hovered, undefined, scope) : show
    $: slides = previewed ? ids.map((a) => previewed!.slides[a]) : []
    $: currentAnimation = animation === undefined ? show?.slides[slideId]?.items?.find((a) => a.actions?.transition)?.actions?.transition || null : animation
    $: changed = font !== undefined || animation !== undefined

    function setAnimation(type: string, duration = currentAnimation?.duration || 500) {
        animation = type ? { type, duration } : null
        replay++
    }

    function apply() {
        const before = get(showsCache)[id]
        if (!before || before.locked || !changed) return
        let next = before
        if (font !== undefined) next = withSongFont(next, font, undefined, scope)
        if (animation !== undefined) next = withSongAnimation(next, animation, scope)
        history({ id: "UPDATE", newData: { data: next }, oldData: { id }, location: { page: "show", id: "show_key" } })
        activePopup.set(null)
    }
</script>

<div class="style-popup" data-testid="song-style">
    <div class="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "font"} class:active={tab === "font"} on:click={() => (tab = "font")}>Font and style</button>
        <button type="button" role="tab" aria-selected={tab === "animation"} class:active={tab === "animation"} on:click={() => (tab = "animation")}>Animation</button>
    </div>

    <div class="columns">
        <div class="controls">
            {#if tab === "font"}
                <SongFontPicker full font={currentFont} show={previewed} on:change={(e) => ((font = e.detail), (hover = null))} on:hover={(e) => (hover = e.detail)} />
            {:else}
                <div class="choices">
                    <button type="button" class:active={!currentAnimation} on:click={() => setAnimation("")}>Screen default</button>
                    {#each transitionTypes as type}
                        <button type="button" class:active={currentAnimation?.type === type.id} on:click={() => setAnimation(type.id)}>{translateText(type.name)}</button>
                    {/each}
                </div>
                <label>
                    Speed
                    <select aria-label="Animation speed" value={String(currentAnimation?.duration || 500)} disabled={!currentAnimation} on:change={(e) => setAnimation(currentAnimation?.type || "fade", Number(e.currentTarget.value))}>
                        <option value="300">Fast</option>
                        <option value="500">Normal</option>
                        <option value="1000">Slow</option>
                    </select>
                </label>
                <button type="button" disabled={!currentAnimation} on:click={() => replay++}>Play preview</button>
            {/if}
        </div>

        <div class="preview">
            <SongPreview bind:index {slides} size={hovered?.size || $special.songFont?.size || 100} family={hovered?.family || ""} lineHeight={hovered?.lineHeight || 1.2} animation={currentAnimation} play={replay} />
        </div>
    </div>

    <div class="footer">
        <fieldset>
            <legend>Apply to</legend>
            <label><input type="radio" bind:group={thisSlide} value={false} /> All slides</label>
            <label><input type="radio" bind:group={thisSlide} value={true} /> This slide only ({index + 1})</label>
            {#if !thisSlide && show && hasOwnStyle(show)}
                <label><input type="checkbox" bind:checked={replaceOwn} /> also slides styled on their own</label>
            {/if}
        </fieldset>
        <button type="button" class="primary" disabled={!changed || show?.locked} on:click={apply}>Apply</button>
        <button type="button" on:click={() => activePopup.set(null)}>Cancel</button>
    </div>
    <p class="hint">Nothing changes on screen or in the song until Apply. Undo works after.</p>
</div>

<style>
    .style-popup {
        display: flex;
        flex-direction: column;
        gap: 8px;
        width: 900px;
        max-width: 100%;
        min-width: 0;
        font-size: 13px;
    }
    .columns {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 12px;
        align-items: start;
        height: min(430px, 52vh);
    }
    .controls {
        height: 100%;
        overflow: auto;
    }
    .choices {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-bottom: 10px;
    }
    .tabs,
    .footer {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 10px;
    }
    fieldset {
        display: flex;
        gap: 12px;
        margin-right: auto;
        border: 1px solid var(--line);
        border-radius: 6px;
        padding: 4px 10px;
    }
    button {
        padding: 5px 14px;
        border: 1px solid var(--line);
        border-radius: 4px;
        background: var(--primary-lighter);
        color: var(--text);
        cursor: pointer;
    }
    button.active,
    button.primary {
        background: var(--secondary);
        color: var(--secondary-text);
        font-weight: bold;
    }
    button:disabled {
        opacity: 0.5;
        cursor: default;
    }
    .hint {
        margin: 0;
        opacity: 0.7;
        font-size: 12px;
    }
</style>
