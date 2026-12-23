<script lang="ts">
    import { createWaveform } from "../../audio/audioWaveform"
    import { media } from "../../stores"
    import { triggerClickOnEnterSpace } from "../../utils/clickable"
    import { joinTime, secondsToTime } from "../helpers/time"
    import Slider from "../inputs/Slider.svelte"
    import { addMark, deleteMark, formatMarkTime, setLoop, type VideoMark } from "../media/video/videoMarks"
    import { VideoPlayer } from "../media/video/videoPlayer"

    export let outputId: string | undefined = undefined
    export let path: string | undefined

    export let videoData: any
    export let videoTime: any
    export let big = false
    export let showWaveform = false
    export let disabled = false
    export let changeValue = 0

    $: if (changeValue) {
        finishDrag(changeValue)
        changeValue = 0
    }

    let sliderValue = 0

    let hover = false
    let time = "00:00"

    function move(e: any) {
        let padding = 3.5
        let width: number = e.target.offsetWidth - padding * 2
        let offset: number = e.offsetX - padding
        let percentage: number = offset / width

        if (percentage < 0) percentage = 0
        else if (percentage > 1) percentage = 1

        const dur = Number.isFinite(videoData?.duration) && videoData.duration > 0 ? videoData.duration : 0
        time = joinTime(secondsToTime(dur * percentage))
    }

    let latestValue: number | null = null

    function getNumericValue(e: any): number | null {
        if (typeof e === "number") return isNaN(e) ? null : e
        if (typeof e === "string") {
            const num = Number(e)
            return isNaN(num) ? null : num
        }
        if (e && typeof e === "object") {
            if (e.target && "value" in e.target) {
                const num = Number(e.target.value)
                return isNaN(num) ? null : num
            }
            if ("detail" in e) {
                return getNumericValue(e.detail)
            }
        }
        return null
    }

    let dragSeekTimeout: NodeJS.Timeout | null = null
    let lastSeekedValue: number | null = null

    function onInput(e: any) {
        const val = getNumericValue(e) ?? latestValue
        if (val === null) return
        latestValue = val
        sliderValue = val

        if (!dragSeekTimeout) {
            dragSeekTimeout = setTimeout(() => {
                dragSeekTimeout = null
                if (movePause && sliderValue !== null) {
                    videoTime = sliderValue
                    lastSeekedValue = videoTime
                    if (path && outputId) VideoPlayer.seekTo(path, outputId, videoTime)
                }
            }, 150)
        }
    }

    function finishDrag(e: any = null) {
        if (dragSeekTimeout) {
            clearTimeout(dragSeekTimeout)
            dragSeekTimeout = null
        }

        const wasDragging = movePause
        if (movePause) pauseAtMove(false)

        const val = getNumericValue(e) ?? sliderValue ?? latestValue
        if (val !== null) {
            latestValue = val
            sliderValue = val
            videoTime = val
            if (path && outputId && (wasDragging || lastSeekedValue !== val)) {
                lastSeekedValue = val
                VideoPlayer.seekTo(path, outputId, videoTime)
            }
        }
    }

    $: if (videoTime !== undefined && !movePause) sliderValue = videoTime

    let movePause = false
    let wasPausedBeforeMove = false
    function pauseAtMove(boolean = true) {
        if (!path) return

        if (boolean) {
            wasPausedBeforeMove = !!videoData.paused
            movePause = true
            videoData.paused = true
            if (outputId) VideoPlayer.pause(path, outputId)
        } else {
            movePause = false
            videoData.paused = wasPausedBeforeMove
            if (outputId && !wasPausedBeforeMove) VideoPlayer.play(path, outputId)
        }
    }

    let fullLength = false
    $: rawDuration = Number.isFinite(videoData?.duration) && videoData.duration > 0 ? videoData.duration : 0
    $: validTime = Number.isFinite(videoTime) && videoTime > 0 ? videoTime : 0
    $: validDuration = rawDuration > 0 ? rawDuration : validTime
    $: displayTime = Math.max(0, validDuration ? Math.min(validTime, validDuration) : validTime)
    $: remainingTime = Math.max(0, validDuration - Math.floor(displayTime))

    // Waveform

    let waveformElem: HTMLElement | undefined
    let hasWaveform = false
    let waveformRequestId = 0

    $: if (showWaveform && waveformElem && path) loadWaveform(waveformElem, path)
    $: if (!showWaveform || !path) hasWaveform = false

    async function loadWaveform(container: HTMLElement, targetPath: string) {
        const requestId = ++waveformRequestId
        hasWaveform = false

        const created = await createWaveform(container, targetPath, { height: 2.5 })
        if (requestId === waveformRequestId) hasWaveform = created
    }

    $: start = (path && $media[path]?.fromTime) || 0
    $: end = (path && $media[path]?.toTime) || validDuration
    $: startPercentage = validDuration ? Math.min(1, Math.max(0, start / validDuration)) : 0
    $: endPercentage = 1 - (validDuration ? Math.min(1, Math.max(0, Math.min(validDuration, end) / validDuration)) : 1)

    // Video marks & loop range (persisted on $media[path])
    $: mediaEntry = path ? $media[path] || {} : {}
    $: marks = (Array.isArray(mediaEntry.marks) ? mediaEntry.marks : []) as VideoMark[]
    $: loopStart = mediaEntry.fromTime !== undefined && mediaEntry.fromTime !== null ? Number(mediaEntry.fromTime) : null
    $: loopEnd = mediaEntry.toTime !== undefined && mediaEntry.toTime !== null ? Number(mediaEntry.toTime) : null
    $: loopOn = Boolean(mediaEntry.loopOn)
    $: loopBarLeft = validDuration > 0 && loopStart !== null ? Math.min(100, Math.max(0, (loopStart / validDuration) * 100)) : 0
    $: loopBarRight = validDuration > 0 && loopEnd !== null ? Math.min(100, Math.max(0, (loopEnd / validDuration) * 100)) : 100

    let addingMark = false
    let newMarkName = ""

    function updateMediaMarks(updater: (current: any) => any) {
        if (!path) return
        const target = path
        media.update((m) => {
            const cur = m[target] || {}
            return { ...m, [target]: updater(cur) }
        })
    }

    function commitAddMark() {
        if (!path) return
        const res = addMark(
            { marks, loopStart, loopEnd, loopOn },
            { time: validTime, name: newMarkName || undefined },
            validDuration
        )
        if (!res.ok) return
        updateMediaMarks((cur) => ({ ...cur, marks: res.data.marks }))
        newMarkName = ""
        addingMark = false
    }

    function removeMark(id: string) {
        if (!path) return
        const res = deleteMark({ marks, loopStart, loopEnd, loopOn }, id)
        if (!res.ok) return
        updateMediaMarks((cur) => ({ ...cur, marks: res.data.marks }))
    }

    function jumpToMark(time: number) {
        if (!path || !outputId) return
        videoTime = time
        sliderValue = time
        lastSeekedValue = time
        VideoPlayer.seekTo(path, outputId, time)
    }

    function setLoopIn() {
        if (!path) return
        const res = setLoop({ marks, loopStart, loopEnd, loopOn }, { startTime: validTime }, validDuration)
        if (!res.ok) return
        updateMediaMarks((cur) => ({ ...cur, fromTime: res.data.loopStart ?? undefined }))
    }

    function setLoopOut() {
        if (!path) return
        const res = setLoop({ marks, loopStart, loopEnd, loopOn }, { endTime: validTime }, validDuration)
        if (!res.ok) return
        updateMediaMarks((cur) => ({ ...cur, toTime: res.data.loopEnd ?? undefined }))
    }

    function toggleLoopRange() {
        if (!path) return
        const res = setLoop({ marks, loopStart, loopEnd, loopOn }, { loopOn: !loopOn }, validDuration)
        if (!res.ok) return
        updateMediaMarks((cur) => ({ ...cur, loopOn: res.data.loopOn }))
    }
