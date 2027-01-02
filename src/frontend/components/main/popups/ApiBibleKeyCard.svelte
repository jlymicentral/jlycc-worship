<script lang="ts">
    import { onMount } from "svelte"
    import { Main } from "../../../../types/IPC/Main"
    import { readClipboardText } from "../../helpers/caretHelper"
    import { requestMain, sendMain } from "../../../IPC/main"
    import { scriptures } from "../../../stores"
    import { newToast } from "../../../utils/common"
    import { API_BIBLE_VERSIONS, registerOnlineBibles, unregisterOnlineBibles } from "../../drawer/bible/apiBibleAdapter"

    let keyValue = ""
    let hasKey = false
    let encryptionAvailable = true
    let busy = false
    let msg = ""
    let isError = false
    // from the registered Bibles, so it is still right when the card is opened again
    $: connectedAbbrs = API_BIBLE_VERSIONS.filter((v) => $scriptures[v.localId]).map((v) => v.abbreviation)

    const API_BIBLE_URL = "https://api.bible"
    const API_BIBLE_DASHBOARD_URL = "https://scripture.api.bible/livedocs"

    async function refreshStatus() {
        const res = await requestMain(Main.API_BIBLE_KEY_STATUS).catch(() => null)
        if (res) {
            hasKey = Boolean(res.hasKey)
            encryptionAvailable = Boolean(res.encryptionAvailable)
        }
    }

    onMount(() => {
        void refreshStatus()
    })

    function openUrl(url: string) {
        sendMain(Main.URL, url)
    }

    async function paste() {
        const text = await readClipboardText()
        if (text) keyValue = text
        msg = text ? "" : "Nothing to paste."
        isError = !text
    }

    async function testAndSave() {
        const trimmed = keyValue.trim()
        if (!trimmed || busy) return
        busy = true
        isError = false
        msg = "Testing key with API.Bible..."
        try {
            const test = await requestMain(Main.API_BIBLE_TEST_KEY, { key: trimmed }, undefined, 20000)
            if (!test?.ok) {
                isError = true
                msg = test?.error || "Key test failed."
                return
            }
            const save = await requestMain(Main.API_BIBLE_SET_KEY, { key: trimmed })
            if (!save?.ok) {
                isError = true
                msg = save?.error || "Could not save key."
                return
            }
            const available = test.available || []
            keyValue = ""
            hasKey = true
            registerOnlineBibles(available)
            const listLabel = available.map((v) => v.abbreviation).join(", ") || test.abbreviation || "Online Bibles"
            msg = `Connected: ${listLabel}.`
            newToast(`Online Bibles connected (${listLabel})`)
        } catch (err) {
            isError = true
            msg = err instanceof Error ? err.message : "Key test failed."
        } finally {
            busy = false
        }
    }

    async function testSavedKey() {
        if (busy) return
        busy = true
        isError = false
        msg = "Testing saved key..."
        try {
            const res = await requestMain(Main.API_BIBLE_TEST_KEY, undefined, undefined, 20000)
            if (!res?.ok) {
                isError = true
                msg = res?.error || "Key test failed."
                return
            }
            const available = res.available || []
            registerOnlineBibles(available)
            const listLabel = available.map((v) => v.abbreviation).join(", ") || res.abbreviation || "Online Bibles"
            msg = `Key is working (${listLabel}).`
        } catch (err) {
            isError = true
            msg = err instanceof Error ? err.message : "Key test failed."
        } finally {
            busy = false
        }
    }

    async function removeKey() {
        if (busy) return
        busy = true
        isError = false
        try {
            const res = await requestMain(Main.API_BIBLE_SET_KEY, { key: "" })
            if (!res?.ok) {
                isError = true
                msg = res?.error || "Could not remove key."
                return
            }
            keyValue = ""
            hasKey = false
            unregisterOnlineBibles()
            msg = "API.Bible key removed and cached online Bible chapters cleared."
            newToast("Online Bibles removed")
        } finally {
            busy = false
        }
    }
</script>

