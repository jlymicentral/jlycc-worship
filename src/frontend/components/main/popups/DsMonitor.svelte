<script lang="ts">
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"
    import { activePage, activePopup, activeStage, disabledServers, outputs, popupData, showsCache, stageShows } from "../../../stores"
    import { restartServers } from "../../../utils/restartServers"
    import { DS_MONITOR, dsMonitorLayout } from "../../../show/dsMonitor"
    import { showHasChords } from "../../../utils/singerKey"
    import KeyStepper from "../../songs/KeyStepper.svelte"
    import { enableStageOutput, toggleOutputs } from "../../helpers/output"
    import { pickExternalDisplay, type DisplayInfo } from "../../settings/externalDisplay"

    // made once, then it is an ordinary stage layout the user can change
    if (!$stageShows[DS_MONITOR]) stageShows.update((a) => ({ ...a, [DS_MONITOR]: dsMonitorLayout() }))

    let message = ""
    $: liveId = Object.values($outputs).find((a) => a.enabled && !a.stageOutput && a.out?.slide?.id)?.out?.slide?.id || ""
    $: liveSong = showHasChords($showsCache[liveId]?.slides) ? liveId : ""
    $: running = Object.values($outputs).some((a) => a.enabled && a.stageOutput === DS_MONITOR)

    async function secondScreen() {
        const displays: DisplayInfo[] = (await requestMain(Main.GET_DISPLAYS)) || []
        // never cover the projector or this screen
        const taken = Object.values($outputs).filter((a) => a.enabled)
        const free = pickExternalDisplay(displays.filter((d) => !taken.some((a) => a.screen === String(d.id) || (a.bounds?.x === d.bounds.x && a.bounds?.y === d.bounds.y))))
        if (!free) {
            message = "No free screen. Connect another one, or use a phone or tablet."
            return
        }
        const id = enableStageOutput({ stageOutput: DS_MONITOR, name: "Band Monitor", bounds: free.bounds, screen: String(free.id) })
        setTimeout(() => toggleOutputs([id], { state: true }), 100)
        message = "Band Monitor is on the other screen."
    }

    async function phone() {
        if ($disabledServers.stage === true) {
            disabledServers.update((a) => ({ ...a, stage: false }))
            restartServers()
        }
        const ip = ((await requestMain(Main.IP)) || []).find((a: string) => a !== "localhost") || "localhost"
        popupData.set({ ip, id: "stage" })
        activePopup.set("connect")
    }

    function changeLayout() {
        activeStage.set({ id: DS_MONITOR, items: [] })
        activePage.set("stage")
        activePopup.set(null)
    }
</script>

<div class="ds" data-testid="ds-monitor">
    <p>For singers and musicians: the current lines large, the next lyrics below, chords and a clock. The main output keeps only lyrics and background.</p>
    <button type="button" class="primary" disabled={running} on:click={secondScreen}>{running ? "Already on a screen" : "Show on a second screen"}</button>
    <button type="button" class="primary" on:click={phone}>Show on a phone or tablet</button>
    <button type="button" on:click={changeLayout}>Change what it shows</button>
    {#if liveSong}
        <p>Key of the song on screen: <b>{$showsCache[liveSong].name}</b></p>
        <KeyStepper showId={liveSong} />
    {/if}
    {#if message}<p role="status">{message}</p>{/if}
</div>

<style>
    .ds {
        display: flex;
        flex-direction: column;
        gap: 10px;
        width: min(420px, 80vw);
        font-size: 14px;
    }
    p {
        white-space: normal;
    }
    button {
        padding: 10px 14px;
        border: 1px solid var(--line);
        border-radius: 4px;
        background: var(--primary-lighter);
        color: var(--text);
        cursor: pointer;
    }
    button.primary {
        background: var(--secondary);
        color: var(--secondary-text);
        font-weight: bold;
    }
    button:disabled {
        opacity: 0.5;
        cursor: default;
    }
</style>
