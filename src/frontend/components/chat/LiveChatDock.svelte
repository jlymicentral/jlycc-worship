<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import { get } from "svelte/store"
    import type { VoiceNote } from "../../../types/Chat"
    import { os, special } from "../../stores"
    import { sharePortalLinkToTeamChat } from "../../utils/programmeStore"
    import { makeQrDataUrl } from "../../utils/qr"
    import CommandChatbox from "../../ai/components/CommandChatbox.svelte"
    import { DEFAULT_QUICK_MESSAGES, parseQuickMessages } from "./quickMessageTimer"
    import { clearStageMessage, operatorChatMessages, respondToChatMessage, sendOutgoingChatMessage, sendOutgoingVoiceMessage, sendQuickMessage, stageMessage, teamMembers } from "./chat"
    import { endTeamAccess, liveDockTab, openTeamAccess, syncTeamAccessStatus, teamShareState, toggleSlideGrant } from "./teamChatStore"
    import { encodeBlobToBase64, formatVoiceDuration, MAX_VOICE_BYTES, MAX_VOICE_MS, pickVoiceMime, shareVoiceNote, voiceToBlob } from "./voiceNote"

    const VOICE_MUTE_KEY = "mw_team_voice_muted"
    let draft = ""
    let sendToStage = false
    let showAddress = false
    // H2: Default muted so phone voice notes never autoplay onto PA/default output; persist operator choice
    let voiceMuted = typeof localStorage === "undefined" ? true : localStorage.getItem(VOICE_MUTE_KEY) !== "0"
    let voiceError = ""
    let portalLinkBusy = false
    let recording = false
    let recHeld = false
    let recPending = false
    let recElapsedMs = 0
    let playingVoiceId = ""
    // H2: Initialize synchronously BEFORE the $: autoplay block runs so remounting after page switch never replays an old voice note
    let lastAutoPlayedId = [...get(operatorChatMessages)].reverse().find((m) => m.direction === "incoming" && m.voice?.audio)?.id || ""
    let activeAudio: HTMLAudioElement | null = null
    let recorder: MediaRecorder | null = null
    let recStream: MediaStream | null = null
    let recChunks: Blob[] = []
    let recStart = 0
    let recTimer: ReturnType<typeof setInterval> | null = null
    const voiceUrls = new Map<string, string>()

    // the same list as the floating chat, including the ones the operator set
    $: quickMessages = $special.quickMessages ? parseQuickMessages($special.quickMessages) : DEFAULT_QUICK_MESSAGES

    $: shareOpen = $teamShareState.open
    $: webStatus = $teamShareState.web
    $: localPort = $teamShareState.localPort
    $: localHost = $special?.connectionHostname ? `${$os.name.toLowerCase()}${$os.platform === "win32" ? ".local" : ""}` : $teamShareState.localIp
    $: localUrl = localHost ? `http://${localHost}:${localPort}/team` : ""
    $: localQr = localUrl ? makeQrDataUrl(localUrl) : ""
    $: webQr = webStatus?.url ? makeQrDataUrl(webStatus.url) : ""
    $: displayCode = $teamShareState.code || (webStatus?.pin && /^\d{6}$/.test(webStatus.pin) ? webStatus.pin : "")

    onMount(() => {
        // H1: Rehydrate active Team Chat share state after page switches / focus mode
        void syncTeamAccessStatus()
    })

    onDestroy(() => {
        stopRecording()
        if (activeAudio) activeAudio.pause()
        voiceUrls.forEach((u) => URL.revokeObjectURL(u))
        voiceUrls.clear()
    })

    function getVoiceUrl(id: string, voice: VoiceNote): string {
        const existing = voiceUrls.get(id)
        if (existing) return existing
        const url = URL.createObjectURL(voiceToBlob(voice))
        voiceUrls.set(id, url)
        return url
    }

    // Plays strictly on operator's local UI Audio element; never routed to live program output.
    function playVoice(id: string, voice: VoiceNote) {
        if (activeAudio) {
            activeAudio.pause()
            activeAudio = null
            const wasSame = playingVoiceId === id
            playingVoiceId = ""
            if (wasSame) return
        }
        try {
            const audio = new Audio(getVoiceUrl(id, voice))
            activeAudio = audio
            playingVoiceId = id
            audio.onended = () => {
                if (playingVoiceId === id) {
                    activeAudio = null
                    playingVoiceId = ""
                }
            }
            audio.play().catch(() => {
                if (playingVoiceId === id) playingVoiceId = ""
            })
        } catch {}
    }

    $: {
        const incomingVoice = [...$operatorChatMessages].reverse().find((m) => m.direction === "incoming" && m.voice?.audio)
        if (incomingVoice && incomingVoice.id !== lastAutoPlayedId) {
            lastAutoPlayedId = incomingVoice.id
            if (!voiceMuted && incomingVoice.voice) playVoice(incomingVoice.id, incomingVoice.voice)
        }
    }

    function cleanupRecorder() {
        if (recTimer) {
            clearInterval(recTimer)
            recTimer = null
        }
        if (recStream) {
            recStream.getTracks().forEach((t) => t.stop())
            recStream = null
        }
        recorder = null
        recording = false
        recPending = false
        recElapsedMs = 0
    }

    async function startRecording(e?: PointerEvent) {
        if (recording || recPending || typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return
        try {
            if (e?.currentTarget && typeof (e.currentTarget as HTMLElement).setPointerCapture === "function") {
                ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
            }
        } catch {}
        recHeld = true
        recPending = true
        voiceError = ""
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
            recPending = false
            // H1: Released before getUserMedia resolved — discard stream immediately so mic never stays on
            if (!recHeld) {
                stream.getTracks().forEach((t) => t.stop())
                cleanupRecorder()
                return
            }
            recStream = stream
            const mime = pickVoiceMime()
            recChunks = []
            recStart = Date.now()
            recorder = mime ? new MediaRecorder(recStream, { mimeType: mime, audioBitsPerSecond: 24000 }) : new MediaRecorder(recStream)
            recorder.ondataavailable = (e) => {
                if (e.data && e.data.size > 0) recChunks.push(e.data)
            }
            recorder.onstop = async () => {
                const durationMs = Math.min(MAX_VOICE_MS, Math.max(0, Date.now() - recStart))
                const actualMime = recorder?.mimeType || mime || "audio/webm"
                const chunks = recChunks.slice()
                cleanupRecorder()
                if (durationMs < 200 || !chunks.length) return
                const blob = new Blob(chunks, { type: actualMime })
                if (blob.size > MAX_VOICE_BYTES) {
                    voiceError = "Voice clip too large (max 256 KB)."
                    return
                }
                const audio = await encodeBlobToBase64(blob)
                sendOutgoingVoiceMessage({ audio, mime: actualMime, durationMs }, "Operator")
            }
            recorder.start()
            recording = true
            recElapsedMs = 0
            recTimer = setInterval(() => {
                recElapsedMs = Date.now() - recStart
                if (recElapsedMs >= MAX_VOICE_MS) stopRecording()
            }, 200)
        } catch {
            recHeld = false
            cleanupRecorder()
            voiceError = "Microphone permission denied."
        }
    }

    function stopRecording() {
        recHeld = false
        if (recorder && recorder.state !== "inactive") {
            try {
                recorder.stop()
            } catch {
                cleanupRecorder()
            }
        } else if (!recPending) {
            cleanupRecorder()
        }
    }

    function toggleVoiceMute() {
        voiceMuted = !voiceMuted
        try {
            localStorage.setItem(VOICE_MUTE_KEY, voiceMuted ? "1" : "0")
        } catch {}
        if (voiceMuted && activeAudio) {
            activeAudio.pause()
            activeAudio = null
            playingVoiceId = ""
        }
    }

    function formatTime(ts: number): string {
        const d = new Date(ts)
        return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    }

    function sendTeam() {
        const text = draft.trim()
        if (!text) return
        draft = ""
        sendOutgoingChatMessage(text, "Operator", undefined, sendToStage)
    }

    async function sharePortalLink() {
        if (portalLinkBusy) return
        portalLinkBusy = true
        voiceError = ""
        try {
            const res = await sharePortalLinkToTeamChat()
            if (!res.ok) voiceError = res.error
        } catch {
            voiceError = "Could not post Team Portal link."
        } finally {
            portalLinkBusy = false
        }
    }

    async function handleOpenShare() {
        showAddress = false
        await openTeamAccess()
    }

    async function handleEndShare() {
        showAddress = false
        await endTeamAccess()
    }
