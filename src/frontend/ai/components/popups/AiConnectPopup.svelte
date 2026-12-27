<script lang="ts">
    import { onMount } from "svelte"
    import type { AiKeyStatus } from "../../../../types/ai/Ai"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain, sendMain } from "../../../IPC/main"
    import { activePopup, ai } from "../../../stores"
    import { newToast } from "../../../utils/common"
    import { refreshAiKeyStatus } from "../../llm/llmManager"

    const GEMINI_KEYS_URL = "https://aistudio.google.com/api-keys"
    const OPENROUTER_KEYS_URL = "https://openrouter.ai/workspaces/default/keys"

    let status: AiKeyStatus = { google: false, openrouter: false, anthropic: false, openai: false, connected: false, hasPaidKey: false, encryptionAvailable: true }
    let geminiKey = ""
    let openrouterKey = ""
    let busyGoogle = false
    let busyOpenRouter = false
    let busyOAuth = false
    let googleMsg = ""
    let openrouterMsg = ""
    let showOpenRouterPaste = false

    async function refreshStatus() {
        const res = await refreshAiKeyStatus()
        if (res) status = res
    }

    onMount(() => {
        refreshStatus()
    })

    function openUrl(url: string) {
        sendMain(Main.URL, url)
    }

    async function testAndSaveGoogle() {
        const key = geminiKey.trim()
        if (!key || busyGoogle) return
        busyGoogle = true
        googleMsg = "Testing key..."
        try {
            const res = await requestMain(Main.AI_SET_KEY, { providerId: "google", key }, undefined, 30000)
            if (res?.ok) {
                geminiKey = ""
                if ($ai?.llm?.provider === "none") ai.update((a) => ({ ...a, llm: { ...(a.llm || {}), provider: "google" } }))
                googleMsg = "Connected to Google AI Studio."
                newToast("Google AI Studio connected")
                await refreshStatus()
            } else {
                googleMsg = res?.error || "Key test failed."
            }
        } finally {
            busyGoogle = false
        }
    }

    async function connectOpenRouterPkce() {
        if (busyOAuth) return
        busyOAuth = true
        openrouterMsg = "Opening browser for OpenRouter sign-in..."
        try {
            const res = await requestMain(Main.AI_OPENROUTER_OAUTH)
            if (res?.ok) {
                openrouterMsg = "Connected to OpenRouter."
                newToast("OpenRouter connected")
                await refreshStatus()
            } else {
                openrouterMsg = res?.error || "Sign-in did not finish. Paste a key below instead."
                showOpenRouterPaste = true
            }
        } finally {
            busyOAuth = false
        }
    }

    async function testAndSaveOpenRouter() {
        const key = openrouterKey.trim()
        if (!key || busyOpenRouter) return
        busyOpenRouter = true
        openrouterMsg = "Testing key..."
        try {
            const res = await requestMain(Main.AI_SET_KEY, { providerId: "openrouter", key }, undefined, 30000)
            if (res?.ok) {
                openrouterKey = ""
                if ($ai?.llm?.provider === "none") ai.update((a) => ({ ...a, llm: { ...(a.llm || {}), provider: "openrouter" } }))
                openrouterMsg = "Connected to OpenRouter."
                newToast("OpenRouter connected")
                await refreshStatus()
            } else {
                openrouterMsg = res?.error || "Key test failed."
            }
        } finally {
            busyOpenRouter = false
        }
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
    <h3>Connect Free AI Assistant</h3>
    <p class="intro">Use Google AI Studio as your main model and OpenRouter as a free automatic fallback. Simple commands (next, back, black, clear, verses, songs, countdown) work locally even without signing in.</p>

    {#if !status.encryptionAvailable}
        <p class="warn" role="alert">OS keychain encryption is unavailable on this machine. Keys cannot be saved in plaintext.</p>
    {/if}

    <div class="card">
        <div class="card-head">
            <div>
                <strong>Google AI Studio</strong> <span class="tag">Main · gemini-flash-latest</span>
            </div>
            {#if status.google}<span class="ok">Connected</span>{/if}
        </div>
        <div class="row">
            <button type="button" class="btn secondary" on:click={() => openUrl(GEMINI_KEYS_URL)}>Get free key</button>
            <input type="password" bind:value={geminiKey} placeholder="Paste Google AI Studio key" aria-label="Google AI Studio API key" autocomplete="off" />
            <button type="button" class="btn primary" disabled={busyGoogle || !geminiKey.trim()} on:click={testAndSaveGoogle}>{busyGoogle ? "Testing..." : "Test"}</button>
        </div>
        <ol class="steps" aria-label="How to get your free Google AI Studio key">
            <li>Click <strong>Get free key</strong> to open Google AI Studio in your browser.</li>
            <li>Sign in with your Google account.</li>
            <li>Click <strong>Create API key</strong> (pick or create a project if asked).</li>
            <li>Copy the key, paste it above, and click <strong>Test</strong>.</li>
        </ol>
        {#if googleMsg}<p class="msg">{googleMsg}</p>{/if}
    </div>

    <div class="card">
        <div class="card-head">
            <div>
                <strong>OpenRouter</strong> <span class="tag">Fallback · openrouter/free</span>
            </div>
            {#if status.openrouter}<span class="ok">Connected</span>{/if}
        </div>
        <div class="row">
            <button type="button" class="btn primary" disabled={busyOAuth} on:click={connectOpenRouterPkce}>{busyOAuth ? "Waiting for browser..." : "Connect OpenRouter"}</button>
            <button type="button" class="btn secondary" on:click={() => { showOpenRouterPaste = !showOpenRouterPaste }}>Paste key instead</button>
            <button type="button" class="btn link" on:click={() => openUrl(OPENROUTER_KEYS_URL)}>OpenRouter keys</button>
        </div>
        {#if showOpenRouterPaste}
            <div class="row" style="margin-top: 6px;">
                <input type="password" bind:value={openrouterKey} placeholder="Paste OpenRouter API key" aria-label="OpenRouter API key" autocomplete="off" />
                <button type="button" class="btn primary" disabled={busyOpenRouter || !openrouterKey.trim()} on:click={testAndSaveOpenRouter}>{busyOpenRouter ? "Testing..." : "Test"}</button>
            </div>
        {/if}
        <ol class="steps" aria-label="How to get your free OpenRouter key">
            <li>Click <strong>Connect OpenRouter</strong> (or open <strong>OpenRouter keys</strong> in your browser).</li>
            <li>Sign in or create a free OpenRouter account.</li>
            <li>Click <strong>Create Key</strong>, name it, and copy the key.</li>
            <li>Paste it above and click <strong>Test</strong>.</li>
        </ol>
        {#if openrouterMsg}<p class="msg">{openrouterMsg}</p>{/if}
    </div>

    <p class="privacy">Privacy note: Free tiers from Google AI Studio and OpenRouter may use text you type in AI Command and live speech transcripts sent to AI to train or improve their models. Keys are stored encrypted on this computer and never logged.</p>

    <div class="footer">
        <button type="button" class="btn secondary" on:click={dontShowAgain}>Don't show again</button>
        <button type="button" class="btn primary" on:click={later}>{status.connected ? "Done" : "Later"}</button>
    </div>
</div>

<style>
    .ai-connect {
        width: 560px;
        max-width: 92vw;
        display: flex;
        flex-direction: column;
        gap: 12px;
        font-size: 13px;
    }
    h3 { margin: 0; font-size: 16px; }
    .intro, .privacy, .msg { margin: 0; line-height: 1.4; opacity: 0.85; white-space: normal; overflow: visible; text-overflow: clip; }
    .privacy { font-size: 11.5px; opacity: 0.72; }
    .warn { margin: 0; padding: 8px 10px; border-radius: 6px; background: rgba(239, 68, 68, 0.16); color: #fca5a5; font-size: 12px; }
    .card {
        border: 1px solid var(--line, #2a2e37);
        border-radius: 8px;
        padding: 12px;
        background: var(--primary-darker, #14161b);
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .tag { font-size: 11px; opacity: 0.7; margin-left: 6px; }
    .ok { font-size: 11px; font-weight: 700; color: #22c55e; }
    .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    input {
        flex: 1;
        min-width: 180px;
        height: 32px;
        padding: 0 10px;
        border-radius: 6px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-darkest, #0c0d10);
        color: var(--text, #eef0f4);
        font-size: 12.5px;
    }
    .btn {
        height: 32px;
        padding: 0 12px;
        border-radius: 6px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-lighter, #1e222a);
        color: var(--text, #eef0f4);
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
    }
    .btn.primary { background: var(--secondary, #e04a32); border-color: var(--secondary, #e04a32); color: #fff; }
    .btn.link { background: transparent; border-color: transparent; text-decoration: underline; opacity: 0.85; }
    .btn:disabled { opacity: 0.45; cursor: default; }
    .footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
    .steps { margin: 2px 0 0 18px; padding: 0; font-size: 11.5px; opacity: 0.8; line-height: 1.45; white-space: normal; }
    .steps li { white-space: normal; }
</style>