<div class="card" data-testid="api-bible-key-card">
    <div class="card-head">
        <div>
            <strong>Online Bibles (NKJV, NIV, CSB)</strong>
            <span class="tag">API.Bible</span>
        </div>
        {#if hasKey}<span class="ok">Connected{connectedAbbrs.length ? `: ${connectedAbbrs.join(", ")}` : ""}</span>{/if}
    </div>

    <p class="note">
        Uses your own API.Bible key. Only versions enabled on your key are listed. Text is fetched on demand, never bundled, never saved as shows, and cached in memory only (up to 20 chapters, max 14 days).
    </p>
    <p class="note">
        <strong>NIV terms:</strong> Non-commercial use only (no ads, paid subscriptions, commercial use, or AI/ML training; commercial use requires a custom Biblica license).
    </p>

    <details class="guide">
        <summary>How to get your API.Bible key</summary>
        <ol>
            <li>Sign in at <button type="button" class="inline-link" on:click={() => openUrl(API_BIBLE_URL)}>api.bible</button> and create a Starter (non-commercial) app.</li>
            <li>Add <strong>NKJV</strong>, <strong>NIV</strong>, and/or <strong>CSB</strong> to your app's allowed Bibles in the dashboard.</li>
            <li>Copy your API key from the top-right corner of your dashboard.</li>
            <li>Paste it below and click <strong>Test &amp; Save</strong>.</li>
        </ol>
        <p class="note">Your key is stored encrypted in the OS keychain and never shared, logged, or exported.</p>
    </details>

    {#if !encryptionAvailable}
        <p class="msg err">Secure OS keychain encryption is unavailable on this device, so keys cannot be saved.</p>
    {/if}

    <div class="row">
        <button type="button" class="btn secondary" on:click={() => openUrl(API_BIBLE_URL)}>Open api.bible</button>
        <input
            type="password"
            bind:value={keyValue}
            placeholder={hasKey ? "Paste a new key to replace" : "Paste your API.Bible key"}
            aria-label="API.Bible key"
            autocomplete="off"
            on:copy|preventDefault
            on:cut|preventDefault
            on:dragstart|preventDefault
            on:keydown={(e) => {
                if (e.key === "Enter") void testAndSave()
            }}
        />
        <button type="button" class="btn secondary" disabled={busy} on:click={paste}>Paste</button>
        <button type="button" class="btn primary" disabled={busy || !keyValue.trim() || !encryptionAvailable} on:click={testAndSave}>
            {busy ? "Testing..." : "Test & Save"}
        </button>
    </div>

    {#if hasKey}
        <div class="row">
            <button type="button" class="btn secondary" disabled={busy} on:click={testSavedKey}>Test saved key</button>
            <button type="button" class="btn secondary" disabled={busy} on:click={removeKey}>Remove key</button>
            <button type="button" class="btn link" on:click={() => openUrl(API_BIBLE_DASHBOARD_URL)}>API.Bible Docs</button>
        </div>
    {/if}

    {#if msg}<p class="msg" class:err={isError}>{msg}</p>{/if}

    <div class="attribution">
        {#each API_BIBLE_VERSIONS as ver (ver.localId)}
            <p class="attr-line">{ver.attributionFull}</p>
        {/each}
        <button type="button" class="inline-link" on:click={() => openUrl(API_BIBLE_URL)}>https://api.bible</button>
    </div>
</div>

<style>
    .card {
        border: 1px solid var(--line, #2a2e37);
        border-radius: 8px;
        padding: 12px 14px;
        background: var(--primary-darker, #14161b);
        display: flex;
        flex-direction: column;
        gap: 9px;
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
    .guide summary {
        cursor: pointer;
        font-weight: 600;
    }
    .guide ol {
        margin: 6px 0;
        padding-inline-start: 20px;
        line-height: 1.45;
    }
    .guide li {
        white-space: normal;
    }
    .row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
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
    .inline-link {
        background: transparent;
        border: none;
        padding: 0;
        color: var(--secondary, #e04a32);
        text-decoration: underline;
        cursor: pointer;
        font: inherit;
    }
    .note,
    .msg {
        margin: 0;
        font-size: 12px;
        line-height: 1.45;
        opacity: 0.85;
        white-space: normal;
    }
    .msg.err {
        color: #f87171;
        opacity: 1;
    }
    .attribution {
        margin: 4px 0 0;
        font-size: 11px;
        line-height: 1.4;
        opacity: 0.65;
        white-space: normal;
        border-top: 1px solid var(--line, #2a2e37);
        padding-top: 8px;
        display: flex;
        flex-direction: column;
        gap: 4px;
    }
    .attr-line {
        margin: 0;
    }
</style>
