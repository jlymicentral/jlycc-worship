<script lang="ts">
    import { custom } from "../../utils/transitions"
    import { getOutputResolution } from "../helpers/output"
    import { songOverflows } from "../../show/songFont"
    import { outputs, styles } from "../../stores"
    import type { Show, Slide } from "../../../types/Show"

    export let slides: Slide[] = []
    export let background: string | undefined = undefined
    export let size = 100
    export let family = ""
    export let lineHeight = 1.2
    // a new play number runs the animation again, on the slide only
    export let animation: { type: string; duration: number } | null = null
    export let play = 0

    // text boxes are made for a 1080 tall screen: fit them to this output, as the app does
    const fit = (style: string, ratio: number) => style.replace(/(^|;)(\s*)(top|height):\s*([0-9.]+)px/g, (_m, a, b, key, value) => `${a}${b}${key}:${Math.round(Number(value) * ratio)}px`)
    $: fitted = slides.map((slide) => ({ ...slide, items: (slide.items || []).map((item) => ({ ...item, style: fit(item.style || "", screen.height / 1080) })) }))
    $: items = fitted[index]?.items || []

    const canvas = document.createElement("canvas").getContext("2d")!
    $: overflow = songOverflows(
        { slides: fitted } as unknown as Show,
        size,
        (text) => {
            canvas.font = `bold ${size}px ${family || "'Montserrat'"}`
            return canvas.measureText(text).width
        },
        lineHeight
    )

    let outputId = ""
    export let index = 0
    let width = 0

    $: screens = Object.entries($outputs).filter(([, a]) => !a.stageOutput)
    $: output = $outputs[outputId || screens[0]?.[0] || ""]
    // the same size the app lays slides out on for this output
    $: screen = getOutputResolution(outputId || screens[0]?.[0] || "", $outputs, false, "", $styles)
    $: color = background || $styles[output?.style || ""]?.background || "#000000"
    $: shrunk = slides.some((slide) => (slide?.items || []).some((item) => (item.lines || []).some((line) => (line.text || []).some((text) => Number(/font-size:\s*(\d+)px/.exec(text.style || "")?.[1]) < size))))
    $: index = Math.min(index, Math.max(0, slides.length - 1))
</script>

<div class="bar">
    <label>
        Preview on
        <select aria-label="Preview on" value={outputId || screens[0]?.[0]} on:change={(e) => (outputId = e.currentTarget.value)}>
            {#each screens as [id, screen]}
                <option value={id}>{screen.name}</option>
            {/each}
        </select>
    </label>
</div>

<div class="frame" data-testid="song-slide-preview" bind:clientWidth={width} style="height: {(width * screen.height) / screen.width}px;background: {color};">
    <div class="screen" style="width: {screen.width}px;height: {screen.height}px;transform: scale({width / screen.width});">
        {#key play}
            <div in:custom={play && animation ? animation : { type: "none" }}>
                {#each items as item}
                    <!-- align-items places the lines up or down, as on the screen -->
                    <div class="box" style="{item.style};{item.align || ''}">
                        <div class="lines">
                            {#each item.lines || [] as line}
                                <div style={line.align}>
                                    {#each line.text || [] as text}<span style={text.style}>{text.value}</span>{/each}
                                </div>
                            {/each}
                        </div>
                    </div>
                {/each}
            </div>
        {/key}
    </div>
</div>

<div class="bar">
    <button type="button" disabled={index <= 0} aria-label="Previous slide" on:click={() => index--}>&lsaquo;</button>
    <span>Slide {slides.length ? index + 1 : 0} / {slides.length}</span>
    <button type="button" disabled={index >= slides.length - 1} aria-label="Next slide" on:click={() => index++}>&rsaquo;</button>
</div>
{#if shrunk}
    <div class="bar warn" role="status">Some long words are shown smaller so they stay whole.</div>
{/if}
{#if overflow}
    <div class="bar warn" role="alert">Too big: some slides do not fit the screen. Use A- or fewer lines per slide.</div>
{/if}

<style>
    .bar {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        font-size: 12px;
    }
    .frame {
        position: relative;
        flex-shrink: 0;
        overflow: hidden;
        border: 1px solid var(--line);
        border-radius: 8px;
    }
    .screen {
        position: absolute;
        transform-origin: top left;
        font-size: 100px;
        line-height: 1.2;
    }
    .box {
        position: absolute;
        display: flex;
        align-items: center;
        text-align: center;
    }
    .lines {
        width: 100%;
    }
    .warn {
        color: #ff8787;
        font-weight: bold;
    }
    select,
    button {
        padding: 3px 10px;
        border: 1px solid var(--line);
        border-radius: 4px;
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
    }
</style>
