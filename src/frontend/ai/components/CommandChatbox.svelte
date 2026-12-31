<script lang="ts">
    import { afterUpdate, onDestroy, onMount } from "svelte"
    import { addCommandEntry, commandBusy, commandHistory, pendingMcpSteps } from "../command/commandHistory"
    import { Main } from "../../../types/IPC/Main"
    import { requestMain, sendMain } from "../../IPC/main"
    import { uid } from "uid"
    import { activePage, activePopup, activeShow, activeTimers, ai, outLocked, shows, special } from "../../stores"
    import { clearAll } from "../../components/output/clear"
    import { toggleBlackout, toggleLogo } from "../../components/output/failSafe"
    import { redo, undo } from "../../components/helpers/history"
    import { save } from "../../utils/save"
    import { SONG_SITES } from "../../../types/SongSites"
    import { newSongNamed } from "../../components/songs/songsView"
    import { OutputHelper } from "../../components/helpers/OutputHelper"
    import { previewSlide } from "../../components/output/slidePreview"
    import { startShow } from "../../components/helpers/showActions"
    import { getLayoutRef } from "../../components/helpers/show"
    import { startTimer } from "../../components/helpers/timerTick"
    import { API_ACTIONS, runConfirmedRawApi } from "../../components/actions/api"
    import { openTeamAccess } from "../../components/chat/teamChatStore"
    import { applySongFont } from "../../components/songs/lineUp"
    import { applySongTheme } from "../../components/songs/songTheme"
    import { approveDraft, findOnWeb, type SongDraft } from "../../utils/aiSong"
    import { parseLocalCommand, type LocalCommand } from "../command/commandParser"
    import { applyStep, assistantContext, type Undo } from "../command/assistantApply"
    import { ASSISTANT_SCHEMA, assistantSystemPrompt, buildAssistantPrompt, parseFindSongRequest, planFromReply, recentOperatorText, resolveFollowUpFindSong, type AssistantPlan } from "../command/assistantPlan"
    import { aiKeyStatus, lastProviderUsed, openAiConnectSafely, refreshAiKeyStatus } from "../llm/llmManager"
    import { reportFailure } from "../failureStore"
    import { helpGuideOpen } from "../../utils/helpContent"

    const PREVIEW_COOLDOWN_MS = 400
    const PREVIEW_TTL_MS = 30_000
    const KEY_ERROR_RE = /invalid api key|api key not valid|api_key_invalid|forbidden|missing api key|unauthorized/i

    let input = ""
    let lastModelBadge = ""
    let pendingPreview: { kind: "song" | "verse" | "countdown"; label: string; createdAt: number; showId?: string; reference?: string; seconds?: number } | null = null
    let previewExpiryTimer: ReturnType<typeof setTimeout> | null = null

    // changes the assistant proposed, waiting for Apply (high-risk steps need explicit 2nd confirm naming target + 400ms cooldown)
    let plan: AssistantPlan | null = null
    let confirmArmedAt = 0
    $: confirmHighRisk = confirmArmedAt > 0
    let applying = false
    let undoSteps: Undo[] = []
    // web-searched song draft waiting for operator confirmation (never saved or live until Save)
    let foundDraft: SongDraft | null = null
    let findSongFallbackQuery = ""
    let searchingSong = ""
    let needsAnthropicKey = false
    // the AI request in flight; "" = none, so a late answer is ignored
    let requestId = ""

    $: highRiskSteps = (plan?.steps || []).filter((s) => s.risk === "high")

    $: keyStatus = $aiKeyStatus
    $: hasAiConnected = Boolean(keyStatus.anthropic || keyStatus.google || keyStatus.openrouter)
    $: providerBadge = lastModelBadge || (keyStatus.connected ? providerLabel(chosenProvider(keyStatus)) : "Manual · 0 tokens")
    $: cmdCountdown = ($activeTimers || []).find((t) => t.id === "mw_cmd_countdown") || null

    function formatCountdown(sec: number): string {
        const s = Math.max(0, Math.floor(sec))
        const m = Math.floor(s / 60)
        const r = s % 60
        return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
    }

    function stopCmdCountdown() {
        activeTimers.update((list) => list.filter((x) => x.id !== "mw_cmd_countdown"))
        say("Countdown stopped.")
    }

    function setPending(next: typeof pendingPreview) {
        if (previewExpiryTimer) clearTimeout(previewExpiryTimer)
        pendingPreview = next
        if (next) {
            previewExpiryTimer = setTimeout(() => {
                if (pendingPreview?.createdAt === next.createdAt) {
                    pendingPreview = null
                    say("Preview expired.")
                }
            }, PREVIEW_TTL_MS)
        }
    }

    const say = (text: string) => addCommandEntry("ai", text)

    let log: HTMLDivElement
    let shown = ""
    afterUpdate(() => {
        // only when something was added, so the operator can scroll back
        const last = `${$commandHistory[$commandHistory.length - 1]?.id}|${$commandBusy}`
        if (log && last !== shown) log.scrollTop = log.scrollHeight
        shown = last
    })

    onMount(() => {
        refreshAiKeyStatus()
    })

    onDestroy(() => {
        if (previewExpiryTimer) clearTimeout(previewExpiryTimer)
    })

    // the operator's pick; with none, the free ones, and a paid key only when it is all there is
    function chosenProvider(keys: typeof $aiKeyStatus): "auto" | "openrouter" | "google" | "anthropic" | "openai" {
        const picked = $ai?.llm?.provider
        if (picked && picked !== "none" && picked !== "ollama" && keys[picked as "openrouter"]) return picked as "openrouter"
        if (keys.openrouter || keys.google) return "auto"
        return keys.anthropic ? "anthropic" : "openai"
    }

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

    // C1 + M3: Visible ticking countdown in activeTimers (never edits shows or pollutes saved $timers)
    function startRealCountdown(seconds: number, label: string) {
        const timerId = "mw_cmd_countdown"
        const name = `Countdown (${label})`
        activeTimers.update((list) => [...list.filter((x) => x.id !== timerId), { id: timerId, name, start: seconds, end: 0, currentTime: seconds, paused: false }])
        startTimer()
    }

    async function executeCommand(cmd: LocalCommand, source: string) {
        if (cmd.type === "share_team") {
            // C3: Single chat-only team share path (never opens remote or touches remote password)
            const st = await openTeamAccess()
            say(st?.code ? "Team chat active. The 6-digit code is on the Team tab." : "Opened Team chat share.")
            return
        }
        if (cmd.type === "open_popup") {
            activePopup.set(cmd.popup as any)
            say(`Opened ${cmd.popup.replace(/_/g, " ")} (${source})`)
            return
        }
        if (cmd.type === "open_page") {
            activePage.set(cmd.page as any)
            say(`Switched to ${cmd.page} (${source})`)
            return
        }
        if (cmd.type === "undo") {
            undo()
            say(`Undid last change (${source})`)
            return
        }
        if (cmd.type === "redo") {
            redo()
            say(`Redid last change (${source})`)
            return
        }
        if (cmd.type === "save") {
            save()
            say(`Saved (${source})`)
            return
        }
        if (cmd.type === "logo") {
            toggleLogo()
            say(`Toggled logo (${source})`)
            return
        }
        if (cmd.type === "next_slide") {
            if ($outLocked) {
                say("Output is locked. Unlock to advance slide.")
                return
            }
            OutputHelper.advanceOutputs("next")
            say(`Next slide (${source})`)
            return
        }
        if (cmd.type === "previous_slide") {
            if ($outLocked) {
                say("Output is locked. Unlock to go back.")
                return
            }
            OutputHelper.advanceOutputs("previous")
            say(`Previous slide (${source})`)
            return
        }
        if (cmd.type === "black") {
            toggleBlackout()
            say(`Toggled black screen (${source})`)
            return
        }
        if (cmd.type === "clear") {
            if ($outLocked) {
                say("Output is locked. Unlock to clear.")
                return
            }
            clearAll(true)
            say(`Cleared screen (${source})`)
            return
        }
        if (cmd.type === "start_countdown") {
            // C1: Preview first + Enter to start, never edits the show
            setPending({ kind: "countdown", label: `Countdown ${cmd.label}`, seconds: cmd.seconds, createdAt: Date.now() })
            say(`Previewing Countdown ${cmd.label} — press Enter to start`)
            return
        }
        if (cmd.type === "preview_song") {
            const match = findBestSong(cmd.query)
            if (!match) {
                say(`No song matching "${cmd.query}".`)
                return
            }
            activeShow.set({ id: match.id, type: "show" })
            previewSlide.set(0)
            setPending({ kind: "song", label: match.name, showId: match.id, createdAt: Date.now() })
            say(`Previewing "${match.name}" — press Enter to Go Live`)
            return
        }
        if (cmd.type === "preview_verse") {
            setPending({ kind: "verse", label: cmd.reference, reference: cmd.reference, createdAt: Date.now() })
            say(`Previewing ${cmd.reference} — press Enter to Go Live`)
            return
        }
    }

    async function firePendingPreview() {
        if (!pendingPreview) return
        // M5: Ignore accidental key-repeat / double-Enter within 400ms of previewing
        if (Date.now() - pendingPreview.createdAt < PREVIEW_COOLDOWN_MS) return
        if ($outLocked) {
            say("Output is locked. Unlock to go live.")
            return
        }
        const item = pendingPreview
        setPending(null)

        if (item.kind === "countdown" && item.seconds) {
            startRealCountdown(item.seconds, item.label.replace(/^Countdown\s+/, ""))
            say(`Started ${item.label}`)
            return
        }
        if (item.kind === "song" && item.showId) {
            // M6: Verify show has slides before reporting Live
            const ref = getLayoutRef(item.showId)
            if (!ref || !ref.length) {
                say(`Could not go live: "${item.label}" has no slides.`)
                return
            }
            startShow(item.showId)
            say(`Live: ${item.label}`)
            return
        }
        if (item.kind === "verse" && item.reference) {
            try {
                const res = await API_ACTIONS.start_scripture?.({ id: "", reference: item.reference })
                if (res === false) {
                    say(`Could not find ${item.reference} in the active Bible.`)
                    return
                }
                say(`Live: ${item.label}`)
            } catch {
                say(`Could not send ${item.reference} to live screen.`)
            }
        }
    }

    async function applyPlan() {
        if (!plan || applying) return
        if (highRiskSteps.length) {
            if (!confirmArmedAt) {
                confirmArmedAt = Date.now()
                return
            }
            if (Date.now() - confirmArmedAt < PREVIEW_COOLDOWN_MS) return
        }
        const steps = plan.steps
        plan = null
        confirmArmedAt = 0
        applying = true
        const undos: Undo[] = []
        let done = 0
        for (const step of steps) {
            // let the window paint between steps
            await new Promise((resolve) => setTimeout(resolve, 0))
            try {
                if (step.op === "command") await executeCommand(step.command, "AI")
                else {
                    // nothing may move the screens while the operator has them locked
                    if ($outLocked && (step.op === "display" || step.op === "output")) throw new Error("Output is locked.")
                    const undoFn = await applyStep(step)
                    if (undoFn) undos.push(undoFn)
                }
                done++
            } catch (err: any) {
                say(`Not done: ${step.label}. ${err?.message || err}`)
            }
        }
        undoSteps = undos.reverse()
        applying = false
        const songs = steps.some((s) => s.op === "create_song" || s.op === "song_theme" || s.op === "delete_song" || s.op === "rename_song" || s.op === "transpose_song")
        say(`Done ${done} of ${steps.length}.${songs ? " Press Ctrl+Z to undo a song change." : ""}`)
    }

    const MCP_CONFIRM_TTL_MS = 120_000
    $: activeMcpSteps = $pendingMcpSteps.filter((a) => Date.now() - a.createdAt < MCP_CONFIRM_TTL_MS)

    async function confirmMcpStep(id: string) {
        const entry = $pendingMcpSteps.find((a) => a.id === id)
        if (!entry) return
        pendingMcpSteps.update((list) => list.filter((a) => a.id !== id))
        if (Date.now() - entry.createdAt >= MCP_CONFIRM_TTL_MS) {
            say(`MCP request expired: ${entry.step.label}`)
            return
        }
        try {
            if (entry.step.op === "raw_api") {
                if ($outLocked && entry.step.action !== "lock_output") throw new Error("Output is locked.")
                await runConfirmedRawApi(entry.step)
            } else if (entry.step.op === "command") await executeCommand(entry.step.command, "MCP")
            else {
                if ($outLocked && (entry.step.op === "display" || entry.step.op === "output")) throw new Error("Output is locked.")
                await applyStep(entry.step)
            }
            say(`Confirmed MCP action: ${entry.step.label}`)
        } catch (err: any) {
            say(`MCP action not done: ${entry.step.label}. ${err?.message || err}`)
        }
    }

    function cancelMcpStep(id: string) {
        pendingMcpSteps.update((list) => list.filter((a) => a.id !== id))
        say("Cancelled MCP action. Nothing was changed.")
    }

    function undoPlan() {
        undoSteps.forEach((undo) => undo())
        undoSteps = []
        say("Undone.")
    }

    function cancelRequest() {
        if (!requestId) return
        sendMain(Main.AI_LLM_CANCEL, { cancelId: requestId })
        requestId = ""
        searchingSong = ""
        commandBusy.set(false)
        say("Cancelled. Nothing was changed.")
    }

    async function runFindSong(query: string) {
        const q = query.trim()
        if (!q) return
        if ($ai?.llm?.provider === "none") {
            findSongFallbackQuery = q
            say("AI is off. Open New song > Write or paste (click Paste lyrics below), or turn AI on in Connect AI.")
            return
        }
        const hasSongNamed = (title: string) => Object.values($shows || {}).some((s) => (s?.name || "").trim().toLowerCase() === title.trim().toLowerCase())
        if (hasSongNamed(q)) {
            say(`"${q}" is already in the library. It was not changed.`)
            return
        }
        plan = null
        confirmArmedAt = 0
        foundDraft = null
        findSongFallbackQuery = ""
        needsAnthropicKey = false
        commandBusy.set(true)
        searchingSong = q
        const id = uid()
        requestId = id
        try {
            const keys = await refreshAiKeyStatus()
            if (requestId !== id) return
            if (!keys.anthropic) {
                needsAnthropicKey = true
                findSongFallbackQuery = q
                say(`Finding song lyrics online needs an Anthropic API key. Open Connect AI -> Anthropic, paste your API key, and Save. Or use New song > Write or paste (click Paste lyrics below) or search a song site.`)
                return
            }
            const res = await findOnWeb(q, id)
            if (requestId !== id) return
            if (res.error || !res.draft) {
                findSongFallbackQuery = q
                say(`${res.error || `Claude did not return lyrics for "${q}".`} You can search a song site below or use New song > Write or paste.`)
                return
            }
            if (hasSongNamed(res.draft.name)) {
                say(`"${res.draft.name}" is already in the library. It was not saved again.`)
                return
            }
            foundDraft = res.draft
            say(`Found "${res.draft.name}"${res.draft.artist ? ` by ${res.draft.artist}` : ""}. Review the preview below and click Save song to add it to your library.`)
        } finally {
            if (requestId === id) {
                requestId = ""
                searchingSong = ""
                commandBusy.set(false)
            }
        }
    }

    function confirmFoundSong() {
        if (!foundDraft) return
        const draft = foundDraft
        foundDraft = null
        if (Object.values($shows || {}).some((s) => (s?.name || "").trim().toLowerCase() === draft.name.trim().toLowerCase())) {
            say(`"${draft.name}" is already in the library. It was not saved again.`)
            return
        }
        const made = approveDraft(draft) as { id: string }
        applySongTheme(made.id, $special.songTemplate)
        applySongFont(made.id, $special.songFont)
        activeShow.set({ id: made.id, type: "show" })
        say(`Saved "${draft.name}". Press Ctrl+Z to undo.`)
    }

    // Enter sends, Shift+Enter adds a line (pasted lyrics keep their lines)
    function onKey(e: KeyboardEvent) {
        if (e.key !== "Enter" || e.shiftKey || e.isComposing) return
        e.preventDefault()
        void handleSubmit()
    }

    async function handleSubmit() {
        const text = input.trim()
        if (!text && pendingPreview) {
            await firePendingPreview()
            return
        }
        if (!text || $commandBusy) return
        // Snapshot prior turns BEFORE appending the current message so follow-ups have bounded context
        const priorTurns = $commandHistory.slice(-6).map(({ from, text: t }) => ({ from, text: t }))
        input = ""
        addCommandEntry("you", text)

        // 1. Local code parser first (0 tokens, works without sign-in)
        const local = parseLocalCommand(text)
        if (local) {
            await executeCommand(local, "Local")
            return
        }

        // 1b. "gawa ka ng new song <title>" or follow-up "search it" / "rearch it" -> existing New song > Find song web-search flow
        const findQuery = parseFindSongRequest(text) || resolveFollowUpFindSong(text, priorTurns)
        if (findQuery) {
            await runFindSong(findQuery)
            return
        }

        // 2. Otherwise the assistant plans the changes with the saved AI key
        if ($ai?.llm?.provider === "none") {
            say("AI is off. Use local commands or open How to use.")
            return
        }
        plan = null
        confirmArmedAt = 0
        commandBusy.set(true)
        const id = uid()
        requestId = id
        try {
            const keys = await refreshAiKeyStatus()
            if (requestId !== id) return
            if (!keys.anthropic && !keys.google && !keys.openrouter && !keys.openai) {
                say("Manual mode (0 tokens): use local commands, How to use, or Connect AI.")
                return
            }
            const context = await assistantContext()
            const response = await requestMain(
                Main.AI_LLM_COMPLETE,
                {
                    cancelId: id,
                    providerId: chosenProvider(keys),
                    options: {
                        systemPrompt: assistantSystemPrompt(context, text, priorTurns),
                        jsonSchema: ASSISTANT_SCHEMA,
                        prompt: buildAssistantPrompt(text, priorTurns),
                        maxTokens: 8192
                    }
                },
                undefined,
                32000
            )
            if (requestId !== id) return

            if (response?.error || !response?.text) {
                const error = response?.error || "AI request failed."
                say(error)
                if (KEY_ERROR_RE.test(error)) {
                    reportFailure("ai_key", "AI key error", error)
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
                say("The AI answer could not be read. Try again with a shorter request.")
                return
            }

            const next = planFromReply(parsed, context, recentOperatorText(text, priorTurns))
            const via = response.switchedFrom ? `${providerBadge} (fallback)` : providerBadge
            if (next.reply) say(`${next.reply} (${via})`)
            next.skipped.forEach(say)
            for (const preview of next.previews) await executeCommand(preview, via)
            if (next.steps.length) {
                undoSteps = []
                confirmArmedAt = 0
                plan = next
                if (next.findSong) say(`Apply or cancel the planned changes first, then ask to find "${next.findSong}".`)
            } else if (next.findSong) {
                requestId = ""
                commandBusy.set(false)
                await runFindSong(next.findSong)
            } else if (!next.reply && !next.skipped.length && !next.previews.length) say("No change.")
        } finally {
            // a cancelled request must not end the next one
            if (requestId === id) {
                requestId = ""
                commandBusy.set(false)
            }
        }
    }
</script>

<section class="cmd-chatbox" data-testid="command-chatbox" aria-label="AI Assistant">
    <div class="cmd-head">
        <span class="cmd-title">AI Assistant</span>
        <span class="cmd-badge" title="Active command engine">{providerBadge}</span>
        <div class="cmd-actions">
            {#if $commandHistory.length}
                <button type="button" class="cmd-guide" on:click={() => commandHistory.set([])}>Clear</button>
            {/if}
            {#if !hasAiConnected}
                <button type="button" class="cmd-guide" data-testid="command-how-to-use" on:click={() => helpGuideOpen.set(true)}>How to use</button>
                <button type="button" class="cmd-connect" on:click={() => openAiConnectSafely()}>Connect AI</button>
            {/if}
        </div>
    </div>

    <div class="cmd-log" bind:this={log} role="log" aria-label="AI Assistant history">
        {#each $commandHistory as entry (entry.id)}
            <div class="cmd-msg" class:you={entry.from === "you"}>{entry.text}</div>
        {:else}
            {#if !$commandBusy}<div class="cmd-empty">Type a command like "next" or "John 3:16"{hasAiConnected ? ', or ask in English or Filipino: "set up the mic and make a Sunday service"' : ""}.</div>{/if}
        {/each}
        {#if $commandBusy}<div class="cmd-empty">{searchingSong ? `Searching for "${searchingSong}"...` : "Thinking..."} <button type="button" class="cancel-btn" data-testid="assistant-cancel" on:click={cancelRequest}>Cancel</button></div>{/if}
    </div>

    {#if needsAnthropicKey && !keyStatus.anthropic}
        <div class="preview-card" data-testid="anthropic-key-prompt">
            <span>Add an Anthropic key to search lyrics online, or paste lyrics below.</span>
            <button type="button" class="cmd-connect" on:click={() => openAiConnectSafely()}>Connect AI</button>
        </div>
    {/if}

    {#if foundDraft}
        <div class="plan-card" data-testid="found-song-card" aria-label="Found song preview">
            <strong>{foundDraft.name}</strong>
            {#if foundDraft.artist}<span class="found-meta">{foundDraft.artist}</span>{/if}
            <pre class="found-lyrics">{foundDraft.lyrics}</pre>
            <button type="button" class="found-source" on:click={() => foundDraft && sendMain(Main.URL, foundDraft.source)}>Source: {foundDraft.source}</button>
            <div class="preview-btns">
                <button type="button" class="go-btn" data-testid="found-song-save" on:click={confirmFoundSong}>Save song</button>
                <button
                    type="button"
                    class="cancel-btn"
                    data-testid="found-song-cancel"
                    on:click={() => {
                        foundDraft = null
                        say("Cancelled. Song was not saved.")
                    }}>Cancel</button
                >
            </div>
        </div>
    {/if}

    {#if cmdCountdown}
        <div class="preview-card" data-testid="command-countdown-bar">
            <div class="preview-info">
                <span class="preview-tag">TIMER</span>
                <strong>{formatCountdown(cmdCountdown.currentTime)}</strong>
            </div>
            <button type="button" class="cancel-btn" on:click={stopCmdCountdown}>Stop</button>
        </div>
    {/if}

    {#if findSongFallbackQuery}
        <div class="plan-card" data-testid="find-song-fallback" aria-label="Search song sites or paste lyrics">
            <strong>Find "{findSongFallbackQuery}" another way</strong>
            <div class="preview-btns" style="flex-wrap: wrap;">
                {#each SONG_SITES as site}
                    <button type="button" class="cmd-guide" on:click={() => sendMain(Main.SONG_SEARCH, { site: site.id, query: findSongFallbackQuery })}>{site.name}</button>
                {/each}
                <button
                    type="button"
                    class="go-btn"
                    on:click={() => {
                        const q = findSongFallbackQuery
                        findSongFallbackQuery = ""
                        newSongNamed(q)
                    }}>Paste lyrics</button
                >
                <button type="button" class="cancel-btn" on:click={() => (findSongFallbackQuery = "")}>×</button>
            </div>
        </div>
    {/if}

    {#if plan}
        <div class="plan-card" data-testid="assistant-plan" aria-label="Planned changes">
            <strong>{confirmHighRisk ? "Confirm high-risk action(s)" : "Planned changes"}</strong>
            <ol>
                {#each plan.steps as step}
                    <li>{#if step.risk === "high"}<span class="risk-tag">2× CONFIRM</span> {/if}{step.label}</li>
                {/each}
            </ol>
            {#if confirmHighRisk}
                <div class="risk-warn" data-testid="assistant-second-confirm">
                    Target(s): {highRiskSteps.map((s) => s.target || s.label).join(" · ")}
                </div>
            {/if}
            <div class="preview-btns">
                {#if confirmHighRisk}
                    <button
                        type="button"
                        class="go-btn"
                        data-testid="assistant-confirm-high"
                        on:keydown={(e) => {
                            if (e.repeat) e.preventDefault()
                        }}
                        on:click={applyPlan}>Yes, confirm & run</button
                    >
                {:else}
                    <button type="button" class="go-btn" data-testid="assistant-apply" on:click={applyPlan}>Apply</button>
                {/if}
                <button
                    type="button"
                    class="cancel-btn"
                    on:click={() => {
                        plan = null
                        confirmArmedAt = 0
                        say("Cancelled. Nothing was changed.")
                    }}>Cancel</button
                >
            </div>
        </div>
    {:else if undoSteps.length}
        <button type="button" class="cmd-guide" data-testid="assistant-undo" on:click={undoPlan}>Undo settings changes</button>
    {/if}

    {#each activeMcpSteps as mcpItem (mcpItem.id)}
        <div class="plan-card" data-testid="mcp-confirm-card" aria-label="Confirm MCP high-risk action">
            <strong><span class="risk-tag">MCP CONFIRM</span> {mcpItem.step.label}</strong>
            <div class="risk-warn">Target: {mcpItem.step.target || mcpItem.step.label}</div>
            <div class="preview-btns">
                <button
                    type="button"
                    class="go-btn"
                    on:keydown={(e) => {
                        if (e.key === "Enter" || e.key === " ") e.preventDefault()
                    }}
                    on:click={() => confirmMcpStep(mcpItem.id)}>Confirm & run</button
                >
                <button type="button" class="cancel-btn" on:click={() => cancelMcpStep(mcpItem.id)}>Cancel</button>
            </div>
        </div>
    {/each}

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

    <form class="cmd-form" on:submit|preventDefault={handleSubmit}>
        <textarea rows="1" bind:value={input} on:keydown={onKey} disabled={$commandBusy || applying} placeholder={pendingPreview ? `Enter to Go Live: ${pendingPreview.label}` : hasAiConnected ? "Ask the assistant, or type next, John 3:16..." : "next, back, black, John 3:16, countdown 5..."} aria-label="AI Assistant input" />
        <button type="submit" disabled={$commandBusy}>{pendingPreview && !input.trim() ? "Live" : "Run"}</button>
    </form>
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
        flex: 1;
        min-height: 0;
    }
    .cmd-log {
        flex: 1 1 0;
        min-height: 60px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding: 6px;
        border-radius: 5px;
        border: 1px solid var(--line);
        background: var(--primary-darkest);
    }
    .cmd-msg {
        flex-shrink: 0;
        align-self: flex-start;
        max-width: 92%;
        padding: 4px 8px;
        border-radius: 7px;
        background: var(--primary-lighter);
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        user-select: text;
    }
    .cmd-msg.you {
        align-self: flex-end;
        background: var(--secondary-opacity);
    }
    .cmd-empty {
        opacity: 0.65;
        white-space: normal;
    }
    .cmd-head {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
    }
    .cmd-title {
        font-weight: 700;
        font-size: 12.5px;
        color: var(--text);
    }
    .cmd-badge {
        font-size: 10px;
        padding: 1px 6px;
        border-radius: 999px;
        border: 1px solid var(--line);
        background: var(--primary-darker);
        opacity: 0.85;
    }
    .cmd-actions {
        margin-left: auto;
        display: flex;
        align-items: center;
        gap: 5px;
    }
    .cmd-connect,
    .cmd-guide,
    .go-btn,
    .cancel-btn {
        font-size: 10.5px;
        font-weight: 600;
        padding: 2px 7px;
        border-radius: 4px;
        border: 1px solid var(--line);
        background: var(--primary-lighter);
        color: var(--text);
        cursor: pointer;
    }
    .cmd-connect {
        border-color: var(--secondary);
        background: transparent;
    }
    .cmd-guide {
        background: var(--primary-darker);
    }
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
    .preview-info {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        overflow: hidden;
    }
    .preview-tag {
        font-size: 9.5px;
        font-weight: 800;
        padding: 1px 5px;
        border-radius: 3px;
        background: #22c55e;
        color: #05200e;
    }
    .preview-btns {
        display: flex;
        gap: 4px;
        flex-shrink: 0;
    }
    .go-btn {
        background: #22c55e;
        border-color: #22c55e;
        color: #05200e;
    }
    .cmd-form {
        display: flex;
        gap: 5px;
    }
    .plan-card {
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding: 6px 8px;
        border-radius: 5px;
        border: 1px solid var(--secondary);
        background: var(--primary-darker);
        max-height: 45%;
        overflow-y: auto;
        flex-shrink: 0;
    }
    .plan-card ol {
        margin: 0;
        padding-left: 18px;
        overflow-wrap: anywhere;
    }
    .found-meta {
        font-size: 11px;
        opacity: 0.8;
    }
    .found-lyrics {
        margin: 0;
        padding: 6px;
        max-height: 140px;
        overflow-y: auto;
        border-radius: 4px;
        background: var(--primary-darkest);
        font: inherit;
        font-size: 11px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        user-select: text;
    }
    .found-source {
        align-self: flex-start;
        padding: 0;
        border: 0;
        background: none;
        color: var(--secondary);
        font-size: 10.5px;
        text-align: left;
        text-decoration: underline;
        cursor: pointer;
        overflow-wrap: anywhere;
    }
    .risk-tag {
        font-size: 9px;
        font-weight: 800;
        padding: 1px 4px;
        border-radius: 3px;
        background: #d97706;
        color: #111;
    }
    .risk-warn {
        font-size: 11px;
        padding: 4px 6px;
        border-radius: 4px;
        border: 1px solid #d97706;
        background: rgba(217, 119, 6, 0.14);
    }
    textarea {
        flex: 1;
        min-width: 0;
        height: 29px;
        max-height: 120px;
        resize: vertical;
        padding: 6px 8px;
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
</style>
