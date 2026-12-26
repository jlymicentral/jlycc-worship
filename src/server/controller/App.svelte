<script lang="ts">
    import { openSocket } from "../common/util/openSocket"
    import Icon from "../common/components/Icon.svelte"
    import OfflineBar from "../common/util/OfflineBar.svelte"
    import { watchLink } from "../common/util/link"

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
        blocked: string
        notice?: string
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
        nextSlideText: "",
        blocked: ""
    }

    let socket = openSocket()

    let connected = false
    let entered = false
    let pin = ""
    let pinError = ""
    let state: ControllerState = { ...EMPTY_STATE }

    const link = watchLink(socket, (online) => (connected = online))

    function sendPin(value: string) {
        pinError = ""
        pin = value
        link.send("CONTROLLER", { channel: "PIN", data: value })
    }

    // after a Wi-Fi drop the controls stay up while the PIN is sent again
    socket.on("connect", () => {
        if (localStorage.pin) sendPin(localStorage.pin)
    })

    // signed out by the computer (new PIN, or the connection was restarted)
    socket.on("disconnect", (reason) => {
        if (reason !== "io server disconnect") return

        entered = false
        setTimeout(() => socket.connect(), 1500)
    })

    socket.on("CONTROLLER", (msg) => {
        switch (msg.channel) {
            case "PIN_OK":
                entered = true
                localStorage.pin = pin
                socket.emit("CONTROLLER", { channel: "GET_OUTPUT_ID" })
                break
            case "ERROR":
                entered = false
                localStorage.removeItem("pin")
                if (msg.data?.key === "locked") pinError = "Too many wrong tries. Wait one minute."
                else if (msg.data?.key === "noPin") pinError = "The computer has no PIN yet. Ask the operator."
                else if (msg.data?.key === "overLimit") pinError = "Too many devices are connected."
                else pinError = "Wrong PIN."
                break
            case "GET_OUTPUT_ID":
                if (msg.data && typeof msg.data === "object") state = { ...EMPTY_STATE, ...msg.data }
                break
        }
    })

    $: statusChips = [state.live && { id: "live", label: "Live" }, state.black && { id: "black", label: "Black" }, state.logo && { id: "logo", label: "Logo" }, state.cleared && { id: "cleared", label: "Cleared" }].filter(Boolean) as { id: string; label: string }[]

    $: slideCounter = state.slideTotal > 1 && state.slideIndex >= 0 && state.showTitle !== "Scripture" ? `Slide ${state.slideIndex + 1} / ${state.slideTotal}` : ""

    function sendAction(id: string) {
        link.send("CONTROLLER", { channel: "ACTION", data: { id } })
    }

    function onControllerTouchStart(e: TouchEvent) {
        touchStart = { x: e.touches[0].clientX, time: Date.now() }
    }
    let touchStart: { x: number; time: number } | null = null
    let swiped = false
    function onControllerTouchEnd(e: TouchEvent) {
        if (!touchStart) return
        const dx = e.changedTouches[0].clientX - touchStart.x
        const dt = Date.now() - touchStart.time
        touchStart = null

        if (Math.abs(dx) < 60 || dt > 600) return
        swiped = true
        sendAction(dx < 0 ? "next" : "previous")
        setTimeout(() => (swiped = false), 50)
    }

    function handleControlClick(id: string) {
        if (swiped) return
        sendAction(id)
    }

    function keydown(e: KeyboardEvent) {
        if (!entered) return

        if (e.key === "ArrowRight") sendAction("next")
        else if (e.key === "ArrowLeft") sendAction("previous")
        else if (e.key === "Escape") sendAction("clear")
    }

    let windowHeight: number = 0
</script>

<svelte:window bind:innerHeight={windowHeight} on:keydown={keydown} />

{#if !connected}<OfflineBar />{/if}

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

        {#if entered}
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

            {#if state.notice || state.blocked}
                <p class="notice" role="status">{state.notice || state.blocked}</p>
            {/if}
        </section>
        {/if}
    {/if}

    <section class="stage">
        {#if entered}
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
                <button class="center" on:click={() => handleControlClick("clear")} aria-label="Clear output">
                    <Icon id="clear" size={2.8} white />
                    <span class="ctrl-label">Clear</span>
                </button>
            </div>
        {:else}
            <form class="pin" on:submit|preventDefault={(e) => sendPin(String(new FormData(e.currentTarget).get("pin") || "").trim())}>
                <label for="pin">Enter the PIN shown on the computer (Views button)</label>
                <input id="pin" name="pin" inputmode="numeric" autocomplete="off" maxlength="6" />
                <button type="submit">Join</button>
                {#if pinError}<p class="notice" role="alert">{pinError}</p>{/if}
            </form>
        {/if}
    </section>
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

    .notice {
        font-weight: 700;
        color: #fbbf24;
        text-align: center;
    }

    .pin {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 14px;
        text-align: center;
    }
    .pin input {
        width: 9ch;
        padding: 10px;
        font-size: 2rem;
        text-align: center;
        color: var(--text);
        background: var(--primary-darkest);
        border: 1px solid var(--secondary);
        border-radius: 8px;
    }
    .pin button {
        padding: 12px 32px;
        color: var(--text);
        font-size: 1.1rem;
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