</script>

<svelte:window
    on:mouseup={() => {
        if (movePause) finishDrag()
    }}
/>

<div class="video-slider-wrap" class:big>
    <div class="main" class:big>
        {#if hover}
            <span>
                {time}
            </span>
        {:else}
            <span style="color: var(--secondary)">
                {joinTime(secondsToTime(Math.floor(displayTime)))}
            </span>
        {/if}
        <div class="slider" class:overflow={showWaveform && hasWaveform}>
            {#if showWaveform}
                <div class="waveform" class:hidden={!hasWaveform}>
                    <div class="waveform-container" bind:this={waveformElem} />
                    <div class="trim left" style="width: {startPercentage * 100}%;" />
                    <div class="trim right" style="width: {endPercentage * 100}%;" />
                </div>
            {/if}

            {#if loopOn && loopEnd !== null && validDuration > 0 && loopBarRight > loopBarLeft}
                <div class="loop-bar" style="left: {loopBarLeft}%; width: {loopBarRight - loopBarLeft}%;" />
            {/if}

            {#if validDuration > 0 && marks.length > 0}
                <div class="mark-ticks">
                    {#each marks as m (m.id)}
                        <button
                            type="button"
                            class="mark-tick"
                            style="left: {Math.min(100, Math.max(0, (m.time / validDuration) * 100))}%;"
                            title="{formatMarkTime(m.time)} {m.name}"
                            aria-label="Jump to {m.name} at {formatMarkTime(m.time)}"
                            on:click|stopPropagation={() => jumpToMark(m.time)}
                        />
                    {/each}
                </div>
            {/if}

            <Slider
                {disabled}
                on:mouseenter={() => (hover = true)}
                on:mouseleave={() => (hover = false)}
                value={sliderValue}
                step={1}
                max={validDuration}
                on:mousedown={() => {
                    pauseAtMove(true)
                }}
                on:mousemove={move}
                on:change={finishDrag}
                on:input={onInput}
            />
        </div>
        <span style={fullLength ? "" : "color: var(--secondary)"} on:click={() => (fullLength = !fullLength)} on:keydown={triggerClickOnEnterSpace} role="button" tabindex="0" aria-label="Toggle time display format">
            {#if fullLength}
                {joinTime(secondsToTime(validDuration))}
            {:else}
                {joinTime(secondsToTime(remainingTime))}
            {/if}
        </span>
    </div>

    {#if path}
        <div class="marks-strip">
            {#if addingMark}
                <input
                    class="mark-input"
                    type="text"
                    maxlength="40"
                    placeholder="Mark name"
                    bind:value={newMarkName}
                    on:keydown={(e) => {
                        if (e.key === "Enter") commitAddMark()
                        else if (e.key === "Escape") {
                            addingMark = false
                            newMarkName = ""
                        }
                    }}
                />
                <button type="button" class="mark-btn active" on:click={commitAddMark}>Add</button>
                <button
                    type="button"
                    class="mark-btn"
                    on:click={() => {
                        addingMark = false
                        newMarkName = ""
                    }}
                >
                    Cancel
                </button>
            {:else}
                <button type="button" class="mark-btn" title="Add mark at {formatMarkTime(validTime)}" on:click={() => (addingMark = true)}>+ Mark</button>
            {/if}

            <button type="button" class="mark-btn" title="Set loop In at current time" on:click={setLoopIn}>
                In{loopStart !== null ? ` ${formatMarkTime(loopStart)}` : ""}
            </button>
            <button type="button" class="mark-btn" title="Set loop Out at current time" on:click={setLoopOut}>
                Out{loopEnd !== null ? ` ${formatMarkTime(loopEnd)}` : ""}
            </button>
            <button type="button" class="mark-btn" class:active={loopOn} title="Toggle In/Out loop" aria-pressed={loopOn} on:click={toggleLoopRange}>
                Loop
            </button>

            <div class="mark-chips">
                {#each marks as m (m.id)}
                    <span class="mark-chip">
                        <button type="button" class="mark-jump" on:click={() => jumpToMark(m.time)}>
                            <span class="mark-time">{formatMarkTime(m.time)}</span>
                            <span>{m.name}</span>
                        </button>
                        <button type="button" class="mark-del" aria-label="Delete mark {m.name}" on:click={() => removeMark(m.id)}>×</button>
                    </span>
                {/each}
            </div>
        </div>
    {/if}
</div>

<style>
    .main {
        display: flex;
        flex: 1;
        align-items: center;
        margin: 0 5px;
        font-size: 0.8em;
    }
    .main.big {
        font-size: 1em;
        margin: 0 10px;
    }

    .slider {
        position: relative;
        flex: 1;
        margin: 0 5px;
        height: 100%;
        display: flex;
        align-items: center;
    }
    .main.big .slider {
        margin: 0 10px;
    }

    /* Waveform */

    .waveform {
        position: absolute;
        bottom: 100%;
        left: 0;
        right: 0;
        height: 40px;

        overflow: hidden;
        pointer-events: none;
    }
    .waveform.hidden {
        display: none;
    }

    .waveform-container {
        display: flex;
        align-items: flex-end;
        gap: 2px;

        width: 100%;
        height: 100%;
    }

    .waveform-container :global(.wave-bar) {
        background: linear-gradient(0deg, rgb(240, 0, 140) 0%, rgb(169, 0, 240) 100%);
        min-height: 2px;
        max-height: 100%;

        transition: height 0.2s ease-in-out;
    }

    .trim {
        position: absolute;
        top: 0;
        height: 100%;

        background-color: var(--primary-darker);
        opacity: 0.7;
    }
    .trim.left {
        left: 0;
    }
    .trim.right {
        right: 0;
    }

    /* Video marks & loop strip */

    .video-slider-wrap {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-width: 0;
    }

    .loop-bar {
        position: absolute;
        top: 50%;
        height: 6px;
        transform: translateY(-50%);
        background: rgba(240, 0, 140, 0.35);
        border: 1px solid rgba(240, 0, 140, 0.7);
        border-radius: 3px;
        pointer-events: none;
        z-index: 1;
    }

    .mark-ticks {
        position: absolute;
        inset: 0;
        pointer-events: none;
        z-index: 2;
    }

    .mark-tick {
        position: absolute;
        top: 50%;
        width: 3px;
        height: 12px;
        padding: 0;
        border: none;
        border-radius: 1px;
        background: var(--secondary);
        transform: translate(-50%, -50%);
        pointer-events: auto;
        cursor: pointer;
    }

    .marks-strip {
        display: flex;
        align-items: center;
        gap: 4px;
        margin: 2px 5px 0;
        font-size: 0.72em;
        overflow-x: auto;
        min-height: 22px;
    }

    .mark-btn {
        background: var(--primary-darker);
        color: var(--text);
        border: 1px solid var(--primary-lighter);
        border-radius: 3px;
        padding: 1px 6px;
        font-size: 1em;
        white-space: nowrap;
        cursor: pointer;
    }
    .mark-btn.active {
        background: var(--secondary);
        color: var(--secondary-text, #111);
        border-color: var(--secondary);
    }

    .mark-input {
        background: var(--primary-darker);
        color: var(--text);
        border: 1px solid var(--secondary);
        border-radius: 3px;
        padding: 1px 5px;
        font-size: 1em;
        width: 96px;
    }

    .mark-chips {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-wrap: nowrap;
    }

    .mark-chip {
        display: inline-flex;
        align-items: center;
        background: var(--primary-darkest);
        border: 1px solid var(--primary-lighter);
        border-radius: 3px;
        white-space: nowrap;
    }

    .mark-jump,
    .mark-del {
        background: transparent;
        color: var(--text);
        border: none;
        cursor: pointer;
        font-size: 1em;
        padding: 1px 4px;
    }

    .mark-time {
        color: var(--secondary);
        margin-right: 3px;
        font-variant-numeric: tabular-nums;
    }

    .mark-del {
        opacity: 0.7;
        padding-left: 2px;
    }
    .mark-del:hover {
        opacity: 1;
    }
</style>
