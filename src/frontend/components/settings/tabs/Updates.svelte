<script lang="ts">
    import { flagsFromUpdatePreference, formatUpdateCheckStatus, updatePreferenceFromFlags, type UpdatePreference } from "../../../../electron/updateLogic"
    import { Main } from "../../../../types/IPC/Main"
    import { sendMain } from "../../../IPC/main"
    import { autoUpdate, autoUpdateConsent, version } from "../../../stores"
    import { listenUpdateStatus, outputLive, updateStatus } from "../../../utils/updateStatus"

    listenUpdateStatus()

    const RELEASES_URL = "https://github.com/jlymicentral/jlycc-worship/releases"
    const MODE_OPTIONS: { id: UpdatePreference; label: string; helper: string }[] = [
        { id: "automatic", label: "Automatic", helper: "Downloads updates automatically and installs when you close My Worship. Never restarts during a live service." },
        { id: "notify", label: "Notify only", helper: "Checks automatically. You choose when to download and restart." },
        { id: "off", label: "Off", helper: "Does not check for or download updates." }
    ]

    $: currentMode = updatePreferenceFromFlags($autoUpdate, $autoUpdateConsent)
    $: activeOption = MODE_OPTIONS.find((o) => o.id === currentMode) || MODE_OPTIONS[1]
    $: statusText = formatUpdateCheckStatus($updateStatus, currentMode)
    $: isDownloading = $updateStatus.state === "available" && !$updateStatus.url && (typeof $updateStatus.progress === "number" || currentMode === "automatic")
    $: checkDisabled = currentMode === "off" || $updateStatus.state === "checking" || isDownloading
    $: canInstallNow = currentMode !== "off" && $updateStatus.state === "downloaded" && !$outputLive
    $: canDownloadNow = currentMode === "notify" && $updateStatus.state === "available" && !$updateStatus.url && typeof $updateStatus.progress !== "number" && !$outputLive

    function selectMode(pref: UpdatePreference) {
        const flags = flagsFromUpdatePreference(pref)
        autoUpdate.set(flags.autoUpdate)
        autoUpdateConsent.set(flags.autoUpdateConsent)
        sendMain(Main.AUTO_UPDATE_ENABLED, flags.autoUpdate)
        sendMain(Main.AUTO_UPDATE_CONSENT, flags.autoUpdateConsent)
    }

    function handleCheckNow() {
        if (checkDisabled) return
        sendMain(Main.AUTO_UPDATE)
    }

    function handleWhatsNew() {
        const tag = $version ? `${RELEASES_URL}/tag/v${$version}` : RELEASES_URL
        sendMain(Main.URL, tag)
    }
</script>

<div class="updates-page" data-testid="settings-updates-page">
    <section class="updates-section">
        <h3 class="section-label">Update mode</h3>
        <div class="card">
            <div class="card-row">
                <div class="row-copy">
                    <div class="row-title">App updates</div>
                    <div class="row-sub" data-testid="updates-mode-helper">{activeOption.helper}</div>
                </div>
                <div class="segmented" role="radiogroup" aria-label="App updates">
                    {#each MODE_OPTIONS as opt}
                        <button type="button" role="radio" aria-checked={currentMode === opt.id} class="seg-btn" class:active={currentMode === opt.id} data-update-mode={opt.id} on:click={() => selectMode(opt.id)}>
                            {opt.label}
                        </button>
                    {/each}
                </div>
            </div>

            <div class="card-divider" />

            <div class="card-row">
                <div class="row-copy">
                    <div class="row-title">Check for updates</div>
                    <div class="row-sub" data-testid="updates-status-text">{statusText}</div>
                </div>
                <div class="row-actions">
                    {#if canInstallNow}
                        <button type="button" class="action-btn primary" on:click={() => sendMain(Main.AUTO_UPDATE_INSTALL_NOW)}>Restart &amp; install</button>
                    {:else if canDownloadNow}
                        <button type="button" class="action-btn primary" data-testid="updates-download-now" on:click={() => sendMain(Main.AUTO_UPDATE_INSTALL_NOW)}>Download &amp; install</button>
                    {/if}
                    <button type="button" class="action-btn" data-testid="updates-check-now" disabled={checkDisabled} on:click={handleCheckNow}>
                        {$updateStatus.state === "checking" ? "Checking..." : "Check now"}
                    </button>
                </div>
            </div>
        </div>
    </section>

    <section class="updates-section">
        <h3 class="section-label">My Worship</h3>
        <div class="card">
            <div class="card-row">
                <div class="row-title" data-testid="updates-version-text">My Worship {$version}</div>
                <button type="button" class="action-btn" data-testid="updates-whats-new" on:click={handleWhatsNew}>What's new</button>
            </div>
        </div>
    </section>
</div>

<style>
    .updates-page {
        display: flex;
        flex-direction: column;
        gap: 22px;
        max-width: 720px;
        padding: 4px 2px 16px;
        color: #e6e8ec;
    }

    .updates-section {
        display: flex;
        flex-direction: column;
        gap: 10px;
    }

    .section-label {
        margin: 0;
        font-size: 13px;
        font-weight: 500;
        color: #c8ccd4;
        letter-spacing: 0.01em;
    }

    .card {
        background: #1a1c1f;
        border: 1px solid rgb(255 255 255 / 0.075);
        border-radius: 10px;
        overflow: hidden;
    }

    .card-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 18px;
        padding: 16px 18px;
        flex-wrap: wrap;
    }

    .card-divider {
        height: 1px;
        background: rgb(255 255 255 / 0.07);
    }

    .row-copy {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
        flex: 1 1 240px;
    }

    .row-title {
        font-size: 13.5px;
        font-weight: 600;
        color: #f0f2f5;
    }

    .row-sub {
        font-size: 12.5px;
        color: #9399a3;
        line-height: 1.4;
    }

    .row-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
    }

    .segmented {
        display: inline-flex;
        align-items: center;
        padding: 3px;
        background: #141619;
        border: 1px solid rgb(255 255 255 / 0.09);
        border-radius: 8px;
        gap: 2px;
        flex-shrink: 0;
    }

    .seg-btn {
        border: 1px solid transparent;
        background: transparent;
        color: #9ba1ab;
        font: inherit;
        font-size: 12.5px;
        font-weight: 500;
        padding: 6px 12px;
        border-radius: 6px;
        cursor: pointer;
        white-space: nowrap;
        transition:
            background 120ms ease,
            color 120ms ease,
            border-color 120ms ease;
    }

    .seg-btn:hover:not(.active) {
        color: #d6dae0;
        background: rgb(255 255 255 / 0.04);
    }

    .seg-btn.active {
        background: #2b2e33;
        color: #ffffff;
        border-color: rgb(255 255 255 / 0.14);
        font-weight: 600;
    }

    .action-btn {
        border: 1px solid rgb(255 255 255 / 0.12);
        background: #26292e;
        color: #eef0f4;
        font: inherit;
        font-size: 12.5px;
        font-weight: 600;
        padding: 7px 14px;
        border-radius: 7px;
        cursor: pointer;
        white-space: nowrap;
        transition:
            background 120ms ease,
            border-color 120ms ease;
    }

    .action-btn:hover:not(:disabled) {
        background: #30343a;
        border-color: rgb(255 255 255 / 0.2);
    }

    .action-btn.primary {
        background: var(--secondary, #2d7ff9);
        border-color: transparent;
        color: #ffffff;
    }

    .action-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }
</style>
