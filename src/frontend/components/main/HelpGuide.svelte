<script lang="ts">
    // Help button and guide. Offline: the text ships with the app (utils/helpContent.ts).
    import { tick } from "svelte"
    import { helpGuideOpen, searchHelp } from "../../utils/helpContent"
    import { firstRunGuideOpen } from "../../utils/firstRunGuide"

    export let showButton = true

    let open = false
    let query = ""
    let button: HTMLButtonElement
    let dialog: HTMLElement
    let input: HTMLInputElement
    $: sections = searchHelp(query)

    // the toolbar has its own stacking layer: floating buttons would draw over the guide
    const toBody = (node: HTMLElement) => void document.body.appendChild(node)

    async function show() {
        open = true
        await tick()
        input?.focus()
    }
    $: if ($helpGuideOpen) show()

    function close() {
        helpGuideOpen.set(false)
        open = false
        query = ""
        button?.focus()
    }

    // ahead of the app's shortcuts: Esc must close the guide, never clear the live screen
    function keydown(e: KeyboardEvent) {
        if (!open) return
        if (e.key === "Escape") {
            e.preventDefault()
            e.stopImmediatePropagation()
            close()
        } else if (dialog?.contains(e.target as Node) && !/^F\d+$/.test(e.key)) e.stopImmediatePropagation()
    }
</script>

<svelte:window on:keydown|capture={keydown} />

{#if showButton}
    <button bind:this={button} type="button" class="help" aria-haspopup="dialog" data-title="Help and how-to guide" on:click={show}>Help</button>
{/if}

{#if open}
    <div use:toBody class="backdrop" role="presentation" on:click|self={close}>
        <section bind:this={dialog} role="dialog" aria-modal="true" aria-label="Help">
            <header>
                <b>How to use My Worship</b>
                <div style="display: flex; gap: 8px; align-items: center;">
                    <button type="button" class="tour-btn" on:click={() => { close(); firstRunGuideOpen.set(true) }}>1-Min Quick Guide</button>
                    <button type="button" aria-label="Close help" data-title="Close help [Esc]" on:click={close}>×</button>
                </div>
            </header>
            <input bind:this={input} type="search" placeholder="Search help" aria-label="Search help" bind:value={query} />
            <div class="list">
                {#each sections as section (section.title)}
                    <details open={!!query || sections.length === 1}>
                        <summary>{section.title}</summary>
                        <ol>
                            {#each section.steps as step}<li>{step}</li>{/each}
                        </ol>
                    </details>
                {:else}
                    <p>No matching topic.</p>
                {/each}
            </div>
        </section>
    </div>
{/if}

<style>
    .help {
        flex-shrink: 0;
        padding: 4px 12px;
        border: 1px solid var(--secondary);
        border-radius: var(--radius);
        background: transparent;
        color: var(--text);
        font: inherit;
        font-weight: bold;
        cursor: pointer;
        -webkit-app-region: no-drag;
    }
    .backdrop {
        position: fixed;
        inset: 0;
        z-index: 4000;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: rgb(0 0 0 / 0.6);
        -webkit-app-region: no-drag;
    }
    section {
        display: flex;
        flex-direction: column;
        gap: 10px;
        width: min(620px, 95vw);
        max-height: 80vh;
        padding: 16px;
        border: 1px solid var(--line-strong);
        border-radius: 10px;
        background: var(--primary);
        color: var(--text);
        font-size: 14px;
        user-select: text;
    }
    header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 16px;
    }
    header button {
        width: 32px;
        height: 32px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-lighter);
        color: var(--text);
        font-size: 18px;
        cursor: pointer;
    }
    header button.tour-btn {
        width: auto;
        padding: 0 10px;
        border-radius: 7px;
        border: 1px solid var(--secondary);
        background: var(--secondary-opacity);
        color: var(--text);
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
    }
    input {
        padding: 8px 10px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-darker);
        color: var(--text);
        font: inherit;
    }
    .list {
        overflow-y: auto;
    }
    details {
        border-bottom: 1px solid var(--line);
    }
    summary {
        padding: 9px 4px;
        font-weight: bold;
        cursor: pointer;
    }
    ol {
        margin: 0 0 10px;
        padding-inline-start: 26px;
        line-height: 1.6;
    }
</style>
