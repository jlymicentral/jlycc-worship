<script lang="ts">
    // Reusable accessible divider handle for flex/grid panes: drag, double-click to reset, keyboard Arrow/Home, persisted in $resized.
    import { onDestroy } from "svelte"
    import { resized } from "../../stores"
    import { startResizing, stopResizing } from "../../utils/cursor"
    import { clampResize, stepResizeKey } from "../../utils/resize"

    export let id: string
    /** "vertical" bar drags left/right; "horizontal" bar drags up/down */
    export let orientation: "vertical" | "horizontal" = "vertical"
    export let value: number
    export let defaultValue: number
    export let min: number
    export let max: number
    /** Set true when dragging right/down shrinks the target pane (e.g. right-side or bottom-side pane) */
    export let invert = false
    /** Pixels per unit (1 for px panes; containerWidth/100 for percentage panes) */
    export let scale = 1
    export let step = 16
    export let label = "Resize panel"

    let dragging = false
    let startPos = 0
    let startVal = 0

    $: bounds = { min, max, defaultValue }

    function persist(next: number) {
        value = next
        resized.update((a) => ({ ...a, [id]: next }))
    }

    function mousedown(e: MouseEvent) {
        if (e.button !== 0) return
        e.preventDefault()
        dragging = true
        startPos = orientation === "vertical" ? e.clientX : e.clientY
        startVal = value
        startResizing(orientation === "vertical" ? "ew-resize" : "ns-resize")
    }

    function mousemove(e: MouseEvent) {
        if (!dragging) return
        const pos = orientation === "vertical" ? e.clientX : e.clientY
        const delta = ((pos - startPos) * (invert ? -1 : 1)) / (scale || 1)
        persist(clampResize(startVal + delta, bounds, scale === 1 ? 10 : 2))
    }

    function mouseup() {
        if (!dragging) return
        dragging = false
        stopResizing()
    }

    function reset() {
        persist(clampResize(defaultValue, bounds))
    }

    function keydown(e: KeyboardEvent) {
        const next = stepResizeKey(e.key, value, { orientation, invert, bounds, step, shiftKey: e.shiftKey })
        if (next === null) return
        e.preventDefault()
        e.stopPropagation()
        persist(next)
    }

    onDestroy(() => {
        if (dragging) stopResizing()
    })
</script>

<svelte:window on:mousemove={mousemove} on:mouseup={mouseup} />

<!-- svelte-ignore a11y-no-noninteractive-tabindex a11y-no-noninteractive-element-interactions -->
<div
    class="split-handle {orientation}"
    class:dragging
    role="separator"
    tabindex="0"
    aria-orientation={orientation}
    aria-label={label}
    aria-valuenow={Math.round(value)}
    aria-valuemin={Math.round(min)}
    aria-valuemax={Math.round(max)}
    title="Drag to resize · Double-click or press Home to reset"
    data-testid="resize-handle-{id}"
    on:mousedown={mousedown}
    on:dblclick={reset}
    on:keydown={keydown}
/>

<style>
    .split-handle {
        position: relative;
        flex-shrink: 0;
        background: transparent;
        outline: none;
        user-select: none;
        z-index: 5;
    }
    .split-handle.vertical {
        width: 6px;
        cursor: ew-resize;
    }
    .split-handle.horizontal {
        height: 6px;
        cursor: ns-resize;
    }
    .split-handle::after {
        content: "";
        position: absolute;
        inset: 0;
        margin: auto;
        border-radius: 3px;
        background: var(--line, rgba(255, 255, 255, 0.08));
        transition: background 120ms ease;
    }
    .split-handle.vertical::after {
        width: 2px;
        height: 100%;
    }
    .split-handle.horizontal::after {
        height: 2px;
        width: 100%;
    }
    .split-handle:hover::after,
    .split-handle:focus-visible::after,
    .split-handle.dragging::after {
        background: var(--secondary, #f0008c);
    }
</style>
