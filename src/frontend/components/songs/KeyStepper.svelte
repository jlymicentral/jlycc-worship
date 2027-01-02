<script lang="ts">
    import { activeProject, projects, showsCache, special } from "../../stores"
    import { getShowTransposedForProject, shiftSongKey } from "../../utils/singerKeyStore"

    export let showId: string

    let semitones = 0
    let key = ""
    // the stores are listed so the label follows a change made on another screen
    $: update(showId, $showsCache, $projects, $activeProject, $special)
    function update(id: string, ..._changed: unknown[]) {
        const payload = getShowTransposedForProject($showsCache[id], id)
        semitones = payload.semitones
        key = payload.key
    }
</script>

<div class="key-stepper" role="group" aria-label="Key">
    <span>Key</span>
    <button type="button" aria-label="Transpose down" on:click={() => shiftSongKey(showId, -1)}>−</button>
    <b data-testid="song-key">{key || (semitones > 0 ? `+${semitones}` : semitones || "Original")}</b>
    <button type="button" aria-label="Transpose up" on:click={() => shiftSongKey(showId, 1)}>+</button>
    <button type="button" disabled={!semitones} on:click={() => shiftSongKey(showId, 0)}>Reset</button>
</div>

<style>
    .key-stepper {
        display: flex;
        align-items: center;
        gap: 8px;
    }
    b {
        min-width: 3em;
        text-align: center;
    }
    button {
        min-width: 32px;
        height: 28px;
        border: 1px solid var(--primary-lighter);
        border-radius: 6px;
        background: var(--primary);
        color: var(--text);
        cursor: pointer;
    }
    button:disabled {
        opacity: 0.5;
        cursor: default;
    }
</style>
