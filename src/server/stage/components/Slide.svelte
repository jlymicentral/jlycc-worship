<script lang="ts">
    import { getStyleResolution } from "../../common/util/getStyleResolution"
    import { clone } from "../../common/util/helpers"
    import { getSlideTextItems, shouldItemBeShown } from "../util/itemHelpers"
    import { output, stageLayout, stageMessage } from "../util/stores"
    import Stagebox from "./Stagebox.svelte"
    import Zoomed from "./Zoomed.svelte"

    import { onDestroy, onMount, setContext } from "svelte"

    let width: number = 0
    let height: number = 0
    $: resolution = width > 0 && height > 0 ? { width, height } : ($stageLayout?.settings?.resolution || { width: 1920, height: 1080 })

    // debounce remounting when resizing to avoid rapid remounts causing lag
    let resizeKey: string = `${width}-${height}-${Date.now()}`
    let resizeTimeout: ReturnType<typeof setTimeout> | null = null
    $: if (width !== 0 || height !== 0) {
        clearResizeTimeout()
        resizeTimeout = setTimeout(() => {
            // The mobile keyboard resizes the viewport; remounting would remove the focused input.
            if (document.activeElement?.matches("input, textarea, [contenteditable='true']")) return
            resizeKey = `${width}-${height}-${Date.now()}`
        }, 200)
    }

    onDestroy(() => clearResizeTimeout())
    function clearResizeTimeout() {
        if (resizeTimeout) clearTimeout(resizeTimeout)
    }

    let conditionsUpdater = 0
    onMount(() => {
        const interval = setInterval(() => {
            if (Object.values($stageLayout?.items || {}).find((a) => a?.conditions)) conditionsUpdater++
        }, 3000)

        return () => {
            clearInterval(interval)
        }
    })

    // a layout without a Chat item still has to show the operator's message
    $: hasChat = Object.values($stageLayout?.items || {}).some((a) => a?.type === "chat")

    let layoutMounted = false
    setContext("layoutMounted", () => layoutMounted)
    $: if ($stageLayout || resizeKey) {
        layoutMounted = false
        setTimeout(() => {
            layoutMounted = true
        }, 100)
    }
</script>

<div class="main" bind:offsetWidth={width} bind:offsetHeight={height}>
    <div class="slide">
        {#if $stageLayout}
            <!-- {#key show.settings.autoStretch} -->
            <!-- dynamicResolution={show.settings.autoStretch !== false} -->
            {#key resizeKey}
                <Zoomed show={$stageLayout} background={$stageLayout?.settings?.color || "#000000"} style={getStyleResolution(resolution, width, height)} dynamicResolution disableStyle>
                    {#each Object.entries($stageLayout.items) as [id, item]}
                        {#if (item.type || item.enabled !== false) && shouldItemBeShown(item, item.type === "slide_text" ? getSlideTextItems($stageLayout, item, $output) : [], { type: "stage" }, conditionsUpdater)}
                            {#key $stageLayout}
                                <Stagebox stageLayout={$stageLayout} {id} item={clone(item)} />
                            {/key}
                        {/if}
                    {/each}
                </Zoomed>
            {/key}
            <!-- {/key} -->
        {/if}
    </div>
    {#if $stageMessage && !hasChat}
        <div class="operatorMessage" class:flash={$stageMessage.flash}>{$stageMessage.text}</div>
    {/if}
</div>

<style>
    .operatorMessage {
        position: absolute;
        left: 0;
        right: 0;
        top: 0;
        z-index: 200;
        padding: 1.5vh 2vw;
        background: #000d;
        color: #ffd24a;
        font-size: 5vh;
        font-weight: 700;
        text-align: center;
    }
    .operatorMessage.flash {
        animation: operatorFlash 1s steps(2, start) 6;
    }
    @keyframes operatorFlash {
        to {
            color: transparent;
        }
    }
    .main {
        position: relative;
        display: flex;
        flex-direction: column;
        height: 100%;
        background: var(--primary-darkest);
        /* background: black; */
    }

    .slide {
        width: 100%;
        height: 100%;
        display: flex;
        justify-content: center;
        align-items: center;
        /* padding: 10px; */
        overflow: hidden;
    }
</style>
