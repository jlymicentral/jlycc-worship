<script lang="ts">
    import { onMount } from "svelte"
    import type { AiKeyStatus, CliAccountId, CliAccountStatus } from "../../../../types/ai/Ai"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain, sendMain } from "../../../IPC/main"
    import { activePopup, ai } from "../../../stores"
    import { newToast } from "../../../utils/common"
    import { helpGuideOpen } from "../../../utils/helpContent"
    import { aiAccountStatus, refreshAiAccounts, refreshAiKeyStatus } from "../../llm/llmManager"
    import AiKeyCard from "./AiKeyCard.svelte"

    const GEMINI_KEYS_URL = "https://aistudio.google.com/api-keys"
    const OPENROUTER_KEYS_URL = "https://openrouter.ai/workspaces/default/keys"
    const ANTHROPIC_KEYS_URL = "https://console.anthropic.com/settings/keys"
    const OPENAI_KEYS_URL = "https://platform.openai.com/api-keys"

    let status: AiKeyStatus = { google: false, openrouter: false, anthropic: false, openai: false, connected: false, hasPaidKey: false, encryptionAvailable: true }
    let accounts: CliAccountStatus[] = []
    let busyAccount: Record<string, boolean> = {}
    let accountMsg: Record<string, string> = {}
    let accountState: Record<string, string> = {}

    let busyOAuth = false
    let openrouterOAuthMsg = ""
    let showOpenRouterPaste = false

    $: anyConnected = accounts.some((a) => a.connected) || status.google || status.openrouter || status.anthropic || status.openai

    async function refreshAll() {
        const [k, a] = await Promise.all([refreshAiKeyStatus(), refreshAiAccounts()])
        if (k) status = k
        if (Array.isArray(a)) accounts = a
    }

    onMount(() => {
        accounts = $aiAccountStatus
        refreshAll()
    })

    function openUrl(url: string) {
        sendMain(Main.URL, url)
    }

    async function connectAccount(acc: CliAccountStatus) {
        if (busyAccount[acc.id]) return
        busyAccount = { ...busyAccount, [acc.id]: true }
        accountMsg = { ...accountMsg, [acc.id]: acc.installed ? "Running read-only test prompt..." : "Checking installation..." }
        try {
            const res = await requestMain(Main.AI_ACCOUNT_CONNECT, { id: acc.id }, undefined, 30000)
            if (res?.ok) {
                accountState = { ...accountState, [acc.id]: "connected" }
                accountMsg = { ...accountMsg, [acc.id]: res.message }
                if ($ai?.llm?.provider === "none") ai.update((a) => ({ ...a, llm: { ...(a.llm || {}), provider: "google" } }))
                newToast(`${acc.label} connected`)
                await refreshAll()
            } else if (!res) {
                accountState = { ...accountState, [acc.id]: "error" }
                accountMsg = { ...accountMsg, [acc.id]: `${acc.label} test timed out after 30s. Check your internet connection or terminal sign-in, then try again.` }
            } else {
                accountState = { ...accountState, [acc.id]: res.state || "error" }
                accountMsg = { ...accountMsg, [acc.id]: res.message || `Could not connect ${acc.label}.` }
            }
        } catch (err) {
            accountState = { ...accountState, [acc.id]: "error" }
            accountMsg = { ...accountMsg, [acc.id]: err instanceof Error ? err.message : `Could not connect ${acc.label}.` }
        } finally {
            busyAccount = { ...busyAccount, [acc.id]: false }
        }
    }

    async function disconnectAccount(id: CliAccountId) {
        await requestMain(Main.AI_ACCOUNT_DISCONNECT, { id })
        accountMsg = { ...accountMsg, [id]: "Disconnected." }
        accountState = { ...accountState, [id]: "" }
        await refreshAll()
    }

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
    <p class="intro">Use your own AI account (paid or free), a free API key, or a paid API key. Without one, My Worship stays in Manual mode (0 tokens) with local commands and the offline How to use guide.</p>

    <div class="section-label">1. Your Own Account (Paid or Free · Read-Only Mode)</div>
    {#each accounts as acc (acc.id)}
        <div class="card" data-testid="cli-account-{acc.id}">
            <div class="card-head">
                <div>
                    <strong>{acc.label}</strong> <span class="tag">{acc.subtitle}</span>
                </div>
                {#if acc.connected}
                    <span class="ok">Connected</span>
                {:else if acc.installed && acc.loggedIn}
                    <span class="ready">Signed in</span>
                {:else if acc.installed}
                    <span class="muted">Installed</span>
                {:else}
                    <span class="muted">Not installed</span>
                {/if}
            </div>
            <div class="row">
                {#if acc.connected}
                    <button type="button" class="btn secondary" on:click={() => disconnectAccount(acc.id)}>Disconnect</button>
                {:else}
                    <button type="button" class="btn primary" disabled={!!busyAccount[acc.id]} on:click={() => connectAccount(acc)}>
                        {busyAccount[acc.id] ? "Testing..." : "Connect"}
                    </button>
                {/if}
                {#if !acc.installed || accountState[acc.id] === "missing"}
                    <button type="button" class="btn link" on:click={() => openUrl(acc.installUrl)}>Official installer</button>
                {/if}
            </div>
            {#if acc.installed && (!acc.loggedIn || accountState[acc.id] === "needs_login")}
                <p class="hint">
                    Sign in natively in your terminal (<code>{acc.loginCmd || (acc.id === "claude" ? "claude auth login" : "agy login")}</code>), then click <strong>Connect</strong>.
                </p>
            {/if}
            {#if !acc.installed || accountState[acc.id] === "missing"}
                <p class="hint">Install in terminal: <code>{acc.installCmd}</code> — then click <strong>Connect</strong>.</p>
            {/if}
            {#if accountMsg[acc.id]}<p class="msg">{accountMsg[acc.id]}</p>{/if}
        </div>
    {/each}

    <div class="section-label">2. Free API Keys (Fallback)</div>
    {#if !status.encryptionAvailable}
        <p class="warn" role="alert">OS keychain encryption is unavailable on this machine. Keys cannot be saved in plaintext.</p>
    {/if}

    <AiKeyCard
        providerId="google"
        title="Google AI Studio"
        tag="Free key · gemini-flash-latest"
        keyUrl={GEMINI_KEYS_URL}
        keyLinkLabel="Get free key"
        placeholder="Paste Google AI Studio key"
        inputAriaLabel="Google AI Studio API key"
        connected={status.google}
        on:connected={refreshAll}
    />

    <AiKeyCard
        providerId="openrouter"
        title="OpenRouter"
        tag="Free key · openrouter/free"
        keyUrl={OPENROUTER_KEYS_URL}
        keyLinkLabel="OpenRouter keys"
        placeholder="Paste OpenRouter API key"
        inputAriaLabel="OpenRouter API key"
        connected={status.openrouter}
        oauthLabel="Connect OpenRouter"
        {busyOAuth}
        externalMsg={openrouterOAuthMsg}
        bind:showPaste={showOpenRouterPaste}
        on:oauth={connectOpenRouterPkce}
        on:connected={refreshAll}
    />

    <div class="section-label">3. Paid API Keys (Billed by Provider)</div>

    <AiKeyCard
        providerId="anthropic"
        title="Anthropic (Claude)"
        tag="Paid API key · claude-haiku-4-5"
        keyUrl={ANTHROPIC_KEYS_URL}
        keyLinkLabel="Get paid key"
        placeholder="Paste Anthropic API key (sk-ant-...)"
        inputAriaLabel="Anthropic Claude API key"
        connected={status.anthropic}
        paid
        on:connected={refreshAll}
    />

    <AiKeyCard
        providerId="openai"
        title="OpenAI"
        tag="Paid API key · gpt-4o-mini"
        keyUrl={OPENAI_KEYS_URL}
        keyLinkLabel="Get paid key"
        placeholder="Paste OpenAI API key (sk-...)"
        inputAriaLabel="OpenAI API key"
        connected={status.openai}
        paid
        on:connected={refreshAll}
    />

    <p class="privacy">Safety note: Connected CLI accounts run in read-only, no-tools mode (cannot edit files or run commands). My Worship never reads or stores your account login tokens. API keys are encrypted in your OS keychain and never logged.</p>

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
    .section-label {
        font-size: 11.5px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        opacity: 0.78;
        margin-top: 2px;
    }
    .intro,
    .privacy,
    .msg,
    .hint {
        margin: 0;
        line-height: 1.4;
        opacity: 0.85;
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
    }
    .privacy,
    .hint {
        font-size: 11.5px;
        opacity: 0.75;
    }
    code {
        padding: 1px 5px;
        border-radius: 4px;
        background: var(--primary-darkest, #0c0d10);
        font-size: 11px;
    }
    .ai-connect > :global(*) {
        flex-shrink: 0;
    }
    .warn {
        margin: 0;
        padding: 8px 10px;
        border-radius: 6px;
        background: rgba(239, 68, 68, 0.16);
        color: #fca5a5;
        font-size: 12px;
    }
    .card {
        border: 1px solid var(--line, #2a2e37);
        border-radius: 8px;
        padding: 10px 12px;
        background: var(--primary-darker, #14161b);
        display: flex;
        flex-direction: column;
        gap: 7px;
    }
    .card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .tag {
        font-size: 11px;
        opacity: 0.7;
        margin-left: 6px;
    }
    .ok {
        font-size: 11px;
        font-weight: 700;
        color: #22c55e;
    }
    .ready {
        font-size: 11px;
        font-weight: 700;
        color: #38bdf8;
    }
    .muted {
        font-size: 11px;
        opacity: 0.6;
    }
    .row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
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
