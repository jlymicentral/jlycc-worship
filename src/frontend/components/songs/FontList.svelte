<script lang="ts">
    // Every font in its own type. Only the rows on screen exist, so hundreds of installed fonts stay smooth.
    import { createEventDispatcher } from "svelte"
    import { bare, fontGroups } from "../../show/fontGroups"

    export let value = "" // CSS family, "" is the theme font
    export let system: string[] = []

    const dispatch = createEventDispatcher<{ choose: string; hover: string | null }>()
    const ROW = 30
    const HEIGHT = 270

    let search = ""
    let top = 0
    let list: HTMLDivElement
    let active = -1

    $: rows = [{ title: "", name: "" }, ...fontGroups(system, search).flatMap((group) => [{ title: group.title, name: "" }, ...group.fonts.map((name) => ({ title: "", name }))])]
    $: first = Math.max(0, Math.floor(top / ROW) - 3)
    $: visible = rows.slice(first, first + Math.ceil(HEIGHT / ROW) + 6)

    const familyOf = (name: string) => (name ? `'${name}'` : "")

    function preview(index: number) {
        if (index === active) return
        active = index
        dispatch("hover", index < 0 ? null : familyOf(rows[index].name))
    }

    function keydown(e: KeyboardEvent) {
        if (e.key === "Enter" && active >= 0) {
            e.preventDefault()
            dispatch("choose", familyOf(rows[active].name))
            return
        }
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
        e.preventDefault()
        e.stopPropagation()
        const step = e.key === "ArrowDown" ? 1 : -1
        let next = active < 0 ? rows.findIndex((row) => row.name && row.name === bare(value)) : active
        do next += step
        while (rows[next]?.title)
        if (!rows[next]) return
        preview(next)
        if (next * ROW < list.scrollTop) list.scrollTop = next * ROW
        else if ((next + 1) * ROW > list.scrollTop + HEIGHT) list.scrollTop = (next + 1) * ROW - HEIGHT
    }
</script>

<input type="search" aria-label="Find a font" placeholder="Find a font" bind:value={search} on:input={() => (active = -1)} on:keydown={keydown} />
<!-- svelte-ignore a11y-mouse-events-have-key-events -->
<div class="rows" role="listbox" aria-label="Fonts" tabindex="0" bind:this={list} style="max-height: {HEIGHT}px;" on:scroll={() => (top = list.scrollTop)} on:keydown={keydown} on:mouseleave={() => preview(-1)}>
    <div style="height: {rows.length * ROW}px;position: relative;">
        {#each visible as row, i (first + i)}
            {#if row.title}
                <span class="head" style="top: {(first + i) * ROW}px;">{row.title}</span>
            {:else}
                <button type="button" role="option" aria-selected={bare(value) === row.name} class:active={active === first + i} class:chosen={bare(value) === row.name} style="top: {(first + i) * ROW}px;font-family: {familyOf(row.name) || 'inherit'};" on:mouseenter={() => preview(first + i)} on:click={() => dispatch("choose", familyOf(row.name))}>{row.name || "Theme font"}</button>
            {/if}
        {/each}
    </div>
</div>

<style>
    input {
        width: 100%;
        padding: 5px 8px;
        border: 0;
        border-bottom: 1px solid var(--line);
        background: var(--primary-darker);
        color: var(--text);
    }
    .rows {
        overflow-y: auto;
    }
    button,
    .head {
        position: absolute;
        left: 0;
        right: 0;
        height: 30px;
        padding: 0 9px;
        text-align: start;
        white-space: nowrap;
        overflow: hidden;
    }
    button {
        border: 0;
        background: none;
        color: var(--text);
        font-size: 16px;
        cursor: pointer;
    }
    button.chosen {
        font-weight: bold;
        border-left: 3px solid var(--secondary);
    }
    button.active {
        background: var(--secondary);
        color: var(--secondary-text);
    }
    .head {
        line-height: 38px;
        opacity: 0.7;
        font-size: 11px;
        text-transform: uppercase;
    }
</style>
