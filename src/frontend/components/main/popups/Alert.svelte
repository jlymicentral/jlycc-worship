<script lang="ts">
    import { confirmUpdateAction, hasAlertsUpdate, updateLiveHintText, updateReadyText } from "../../../../electron/updateLogic"
    import { Main } from "../../../../types/IPC/Main"
    import { sendMain } from "../../../IPC/main"
    import { activePopup, alertMessage, autoUpdateConsent, outputs, overlays } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { buildNurseryAlertOverlay, buildTypedAlertOverlay, NURSERY_ALERT_OVERLAY_ID, pushNurseryQueue, TYPED_ALERT_OVERLAY_ID } from "../../../utils/nurseryAlert"
    import { registerPopupSubmit } from "../../../utils/popup"
    import { listenUpdateStatus, outputLive, updateConfirmOpen, updateStatus } from "../../../utils/updateStatus"
    import { getFirstActiveOutput, setOutput } from "../../helpers/output"
    import Icon from "../../helpers/Icon.svelte"
    import Link from "../../inputs/Link.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import Loader from "../Loader.svelte"

    listenUpdateStatus()
    $: showUpdateSection = hasAlertsUpdate($updateStatus)
    $: confirmAction = confirmUpdateAction({ mode: $updateStatus.url ? "notify" : "auto", outputLive: $outputLive, state: $updateStatus.state })
    $: updateNotes = $updateStatus.notes || []

    function handleUpdateNow() {
        if (confirmAction === "open-url") {
            sendMain(Main.URL, $updateStatus.url || "")
            close()
            return
        }
        if (confirmAction === "defer-live" || confirmAction === "none") return
        sendMain(Main.AUTO_UPDATE_ANSWERED)
        sendMain(Main.AUTO_UPDATE_INSTALL_NOW)
        requested = true
    }

    // after "Update Now" the button shows the download until the app closes
    let requested = false
    $: if (!$updateConfirmOpen) requested = false
    $: downloading = $updateStatus.progress !== undefined && $updateStatus.state !== "downloaded"

    registerPopupSubmit(() => (msg !== "actions.closing" ? close() : null))

    let msg = ""
    $: msg = $alertMessage.toString()

    // Nursery / audience alert quick-sender (EasyWorship guide row #32)
    let nurseryCode = ""
    let nurseryQueue: string[] = []
    $: nurseryActive = Boolean(getFirstActiveOutput($outputs)?.out?.overlays?.includes(NURSERY_ALERT_OVERLAY_ID))

    function sendNurseryAlert(codeOverride?: string) {
        const code = (codeOverride ?? nurseryCode).trim()
        const ov = buildNurseryAlertOverlay(code)
        if (!ov) return
        overlays.update((a) => ({ ...a, [NURSERY_ALERT_OVERLAY_ID]: ov }))
        setOutput("overlays", [NURSERY_ALERT_OVERLAY_ID], false, "", true)
        nurseryQueue = pushNurseryQueue(nurseryQueue, code)
        if (!codeOverride) nurseryCode = ""
    }

    function clearNurseryAlert() {
        const cur = getFirstActiveOutput($outputs)?.out?.overlays || []
        const next = cur.filter((id: string) => id !== NURSERY_ALERT_OVERLAY_ID)
        setOutput("overlays", next)
    }

    let message = ""
    $: messageActive = Boolean(getFirstActiveOutput($outputs)?.out?.overlays?.includes(TYPED_ALERT_OVERLAY_ID))

    function sendMessage() {
        const ov = buildTypedAlertOverlay(message)
        if (!ov) return
        overlays.update((a) => ({ ...a, [TYPED_ALERT_OVERLAY_ID]: ov }))
        setOutput("overlays", [TYPED_ALERT_OVERLAY_ID], false, "", true)
    }

    function clearMessage() {
        const cur = getFirstActiveOutput($outputs)?.out?.overlays || []
        setOutput(
            "overlays",
            cur.filter((id: string) => id !== TYPED_ALERT_OVERLAY_ID)
        )
    }

    function close() {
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
                    <strong>Update available v{$updateStatus.version}</strong>
                </div>
                <ul class="update-notes">
                    {#each updateNotes as note}
                        <li>{note}</li>
                    {/each}
                </ul>
                {#if confirmAction === "defer-live"}
                    <p class="update-hint">{updateLiveHintText($autoUpdateConsent)}</p>
                {/if}
                <div class="update-action">
                    <MaterialButton variant="contained" icon="download" disabled={confirmAction === "defer-live" || confirmAction === "none" || (requested && downloading)} on:click={handleUpdateNow}>
                        {requested && downloading ? `Downloading... ${$updateStatus.progress}%` : "Update Now"}
                    </MaterialButton>
                    <MaterialButton variant="outlined" on:click={close}>Later</MaterialButton>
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
                        <span class="update-ready">{updateReadyText($updateStatus.version, $autoUpdateConsent)}</span>
                    {/if}
                </div>
            {/if}
        </section>
    {/if}

    <section class="nursery-section" data-testid="typed-alert-panel">
        <div class="update-header">
            <strong>Scrolling message</strong>
            {#if messageActive}<span class="version-pill">ON SCREEN</span>{/if}
        </div>
        <div class="nursery-row">
            <input type="text" class="nursery-input" maxlength="200" placeholder="Type a message for the screen" aria-label="Scrolling message" bind:value={message} on:keydown|stopPropagation={(e) => e.key === "Enter" && sendMessage()} />
            <MaterialButton variant="contained" data-testid="typed-alert-send" disabled={!message.trim()} on:click={sendMessage}>Send</MaterialButton>
            <MaterialButton variant="outlined" data-testid="typed-alert-clear" disabled={!messageActive} on:click={clearMessage}>Clear</MaterialButton>
        </div>
    </section>

    <section class="nursery-section" data-testid="nursery-alert-panel">
        <div class="update-header">
            <strong>Nursery / Audience Alert</strong>
            {#if nurseryActive}<span class="version-pill">ON SCREEN</span>{/if}
        </div>
        <div class="nursery-row">
            <input type="text" class="nursery-input" placeholder="Parent / pager # (e.g. 104)" aria-label="Nursery alert number" bind:value={nurseryCode} on:keydown={(e) => e.key === "Enter" && sendNurseryAlert()} />
            <MaterialButton variant="contained" data-testid="nursery-alert-send" disabled={!nurseryCode.trim()} on:click={() => sendNurseryAlert()}>Send Alert</MaterialButton>
            <MaterialButton variant="outlined" data-testid="nursery-alert-clear" disabled={!nurseryActive} on:click={clearNurseryAlert}>Clear</MaterialButton>
        </div>
        {#if nurseryQueue.length}
            <div class="nursery-queue">
                {#each nurseryQueue as code (code)}
                    <button type="button" class="nursery-chip" on:click={() => sendNurseryAlert(code)}>#{code}</button>
                {/each}
            </div>
        {/if}
    </section>

    <p>
        {#key msg}
            {#if !msg}
                {showUpdateSection ? "" : "No new alerts."}
            {:else if msg.includes("captions#")}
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

    <MaterialButton variant="outlined" title="actions.done" on:click={close}>
        <Icon id="check" size={1.2} white />
    </MaterialButton>
{/if}

<style>
    p {
        white-space: initial;
    }
    .nursery-section {
        margin-bottom: 14px;
        padding: 10px 12px;
        border: 1px solid var(--primary-lighter);
        border-radius: 8px;
        background: var(--primary-darker);
    }
    .nursery-row {
        display: flex;
        gap: 8px;
        align-items: center;
        margin-top: 8px;
    }
    .nursery-input {
        flex: 1;
        padding: 7px 10px;
        border-radius: 6px;
        border: 1px solid var(--primary-lighter);
        background: var(--primary-darkest);
        color: var(--text);
        font-size: 0.9em;
    }
    .nursery-queue {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 8px;
    }
    .nursery-chip {
        padding: 3px 9px;
        border-radius: 99px;
        border: 1px solid var(--primary-lighter);
        background: transparent;
        color: var(--text);
        font-size: 0.8em;
        cursor: pointer;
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
