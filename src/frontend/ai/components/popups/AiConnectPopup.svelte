<script lang="ts">
    import { onMount } from "svelte"
    import type { AiKeyStatus } from "../../../../types/ai/Ai"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"
    import { activePopup, ai } from "../../../stores"
    import { newToast } from "../../../utils/common"
    import { helpGuideOpen } from "../../../utils/helpContent"
    import { refreshAiKeyStatus } from "../../llm/llmManager"
    import AiKeyCards from "./AiKeyCards.svelte"

    let status: AiKeyStatus = { google: false, openrouter: false, anthropic: false, openai: false, connected: false, hasPaidKey: false, encryptionAvailable: true }
    let busyOAuth = false
    let openrouterOAuthMsg = ""
    let showOpenRouterPaste = true

    $: anyConnected = status.google || status.openrouter || status.anthropic || status.openai

    const CHOICES = [
        ["openrouter", "Free (OpenRouter, your own key)"],
        ["google", "Gemini"],
        ["anthropic", "Anthropic (Claude)"],
        ["openai", "OpenAI (ChatGPT)"]
    ] as const
    function useProvider(provider: string) {
        ai.update((a) => ({ ...a, ...(provider === "anthropic" || provider === "openai" ? { paidKeyEnabled: true } : {}), llm: { ...(a.llm || {}), provider: provider as any } }))
    }

    async function refreshAll() {
        const k = await refreshAiKeyStatus()
        if (k) status = k
    }

    onMount(refreshAll)

    async function connectOpenRouterPkce() {
        if (busyOAuth) return
        busyOAuth = true
        openrouterOAuthMsg = "Opening browser for OpenRouter sign-in..."
        try {
            const res = await requestMain(Main.AI_OPENROUTER_OAUTH)
            if (res?.ok) {
                openrouterOAuthMsg = "Connected to OpenRouter."
                newToast("OpenRouter connected")
                await refreshAll()
            } else {
                openrouterOAuthMsg = res?.error || "Sign-in did not finish. Paste a key below instead."
                showOpenRouterPaste = true
            }
        } catch (err) {
            openrouterOAuthMsg = err instanceof Error ? err.message : "Sign-in failed. Paste a key below instead."
            showOpenRouterPaste = true
        } finally {
            busyOAuth = false
        }
    }

    function openOfflineGuide() {
        activePopup.set(null)
        helpGuideOpen.set(true)
    }

    function later() {
        activePopup.set(null)
    }

    function dontShowAgain() {
        ai.update((a) => ({ ...a, hideConnectPrompt: true }))
        activePopup.set(null)
    }
</script>

<div class="ai-connect" data-testid="ai-connect-popup">
    <h3>Connect AI</h3>
    <p class="intro">Start free with your own OpenRouter key, or use a paid Anthropic, Gemini or OpenAI key. Without one, My Worship stays in Manual mode (0 tokens) with local commands and the offline How to use guide.</p>

    {#if !status.encryptionAvailable}
        <p class="warn" role="alert">OS keychain encryption is unavailable on this machine. Keys cannot be saved in plaintext.</p>
    {/if}

    <label class="use">
        AI to use
        <select aria-label="AI to use" value={$ai.llm?.provider || "none"} on:change={(e) => useProvider(e.currentTarget.value)}>
            <option value="none">Off (local commands only)</option>
            {#each CHOICES as [id, name]}
                <option value={id} disabled={!status[id]}>{name}{status[id] ? "" : " (no key yet)"}</option>
            {/each}
        </select>
    </label>

    <AiKeyCards {status} oauthLabel="Connect OpenRouter" {busyOAuth} externalMsg={openrouterOAuthMsg} bind:showPaste={showOpenRouterPaste} on:oauth={connectOpenRouterPkce} on:connected={refreshAll} />

    <p class="privacy">Safety note: API keys are encrypted in your OS keychain, never shown again and never logged.</p>

    <div class="footer">
        <button type="button" class="btn link" on:click={openOfflineGuide}>How to use (0 tokens)</button>
        <div class="footer-right">
            <button type="button" class="btn secondary" on:click={dontShowAgain}>Don't show again</button>
            <button type="button" class="btn primary" on:click={later}>{anyConnected ? "Done" : "Later"}</button>
        </div>
    </div>
</div>

<style>
    .ai-connect {
        width: 580px;
        max-width: 92vw;
        max-height: 82vh;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 10px;
        font-size: 13px;
    }
    h3 {
        margin: 0;
        font-size: 16px;
    }
    .intro,
    .privacy {
        margin: 0;
        line-height: 1.4;
        opacity: 0.85;
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
    }
    .privacy {
        font-size: 11.5px;
        opacity: 0.75;
    }
    .ai-connect > :global(*) {
        flex-shrink: 0;
    }
    .use {
        display: flex;
        align-items: center;
        gap: 8px;
    }
    .warn {
        margin: 0;
        padding: 8px 10px;
        border-radius: 6px;
        background: rgba(239, 68, 68, 0.16);
        color: #fca5a5;
        font-size: 12px;
    }
    .btn {
        height: 30px;
        padding: 0 12px;
        border-radius: 6px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-lighter, #1e222a);
        color: var(--text, #eef0f4);
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
    }
    .btn.primary {
        background: var(--secondary, #e04a32);
        border-color: var(--secondary, #e04a32);
        color: #fff;
    }
    .btn.link {
        background: transparent;
        border-color: transparent;
        text-decoration: underline;
        opacity: 0.85;
        padding: 0 6px;
    }
    .btn:disabled {
        opacity: 0.45;
        cursor: default;
    }
    .footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-top: 4px;
    }
    .footer-right {
        display: flex;
        gap: 8px;
    }
</style>
