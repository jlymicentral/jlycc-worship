<script lang="ts">
    import { confirmUpdateAction, hasAlertsUpdate } from "../../../../electron/updateLogic"
    import { Main } from "../../../../types/IPC/Main"
    import { sendMain } from "../../../IPC/main"
    import { activePopup, alertMessage, autoUpdateConsent, outputs } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { registerPopupSubmit } from "../../../utils/popup"
    import { listenUpdateStatus, updateConfirmOpen, updateStatus } from "../../../utils/updateStatus"
    import Icon from "../../helpers/Icon.svelte"
    import { isOutCleared } from "../../helpers/output"
    import Link from "../../inputs/Link.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import Loader from "../Loader.svelte"

    const DEFAULT_UPDATE_NOTES = ["Automatic background updates (Windows & Linux AppImage)", "Neon My Worship wordmark and refreshed Splash buttons", "AI MCP setup pack export in Settings > Connection", "LAN IP QR code and layout reliability fixes"]

    listenUpdateStatus()
    $: showUpdateSection = hasAlertsUpdate($updateStatus)
    $: outputLive = !isOutCleared(null, $outputs)
    $: confirmAction = confirmUpdateAction({ mode: $updateStatus.url ? "notify" : "auto", outputLive, state: $updateStatus.state })
    $: updateNotes = $updateStatus.notes?.length ? $updateStatus.notes : DEFAULT_UPDATE_NOTES

    function handleUpdateNow() {
        if (confirmAction === "open-url") {
            sendMain(Main.URL, $updateStatus.url || "")
            updateConfirmOpen.set(false)
            return
        }
        if (confirmAction === "defer-live" || confirmAction === "none") return
        autoUpdateConsent.set(true)
        sendMain(Main.AUTO_UPDATE_CONSENT, true)
        sendMain(Main.AUTO_UPDATE_INSTALL_NOW)
    }

    function handleLater() {
        updateConfirmOpen.set(false)
    }

    registerPopupSubmit(() => (msg !== "actions.closing" ? close() : null))

    let msg = ""
    $: msg = $alertMessage.toString()

    // UPDATER
    $: if (msg.includes("link#")) {
        msg = msg.replace("link#bible-converter", '<a id="bible-converter">Bible Converter</a>')
    }

    function click(e: any) {
        if (e.target.closest("a#bible-converter")) {
            sendMain(Main.URL, "https://github.com/vassbo/bible-converter")
        }
    }

    function close() {
        updateConfirmOpen.set(false)
        activePopup.set(null)
    }
</script>

{#if msg === "actions.closing"}
    <div class="centered">
        {translateText(msg)}
        <Loader />
    </div>
{:else}
    {#if showUpdateSection}
        <section class="update-section">
            {#if $updateConfirmOpen}
                <div class="update-header">
                    <strong>Update to v{$updateStatus.version}?</strong>
                    <span class="version-pill">v{$updateStatus.version}</span>
                </div>
                <ul class="update-notes">
                    {#each updateNotes as note}
                        <li>{note}</li>
                    {/each}
                </ul>
                {#if confirmAction === "defer-live"}
                    <p class="update-hint">Output is live - will install when you close</p>
                {/if}
                <div class="update-action">
                    <MaterialButton variant="contained" icon="download" disabled={confirmAction === "defer-live" || confirmAction === "none" || ($updateStatus.progress !== undefined && $updateStatus.state !== "downloaded")} on:click={handleUpdateNow}>
                        {$updateStatus.progress !== undefined && $updateStatus.state !== "downloaded" ? `Downloading... ${$updateStatus.progress}%` : "Update now"}
                    </MaterialButton>
                    <MaterialButton variant="outlined" on:click={handleLater}>Later</MaterialButton>
                </div>
            {:else}
                <div class="update-header">
                    <strong>What's new / Update</strong>
                    {#if $updateStatus.version}
                        <span class="version-pill">v{$updateStatus.version}</span>
                    {/if}
                </div>
                <ul class="update-notes">
                    {#each updateNotes as note}
                        <li>{note}</li>
                    {/each}
                </ul>
                <div class="update-action">
                    <MaterialButton variant="contained" icon="download" on:click={() => updateConfirmOpen.set(true)}>Update</MaterialButton>
                    {#if $updateStatus.state === "downloaded"}
                        <span class="update-ready">Ready - installs when you close My Worship</span>
                    {/if}
                </div>
            {/if}
        </section>
    {/if}

    <p on:click={click}>
        {#key msg}
            {#if msg.includes("captions#")}
                {translateText("captions.info")}
                <br />
                <br />
                <Link url={msg.slice(msg.indexOf("#") + 1)}>{msg.slice(msg.indexOf("#") + 1)}</Link>
            {:else if !msg.includes("<") && msg?.length - msg?.replaceAll(".", "").length === 1}
                {translateText(msg)}
            {:else}
                {@html msg}
            {/if}
        {/key}
    </p>

    <br />

    <MaterialButton variant="outlined" on:click={close}>
        <Icon id="check" size={1.2} white />
    </MaterialButton>
{/if}

<style>
    p {
        white-space: initial;
    }

    p :global(a) {
        color: var(--text);
        opacity: 0.7;

        display: inline-flex;
        gap: 5px;
        align-items: flex-end;

        text-decoration: underline;
        cursor: pointer;

        -webkit-user-drag: none;
    }
    p :global(a):hover {
        opacity: 0.75;
    }
    p :global(a):active {
        opacity: 0.9;
    }

    .centered {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 25px;
    }

    .update-section {
        margin-bottom: 14px;
        padding: 12px;
        border-radius: 6px;
        background: var(--primary-darker);
        border: 1px solid var(--secondary);
        text-align: left;
    }

    .update-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 8px;
    }

    .version-pill {
        font-size: 0.8em;
        padding: 2px 8px;
        border-radius: 999px;
        background: var(--secondary);
        color: var(--secondary-text);
        font-weight: 600;
    }

    .update-notes {
        margin: 0 0 12px 18px;
        padding: 0;
        font-size: 0.9em;
        line-height: 1.45;
    }

    .update-action {
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .update-ready {
        font-size: 0.9em;
        color: var(--secondary);
        font-weight: 600;
    }

    .update-hint {
        margin: 0 0 10px;
        font-size: 0.85em;
        color: var(--secondary);
    }
</style>
