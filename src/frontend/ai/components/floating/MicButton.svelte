<script lang="ts">
    import Icon from "../../../components/helpers/Icon.svelte"
    import { activePage, settingsTab } from "../../../stores"
    import { micControl } from "./micControl"

    // no session while AI is switched off: both buttons lead to where it is switched on
    function openSettings() {
        settingsTab.set("ai")
        activePage.set("settings")
    }

    $: state = $micControl?.state || "loading"
    $: listening = state === "listening" || state === "processing"
    $: label = listening ? "Microphone listening. Click to stop." : state === "error" ? "Microphone problem. Click to open the microphone panel." : "Microphone off. Click to listen."
</script>

<span class="mic-group">
    <button type="button" class="mic" class:listening class:error={state === "error"} data-action="mic" aria-label={label} aria-pressed={listening} data-title={label} on:click={() => ($micControl ? $micControl.toggle() : openSettings())}>
        <Icon id={listening ? "microphone" : "muted"} white />
    </button>
    <button type="button" class="more" data-action="mic-panel" aria-label="Open the microphone panel" data-title="Microphone panel: transcript and settings" on:click={() => ($micControl ? $micControl.panel() : openSettings())}>
        <Icon id="down" white />
    </button>
</span>

<style>
    .mic-group {
        display: inline-flex;
        flex: none;
    }
    button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 30px;
        border: 1px solid var(--line, #2a2e37);
        background: transparent;
        color: var(--text);
        cursor: pointer;
    }
    .mic {
        width: 34px;
        border-radius: 7px 0 0 7px;
    }
    .more {
        width: 20px;
        border-left: 0;
        border-radius: 0 7px 7px 0;
    }
    .mic.listening {
        border-color: var(--secondary, #2dd4bf);
        background: rgba(45, 212, 191, 0.2);
    }
    .mic.error {
        border-color: #ef4444;
    }
</style>
