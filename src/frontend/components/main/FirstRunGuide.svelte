<script lang="ts">
    import { onMount } from "svelte"
    import { activePopup, loaded } from "../../stores"
    import { outputLive } from "../../utils/updateStatus"
    import { FIRST_RUN_STEPS, firstRunGuideOpen, markFirstRunGuideDone, shouldShowFirstRunGuide } from "../../utils/firstRunGuide"

    let stepIndex = 0
    let checkedAuto = false

    $: current = FIRST_RUN_STEPS[stepIndex] || FIRST_RUN_STEPS[0]
    $: isLast = stepIndex >= FIRST_RUN_STEPS.length - 1

    $: if ($loaded && !checkedAuto) {
        checkedAuto = true
        if (!$activePopup && shouldShowFirstRunGuide(globalThis.localStorage, $outputLive)) {
            stepIndex = 0
            firstRunGuideOpen.set(true)
        }
    }

    function finish() {
        markFirstRunGuideDone(globalThis.localStorage)
        firstRunGuideOpen.set(false)
        stepIndex = 0
    }

    function next() {
        if (isLast) finish()
        else stepIndex++
    }

    function back() {
        if (stepIndex > 0) stepIndex--
    }

    function keydown(e: KeyboardEvent) {
        if (!$firstRunGuideOpen) return
        if (e.key === "Escape") {
            e.preventDefault()
            e.stopImmediatePropagation()
            finish()
        }
    }

    onMount(() => {
        const unsub = firstRunGuideOpen.subscribe((open) => {
            if (open) stepIndex = 0
        })
        return unsub
    })
</script>

<svelte:window on:keydown|capture={keydown} />

{#if $firstRunGuideOpen}
    <div class="fr-backdrop" role="presentation" on:click|self={finish}>
        <section class="fr-dialog" role="dialog" aria-modal="true" aria-label="Quick Start Guide" data-testid="first-run-guide">
            <header class="fr-head">
                <div>
                    <span class="fr-badge">1-Minute Quick Guide</span>
                    <h2>{current.title}</h2>
                    <p class="fr-sub">{current.subtitle}</p>
                </div>
                <button type="button" class="fr-skip" on:click={finish}>Skip</button>
            </header>

            <p class="fr-body">{current.body}</p>
            <p class="fr-tip">{current.tip}</p>

            <footer class="fr-foot">
                <div class="fr-dots" aria-hidden="true">
                    {#each FIRST_RUN_STEPS as s, i (s.id)}
                        <span class="fr-dot" class:active={i === stepIndex} />
                    {/each}
                </div>
                <div class="fr-actions">
                    {#if stepIndex > 0}
                        <button type="button" class="fr-btn ghost" on:click={back}>Back</button>
                    {/if}
                    <button type="button" class="fr-btn primary" on:click={next}>
                        {isLast ? "Start Using My Worship" : "Next"}
                    </button>
                </div>
            </footer>
        </section>
    </div>
{/if}

<style>
    .fr-backdrop {
        position: fixed;
        inset: 0;
        z-index: 4100;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: rgba(5, 8, 13, 0.72);
        backdrop-filter: blur(4px);
    }
    .fr-dialog {
        width: min(490px, 94vw);
        background: var(--bg-panel, #121620);
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        border-radius: 14px;
        padding: 20px 22px;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
        color: var(--text, #f1f5f9);
        display: flex;
        flex-direction: column;
        gap: 12px;
    }
    .fr-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
    }
    .fr-badge {
        display: inline-block;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.03em;
        text-transform: uppercase;
        color: #2dd4bf;
        background: rgba(45, 212, 191, 0.14);
        padding: 2px 8px;
        border-radius: 99px;
        margin-bottom: 6px;
    }
    h2 {
        margin: 0;
        font-size: 18px;
        font-weight: 700;
        letter-spacing: -0.02em;
    }
    .fr-sub {
        margin: 2px 0 0;
        font-size: 12px;
        color: var(--text-muted, #94a3b8);
    }
    .fr-skip {
        border: 1px solid var(--line, rgba(255, 255, 255, 0.075));
        background: transparent;
        color: var(--text-muted, #94a3b8);
        border-radius: 7px;
        padding: 4px 10px;
        font-size: 12px;
        cursor: pointer;
    }
    .fr-skip:hover {
        color: var(--text, #f1f5f9);
        border-color: var(--line-strong, rgba(255, 255, 255, 0.14));
    }
    .fr-body {
        margin: 0;
        font-size: 14px;
        line-height: 1.55;
        color: #e2e8f0;
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
    }
    .fr-tip {
        margin: 0;
        padding: 10px 12px;
        border-radius: 9px;
        background: rgba(45, 212, 191, 0.09);
        border: 1px solid rgba(45, 212, 191, 0.22);
        font-size: 12.5px;
        line-height: 1.45;
        color: #99f6e4;
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
    }
    .fr-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-top: 4px;
    }
    .fr-dots {
        display: flex;
        gap: 6px;
    }
    .fr-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: rgba(255, 255, 255, 0.18);
    }
    .fr-dot.active {
        width: 20px;
        border-radius: 99px;
        background: #2dd4bf;
    }
    .fr-actions {
        display: flex;
        gap: 8px;
    }
    .fr-btn {
        height: 34px;
        padding: 0 14px;
        border-radius: 8px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
    }
    .fr-btn.ghost {
        background: var(--bg-elevated, #181d2a);
        border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.14));
        color: var(--text, #f1f5f9);
    }
    .fr-btn.primary {
        background: linear-gradient(135deg, #14b8a6 0%, #2dd4bf 100%);
        border: none;
        color: #042f2e;
        font-weight: 700;
    }
</style>
