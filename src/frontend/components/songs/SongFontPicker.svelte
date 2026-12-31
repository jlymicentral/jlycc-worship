<script lang="ts">
    import { createEventDispatcher, onMount } from "svelte"
    import { clampSize, DEFAULT_SIZE, songOverflows, type SongFont } from "../../show/songFont"
    import { special } from "../../stores"
    import type { Show } from "../../../types/Show"
    import { getSystemFontsList } from "../helpers/fonts"
    import { bare, isFontMissing, RECOMMENDED } from "../../show/fontGroups"
    import FontList from "./FontList.svelte"

    export let font: SongFont | null
    export let show: Show | null = null
    export let full = false // every style choice, not only font, size and color

    const dispatch = createEventDispatcher<{ change: SongFont | null; hover: string | null }>()
    let system: string[] = []
    let menu: HTMLDetailsElement
    function choose(value: string) {
        menu.open = false
        set({ family: value })
    }
    function escape(e: KeyboardEvent) {
        if (e.key !== "Escape" || !menu.open) return
        e.stopPropagation()
        menu.open = false
        dispatch("hover", null)
    }
    $: chosen = bare(family) || "Theme font"
    $: missing = isFontMissing(family, system)

    onMount(async () => {
        // loaded before measuring: a canvas falls back silently to another font otherwise
        RECOMMENDED.forEach((name) => document.fonts.load(`bold 40px '${name}'`).catch(() => {}))
        system = (await getSystemFontsList()).map((a) => a.label)
    })

    $: family = font?.family || ""
    $: size = font?.size || DEFAULT_SIZE
    $: color = font?.color
    $: isDefault = !!font && JSON.stringify($special.songFont) === JSON.stringify(font)
    const PRESETS = { White: "#FFFFFF", Yellow: "#FFE066", "Light blue": "#A5D8FF", Green: "#B2F2BB", Black: "#000000" }

    const canvas = document.createElement("canvas").getContext("2d")!
    function measure(text: string) {
        canvas.font = `bold ${size}px ${family || "'Montserrat'"}`
        return canvas.measureText(text).width
    }
    $: overflow = !!show && !!font && songOverflows(show, size, measure, font.lineHeight || 1.2)

    const set = (next: Partial<SongFont>) => dispatch("change", { ...font, family, size, ...next })
    const choice = (e: Event) => (e.currentTarget as HTMLSelectElement).value
    // "" is the theme's own
    const pick = (key: "align" | "vertical", e: Event) => set({ [key]: choice(e) || undefined })
    const number = (value: string) => (value === "" ? undefined : Number(value))
    const boxWith = (next: Partial<{ color: string; opacity: number }>) => ({ color: "#000000", opacity: 50, ...font?.box, ...next })

    function makeDefault(e: Event) {
        const checked = (e.target as HTMLInputElement).checked
        special.update((a) => ({ ...a, songFont: checked && font ? font : undefined }))
    }
</script>

