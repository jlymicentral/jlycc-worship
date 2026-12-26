<script context="module" lang="ts">
    import { writable } from "svelte/store"
    import type { LogTopic, ViewLayoutMode } from "../../../utils/ewExtrasCore"

    export type EwModalState =
        | { kind: "none" }
        | { kind: "getting_started" }
        | { kind: "log"; topic: LogTopic }
        | { kind: "info"; title: string; message: string; services?: { id: string; name: string }[] }

    export const ewModalStore = writable<EwModalState>({ kind: "none" })
    export const viewLayoutMode = writable<ViewLayoutMode>("preview_live")

    export function closeEwModal() {
        ewModalStore.set({ kind: "none" })
    }
</script>

<script lang="ts">
    import { activePage, activeProject, projectView } from "../../../stores"
    import { getTroubleshootingContent } from "../../../utils/ewExtrasCore"

    $: state = $ewModalStore
    $: logContent = state.kind === "log" ? getTroubleshootingContent(state.topic) : null

    function openService(id: string) {
        activeProject.set(id)
        projectView.set(false)
        activePage.set("show")
        closeEwModal()
    }
</script>

<svelte:window on:keydown={(e) => e.key === "Escape" && state.kind !== "none" && closeEwModal()} />

{#if state.kind !== "none"}
    <div class="ew-backdrop" role="presentation" on:click|self={closeEwModal}>
        <div class="ew-modal" role="dialog" aria-modal="true" aria-label={state.kind === "getting_started" ? "Getting Started" : logContent ? logContent.title : state.title}>
            <div class="ew-head">
                <strong>
                    {#if state.kind === "getting_started"}
                        Getting Started — My Worship
                    {:else if logContent}
                        {logContent.title}
                    {:else}
                        {state.title}
                    {/if}
                </strong>
                <button type="button" class="ew-close" aria-label="Close" on:click={closeEwModal}>×</button>
            </div>

            <div class="ew-body">
                {#if state.kind === "getting_started"}
                    <ol class="ew-steps">
                        <li><strong>Build your schedule:</strong> Click <em>New</em> or open songs, scriptures, media, and presentations from the bottom library.</li>
                        <li><strong>Preview before live:</strong> Select an item to inspect slides in Preview, then click <em>Go Live</em>.</li>
                        <li><strong>Go Back / Black / Clear:</strong> Use the <em>Live</em> menu or top toolbar during service.</li>
                        <li><strong>Offline-first extras:</strong> Use <em>Settings &gt; Share</em> for preacher links, <em>Settings &gt; Listen</em> for verse detection, and <em>Remote</em> on port 5510.</li>
                        <li><strong>Move to another PC:</strong> Use <em>File &gt; Export Standalone Schedule</em> to bundle media with your schedule.</li>
                    </ol>
                {:else if logContent}
                    <ul class="ew-lines">
                        {#each logContent.lines as line}
                            <li>{line}</li>
                        {/each}
                    </ul>
                {:else}
                    <p>{state.message}</p>
                    {#each (state.kind === "info" && state.services) || [] as service}
                        <button type="button" class="ew-btn" style="display: block;width: 100%;margin-bottom: 6px;text-align: start;" on:click={() => openService(service.id)}>{service.name}</button>
                    {/each}
                {/if}
            </div>

            <div class="ew-foot">
                <button type="button" class="ew-btn primary" on:click={closeEwModal}>OK</button>
            </div>
        </div>
    </div>
{/if}

<style>
    .ew-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.6);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 4800;
    }
    .ew-modal {
        width: min(520px, 92vw);
        background: #141925;
        border: 1px solid #334155;
        border-radius: 8px;
        color: #f8fafc;
        box-shadow: 0 18px 40px rgba(0, 0, 0, 0.55);
        display: flex;
        flex-direction: column;
    }
    .ew-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 12px 16px;
        border-bottom: 1px solid #262d3d;
        font-size: 15px;
    }
    .ew-close {
        background: transparent;
        border: none;
        color: #cbd5e1;
        font-size: 20px;
        cursor: pointer;
    }
    .ew-body {
        padding: 14px 18px;
        font-size: 13px;
        line-height: 1.55;
        color: #e2e8f0;
    }
    .ew-steps,
    .ew-lines {
        margin: 0;
        padding-left: 18px;
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .ew-foot {
        display: flex;
        justify-content: flex-end;
        padding: 10px 16px;
        border-top: 1px solid #262d3d;
    }
    .ew-btn {
        background: #2563eb;
        border: 1px solid #2563eb;
        color: #fff;
        border-radius: 4px;
        padding: 6px 16px;
        font-weight: 600;
        cursor: pointer;
    }
</style>
