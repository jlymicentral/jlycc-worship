<script lang="ts">
    import { onDestroy } from "svelte"
    import { os, special } from "../../../stores"
    import { ACTIONS, comboOf, readKeymap, recordingShortcut, refusal, toStored, type ActionId, type Keymap } from "../../../utils/keymap"
    import { keyLabel } from "../../../utils/keytips"
    import { getNormalizedKey } from "../../../utils/shortcuts"

    const ids = Object.keys(ACTIONS) as ActionId[]
    $: map = readKeymap($special.keymap)

    let recording: ActionId | null = null
    let message = ""

    function save(next: Keymap) {
        special.update((a) => ({ ...a, keymap: toStored(next) }))
    }

    function start(id: ActionId) {
        stop()
        message = ""
        recording = id
        recordingShortcut.set(true)
        window.addEventListener("keydown", record, true)
    }

    function stop() {
        recording = null
        recordingShortcut.set(false)
        window.removeEventListener("keydown", record, true)
    }
    onDestroy(stop)

    function record(e: KeyboardEvent) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (!recording) return
        if (e.key === "Escape") return stop()
        if (["Control", "Meta", "Shift", "Alt"].includes(e.key)) return

        const ctrl = e.ctrlKey || e.metaKey
        const combo = comboOf(ctrl ? getNormalizedKey(e) : e.key, ctrl, e.shiftKey, e.altKey)
        if (!combo) return (message = "Use one key, or Ctrl + one key.")

        message = refusal(map, recording, combo)
        if (message) return
        save({ ...map, [recording]: combo })
        stop()
    }

    function reset(id: ActionId) {
        stop()
        message = refusal(map, id, ACTIONS[id].def)
        if (!message) save({ ...map, [id]: ACTIONS[id].def })
    }

    function resetAll() {
        stop()
        message = ""
        special.update((a) => ({ ...a, keymap: {} }))
    }

    $: label = (key: string) => (key ? keyLabel(key, $os.platform === "darwin") : "none")
</script>

<p class="hint">Click a shortcut, then press an F key or Ctrl + one key. Esc cancels.</p>
<p class="message" role="status">{message}</p>

{#each ids as id}
    <div class="row">
        <button type="button" class="main" class:recording={recording === id} on:click={() => start(id)}>
            <span>{ACTIONS[id].label}</span>
            <kbd>{recording === id ? "Press keys..." : label(map[id])}</kbd>
        </button>
        <button type="button" class="reset" disabled={map[id] === ACTIONS[id].def} aria-label="Reset {ACTIONS[id].label}" on:click={() => reset(id)}>Reset</button>
    </div>
{/each}

<button type="button" class="reset all" on:click={resetAll}>Reset all to default</button>

<style>
    .hint,
    .message {
        padding: 4px 0;
        opacity: 0.8;
    }
    .message {
        position: sticky;
        top: 0;
        min-height: 1.8em;
        color: #ffb4a9;
        background: var(--primary-darker);
        opacity: 1;
    }
    .row {
        display: flex;
        gap: 6px;
        margin-bottom: 3px;
    }
    button {
        color: var(--text);
        background: transparent;
        border: 1px solid var(--primary-lighter);
        border-radius: 3px;
        padding: 6px 10px;
        cursor: pointer;
    }
    button:disabled {
        opacity: 0.35;
        cursor: default;
    }
    .main {
        flex: 1;
        display: flex;
        justify-content: space-between;
    }
    .main.recording {
        border-color: var(--secondary);
    }
    kbd {
        font-weight: bold;
        color: var(--accent);
    }
    .all {
        margin-top: 10px;
    }
</style>
