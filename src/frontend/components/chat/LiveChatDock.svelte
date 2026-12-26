<script lang="ts">
    import { onDestroy } from "svelte"
    import type { TeamChatStatus, WebRemoteStatus } from "../../../types/WebRemote"
    import { Main } from "../../../types/IPC/Main"
    import { requestMain } from "../../IPC/main"
    import { os, ports, special } from "../../stores"
    import { makeQrDataUrl } from "../../utils/qr"
    import { reportFailure } from "../../ai/failureStore"
    import CommandChatbox from "../../ai/components/CommandChatbox.svelte"
    import { chatMessages, clearStageMessage, sendOutgoingChatMessage, sendQuickMessage, stageMessage, teamAccessActive, teamMembers } from "./chat"

    let activeTab: "team" | "ai" = "team"
    let draft = ""
    let sendToStage = false

    // Team access card (Web + Local QR, 6-digit one-time code, hidden IP behind "Show address")
    let shareOpen = false
    let showAddress = false
    let webStatus: WebRemoteStatus | null = null
    let localIp = ""
    let teamCode = ""
    let activePort = 0
    let poll: ReturnType<typeof setInterval> | null = null

    const QUICK_MESSAGES = ["Repeat chorus", "Mic up", "Ready"]

    $: localPort = activePort || $ports?.stage || 5511
    $: localHost = $special?.connectionHostname ? `${$os.name.toLowerCase()}${$os.platform === "win32" ? ".local" : ""}` : localIp
    $: localUrl = localHost ? `http://${localHost}:${localPort}/team` : ""
    $: localQr = localUrl ? makeQrDataUrl(localUrl) : ""
    $: webQr = webStatus?.url ? makeQrDataUrl(webStatus.url) : ""
    $: displayCode = teamCode || (webStatus?.pin && /^\d{6}$/.test(webStatus.pin) ? webStatus.pin : "")

    function applyStatus(st: TeamChatStatus | null | undefined) {
        if (!st) return
        teamCode = st.code || teamCode
        activePort = st.localPort || activePort
        webStatus = st.web || null
        if (st.web?.error) reportFailure("web_remote", "Team web chat error", st.web.error)
        teamMembers.set(st.members || [])
        teamAccessActive.set(Boolean(st.active))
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

    async function openTeamAccess() {
        shareOpen = true
        showAddress = false
        if (!localIp) {
            const ips = (await requestMain(Main.IP)) || []
            localIp = ips.find((a: string) => a !== "localhost") || "127.0.0.1"
        }
        const st = await requestMain(Main.TEAM_CHAT, { action: "start", port: $ports?.stage || 5511 })
        applyStatus(st)

        if (!poll) {
            poll = setInterval(async () => {
                if (!shareOpen) return
                const s = await requestMain(Main.TEAM_CHAT, { action: "status" })
                applyStatus(s)
            }, 1500)
        }
    }

    async function endTeamAccess() {
        if (poll) {
            clearInterval(poll)
            poll = null
        }
        const st = await requestMain(Main.TEAM_CHAT, { action: "end" })
        applyStatus(st)
        webStatus = null
        teamCode = ""
        activePort = 0
        shareOpen = false
        showAddress = false
    }

    async function toggleSlideGrant(clientId: string, allow: boolean) {
        const st = await requestMain(Main.TEAM_CHAT, { action: "grant", clientId, allow })
        applyStatus(st)
    }

    onDestroy(() => {
        if (poll) clearInterval(poll)
    })
</script>

<section class="live-chat-dock" data-testid="live-chat-dock" aria-label="Team and AI Chat">
    <div class="dock-tabs">
        <button type="button" class="dock-tab" class:active={activeTab === "team"} on:click={() => (activeTab = "team")}>Team</button>
        <button type="button" class="dock-tab" class:active={activeTab === "ai"} on:click={() => (activeTab = "ai")}>AI</button>
        {#if activeTab === "team"}
            <button type="button" class="dock-share" class:active={shareOpen} on:click={() => (shareOpen ? endTeamAccess() : openTeamAccess())}>
                {shareOpen ? "End access" : "Share to team"}
            </button>
        {/if}
    </div>

    {#if activeTab === "team"}
        {#if shareOpen}
            <div class="team-access" data-testid="team-chat-access">
                <div class="code-line">
                    <span>6-digit code:</span>
                    <strong class="code" data-testid="team-code">{displayCode || "------"}</strong>
                    <button type="button" class="end-btn" on:click={endTeamAccess}>End access</button>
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
            {#if $chatMessages.length === 0}
                <div class="empty">Team chat messages appear here (never shown on public outputs).</div>
            {:else}
                {#each $chatMessages.slice(-20) as msg (msg.id)}
                    <div class="msg-row" class:out={msg.direction === "outgoing"}>
                        <span class="msg-meta"><strong>{msg.sender}</strong> <span>{formatTime(msg.timestamp)}</span></span>
                        <span class="msg-text">{msg.text}</span>
                    </div>
                {/each}
            {/if}
        </div>

        <div class="quick-row">
            {#each QUICK_MESSAGES as q}
                <button type="button" class="q-btn" on:click={() => sendQuickMessage(q)}>{q}</button>
            {/each}
            {#if $stageMessage}
                <button type="button" class="q-btn clear" on:click={clearStageMessage}>Clear stage</button>
            {/if}
        </div>

        <form class="team-form" on:submit|preventDefault={sendTeam}>
            <input type="text" bind:value={draft} maxlength="300" placeholder="Message team..." aria-label="Team chat message" />
            <button type="submit">Send</button>
        </form>
        <label class="stage-toggle">
            <input type="checkbox" bind:checked={sendToStage} />
            <span>Send to stage screen (never public output)</span>
        </label>
    {:else}
        <CommandChatbox />
    {/if}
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
        flex-shrink: 0;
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
    .dock-share, .end-btn, .addr-btn {
        margin-left: auto;
        font-size: 10.5px;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 4px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-lighter);
        color: var(--text);
        cursor: pointer;
    }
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
        max-height: 92px;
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
