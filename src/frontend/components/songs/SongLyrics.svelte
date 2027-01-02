<script lang="ts">
    import { activeProject, popupData, projects, showsCache, special } from "../../stores"
    import { getShowTransposedForProject } from "../../utils/singerKeyStore"
    import { loadShows } from "../helpers/setShow"
    import { getLayoutRef } from "../helpers/show"
    import KeyStepper from "./KeyStepper.svelte"
    import SongAudio from "./SongAudio.svelte"
    import { chordWords, songLyrics } from "./lyricsPopup"

    const id: string = $popupData.id
    let chords = true

    const loading = loadShows([id])
    $: show = $showsCache[id]
    // display only: the chosen key never changes the saved chords
    let slides: ReturnType<typeof songLyrics> = []
    $: update(show, $projects, $activeProject, $special)
    function update(current: typeof show, ..._changed: unknown[]) {
        slides = current ? songLyrics({ ...current, slides: getShowTransposedForProject(current, id).slides }, getLayoutRef(id)) : []
    }
    $: hasChords = slides.some((slide) => slide.lines.some((line) => line.chords.length))
</script>

<SongAudio audio={show?.referenceAudio} />

{#if hasChords}
    <label class="toggle"><input type="checkbox" bind:checked={chords} /> Chords</label>
    {#if chords}
        <KeyStepper showId={id} />
    {/if}
{/if}

{#await loading}
    <p role="status">Loading...</p>
{:then}
    <div class="lyrics" data-testid="song-lyrics">
        {#each slides as slide}
            <section>
                {#if slide.group}<h4>{slide.group}</h4>{/if}
                {#each slide.lines as line}
                    <div class="line">
                        {#each chordWords(line.text, line.chords) as word}
                            <span class="word">
                                {#each word as piece}
                                    <span class="piece">
                                        {#if chords && hasChords}<span class="chord">{piece.chord || " "}</span>{/if}
                                        <span>{piece.text}</span>
                                    </span>
                                {/each}
                            </span>
                        {/each}
                    </div>
                {/each}
            </section>
        {:else}
            <p>No lyrics in this song.</p>
        {/each}
    </div>
{/await}

<style>
    .toggle {
        display: flex;
        gap: 6px;
        justify-content: flex-end;
        cursor: pointer;
    }
    .lyrics {
        min-width: min(560px, 70vw);
        font-size: 1.15em;
        line-height: 1.35;
        user-select: text;
    }
    section {
        margin-bottom: 1em;
    }
    h4 {
        margin: 0 0 2px;
        font-size: 0.75em;
        text-transform: uppercase;
        color: var(--secondary);
    }
    .line {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
    }
    .word {
        display: inline-flex;
        white-space: pre;
    }
    .piece {
        display: inline-flex;
        flex-direction: column;
    }
    .chord {
        min-width: 1ch;
        margin-inline-end: 0.4em;
        font-size: 0.85em;
        font-weight: bold;
        color: var(--secondary);
    }
</style>
