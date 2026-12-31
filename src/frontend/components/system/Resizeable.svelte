<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import { drawer, editColumns, localeDirection, os, resized } from "../../stores"
    import { DEFAULT_WIDTH } from "../../utils/common"
    import { startResizing, stopResizing } from "../../utils/cursor"
    import { stepResizeKey } from "../../utils/resize"
    import Icon from "../helpers/Icon.svelte"

    export let id: string
    export let side: "left" | "right" | "top" | "bottom" = "left"

    const originalSide = side
    $: if ($localeDirection === "rtl") {
        side = originalSide === "left" ? "right" : originalSide === "right" ? "left" : originalSide
    } else {
        side = originalSide
    }

    export let defaultWidth = DEFAULT_WIDTH
    let width: number = defaultWidth
    let handleWidth = 4
    export let maxWidth: number = defaultWidth * 2.2
    export let minWidth: number = handleWidth

    $: if (!mouse && $resized[id]) width = $resized[id]

    let loaded = false
    onMount(() => {
        if ($resized[id] !== undefined) width = $resized[id]
        setTimeout(() => {
            width = $resized[id] ?? defaultWidth
            // reset to default if closed on startup
            if ((id === "leftPanel" || id === "rightPanel") && width <= handleWidth) width = defaultWidth
            loaded = true
        }, 2000)
    })

    $: horizontal = side === "left" || side === "right"
    $: effectiveMax = horizontal && typeof window !== "undefined" ? Math.min(maxWidth, Math.max(minWidth, window.innerWidth - 360)) : maxWidth

    function resetWidth() {
        width = defaultWidth
        loaded = true
        storeValue()
    }

    function handleKeydown(e: KeyboardEvent) {
        const next = stepResizeKey(e.key, width, {
            orientation: horizontal ? "vertical" : "horizontal",
            invert: side === "right" || side === "bottom",
            bounds: { min: minWidth, max: effectiveMax, defaultValue: defaultWidth },
            step: 16,
            shiftKey: e.shiftKey
        })
        if (next === null) return
        e.preventDefault()
        e.stopPropagation()
        width = next
        loaded = true
        storeValue()
    }

    let move = false
    let mouse: null | { x: number; y: number; offset: number; target: any } = null

    $: handleWidth = width <= 8 ? 6 : 4

    function panelOf(e: any): HTMLElement | null {
        return e.currentTarget instanceof HTMLElement ? e.currentTarget : e.target?.closest?.(".panel") || null
    }

    const conditions = {
        left: (e: any) => {
            const r = panelOf(e)?.getBoundingClientRect()
            return !!r && r.right - e.clientX <= handleWidth + 1 && r.right - e.clientX >= -1
        },
        right: (e: any) => {
            const r = panelOf(e)?.getBoundingClientRect()
            return !!r && e.clientX - r.left <= handleWidth + 1 && e.clientX - r.left >= -1
        },
        top: (e: any) => {
            const r = panelOf(e)?.getBoundingClientRect()
            return !!r && r.bottom - e.clientY <= handleWidth + 1 && r.bottom - e.clientY >= -1
        },
        bottom: (e: any) => {
            const r = panelOf(e)?.getBoundingClientRect()
            return !!r && e.clientY - r.top <= handleWidth + 1 && e.clientY - r.top >= -1
        }
    }

    function mousedown(e: any) {
        if (!conditions[side](e)) return

        startResizing(side === "left" || side === "right" ? "ew-resize" : "ns-resize")

        mouse = {
            x: e.clientX,
            y: e.clientY,
            offset: side === "top" || side === "bottom" ? window.innerHeight - width - e.clientY : window.innerWidth - width - e.clientX,
            target: e.target
        }
    }

    const widths = {
        left: (e: any) => e.clientX,
        right: (e: any) => window.innerWidth - e.clientX - mouse!.offset,
        top: (e: any) => e.clientY,
        bottom: (e: any) => window.innerHeight - e.clientY - mouse!.offset
    }

    const MIN_WIDTH = 0.69
    function getWidth(width: number) {
        if (width < (defaultWidth * MIN_WIDTH) / 2) return minWidth
        if (width < defaultWidth * MIN_WIDTH) return defaultWidth * MIN_WIDTH
        if (width > defaultWidth - 20 && width < defaultWidth + 20) return defaultWidth
        if (width > effectiveMax) return effectiveMax
        if (side === "bottom") {
            const availableHeight = window.innerHeight - ($os.platform === "win32" ? 25 : 0) - $drawer.height - 40
            if (width > availableHeight) return availableHeight
        }
        move = true
        return width
    }

    function mousemove(e: any) {
        if (mouse) width = getWidth(widths[side](e))
    }

    let storeWidth: null | number = null
    function click(e: any) {
        if (move || !conditions[side](e)) {
            move = false
            return
        }

        if (width > minWidth) {
            // don't click to close, only to open (to prevent accidentally closing without knowing)
            // storeWidth = width
            // width = minWidth
            return
        }

        width = storeWidth === null || storeWidth < defaultWidth / 2 ? defaultWidth : storeWidth
        storeWidth = null
    }

    // const handleKeydown = createKeydownHandler((_e: KeyboardEvent) => {
    //     if (width <= minWidth) {
    //         width = storeWidth === null || storeWidth < defaultWidth / 2 ? defaultWidth : storeWidth
    //         storeWidth = null
    //     }
    // })

    $: if (width !== null) storeValue()
    function storeValue() {
        if (!loaded) return

        resized.update((a) => {
            a[id] = width
            return a
        })

        if (side === "left") {
            let gap = maxWidth - defaultWidth
            let triple = defaultWidth + gap * 0.8
            let double = defaultWidth + gap * 0.4
            if (width > triple && $editColumns === 2) {
                editColumns.set(3)
            } else if (width > double && width < triple && ($editColumns === 1 || $editColumns === 3)) {
                editColumns.set(2)
            } else if (width <= double && $editColumns === 2) {
                editColumns.set(1)
            }
        }
    }

    function mouseup(e: any) {
        if (mouse) {
            stopResizing()
            mouse = null
        }
        if (!e.target?.closest?.(".panel")) move = false
    }

    onDestroy(() => {
        if (mouse) stopResizing()
    })
