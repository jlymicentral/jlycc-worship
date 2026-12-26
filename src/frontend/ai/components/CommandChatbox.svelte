<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import { get } from "svelte/store"
    import type { WebRemoteStatus } from "../../../types/WebRemote"
    import { Main } from "../../../types/IPC/Main"
    import { requestMain, sendMain } from "../../IPC/main"
    import { activePopup, activeShow, activeTimers, ai, os, outLocked, ports, serverData, shows, special, timers } from "../../stores"
    import { clearAll } from "../../components/output/clear"
    import { toggleBlackout } from "../../components/output/failSafe"
    import { OutputHelper } from "../../components/helpers/OutputHelper"
    import { previewSlide } from "../../components/output/slidePreview"
    import { startShow } from "../../components/helpers/showActions"
    import { getLayoutRef } from "../../components/helpers/show"
    import { API_ACTIONS } from "../../components/actions/api"
    import { newToast } from "../../utils/common"
    import { makeQrDataUrl } from "../../utils/qr"
    import { outputLive } from "../../utils/updateStatus"
    import { COMMAND_LLM_SCHEMA, COMMAND_LLM_SYSTEM_PROMPT, generateSixDigitCode, parseLocalCommand, validateAiCommand, type LocalCommand } from "../command/commandParser"
    import { aiKeyStatus, lastProviderUsed, openAiConnectSafely, refreshAiKeyStatus } from "../llm/llmManager"
    import { reportFailure } from "../failureStore"

    const PREVIEW_COOLDOWN_MS = 400
    const PREVIEW_TTL_MS = 30_000
    const KEY_ERROR_RE = /invalid api key|api key not valid|api_key_invalid|forbidden|missing api key|unauthorized/i

    let input = ""
    let busy = false
    let statusLine = ""
    let lastModelBadge = ""
    let pendingPreview: { kind: "song" | "verse" | "countdown"; label: string; createdAt: number; showId?: string; reference?: string; seconds?: number } | null = null
    let previewExpiryTimer: ReturnType<typeof setTimeout> | null = null

    // Team access card (reuses existing web-remote 6-digit PIN + LAN QR)
    let shareOpen = false
    let showAddress = false
    let webStatus: WebRemoteStatus | null = null
    let localIp = ""
    let teamCode = ""
    let prevRemotePassword: string | null = null
    let sharePoll: ReturnType<typeof setInterval> | null = null

    $: keyStatus = $aiKeyStatus
    $: providerBadge = lastModelBadge || (keyStatus.google ? "Google AI" : keyStatus.openrouter ? "OpenRouter" : "Local")
    $: localPort = $ports?.remote || 5510
    $: localHost = $special?.connectionHostname ? `${$os.name.toLowerCase()}${$os.platform === "win32" ? ".local" : ""}` : localIp
    $: localUrl = localHost && localHost !== "localhost" ? `http://${localHost}:${localPort}` : ""
    $: localQr = localUrl ? makeQrDataUrl(localUrl) : ""
    $: webQr = webStatus?.url ? makeQrDataUrl(webStatus.url) : ""
    $: displayCode = webStatus?.pin && /^\d{6}$/.test(webStatus.pin) ? webStatus.pin : teamCode

    function setPending(next: typeof pendingPreview) {
        if (previewExpiryTimer) clearTimeout(previewExpiryTimer)
        pendingPreview = next
        if (next) {
            previewExpiryTimer = setTimeout(() => {
                if (pendingPreview?.createdAt === next.createdAt) {
                    pendingPreview = null
                    statusLine = "Preview expired."
                }
            }, PREVIEW_TTL_MS)
        }
    }

    async function openTeamAccess() {
        shareOpen = true
        showAddress = false
        if (!localIp) {
            const ips = (await requestMain(Main.IP)) || []
            localIp = ips.find((a: string) => a !== "localhost") || "localhost"
        }
        const st = await requestMain(Main.WEB_REMOTE, { id: "remote", on: true, data: $serverData?.remote || {} })
        if (st) webStatus = st

        const pin = st?.pin && /^\d{6}$/.test(st.pin) ? st.pin : generateSixDigitCode()
        teamCode = pin

        if (prevRemotePassword === null) prevRemotePassword = $serverData?.remote?.password || ""
        const nextRemote = { ...($serverData?.remote || {}), password: pin }
        serverData.update((d) => ({ ...d, remote: nextRemote }))
        sendMain(Main.SERVER_DATA, { ...$serverData, remote: nextRemote })

        if (!sharePoll) {
            sharePoll = setInterval(async () => {
                if (!shareOpen) return
                const s = await requestMain(Main.WEB_REMOTE, { id: "remote" })
                if (s) webStatus = s
            }, 1500)
        }
        statusLine = `Team access active · 6-digit code: ${pin}`
    }

    async function endTeamAccess() {
        if (sharePoll) {
            clearInterval(sharePoll)
            sharePoll = null
        }
        await requestMain(Main.WEB_REMOTE, { id: "remote", on: false })
        if (prevRemotePassword !== null) {
            const restored = { ...($serverData?.remote || {}), password: prevRemotePassword }
            serverData.update((d) => ({ ...d, remote: restored }))
            sendMain(Main.SERVER_DATA, { ...$serverData, remote: restored })
            prevRemotePassword = null
        }
        webStatus = null
        teamCode = ""
        shareOpen = false
        showAddress = false
        statusLine = "Team access ended."
    }

    onMount(() => {
        refreshAiKeyStatus()
    })

    onDestroy(() => {
        if (sharePoll) clearInterval(sharePoll)
        if (previewExpiryTimer) clearTimeout(previewExpiryTimer)
    })

    function providerLabel(id?: string): string {
        if (id === "google") return "Google AI Studio"
        if (id === "openrouter") return "OpenRouter"
        if (id === "anthropic") return "Anthropic"
        if (id === "openai") return "OpenAI"
        return "Local"
    }

    function findBestSong(query: string): { id: string; name: string } | null {
        const q = query.toLowerCase().trim()
        const entries = Object.entries($shows || {})
        const exact = entries.find(([, s]) => (s?.name || "").toLowerCase() === q)
        if (exact) return { id: exact[0], name: exact[1].name }
        const starts = entries.find(([, s]) => (s?.name || "").toLowerCase().startsWith(q))
        if (starts) return { id: starts[0], name: starts[1].name }
        const contains = entries.find(([, s]) => (s?.name || "").toLowerCase().includes(q))
        if (contains) return { id: contains[0], name: contains[1].name }
        return null
    }

    // C1: Real global countdown timer (never edits any show)
    function startRealCountdown(seconds: number, label: string) {
        const timerId = "mw_cmd_countdown"
        const name = `Countdown (${label})`
        timers.update((t) => ({ ...t, [timerId]: { name, type: "counter", start: seconds, end: 0 } }))
        activeTimers.update((list) => [...list.filter((x) => x.id !== timerId), { id: timerId, name, start: seconds, end: 0, currentTime: seconds, paused: false }])
    }

    async function executeCommand(cmd: LocalCommand, source: string) {
        if (cmd.type === "share_team") {
            await openTeamAccess()
            return
        }
        if (cmd.type === "next_slide") {
            if ($outLocked) { statusLine = "Output is locked. Unlock to advance slide."; return }
            OutputHelper.advanceOutputs("next")
            statusLine = `Next slide (${source})`
            return
        }
        if (cmd.type === "previous_slide") {
            if ($outLocked) { statusLine = "Output is locked. Unlock to go back."; return }
            OutputHelper.advanceOutputs("previous")
            statusLine = `Previous slide (${source})`
            return
        }
        if (cmd.type === "black") {
            toggleBlackout()
            statusLine = `Toggled black screen (${source})`
            return
        }
        if (cmd.type === "clear") {
            if ($outLocked) { statusLine = "Output is locked. Unlock to clear."; return }
            clearAll(true)
            statusLine = `Cleared screen (${source})`
            return
        }
        if (cmd.type === "start_countdown") {
            // C1: Preview first + Enter to start, never edits the show
            setPending({ kind: "countdown", label: `Countdown ${cmd.label}`, seconds: cmd.seconds, createdAt: Date.now() })
            statusLine = `Previewing Countdown ${cmd.label} — press Enter to start`
            return
        }
        if (cmd.type === "preview_song") {
            const match = findBestSong(cmd.query)
            if (!match) { statusLine = `No song matching "${cmd.query}".`; return }
            activeShow.set({ id: match.id, type: "show" })
            previewSlide.set(0)
            setPending({ kind: "song", label: match.name, showId: match.id, createdAt: Date.now() })
            statusLine = `Previewing "${match.name}" — press Enter to Go Live`
            return
        }
        if (cmd.type === "preview_verse") {
            setPending({ kind: "verse", label: cmd.reference, reference: cmd.reference, createdAt: Date.now() })
            statusLine = `Previewing ${cmd.reference} — press Enter to Go Live`
            return
        }
    }

    async function firePendingPreview() {
        if (!pendingPreview) return
        // M5: Ignore accidental key-repeat / double-Enter within 400ms of previewing
        if (Date.now() - pendingPreview.createdAt < PREVIEW_COOLDOWN_MS) return
        if ($outLocked) {
            statusLine = "Output is locked. Unlock to go live."
            return
        }
        const item = pendingPreview
        setPending(null)

        if (item.kind === "countdown" && item.seconds) {
            startRealCountdown(item.seconds, item.label.replace(/^Countdown\s+/, ""))
            statusLine = `Started ${item.label}`
            return
        }
        if (item.kind === "song" && item.showId) {
            // M6: Verify show has slides before reporting Live
            const ref = getLayoutRef(item.showId)
            if (!ref || !ref.length) {
                statusLine = `Could not go live: "${item.label}" has no slides.`
                return
            }
            startShow(item.showId)
            statusLine = `Live: ${item.label}`
            return
        }
        if (item.kind === "verse" && item.reference) {
            try {
                const res = await API_ACTIONS.start_scripture?.({ id: "", reference: item.reference })
                if (res === false) {
                    statusLine = `Could not find ${item.reference} in the active Bible.`
                    return
                }
                statusLine = `Live: ${item.label}`
            } catch {
                statusLine = `Could not send ${item.reference} to live screen.`
            }
        }
    }

    async function handleSubmit() {
        const text = input.trim()
        if (!text && pendingPreview) {
            await firePendingPreview()
            return
        }
        if (!text || busy) return
        input = ""

        // 1. Local code parser first (0 tokens, works without sign-in)
        const local = parseLocalCommand(text)
        if (local) {
            await executeCommand(local, "Local")
            return
        }

        // 2. Otherwise use AI model (H2: respect explicit "none" provider; H1: free providers only on auto)
        if ($ai?.llm?.provider === "none") {
            statusLine = "Cloud AI is set to None in Settings."
            return
        }
        const keys = await refreshAiKeyStatus()
        if (!keys.google && !keys.openrouter) {
            statusLine = "Connect free AI for natural-language commands."
            return
        }

        busy = true
        statusLine = "Thinking..."
        try {
            const response = await requestMain(Main.AI_LLM_COMPLETE, {
                providerId: "auto",
                options: {
                    systemPrompt: COMMAND_LLM_SYSTEM_PROMPT,
                    jsonSchema: COMMAND_LLM_SCHEMA,
                    prompt: text
                }
            })

            if (response?.error || !response?.text) {
                statusLine = response?.error || "AI request failed."
                if (KEY_ERROR_RE.test(statusLine)) {
                    reportFailure("ai_key", "AI key error", statusLine)
                    if (get(outputLive)) newToast(`AI key error: ${statusLine}`)
                    else activePopup.set("something_failed")
                }
                return
            }

            if (response.providerUsed) {
                lastModelBadge = providerLabel(response.providerUsed)
                lastProviderUsed.set({ provider: response.providerUsed, model: response.modelUsed, switchedFrom: response.switchedFrom })
            }

            let parsed: any
            try {
                parsed = JSON.parse(response.text)
            } catch {
                statusLine = response.text.slice(0, 120)
                return
            }

            const validated = validateAiCommand(parsed)
            if (!validated.ok) {
                statusLine = validated.rejectedReason || "Command blocked by allow-list."
                return
            }

            const via = response.switchedFrom ? `${providerBadge} (fallback)` : providerBadge
            if (validated.command) {
                await executeCommand(validated.command, via)
            } else {
                statusLine = `${validated.reply || "Done."} (${via})`
            }
        } finally {
            busy = false
        }
    }
