<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import type { AIProviderId } from "../../../../types/ai/Ai"
    import { Main } from "../../../../types/IPC/Main"
    import { readClipboardText } from "../../../components/helpers/caretHelper"
    import { requestMain, sendMain } from "../../../IPC/main"
    import { ai } from "../../../stores"
    import { newToast } from "../../../utils/common"
    import { KEY_GUIDES } from "./keyGuides"

    export let providerId: AIProviderId
    export let title: string
    export let tag: string
    export let placeholder: string
    export let inputAriaLabel: string
    export let connected = false
    export let paid = false
    export let oauthLabel = ""
    export let busyOAuth = false
    export let externalMsg = ""
    export let showPaste = true

    $: guide = KEY_GUIDES[providerId]
    const keyLinkLabel = "Open the key page"

    const dispatch = createEventDispatcher<{ connected: void; oauth: void }>()

    let keyValue = ""
    let busy = false
    let msg = ""

    $: displayMsg = msg || externalMsg

    function openUrl() {
        sendMain(Main.URL, guide.url)
    }

    async function paste() {
        const text = await readClipboardText()
        if (text) keyValue = text
        msg = text ? "" : "Nothing to paste."
    }

    async function testAndSave() {
        const trimmed = keyValue.trim()
        if (!trimmed || busy) return
        busy = true
        msg = "Testing key..."
        try {
            const res = await requestMain(Main.AI_SET_KEY, { providerId, key: trimmed }, undefined, 30000)
            if (res?.ok) {
                keyValue = ""
                if ($ai?.llm?.provider === "none") {
                    ai.update((a) => ({
                        ...a,
                        ...(paid ? { paidKeyEnabled: true } : {}),
                        llm: { ...(a.llm || {}), provider: providerId }
                    }))
                } else if (paid && !$ai?.paidKeyEnabled) {
                    ai.update((a) => ({ ...a, paidKeyEnabled: true }))
                }
                msg = `Connected to ${title}.`
                newToast(`${title} connected`)
                dispatch("connected")
            } else {
                msg = res?.error || (!res ? "Key test timed out after 30s. Try again." : "Key test failed.")
            }
        } catch (err) {
            msg = err instanceof Error ? err.message : "Key test failed."
        } finally {
            busy = false
        }
    }
</script>

<div class="card" data-testid="ai-key-card-{providerId}">
    <div class="card-head">
        <div>
            <strong>{title}</strong>
            <span class="tag" class:paid>{tag}</span>
        </div>
        {#if connected}<span class="ok">Connected</span>{/if}
    </div>

    <details class="guide">
        <summary>How to get an API key</summary>
        <ol>
            {#each guide.steps as step}
                <li>{step}</li>
            {/each}
        </ol>
        <p class="msg">{guide.note}</p>
    </details>

    {#if oauthLabel}
        <div class="row">
            <button
                type="button"
                class="btn primary"
                disabled={busyOAuth}
                on:click={() => {
                    msg = ""
                    dispatch("oauth")
                }}
            >
                {busyOAuth ? "Waiting for browser..." : oauthLabel}
            </button>
            <button type="button" class="btn secondary" on:click={() => (showPaste = !showPaste)}>Paste key instead</button>
            <button type="button" class="btn link" on:click={openUrl}>{keyLinkLabel}</button>
        </div>
    {/if}

    {#if showPaste}
        <div class="row" class:spaced={Boolean(oauthLabel)}>
            {#if !oauthLabel}
                <button type="button" class="btn secondary" on:click={openUrl}>{keyLinkLabel}</button>
            {/if}
            <input
                type="password"
                bind:value={keyValue}
                {placeholder}
                aria-label={inputAriaLabel}
                autocomplete="off"
                on:copy|preventDefault
                on:cut|preventDefault
                on:dragstart|preventDefault
                on:keydown={(e) => {
                    if (e.key === "Enter") void testAndSave()
                }}
            />
            <button type="button" class="btn secondary" aria-label="Paste {inputAriaLabel}" disabled={busy} on:click={paste}>Paste</button>
            <button type="button" class="btn primary" disabled={busy || !keyValue.trim()} on:click={testAndSave}>
                {busy ? "Testing..." : "Test"}
            </button>
        </div>
    {/if}

    {#if displayMsg}<p class="msg">{displayMsg}</p>{/if}
</div>

<style>
    .card {
        border: 1px solid var(--line, #2a2e37);
        border-radius: 8px;
        padding: 10px 12px;
        background: var(--primary-darker, #14161b);
        display: flex;
        flex-direction: column;
        gap: 7px;
    }
    .guide summary {
        cursor: pointer;
        font-weight: 600;
    }
    .guide ol {
        margin: 6px 0;
        padding-inline-start: 20px;
        line-height: 1.4;
    }
    .guide li {
        white-space: normal;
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
    .tag.paid {
        color: #fbbf24;
        opacity: 0.9;
    }
    .ok {
        font-size: 11px;
        font-weight: 700;
        color: #22c55e;
    }
    .row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
    }
    .row.spaced {
        margin-top: 2px;
    }
    input {
        flex: 1;
        min-width: 180px;
        height: 30px;
        padding: 0 10px;
        border-radius: 6px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary-darkest, #0c0d10);
        color: var(--text, #eef0f4);
        font-size: 12.5px;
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
    .msg {
        margin: 0;
        line-height: 1.4;
        opacity: 0.85;
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
    }
</style>
