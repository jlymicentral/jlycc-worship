<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import type { AiKeyStatus } from "../../../types/ai/Ai"
    import type { WebRemoteStatus } from "../../../types/WebRemote"
    import { Main } from "../../../types/IPC/Main"
    import { requestMain, sendMain } from "../../IPC/main"
    import { activePopup, activeShow, os, outLocked, ports, serverData, shows, special } from "../../stores"
    import { clearAll } from "../../components/output/clear"
    import { toggleBlackout } from "../../components/output/failSafe"
    import { OutputHelper } from "../../components/helpers/OutputHelper"
    import { previewSlide } from "../../components/output/slidePreview"
    import { startShow } from "../../components/helpers/showActions"
    import { API_ACTIONS } from "../../components/actions/api"
    import { makeQrDataUrl } from "../../utils/qr"
    import { COMMAND_LLM_SCHEMA, COMMAND_LLM_SYSTEM_PROMPT, generateSixDigitCode, parseLocalCommand, validateAiCommand, type LocalCommand } from "../command/commandParser"
    import { lastProviderUsed } from "../llm/llmManager"
    import { reportFailure } from "../failureStore"

    let input = ""
    let busy = false
    let statusLine = ""
    let providerBadge = "Local"
    let keyStatus: AiKeyStatus = { google: false, openrouter: false, anthropic: false, openai: false, connected: false, hasPaidKey: false, encryptionAvailable: true }
    let pendingPreview: { kind: "song" | "verse"; label: string; showId?: string; reference?: string } | null = null

    // Team access card (reuses existing web-remote 6-digit PIN + LAN QR)
    let shareOpen = false
    let showAddress = false
    let webStatus: WebRemoteStatus | null = null
    let localIp = ""
    let teamCode = ""
    let prevRemotePassword: string | null = null
    let sharePoll: ReturnType<typeof setInterval> | null = null

    $: localPort = $ports?.remote || 5510
    $: localHost = $special?.connectionHostname ? `${$os.name.toLowerCase()}${$os.platform === "win32" ? ".local" : ""}` : localIp
    $: localUrl = localHost && localHost !== "localhost" ? `http://${localHost}:${localPort}` : ""
    $: localQr = localUrl ? makeQrDataUrl(localUrl) : ""
    $: webQr = webStatus?.url ? makeQrDataUrl(webStatus.url) : ""
    $: displayCode = webStatus?.pin && /^\d{6}$/.test(webStatus.pin) ? webStatus.pin : teamCode

    async function refreshKeys() {
        const res = await requestMain(Main.AI_KEY_STATUS)
        if (res) {
            keyStatus = res
            if (res.google) providerBadge = "Google AI"
            else if (res.openrouter) providerBadge = "OpenRouter"
            else if (res.connected) providerBadge = "AI"
            else providerBadge = "Local"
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

        // Sync 6-digit one-time code to LAN remote door so both Web and Local use a 6-digit code with lockout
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
        refreshKeys()
    })

    onDestroy(() => {
        if (sharePoll) clearInterval(sharePoll)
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
            API_ACTIONS.set_next_slide_timer?.({ value: cmd.seconds })
            statusLine = `Countdown set: ${cmd.label} (${source})`
            return
        }
        if (cmd.type === "preview_song") {
            const match = findBestSong(cmd.query)
            if (!match) { statusLine = `No song matching "${cmd.query}".`; return }
            activeShow.set({ id: match.id, type: "show" })
            previewSlide.set(0)
            pendingPreview = { kind: "song", label: match.name, showId: match.id }
            statusLine = `Previewing "${match.name}" — press Enter to Go Live`
            return
        }
        if (cmd.type === "preview_verse") {
            pendingPreview = { kind: "verse", label: cmd.reference, reference: cmd.reference }
            statusLine = `Previewing ${cmd.reference} — press Enter to Go Live`
            return
        }
        if (cmd.type === "go_live") {
            await firePendingPreview()
        }
    }

    async function firePendingPreview() {
        if (!pendingPreview) return
        if ($outLocked) {
            statusLine = "Output is locked. Unlock to go live."
            return
        }
        const item = pendingPreview
        pendingPreview = null
        if (item.kind === "song" && item.showId) {
            startShow(item.showId)
            statusLine = `Live: ${item.label}`
        } else if (item.kind === "verse" && item.reference) {
            await API_ACTIONS.start_scripture?.({ id: "", reference: item.reference })
            statusLine = `Live: ${item.label}`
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

        // 2. Otherwise use AI model (if connected)
        await refreshKeys()
        if (!keyStatus.connected) {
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
                if (/invalid api key|forbidden|missing api key/i.test(statusLine)) {
                    reportFailure("ai_key", "AI key error", statusLine)
                    activePopup.set("something_failed")
                }
                return
            }

            if (response.providerUsed) {
                providerBadge = providerLabel(response.providerUsed)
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
            {#if !keyStatus.connected}
                <button type="button" class="cmd-connect" on:click={() => activePopup.set("ai_connect")}>Connect AI</button>
            {/if}
        </div>
    </div>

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
            placeholder={pendingPreview ? `Enter to Go Live: ${pendingPreview.label}` : "next, back, black, John 3:16, share..."}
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
    .cmd-share, .cmd-connect, .end-btn, .addr-btn {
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