</script>

<svelte:window on:blur={stopRecording} />

<section class="live-chat-dock" data-testid="live-chat-dock" aria-label="Chat">
    <div class="dock-tabs">
        <button type="button" class="dock-tab" class:active={$liveDockTab === "team"} on:click={() => liveDockTab.set("team")}>Team</button>
        <button type="button" class="dock-tab" class:active={$liveDockTab === "ai"} on:click={() => liveDockTab.set("ai")}>AI</button>
        {#if $liveDockTab === "team"}
            <button type="button" class="dock-mute" class:muted={voiceMuted} on:click={toggleVoiceMute} title="Toggle voice note autoplay (never plays on live output)">
                {voiceMuted ? "Voice: Muted" : "Voice: Auto"}
            </button>
            <button type="button" class="dock-share" class:active={shareOpen} on:click={() => (shareOpen ? handleEndShare() : handleOpenShare())}>
                {shareOpen ? "End access" : "Share to team"}
            </button>
        {/if}
    </div>

    {#if $liveDockTab === "team"}
        {#if shareOpen}
            <div class="team-access" data-testid="team-chat-access">
                <div class="code-line">
                    <span>6-digit code:</span>
                    <strong class="code" data-testid="team-code">{displayCode || "------"}</strong>
                    <button type="button" class="end-btn" on:click={handleEndShare}>End access</button>
                </div>
                <div class="qr-pair">
                    <div class="qr-box" data-testid="team-web-box" data-url={webStatus?.url || ""}>
                        <span class="qr-lbl">Web (chat-only)</span>
                        {#if webStatus?.connected && webQr}
                            <img src={webQr} alt="Web team chat QR" />
                            {#if showAddress}<span class="addr" data-testid="team-web-url">{webStatus.url}</span>{/if}
                        {:else}
                            <span class="qr-msg">{webStatus?.error || "Connecting..."}</span>
                        {/if}
                    </div>
                    <div class="qr-box" data-testid="team-local-box" data-url={localUrl}>
                        <span class="qr-lbl">Local network</span>
                        {#if localQr}
                            <img src={localQr} alt="Local network team chat QR" />
                            <button type="button" class="addr-btn" on:click={() => (showAddress = !showAddress)}>
                                {showAddress ? "Hide address" : "Show address"}
                            </button>
                            {#if showAddress}<span class="addr" data-testid="team-local-url">{localUrl}</span>{/if}
                        {:else}
                            <span class="qr-msg">No LAN IP</span>
                        {/if}
                    </div>
                </div>
                {#if $teamMembers.length > 0}
                    <div class="member-list" data-testid="team-members">
                        {#each $teamMembers as m (m.id)}
                            <div class="member-row" data-member={m.name}>
                                <span class="member-name">{m.name}</span>
                                <button
                                    type="button"
                                    class="grant-btn"
                                    class:granted={m.canControlSlides}
                                    aria-pressed={m.canControlSlides}
                                    data-testid="grant-slides-btn"
                                    on:click={() => toggleSlideGrant(m.id, !m.canControlSlides)}
                                >
                                    {m.canControlSlides ? "Slides: ON" : "Slides: OFF"}
                                </button>
                            </div>
                        {/each}
                    </div>
                {/if}
            </div>
        {/if}

        <div class="team-feed" aria-live="polite">
            {#if $operatorChatMessages.length === 0}
                <div class="empty">Team chat messages appear here (never shown on public outputs).</div>
            {:else}
                {#each $operatorChatMessages.slice(-20) as msg (msg.id)}
                    <div class="msg-row" class:out={msg.direction === "outgoing"}>
                        <span class="msg-meta"><strong>{msg.sender}</strong> <span>{formatTime(msg.timestamp)}</span></span>
                        {#if msg.voice?.audio}
                            <div class="voice-msg">
                                <button type="button" class="v-btn" class:playing={playingVoiceId === msg.id} on:click={() => msg.voice && playVoice(msg.id, msg.voice)}>
                                    {playingVoiceId === msg.id ? "■ Stop" : "▶ Play"}
                                </button>
                                <span class="v-dur">{formatVoiceDuration(msg.voice.durationMs)}</span>
                                <button type="button" class="v-share" on:click={() => msg.voice && shareVoiceNote(msg.voice, msg.sender, msg.id)}>Share</button>
                            </div>
                        {:else}
                            <span class="msg-text">{msg.text}</span>
                        {/if}
                        {#if msg.options?.length}
                            <div class="msg-options">
                                {#each msg.options as opt}
                                    <button type="button" class="q-btn" class:chosen={msg.response?.value === opt} disabled={!!msg.response} on:click={() => respondToChatMessage(msg.id, opt)}>{opt}</button>
                                {/each}
                            </div>
                        {/if}
                    </div>
                {/each}
            {/if}
        </div>

        <div class="quick-row">
            {#each quickMessages as q}
                <button type="button" class="q-btn" on:click={() => sendQuickMessage(q, sendToStage)}>{q}</button>
            {/each}
            <button
                type="button"
                class="q-btn"
                data-testid="share-portal-link-btn"
                disabled={portalLinkBusy}
                on:click={sharePortalLink}
                title="Post the Team Dashboard invite link to Team Chat"
            >
                {portalLinkBusy ? "Posting..." : "Share portal link"}
            </button>
            {#if $stageMessage}
                <button type="button" class="q-btn clear" on:click={clearStageMessage}>Clear stage</button>
            {/if}
        </div>

        <form class="team-form" on:submit|preventDefault={sendTeam}>
            <input type="text" bind:value={draft} maxlength="300" placeholder="Message team..." aria-label="Team chat message" />
            <button
                type="button"
                class="ptt-btn"
                class:rec={recording}
                data-testid="operator-ptt-btn"
                on:pointerdown|preventDefault={startRecording}
                on:pointerup={stopRecording}
                on:pointercancel={stopRecording}
                on:lostpointercapture={stopRecording}
            >
                {recording ? `${formatVoiceDuration(recElapsedMs)} / 0:30` : "Hold to talk"}
            </button>
            <button type="submit">Send</button>
        </form>
        {#if voiceError}<div class="voice-err">{voiceError}</div>{/if}
        <label class="stage-toggle">
            <input type="checkbox" bind:checked={sendToStage} />
            <span>Send to stage screen (never public output)</span>
        </label>
    {/if}
    <!-- Keep CommandChatbox mounted across tab switches so in-flight searches, Cancel, and found song previews persist -->
    <div class="ai-tab-wrap" class:hidden={$liveDockTab !== "ai"}>
        <CommandChatbox />
    </div>
</section>

<style>
    .live-chat-dock {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 7px 10px 9px;
        background: var(--primary);
        border-top: 1px solid var(--line, #2a2e37);
        font-size: 12px;
        flex: 1;
        min-height: 0;
    }
    .msg-options { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 3px; }
    .msg-options .chosen { border-color: #2f9e44; }
    .ai-tab-wrap {
        display: flex;
        flex-direction: column;
        flex: 1;
        min-height: 0;
    }
    .ai-tab-wrap.hidden {
        display: none;
    }
    .dock-tabs { display: flex; align-items: center; gap: 4px; border-bottom: 1px solid var(--line, #2a2e37); padding-bottom: 5px; }
    .dock-tab {
        height: 24px;
        padding: 0 10px;
        border: none;
        border-bottom: 2px solid transparent;
        background: transparent;
        color: var(--text-muted);
        font: inherit;
        font-weight: 700;
        cursor: pointer;
    }
    .dock-tab.active { color: var(--text); border-bottom-color: var(--secondary, #e04a32); }
    .dock-share, .dock-mute, .end-btn, .addr-btn {
        font-size: 10.5px;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 4px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-lighter);
        color: var(--text);
        cursor: pointer;
    }
    .dock-mute { margin-left: auto; }
    .dock-mute.muted { opacity: 0.65; }
    .voice-msg { display: flex; align-items: center; gap: 6px; margin-top: 2px; }
    .v-btn, .v-share, .ptt-btn {
        font-size: 11px;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 4px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-lighter);
        color: var(--text);
        cursor: pointer;
    }
    .v-btn.playing { border-color: #2f9e44; background: rgba(47, 158, 68, 0.2); color: #b2f2bb; }
    .v-dur { font-size: 11px; color: var(--text-muted); font-variant-numeric: tabular-nums; }
    .v-share { margin-left: auto; }
    .ptt-btn { user-select: none; white-space: nowrap; }
    .ptt-btn.rec { border-color: #e54832; background: rgba(229, 72, 50, 0.22); color: #ffb4a9; }
    .voice-err { font-size: 11px; color: #ff8787; }
    .dock-share.active, .end-btn { border-color: #e54832; background: rgba(229, 72, 50, 0.16); color: #ffb4a9; }
    .team-access {
        border: 1px solid var(--line, #2a2e37);
        border-radius: 6px;
        padding: 8px;
        background: var(--primary-darker);
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    .code-line { display: flex; align-items: center; gap: 8px; }
    .code { font-size: 15px; letter-spacing: 0.12em; color: #fff; }
    .qr-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .qr-box { display: flex; flex-direction: column; align-items: center; gap: 4px; text-align: center; }
    .qr-lbl { font-size: 10.5px; font-weight: 600; }
    .qr-box img { width: 88px; height: 88px; background: #fff; padding: 3px; border-radius: 4px; }
    .qr-msg, .addr { font-size: 10px; opacity: 0.8; word-break: break-all; white-space: normal; }
    .member-list { display: flex; flex-direction: column; gap: 4px; border-top: 1px solid var(--line, #2a2e37); padding-top: 5px; }
    .member-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11px; }
    .member-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
    .grant-btn { font-size: 10px; padding: 2px 7px; border-radius: 4px; border: 1px solid var(--line, #2a2e37); background: var(--primary); color: var(--text-muted); cursor: pointer; }
    .grant-btn.granted { border-color: #2f9e44; background: rgba(47, 158, 68, 0.18); color: #b2f2bb; }
    .team-feed {
        flex: 1;
        min-height: 60px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 4px 6px;
        border-radius: 5px;
        background: var(--primary-darkest, #0c0d10);
        border: 1px solid var(--line, #2a2e37);
    }
    .empty { font-size: 11px; opacity: 0.65; white-space: normal; }
    .msg-row { display: flex; flex-direction: column; gap: 1px; }
    .msg-meta { font-size: 10px; opacity: 0.7; display: flex; gap: 6px; }
    .msg-text { font-size: 11.5px; white-space: normal; word-break: break-word; }
    .quick-row { display: flex; flex-wrap: wrap; gap: 4px; }
    .q-btn {
        height: 22px;
        padding: 0 7px;
        border-radius: 4px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-darker);
        color: var(--text);
        font: inherit;
        font-size: 10.5px;
        cursor: pointer;
    }
    .q-btn.clear { border-color: #e54832; color: #ffb4a9; }
    .team-form { display: flex; gap: 5px; }
    .team-form input {
        flex: 1;
        min-width: 0;
        height: 28px;
        padding: 0 8px;
        border-radius: var(--radius, 6px);
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-darkest, #0c0d10);
        color: var(--text);
        font: inherit;
        font-size: 12px;
    }
    .team-form button {
        height: 28px;
        padding: 0 10px;
        border-radius: var(--radius, 6px);
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-weight: 600;
        cursor: pointer;
    }
    .stage-toggle { display: flex; align-items: center; gap: 6px; font-size: 11px; opacity: 0.85; cursor: pointer; }
    .stage-toggle input { margin: 0; }
</style>
