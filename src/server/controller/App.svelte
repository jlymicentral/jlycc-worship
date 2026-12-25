<script lang="ts">
    import { io } from "socket.io-client"
    import Icon from "../common/components/Icon.svelte"

    interface ControllerState {
        outputId: string
        appName: string
        appVersion: string
        live: boolean
        black: boolean
        logo: boolean
        cleared: boolean
        showTitle: string
        slideIndex: number
        slideTotal: number
        slideText: string
        nextSlideText: string
    }

    const EMPTY_STATE: ControllerState = {
        outputId: "",
        appName: "My Worship",
        appVersion: "",
        live: false,
        black: false,
        logo: false,
        cleared: true,
        showTitle: "",
        slideIndex: -1,
        slideTotal: 0,
        slideText: "",
        nextSlideText: ""
    }

    let socket = io()

    let connected = false
    let state: ControllerState = { ...EMPTY_STATE }
    let outputId: string = ""

    socket.on("connect", () => {
        connected = true
        socket.emit("CONTROLLER", { channel: "GET_OUTPUT_ID" })
    })

    socket.on("disconnect", () => {
        connected = false
    })

    socket.on("connect_error", () => {
        connected = false
    })

    let aspectRatio = 16 / 9
    let thumbnailBackground: string = ""

    socket.on("CONTROLLER", (msg) => {
        if (msg.channel !== "OUTPUT_FRAME") console.log("MESSAGE:", msg)
        switch (msg.channel) {
            case "OUTPUT_FRAME":
                thumbnailBackground = msg.data.frame || ""
                if (msg.data.width && msg.data.height) aspectRatio = msg.data.width / msg.data.height
                frameReceived = true
                break
            case "GET_OUTPUT_ID":
                if (typeof msg.data === "string") {
                    outputId = msg.data
                } else if (msg.data && typeof msg.data === "object") {
                    outputId = msg.data.outputId || ""
                    state = { ...EMPTY_STATE, ...msg.data }
                }
                break
        }
    })

    $: statusChips = [state.live && { id: "live", label: "Live" }, state.black && { id: "black", label: "Black" }, state.logo && { id: "logo", label: "Logo" }, state.cleared && { id: "cleared", label: "Cleared" }].filter(Boolean) as { id: string; label: string }[]

    $: slideCounter = state.slideTotal > 0 && state.slideIndex >= 0 ? `Slide ${state.slideIndex + 1} / ${state.slideTotal}` : ""

    let thumbnailInterval: any = null
    let frameReceived = true
    let lastFrameRequest = 0
    $: {
        if (thumbnailInterval) {
            clearInterval(thumbnailInterval)
            thumbnailInterval = null
        }
        if (draw) {
            requestThumbnail()
            thumbnailInterval = setInterval(requestThumbnail, mouseDown ? 150 : 800)
        }
    }

    function requestThumbnail() {
        if (!outputId || (!frameReceived && Date.now() - lastFrameRequest < 2000)) return
        frameReceived = false
        lastFrameRequest = Date.now()
        socket.emit("CONTROLLER", { channel: "OUTPUT_FRAME", data: { outputId, drawing: mouseDown } })
    }

    function sendAction(id: string) {
        socket.emit("CONTROLLER", { channel: "ACTION", data: { id } })

        if (justCleared) {
            clearTimeout(justCleared)
            justCleared = null
        } else if (id === "clear") {
            justCleared = setTimeout(() => (justCleared = null), 2000)
        }
    }

    let justCleared: any = null

    let draw = false
    let mouseDown = false
    function mousedown() {
        mouseDown = true
    }
    function mouseup() {
        if (!mouseDown) return
        mouseDown = false

        let data: any = { offset: null }
        if (tool === "Zoom") data.tool = null

        socket.emit("CONTROLLER", {
            channel: "FOCUS",
            data
        })
    }

    let padElem: HTMLElement | undefined
    function mousemove(e: any) {
        if (!mouseDown || !padElem) return

        var elemRect = padElem.getBoundingClientRect()
        var x = (e.pageX ?? e.targetTouches[0].pageX) - elemRect.left
        var y = (e.pageY ?? e.targetTouches[0].pageY) - elemRect.top

        let offset = { x: x / elemRect.width, y: y / elemRect.height }
        offset = {
            x: Math.max(0, Math.min(offset.x, 1)),
            y: Math.max(0, Math.min(offset.y, 1))
        }

        socket.emit("CONTROLLER", {
            channel: "FOCUS",
            data: { offset, tool: tool.toLowerCase() }
        })
    }

    // swipe navigation on controller pad
    let swipeStartX = 0
    let swipeStartY = 0
    let swipeHandled = false

    function onControllerTouchStart(e: TouchEvent) {
        if (!e.touches.length) return
        swipeStartX = e.touches[0].clientX
        swipeStartY = e.touches[0].clientY
        swipeHandled = false
    }

    function onControllerTouchEnd(e: TouchEvent) {
        if (!e.changedTouches.length) return
        const dx = e.changedTouches[0].clientX - swipeStartX
        const dy = e.changedTouches[0].clientY - swipeStartY
        if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            swipeHandled = true
            sendAction(dx < 0 ? "next" : "previous")
            setTimeout(() => (swipeHandled = false), 300)
        }
    }

    function handleControlClick(id: string) {
        if (swipeHandled) return
        sendAction(id)
    }

    const tools: string[] = ["Focus", "Pointer", "Zoom", "Particles", "Paint"]
    let tool = "Focus"
    function changeTool(e: any) {
        tool = e.target.value
    }

    // keyboard shortcuts
    function keydown(e: KeyboardEvent) {
        // don't trigger shortcuts when typing in an input or textarea
        if ((e.target as HTMLElement)?.closest("textarea, input, select")) return

        if (e.key === " " || e.key.startsWith("Arrow") || e.key.startsWith("Page")) e.preventDefault()

        if ([" ", "ArrowRight", "PageDown"].includes(e.key)) sendAction("next")
        else if (["ArrowLeft", "PageUp"].includes(e.key)) sendAction("previous")
        else if (e.key === "Escape") sendAction("clear")
    }

    let windowHeight: number = 0