</script>

<section class="cmd-chatbox" data-testid="command-chatbox" aria-label="AI Command">
    <div class="cmd-head">
        <span class="cmd-title">AI Command</span>
        <span class="cmd-badge" title="Active command engine">{providerBadge}</span>
        <div class="cmd-actions">
            <button type="button" class="cmd-share" class:active={shareOpen} on:click={() => (shareOpen ? endTeamAccess() : openTeamAccess())}>
                {shareOpen ? "End access" : "Share to team"}
            </button>
            {#if !keyStatus.google && !keyStatus.openrouter}
                <button type="button" class="cmd-connect" on:click={() => openAiConnectSafely()}>Connect AI</button>
            {/if}
        </div>
    </div>

    {#if pendingPreview}
        <div class="preview-card" data-testid="command-preview-card">
            <div class="preview-info">
                <span class="preview-tag">PREVIEW</span>
                <strong>{pendingPreview.label}</strong>
            </div>
            <div class="preview-btns">
                <button type="button" class="go-btn" disabled={$outLocked} on:click={firePendingPreview}>Go Live</button>
                <button type="button" class="cancel-btn" on:click={() => setPending(null)}>×</button>
            </div>
        </div>
    {/if}

    {#if shareOpen}
        <div class="team-card" data-testid="team-access-card">
            <div class="team-code-row">
                <span>One-time code:</span>
                <strong class="code">{displayCode || "------"}</strong>
                <button type="button" class="end-btn" on:click={endTeamAccess}>End access</button>
            </div>
            <div class="qr-row">
                <div class="qr-col">
                    <div class="qr-label">Web (any internet)</div>
                    {#if webStatus?.connected && webQr}
                        <img src={webQr} alt="Web team access QR" />
                        <div class="qr-sub">Devices: {webStatus.phones}</div>
                    {:else}
                        <div class="qr-wait">{webStatus?.error || "Connecting..."}</div>
                    {/if}
                </div>
                <div class="qr-col">
                    <div class="qr-label">Local network</div>
                    {#if localQr}
                        <img src={localQr} alt="Local network QR" />
                        <button type="button" class="addr-btn" on:click={() => (showAddress = !showAddress)}>
                            {showAddress ? "Hide address" : "Show address"}
                        </button>
                        {#if showAddress}<div class="addr-text">{localUrl}</div>{/if}
                    {:else}
                        <div class="qr-wait">No LAN address</div>
                    {/if}
                </div>
            </div>
        </div>
    {/if}

    <form class="cmd-form" on:submit|preventDefault={handleSubmit}>
        <input
            type="text"
            bind:value={input}
            disabled={busy}
            placeholder={pendingPreview ? `Enter to Go Live: ${pendingPreview.label}` : "next, back, black, John 3:16, countdown 5..."}
            aria-label="AI Command input"
        />
        <button type="submit" disabled={busy}>{pendingPreview && !input.trim() ? "Live" : "Run"}</button>
    </form>
    {#if statusLine}
        <div class="cmd-status" role="status">{statusLine}</div>
    {/if}
</section>

<style>
    .cmd-chatbox {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 8px 10px 9px;
        background: var(--primary);
        border-top: 1px solid var(--line);
        border-bottom: 1px solid var(--line);
        font-size: 12px;
        flex-shrink: 0;
    }
    .cmd-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .cmd-title { font-weight: 700; font-size: 12.5px; color: var(--text); }
    .cmd-badge {
        font-size: 10px;
        padding: 1px 6px;
        border-radius: 999px;
        border: 1px solid var(--line);
        background: var(--primary-darker);
        opacity: 0.85;
    }
    .cmd-actions { margin-left: auto; display: flex; align-items: center; gap: 5px; }
    .cmd-share, .cmd-connect, .end-btn, .addr-btn, .go-btn, .cancel-btn {
        font-size: 10.5px;
        font-weight: 600;
        padding: 2px 7px;
        border-radius: 4px;
        border: 1px solid var(--line);
        background: var(--primary-lighter);
        color: var(--text);
        cursor: pointer;
    }
    .cmd-connect { border-color: var(--secondary); background: transparent; }
    .cmd-share.active, .end-btn { border-color: var(--danger, #e54832); background: rgba(229, 72, 50, 0.16); color: #ffb4a9; }
    .preview-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding: 5px 8px;
        border-radius: 5px;
        border: 1px solid #1d7a43;
        background: rgba(34, 197, 94, 0.12);
    }
    .preview-info { display: flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; }
    .preview-tag { font-size: 9.5px; font-weight: 800; padding: 1px 5px; border-radius: 3px; background: #22c55e; color: #05200e; }
    .preview-btns { display: flex; gap: 4px; flex-shrink: 0; }
    .go-btn { background: #22c55e; border-color: #22c55e; color: #05200e; }
    .team-card {
        border: 1px solid var(--line);
        border-radius: 6px;
        padding: 8px;
        background: var(--primary-darker);
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .team-code-row { display: flex; align-items: center; gap: 8px; }
    .team-code-row .code { font-size: 15px; letter-spacing: 0.12em; color: #fff; }
    .team-code-row .end-btn { margin-left: auto; }
    .qr-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .qr-col { display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; }
    .qr-label { font-size: 10.5px; font-weight: 600; opacity: 0.85; }
    .qr-col img { width: 96px; height: 96px; border-radius: 4px; background: #fff; padding: 3px; }
    .qr-sub, .qr-wait, .addr-text { font-size: 10px; opacity: 0.8; word-break: break-all; white-space: normal; }
    .cmd-form { display: flex; gap: 5px; }
    input {
        flex: 1;
        min-width: 0;
        height: 29px;
        padding: 0 8px;
        border-radius: var(--radius, 6px);
        border: 1px solid var(--line);
        background: var(--primary-darkest);
        color: var(--text);
        font: inherit;
        font-size: 12px;
    }
    .cmd-form button {
        height: 29px;
        padding: 0 10px;
        border-radius: var(--radius, 6px);
        border: 1px solid var(--line);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
    }
    .cmd-status { font-size: 11px; opacity: 0.85; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