<div class="song-font" data-testid="song-font">
    <!-- not a <select>: macOS draws select options in one font -->
    <details class="fonts" bind:this={menu} on:keydown={escape} on:toggle={() => ((menu = menu), dispatch("hover", null))}>
        <summary aria-label="Song font" style="font-family: {family};">Font: {chosen}</summary>
        <div class="list">
            {#if menu?.open}
                <FontList value={family} {system} on:choose={(e) => choose(e.detail)} on:hover={(e) => dispatch("hover", e.detail)} />
            {/if}
        </div>
    </details>
    {#if missing}<span class="warn" role="alert">{bare(family)} is not on this PC. Another font is shown instead.</span>{/if}
    <button type="button" aria-label="Smaller text" on:click={() => set({ size: clampSize(size - 10) })}>A-</button>
    <span aria-label="Text size">{size}</span>
    <button type="button" aria-label="Bigger text" on:click={() => set({ size: clampSize(size + 10) })}>A+</button>
    <label>Color <input type="color" aria-label="Font color" value={color || "#FFFFFF"} on:change={(e) => set({ color: e.currentTarget.value.toUpperCase() })} /></label>
    {#each Object.entries(PRESETS) as [name, value]}
        <button type="button" class="swatch" class:active={color === value} style="background: {value}" aria-label="{name} text" title="{name} text" on:click={() => set({ color: value })} />
    {/each}
    {#if full}
        <div class="break" />
        <label>
            Align
            <select aria-label="Text align" value={font?.align || ""} on:change={(e) => pick("align", e)}>
                <option value="">Theme</option>
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
            </select>
        </label>
        <label>
            Position
            <select aria-label="Vertical position" value={font?.vertical || ""} on:change={(e) => pick("vertical", e)}>
                <option value="">Theme</option>
                <option value="flex-start">Top</option>
                <option value="center">Middle</option>
                <option value="flex-end">Bottom</option>
            </select>
        </label>
        <label>
            Line spacing
            <select aria-label="Line spacing" value={String(font?.lineHeight || "")} on:change={(e) => set({ lineHeight: number(choice(e)) })}>
                <option value="">Theme</option>
                <option value="1">Tight</option>
                <option value="1.2">Normal</option>
                <option value="1.5">Wide</option>
            </select>
        </label>
        <label>
            Shadow
            <select aria-label="Shadow" value={font?.shadow === undefined ? "" : font.shadow ? "on" : "off"} on:change={(e) => set({ shadow: choice(e) ? choice(e) === "on" : undefined })}>
                <option value="">Theme</option>
                <option value="on">On</option>
                <option value="off">Off</option>
            </select>
        </label>
        <label>
            Outline
            <select aria-label="Outline" value={String(font?.outline ?? "")} on:change={(e) => set({ outline: number(choice(e)) })}>
                <option value="">Theme</option>
                <option value="0">Off</option>
                <option value="3">Thin</option>
                <option value="8">Thick</option>
            </select>
        </label>
        <label><input type="checkbox" checked={!!font?.uppercase} on:change={(e) => set({ uppercase: e.currentTarget.checked || undefined })} /> UPPERCASE</label>
        <div class="break" />
        <label><input type="checkbox" checked={!!font?.box} on:change={(e) => set({ box: e.currentTarget.checked ? boxWith({}) : undefined })} /> Box behind text</label>
        {#if font?.box}
            <label>Box color <input type="color" aria-label="Box color" value={font.box.color} on:change={(e) => set({ box: boxWith({ color: e.currentTarget.value }) })} /></label>
            <label>Box strength <input type="range" min="10" max="100" step="10" aria-label="Box strength" value={font.box.opacity} on:change={(e) => set({ box: boxWith({ opacity: Number(e.currentTarget.value) }) })} /></label>
        {/if}
        <div class="break" />
    {/if}
    {#if font}
        <button type="button" data-testid="screen-look" on:click={() => dispatch("change", null)}>Back to screen look</button>
    {/if}
    <label><input type="checkbox" checked={isDefault} disabled={!font} on:change={makeDefault} /> Set as default for new songs</label>
    {#if overflow}<span class="warn" role="alert">Too big: some slides do not fit the screen.</span>{/if}
</div>

<style>
    .song-font {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        padding: 6px 14px;
        font-size: 12px;
    }
    select,
    button {
        height: 26px;
        border-radius: 4px;
        border: 1px solid var(--line);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-weight: bold;
    }
    select {
        max-width: 180px;
    }
    .fonts {
        position: relative;
    }
    summary {
        height: 26px;
        line-height: 24px;
        min-width: 160px;
        padding: 0 9px;
        border-radius: 4px;
        border: 1px solid var(--line);
        background: var(--primary-lighter);
        font-weight: bold;
        cursor: pointer;
    }
    .list {
        position: absolute;
        z-index: 20;
        width: 280px;
        background: var(--primary);
        border: 1px solid var(--line);
        border-radius: 4px;
    }
    .break {
        width: 100%;
    }
    button {
        padding: 0 9px;
        cursor: pointer;
    }
    input[type="color"] {
        width: 34px;
        height: 26px;
        padding: 0;
        border: 1px solid var(--line);
        background: none;
        cursor: pointer;
    }
    .swatch {
        width: 22px;
        height: 22px;
        padding: 0;
        border-radius: 50%;
    }
    .swatch.active {
        outline: 2px solid var(--secondary);
        outline-offset: 1px;
    }
    .warn {
        color: #ff8787;
        font-weight: bold;
    }
</style>
