<script lang="ts">
    import { activeDrawerTab, activePage, openScripture } from "../../../stores"
    import { resolveScriptureReference } from "./scripture"
    import type { DetectedReference } from "./listenDetector"
    import { dismissListenPrompt, ingestTranscript, listenStore, toggleListenPanel } from "./listenStore"

    let phraseInput = ""
    let actionMsg = ""

    $: st = $listenStore

    async function showInPreview(ref: DetectedReference) {
        actionMsg = ""
        try {
            const resolved = await resolveScriptureReference(ref.reference)
            if (resolved) {
                activePage.set("show")
                activeDrawerTab.set("scripture")
                openScripture.set({ ...resolved })
                actionMsg = `Sent ${ref.reference} to Preview.`
            } else {
                actionMsg = `Could not resolve ${ref.reference} in installed Bible.`
            }
        } catch {
            actionMsg = `Failed to open ${ref.reference}.`
        }
        dismissListenPrompt()
    }

    function submitPhrase() {
        if (!phraseInput.trim()) return
        ingestTranscript(phraseInput, { onShowPreview: showInPreview })
        phraseInput = ""
    }
</script>

{#if st.pendingPrompt}
    <div class="listen-popup" role="alertdialog" aria-label="Show detected verse confirmation">
        <div class="lp-title">Show {st.pendingPrompt.reference}?</div>
        <div class="lp-meta">Confidence {Math.round(st.pendingPrompt.confidence * 100)}% · “{st.pendingPrompt.sourceText}”</div>
        <div class="lp-actions">
            <button type="button" class="lp-btn primary" on:click={() => showInPreview(st.pendingPrompt)}>Show</button>
            <button type="button" class="lp-btn" on:click={dismissListenPrompt}>Skip</button>
        </div>
    </div>
{/if}

{#if st.panelOpen}
    <aside class="listen-panel" aria-label="Listen Bible verse detector">
        <div class="lp-head">
            <strong>Listen</strong>
            <button type="button" class="lp-close" aria-label="Close Listen panel" on:click={() => toggleListenPanel(false)}>×</button>
        </div>
        <div class="lp-status">{st.config.alwaysAsk ? "Always Ask ON" : "Auto-Preview ON"} · {st.config.language.toUpperCase()}</div>
        <div class="lp-input-row">
            <input
                type="text"
                bind:value={phraseInput}
                placeholder="Type transcript phrase…"
                on:keydown={(e) => {
                    if (e.key === "Enter") submitPhrase()
                }}
            />
            <button type="button" class="lp-btn primary" on:click={submitPhrase}>Check</button>
        </div>
        {#if actionMsg}
            <div class="lp-msg">{actionMsg}</div>
        {/if}

        <div class="lp-section-title">Candidates ({st.candidates.length})</div>
        <div class="lp-list">
            {#if st.candidates.length === 0}
                <div class="lp-empty">No verses detected yet.</div>
            {:else}
                {#each st.candidates as c (c.key)}
                    <div class="lp-cand">
                        <div>
                            <div class="lp-cand-ref">{c.reference}</div>
                            <div class="lp-cand-meta">{Math.round(c.confidence * 100)}%</div>
                        </div>
                        <button type="button" class="lp-btn" on:click={() => showInPreview(c)}>Preview</button>
                    </div>
                {/each}
            {/if}
        </div>

        <div class="lp-section-title">Recent Transcript</div>
        <div class="lp-transcript">
            {#each st.transcripts.slice(-5).reverse() as t (t.ts)}
                <div class="lp-line">{t.text}</div>
            {/each}
        </div>
    </aside>
{/if}

<style>
    .listen-popup {
        position: fixed;
        top: 56px;
        right: 20px;
        width: 320px;
        background: #141925;
        border: 2px solid #22c55e;
        border-radius: 8px;
        padding: 12px 14px;
        z-index: 4500;
        color: #f8fafc;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
    }
    .lp-title {
        font-size: 16px;
        font-weight: 700;
    }
    .lp-meta {
        font-size: 12px;
        color: #94a3b8;
        margin: 4px 0 10px;
    }
    .lp-actions {
        display: flex;
        gap: 8px;
        justify-content: flex-end;
    }

    .listen-panel {
        position: fixed;
        right: 16px;
        /* shortcut: fixed clearance above DEFAULT_ORB_POS (bottom 100px + 62px orb + 14px gap); if user drags the orb into the panel area, offset from a shared orb-position store when one exists */
        bottom: 176px;
        width: 320px;
        max-height: min(440px, calc(100vh - 244px));
        display: flex;
        flex-direction: column;
        gap: 8px;
        background: #121620;
        border: 1px solid #334155;
        border-radius: 8px;
        padding: 10px 12px;
        z-index: 4200;
        color: #f8fafc;
        font-size: 12px;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.5);
    }
    .lp-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
    }
    .lp-close {
        background: transparent;
        border: none;
        color: #cbd5e1;
        font-size: 18px;
        cursor: pointer;
    }
    .lp-status {
        font-size: 11px;
        color: #86efac;
    }
    .lp-input-row {
        display: flex;
        gap: 6px;
    }
    .lp-input-row input {
        flex: 1;
        background: #0b0e14;
        color: #f8fafc;
        border: 1px solid #334155;
        border-radius: 4px;
        padding: 5px 8px;
    }
    .lp-msg {
        font-size: 11px;
        color: #93c5fd;
    }
    .lp-section-title {
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        color: #94a3b8;
        margin-top: 2px;
    }
    .lp-list {
        display: flex;
        flex-direction: column;
        gap: 4px;
        overflow-y: auto;
        max-height: 150px;
    }
    .lp-cand {
        display: flex;
        justify-content: space-between;
        align-items: center;
        background: #0b0e14;
        border: 1px solid #262d3d;
        border-radius: 4px;
        padding: 5px 8px;
    }
    .lp-cand-ref {
        font-weight: 600;
    }
    .lp-cand-meta {
        font-size: 11px;
        color: #94a3b8;
    }
    .lp-empty {
        color: #64748b;
        font-size: 11px;
    }
    .lp-transcript {
        display: flex;
        flex-direction: column;
        gap: 3px;
        max-height: 90px;
        overflow-y: auto;
    }
    .lp-line {
        font-size: 11px;
        color: #cbd5e1;
        border-left: 2px solid #334155;
        padding-left: 6px;
    }
    .lp-btn {
        background: #1e293b;
        color: #f8fafc;
        border: 1px solid #475569;
        border-radius: 4px;
        padding: 5px 10px;
        cursor: pointer;
        font-weight: 600;
    }
    .lp-btn.primary {
        background: #2563eb;
        border-color: #2563eb;
    }
</style>