</script>

<svelte:window bind:innerHeight={windowHeight} on:keydown={keydown} on:mouseup={mouseup} on:touchend={mouseup} on:mousemove={mousemove} on:touchmove={mousemove} />

<main class="shell" class:compact={windowHeight > 0 && windowHeight < 300}>
    {#if windowHeight === 0 || windowHeight >= 300}
        <header class="topbar">
            <div class="brand">
                <span class="app-name">Preacher view</span>
                <span class="app-version">{state.appName || "My Worship"}</span>
                {#if state.appVersion}
                    <span class="app-version">v{state.appVersion}</span>
                {/if}
            </div>
            <div class="conn" class:online={connected} role="status" aria-live="polite">
                <span class="dot" />
                <span>{connected ? "Connected" : "Reconnecting"}</span>
            </div>
        </header>

        <section class="now-showing" aria-label="Now showing">
            <div class="now-header">
                <span class="now-kicker">Now showing</span>
                <div class="chips">
                    {#each statusChips as chip (chip.id)}
                        <span class="chip chip-{chip.id}">{chip.label}</span>
                    {/each}
                </div>
            </div>

            {#if state.live}
                <div class="now-title-row">
                    <div class="show-title">{state.showTitle || "Untitled show"}</div>
                    {#if slideCounter}
                        <span class="slide-counter">{slideCounter}</span>
                    {/if}
                </div>
                {#if state.slideText}
                    <p class="slide-text">{state.slideText}</p>
                {/if}
                {#if state.nextSlideText}
                    <p class="next-line"><span class="next-label">Next:</span> {state.nextSlideText}</p>
                {/if}
            {:else}
                <p class="empty-state">Nothing live - press Go Live on the computer</p>
            {/if}
        </section>
    {/if}

    <section class="stage">
        {#if draw}
            <div class="draw">
                <select name="tools" aria-label="Drawing tool" value={tool} on:change={changeTool}>
                    {#each tools as toolKey}
                        <option value={toolKey}>{toolKey}</option>
                    {/each}
                </select>

                <div bind:this={padElem} class="pad" style="--aspect-ratio: {thumbnailBackground ? aspectRatio : 1}; aspect-ratio: var(--aspect-ratio);" on:mousedown={mousedown} on:touchstart={mousedown}>
                    {#if thumbnailBackground}
                        <div class="thumbnail">
                            <img src={thumbnailBackground} alt="" style="width: 100%;height: 100%;object-fit: fill;opacity: 0.5;" />
                        </div>
                    {/if}
                </div>

                <p class="draw-hint">Draw on the screen with your finger</p>

                {#if tool === "Paint"}
                    <button class="clear-paint" on:click={() => sendAction("clear_painting")} title="Clear painting" aria-label="Clear painting">
                        <Icon id="clear" size={1.6} white />
                        <span>Clear painting</span>
                    </button>
                {/if}
            </div>
        {:else}
            <div class="controller" on:touchstart={onControllerTouchStart} on:touchend={onControllerTouchEnd}>
                <button class="quart prev" on:click={() => handleControlClick("previous")} aria-label="Previous slide">
                    <span class="ctrl-inner">
                        <Icon id="previous" size={3.2} />
                        <span class="ctrl-label">Previous</span>
                    </span>
                </button>
                <button class="quart next" on:click={() => handleControlClick("next")} aria-label="Next slide">
                    <span class="ctrl-inner">
                        <Icon id="next" size={3.2} />
                        <span class="ctrl-label">Next</span>
                    </span>
                </button>
                <button class="center" class:red={justCleared} on:click={() => handleControlClick("clear")} aria-label="Clear output">
                    <Icon id="clear" size={2.8} white />
                    <span class="ctrl-label">Clear</span>
                </button>
            </div>
        {/if}
    </section>

    {#if windowHeight > 0 && windowHeight < 300}
        <div class="toggle-single">
            <button on:click={() => (draw = !draw)} title="Toggle draw mode" aria-label="Toggle draw mode">
                <Icon id={draw ? "pad" : "draw"} size={2} white />
            </button>
        </div>
    {:else}
        <footer class="bottom">
            <div class="toggles" role="tablist" aria-label="Controller mode">
                <button role="tab" aria-selected={!draw} aria-label="Controls" on:click={() => (draw = false)} class="noright" class:active={!draw}>
                    <Icon id="pad" size={1.6} white={draw === true} />
                    <span>Controls</span>
                </button>
                <button role="tab" aria-selected={draw} aria-label="Draw" on:click={() => (draw = true)} class="noleft" class:active={draw}>
                    <Icon id="draw" size={1.6} white={draw === false} />
                    <span>Draw</span>
                </button>
            </div>
            <p class="footer-hint">Tap right half or press Next to advance</p>
        </footer>
    {/if}
</main>

<style>
    :global(*) {
        margin: 0;
        padding: 0;
        box-sizing: border-box;
        user-select: none;

        outline-offset: -4px;
        outline-color: var(--secondary);
    }

    :global(html) {
        height: 100%;
    }

    :global(body) {
        background-color: var(--primary);
        color: var(--text);
        -webkit-tap-highlight-color: transparent;

        font-family:
            system-ui,
            -apple-system,
            sans-serif;
        font-size: 16px;

        height: 100%;
        overflow: hidden;
    }

    :root {
        --primary: #242832;
        --primary-lighter: #2f3542;
        --primary-darker: #191923;
        --primary-darkest: #12121c;
        --text: #f0f0ff;
        --text-muted: rgba(240, 240, 255, 0.68);
        --textInvert: #131313;
        --secondary: #f0008c;
        --secondary-opacity: rgba(240, 0, 140, 0.5);
        --secondary-text: #f0f0ff;

        --hover: rgb(255 255 255 / 0.05);
        --focus: rgb(255 255 255 / 0.1);
        --navigation-width: 300px;
    }

    :global(svg.white) {
        fill: var(--text) !important;
    }

    .shell {
        height: 100%;
        width: 100%;
        max-width: 520px;
        margin: 0 auto;
        padding: max(12px, env(safe-area-inset-top)) 16px max(12px, env(safe-area-inset-bottom));
        display: flex;
        flex-direction: column;
        gap: 12px;
    }

    /* header */
    .topbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-height: 28px;
    }

    .brand {
        display: flex;
        align-items: baseline;
        gap: 6px;
        min-width: 0;
    }

    .app-name {
        font-size: 0.95rem;
        font-weight: 700;
        letter-spacing: 0.01em;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .app-version {
        font-size: 0.75rem;
        color: var(--text-muted);
        white-space: nowrap;
    }

    .conn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        background-color: var(--primary-darker);
        font-size: 0.78rem;
        font-weight: 600;
        color: #fbbf24;
        white-space: nowrap;
    }

    .conn.online {
        color: #4ade80;
    }

    .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background-color: #f59e0b;
        animation: pulse 1.4s ease-in-out infinite;
    }

    .conn.online .dot {
        background-color: #22c55e;
        animation: none;
    }

    @keyframes pulse {
        0%,
        100% {
            opacity: 1;
        }
        50% {
            opacity: 0.35;
        }
    }

    /* now showing card */
    .now-showing {
        background-color: var(--primary-darker);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 12px;
        padding: 12px 14px;
        display: flex;
        flex-direction: column;
        gap: 6px;
    }

    .now-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }

    .now-kicker {
        font-size: 0.72rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--text-muted);
    }

    .chips {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
    }

    .chip {
        font-size: 0.7rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        padding: 2px 8px;
        border-radius: 999px;
        background-color: var(--primary-lighter);
        color: var(--text);
    }

    .chip-live {
        background-color: rgba(34, 197, 94, 0.2);
        color: #4ade80;
        border: 1px solid rgba(34, 197, 94, 0.45);
    }

    .chip-black {
        background-color: #0b0b10;
        color: #cbd5e1;
        border: 1px solid rgba(255, 255, 255, 0.2);
    }

    .chip-logo {
        background-color: rgba(240, 0, 140, 0.2);
        color: #ff7ac6;
        border: 1px solid var(--secondary-opacity);
    }

    .chip-cleared {
        background-color: rgba(148, 163, 184, 0.16);
        color: #cbd5e1;
        border: 1px solid rgba(148, 163, 184, 0.35);
    }

    .now-title-row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 10px;
    }

    .show-title {
        font-size: 1rem;
        font-weight: 700;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
    }

    .slide-counter {
        font-size: 0.8rem;
        font-weight: 600;
        color: var(--secondary);
        white-space: nowrap;
    }

    .slide-text {
        font-size: 0.92rem;
        line-height: 1.35;
        color: var(--text);
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
    }

    .next-line {
        font-size: 0.8rem;
        color: var(--text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        padding-top: 2px;
        border-top: 1px solid rgba(255, 255, 255, 0.06);
    }

    .next-label {
        font-weight: 700;
        color: var(--text);
        opacity: 0.85;
    }

    .empty-state {
        font-size: 0.9rem;
        color: var(--text-muted);
        padding: 6px 0 2px;
    }

    /* main control stage */
    .stage {
        flex: 1;
        min-height: 0;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    /* controller */
    .controller {
        position: relative;
        height: min(76vw, 44vh, 320px);
        width: min(76vw, 44vh, 320px);
        border-radius: 50%;
        overflow: hidden;
        touch-action: pan-y;
    }

    .quart {
        position: absolute;
        top: 0;
        height: 100%;
        width: 50%;
    }
    .quart.prev {
        left: 0;
        border-inline-end: 4px solid var(--primary);
    }
    .quart.prev .ctrl-inner {
        transform: translateX(-26%);
    }
    .quart.next {
        left: 50%;
        border-inline-start: 4px solid var(--primary);
    }
    .quart.next .ctrl-inner {
        transform: translateX(26%);
    }

    .ctrl-inner {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 6px;
    }

    .ctrl-label {
        font-size: 0.78rem;
        font-weight: 600;
        letter-spacing: 0.02em;
        color: var(--text);
        opacity: 0.9;
    }

    .center {
        height: 40%;
        width: 40%;
        position: absolute;
        top: 30%;
        inset-inline-start: 30%;
        border-radius: 50%;
        text-align: center;
        border: 8px solid var(--primary);
        flex-direction: column;
        gap: 2px;
    }

    /* draw pad */
    .draw {
        width: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
    }

    select {
        width: 100%;
        max-width: 320px;
        padding: 10px 12px;
        color: var(--text);
        background-color: var(--primary-darkest);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 8px;
        text-align: center;
        font-size: 0.9rem;
        font-weight: 700;
        text-transform: uppercase;
    }

    .pad {
        height: min(50vw, 34vh, calc(88vw / var(--aspect-ratio, 1)));
        border-radius: 8px;
        background-color: var(--primary-darkest);
        border: 1px solid rgba(255, 255, 255, 0.08);
        touch-action: none;
        align-self: center;
        position: relative;
    }

    .thumbnail {
        pointer-events: none;
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
    }

    .draw-hint {
        font-size: 0.82rem;
        color: var(--text-muted);
        text-align: center;
    }

    .clear-paint {
        padding: 8px 16px;
        gap: 8px;
        color: var(--text);
        font-size: 0.85rem;
        font-weight: 600;
    }

    /* bottom tabs & footer */
    .bottom {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
    }

    .toggles {
        width: 100%;
        display: flex;
    }

    .toggles button {
        flex: 1;
        padding: 12px 10px;
        color: var(--text);
        font-size: 0.85rem;
        font-weight: 600;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        background-color: var(--primary-darker);
    }

    .toggles button.active {
        background-color: var(--primary-darkest);
        box-shadow: inset 0 -2px 0 var(--secondary);
    }

    .toggles .noleft {
        border-top-left-radius: 0;
        border-bottom-left-radius: 0;
    }
    .toggles .noright {
        border-top-right-radius: 0;
        border-bottom-right-radius: 0;
    }

    .footer-hint {
        font-size: 0.76rem;
        color: var(--text-muted);
        text-align: center;
    }

    /* compact (< 300px height) */
    .toggle-single {
        position: absolute;
        bottom: 10px;
        left: 10px;
        z-index: 10;
    }
    .toggle-single button {
        width: 35px;
        height: 35px;
        padding: 5px;
        border-radius: 5px;
        background-color: var(--primary-darkest);
        display: flex;
        align-items: center;
        justify-content: center;
    }

    button {
        display: flex;
        align-items: center;
        justify-content: center;

        border: none;
        cursor: pointer;
        padding: 5px;
        border-radius: 5px;
        background-color: var(--primary-darkest);

        transition: background-color 0.1s;
    }
    button:active {
        background: var(--primary-lighter);
    }

    button.red {
        background-color: #4d0d15;
    }

    /* preacher's tablet: readable from the pulpit, big buttons */
    @media (min-width: 700px) and (min-height: 700px) {
        .shell {
            max-width: 1000px;
        }
        .app-name {
            font-size: 1.3rem;
        }
        .show-title,
        .slide-counter {
            font-size: 1.4rem;
        }
        .slide-text {
            font-size: 2rem;
            -webkit-line-clamp: 5;
        }
        .next-line {
            font-size: 1.4rem;
            white-space: normal;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
        }
        .controller {
            height: min(70vw, 46vh, 560px);
            width: min(70vw, 46vh, 560px);
        }
        .ctrl-label {
            font-size: 1.2rem;
        }
    }

    @media (max-height: 680px) {
        .shell {
            gap: 8px;
            padding-top: 8px;
            padding-bottom: 8px;
        }
        .now-showing {
            padding: 8px 12px;
        }
        .controller {
            height: min(68vw, 40vh, 260px);
            width: min(68vw, 40vh, 260px);
        }
        .controller :global(svg) {
            width: 2.2rem !important;
            height: 2.2rem !important;
            min-width: 2.2rem !important;
        }
    }

    @media (max-height: 299px) {
        .shell {
            padding: 4px;
        }
        .controller {
            height: 90vmin;
            width: 90vmin;
        }
        .ctrl-label {
            display: none;
        }
    }
</style>
