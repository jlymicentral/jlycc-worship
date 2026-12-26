<script lang="ts">
    import { onMount } from "svelte"
    import type { AiKeyStatus } from "../../../types/ai/Ai"
    import { Main } from "../../../types/IPC/Main"
    import { requestMain } from "../../IPC/main"
    import { activePopup, activeShow, outLocked, shows } from "../../stores"
    import { clearAll } from "../../components/output/clear"
    import { toggleBlackout } from "../../components/output/failSafe"
    import { OutputHelper } from "../../components/helpers/OutputHelper"
    import { previewSlide } from "../../components/output/slidePreview"
    import { startShow } from "../../components/helpers/showActions"
    import { API_ACTIONS } from "../../components/actions/api"
    import { COMMAND_LLM_SCHEMA, COMMAND_LLM_SYSTEM_PROMPT, parseLocalCommand, validateAiCommand, type LocalCommand } from "../command/commandParser"
    import { lastProviderUsed } from "../llm/llmManager"
    import { reportFailure } from "../failureStore"

    let input = ""
    let busy = false
    let statusLine = ""
    let providerBadge = "Local"
    let keyStatus: AiKeyStatus = { google: false, openrouter: false, anthropic: false, openai: false, connected: false, hasPaidKey: false, encryptionAvailable: true }
    let pendingPreview: { kind: "song" | "verse"; label: string; showId?: string; reference?: string } | null = null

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

    onMount(() => {
        refreshKeys()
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
        // Empty Enter while a song/verse preview is pending -> Go Live!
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

<div class="cmd-chatbox" data-testid="command-chatbox">
    <div class="cmd-head">
        <span class="cmd-title">Command</span>
        <span class="cmd-badge" title="Active command engine">{providerBadge}</span>
        {#if !keyStatus.connected}
            <button type="button" class="cmd-connect" on:click={() => activePopup.set("ai_connect")}>Connect AI</button>
        {/if}
    </div>
    <form class="cmd-form" on:submit|preventDefault={handleSubmit}>
        <input
            type="text"
            bind:value={input}
            disabled={busy}
            placeholder={pendingPreview ? `Enter to Go Live: ${pendingPreview.label}` : "next, back, black, John 3:16, open song..."}
            aria-label="Command input"
        />
        <button type="submit" disabled={busy}>{pendingPreview && !input.trim() ? "Live" : "Run"}</button>
    </form>
    {#if statusLine}
        <div class="cmd-status" role="status">{statusLine}</div>
    {/if}
</div>

<style>
    .cmd-chatbox {
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding: 7px 10px 8px;
        background: var(--primary);
        border-bottom: 1px solid var(--line);
        font-size: 12px;
    }
    .cmd-head { display: flex; align-items: center; gap: 6px; }
    .cmd-title { font-weight: 700; font-size: 11.5px; opacity: 0.9; }
    .cmd-badge {
        font-size: 10px;
        padding: 1px 6px;
        border-radius: 999px;
        border: 1px solid var(--line);
        background: var(--primary-darker);
        opacity: 0.85;
    }
    .cmd-connect {
        margin-left: auto;
        font-size: 10.5px;
        padding: 1px 7px;
        border-radius: 4px;
        border: 1px solid var(--secondary);
        background: transparent;
        color: var(--text);
        cursor: pointer;
    }
    .cmd-form { display: flex; gap: 5px; }
    input {
        flex: 1;
        min-width: 0;
        height: 28px;
        padding: 0 8px;
        border-radius: var(--radius, 6px);
        border: 1px solid var(--line);
        background: var(--primary-darkest);
        color: var(--text);
        font: inherit;
        font-size: 12px;
    }
    .cmd-form button {
        height: 28px;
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
    .cmd-status { font-size: 11px; opacity: 0.82; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