</script>

<svelte:window on:mouseup={mouseup} on:mousemove={mousemove} />

<!-- Did not work, and broke presentation navigation: -->
<!-- on:keydown={handleKeydown}
role="button"
tabindex="0"
aria-label="Resize panel {id}"
aria-expanded={width > minWidth} -->
<div {id} style="{side === 'left' || side === 'right' ? 'width' : 'height'}: {width}px;{side === 'left' || side === 'right' ? '' : `min-height: ${width}px;`} --handle-width: {handleWidth}px" class="panel bar_{side}" class:zero={width <= handleWidth} on:mousedown={mousedown} on:click={click} on:dblclick={(e) => { if (conditions[side](e)) resetWidth() }}>
    <!-- svelte-ignore a11y-no-noninteractive-tabindex a11y-no-noninteractive-element-interactions -->
    <div
        class="resize-a11y {side}"
        role="separator"
        tabindex="0"
        aria-orientation={horizontal ? "vertical" : "horizontal"}
        aria-label="Resize {id}"
        aria-valuenow={Math.round(width)}
        aria-valuemin={Math.round(minWidth)}
        aria-valuemax={Math.round(effectiveMax)}
        title="Drag to resize · Double-click or press Home to reset"
        on:dblclick|stopPropagation={resetWidth}
        on:keydown={handleKeydown}
    />
    {#if width <= handleWidth}
        <Icon id="arrow_right" size={1.3} white />
    {/if}

    <slot {width} />
</div>

<style>
    div {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        overflow: hidden;
        position: relative;
        /* background: var(--primary); */

        /* pressing shift when active created an outline around the element */
        outline: none;
    }

    :global(.bar_left) {
        padding-inline-end: var(--handle-width);
        /* border-radius: 0 12px 12px 0; */
        /* box-shadow: 2px 0 14px rgb(0 0 0 / 0.12); */
    }
    :global(.bar_right) {
        padding-inline-start: var(--handle-width);
        /* border-radius: 12px 0 0 12px; */
        /* box-shadow: -2px 0 14px rgb(0 0 0 / 0.12); */
    }
    :global(.bar_top) {
        padding-bottom: var(--handle-width);
        /* box-shadow: 0 2px 14px rgb(0 0 0 / 0.12); */
    }
    :global(.bar_bottom) {
        padding-top: var(--handle-width);
        /* box-shadow: 0 -2px 14px rgb(0 0 0 / 0.12); */
    }

    div::after {
        content: "";
        background-color: var(--primary-lighter);
        position: absolute;
        width: 100%;
        height: 100%;
    }
    .zero::after {
        /* background-color: var(--secondary); */
        background-color: var(--primary-lighter);
    }
    .zero :global(svg) {
        pointer-events: none;

        z-index: 1;
        position: absolute;
        top: 50%;

        left: 50%;
        transform: translate(-50%, -50%);

        /* right: 0;
        transform: translate(62%, -50%); */
    }
    .bar_right.zero :global(svg) {
        transform: translate(-50%, -50%) rotate(180deg);

        /* right: unset;
        left: 0;
        transform: translate(-62%, -50%) rotate(180deg); */
    }
    .bar_bottom.zero :global(svg) {
        transform: translate(-50%, -50%) rotate(-90deg);
    }
    .bar_top.zero :global(svg) {
        transform: translate(-50%, -50%) rotate(90deg);
    }

    div:global(.bar_left)::after {
        right: 0; /* stylelint-disable-line */
        width: var(--handle-width);
        cursor: ew-resize;
    }
    div:global(.bar_right)::after {
        left: 0; /* stylelint-disable-line */
        width: var(--handle-width);
        cursor: ew-resize;
    }
    div:global(.bar_top)::after {
        bottom: 0;
        height: var(--handle-width);
        cursor: ns-resize;
    }
    div:global(.bar_bottom)::after {
        top: 0;
        height: var(--handle-width);
        cursor: ns-resize;
    }
    .resize-a11y {
        position: absolute;
        z-index: 3;
        background: transparent;
        outline: none;
        pointer-events: none;
    }
    .resize-a11y::after {
        display: none;
        pointer-events: none;
    }
    .resize-a11y.left {
        top: 0;
        right: 0;
        bottom: 0;
        width: var(--handle-width);
        cursor: ew-resize;
    }
    .resize-a11y.right {
        top: 0;
        left: 0;
        bottom: 0;
        width: var(--handle-width);
        cursor: ew-resize;
    }
    .resize-a11y.top {
        left: 0;
        right: 0;
        bottom: 0;
        height: var(--handle-width);
        cursor: ns-resize;
    }
    .resize-a11y.bottom {
        left: 0;
        right: 0;
        top: 0;
        height: var(--handle-width);
        cursor: ns-resize;
    }
    .resize-a11y:focus-visible {
        background: var(--secondary);
    }
</style>
