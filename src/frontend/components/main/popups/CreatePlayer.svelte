<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import { uid } from "uid"
    import { OUTPUT } from "../../../../types/Channels"
    import { dedupePlaylistVideos, parseSingleVideoLink } from "../../../../electron/data/youtubePlaylist"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain, sendMain } from "../../../IPC/main"
    import { activePopup, playerVideos, popupData } from "../../../stores"
    import { newToast } from "../../../utils/common"
    import { translateText } from "../../../utils/language"
    import { destroy, receive } from "../../../utils/request"
    import { getUrlTimestamp, getVimeoData, getYouTubeData, trimPlayerId } from "../../drawer/player/playerHelper"
    import { clone } from "../../helpers/array"
    import { addVideoMarker } from "../../helpers/media"
    import { joinTime, secondsToTime } from "../../helpers/time"
    import { getWebsiteDomain } from "../../helpers/websiteControls"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialTextInput from "../../inputs/MaterialTextInput.svelte"

    let active: "website" | "youtube" | "vimeo" = $popupData.active || "website"
    let mode: "single" | "playlist" = $popupData.mode === "playlist" ? "playlist" : "single"
    let editId: string = $popupData.id || ""
    const popupTitle = $popupData.popupTitle
    $: if (active) popupData.set(popupTitle ? { popupTitle } : {})

    let playlistUrl = ""
    let playlistLoading = false
    let playlistError = ""
    let playlistStatus = ""

    async function addPlaylist() {
        const url = playlistUrl.trim()
        if (!url || playlistLoading) return
        playlistLoading = true
        playlistError = ""
        playlistStatus = ""

        const single = parseSingleVideoLink(url)
        if (single) return addSingleVideo(url, single)

        const res = await requestMain(Main.YOUTUBE_PLAYLIST_FETCH, { url }, undefined, 60000)
        playlistLoading = false

        if (!res || res.error || !res.videos?.length) {
            playlistError = res?.error || "Could not load YouTube playlist or channel."
            return
        }

        let added = 0
        let skipped = res.skipped || 0
        playerVideos.update((all) => {
            const existingIds = Object.values(all).flatMap((v) => (v.type === "youtube" && v.id ? [v.id] : []))
            const batch = dedupePlaylistVideos(res.videos!, existingIds)
            added = batch.added.length
            skipped += batch.skipped
            const next = { ...all }
            for (const video of batch.added) next[uid()] = { name: video.name, id: video.id, type: "youtube" }
            return next
        })

        const msg = added ? `Added ${added} video${added === 1 ? "" : "s"}${skipped ? `, skipped ${skipped} duplicate${skipped === 1 ? "" : "s"}` : ""}.` : `0 added — all ${skipped} video${skipped === 1 ? "" : "s"} already in library.`
        playlistStatus = msg
        newToast(msg)
        if (added > 0) activePopup.set(null)
    }

    // saved as an online entry only (nothing is downloaded)
    async function addSingleVideo(url: string, { id, short }: { id: string; short: boolean }) {
        const existing = Object.values($playerVideos).some((v) => v.type === "youtube" && v.id === id)
        const name = existing ? "" : (await getYouTubeData(id)).name || `YouTube ${id}`
        playlistLoading = false

        if (existing) {
            playlistStatus = "This video is already in the library."
            newToast(playlistStatus)
            return
        }

        const key = uid()
        playerVideos.update((a) => ({ ...a, [key]: { name, id, type: "youtube", ...(short ? { ratio: 9 / 16 } : {}) } }))
        const markerTime = getUrlTimestamp(url)
        if (markerTime) addVideoMarker(key, markerTime, "URL")
        newToast(`Added "${name}".`)
        activePopup.set(null)
    }

    const currentId = editId || uid()
    let data = clone($playerVideos[editId] || { name: "", id: "" })
    let nameEdited = !!data.name

    function setValue(key: "id" | "name", value: string, isAuto = false) {
        if (key === "id" && active === "website") {
            value = value.trim()
        } else if (key === "id" && active !== "website") {
            // extract any timestamp in the pasted link (e.g. ?t=1234)
            const markerTime = getUrlTimestamp(value)
            if (markerTime) {
                const markerIndex = addVideoMarker(currentId, markerTime, "URL")
                if (markerIndex > -1) newToast(translateText("actions.time_marker_added", null, [joinTime(secondsToTime(markerTime))]))
            }

            value = trimPlayerId(value, active)
        } else if (!isAuto) {
            nameEdited = !!value
        }

        const newData = { ...data, [key]: value, type: active }
        if (key === "id" && !value && !nameEdited) newData.name = ""
        data = newData

        if (!data.id) return

        playerVideos.update((a) => {
            if (!a[currentId]) newToast("info.created")
            a[currentId] = newData
            return a
        })

        if (key === "id" && active === "website") sendMain(Main.WEBSITE_CAPTURE, { id: currentId, action: "thumbnail", url: data.id })
        if (key === "id") loadName()
    }

    async function loadName() {
        if (nameEdited) return

        const id = data.id || ""
        let newName = ""
        if (active === "youtube") newName = (await getYouTubeData(id)).name
        else if (active === "vimeo") newName = (await getVimeoData(id)).name
        else if (active === "website") newName = getWebsiteDomain(id)

        if (newName) setValue("name", newName, true)
    }

    // WEBSITE

    const listenerId = "CREATE_WEBSITE_" + uid()
    onMount(() => {
        receive(
            OUTPUT,
            {
                WEBSITE_THUMBNAIL: (res: { websiteId: string; title?: string }) => {
                    if (res?.websiteId === currentId && res.title && !nameEdited) setValue("name", res.title, true)
                }
            },
            listenerId
        )
    })
    onDestroy(() => destroy(OUTPUT, listenerId))
</script>

{#if active === "youtube" && mode === "playlist"}
    <form on:submit|preventDefault={addPlaylist} style="display: flex; flex-direction: column; gap: 10px;">
        <MaterialTextInput label="YouTube video, playlist or channel link" value={playlistUrl} placeholder="https://youtu.be/... or .../playlist?list=... or .../@name" disabled={playlistLoading} on:input={(e) => (playlistUrl = e.detail)} on:change={(e) => (playlistUrl = e.detail)} autofocus pasteBtn />
        {#if playlistError}
            <p role="alert" style="margin: 0; color: #fca5a5; font-size: 0.85em;">{playlistError}</p>
        {/if}
        {#if playlistStatus}
            <p role="status" style="margin: 0; color: var(--text-muted); font-size: 0.85em;">{playlistStatus}</p>
        {/if}
        <MaterialButton type="submit" variant="contained" disabled={playlistLoading || !playlistUrl.trim()}>
            {playlistLoading ? "Loading..." : "Add"}
        </MaterialButton>
    </form>
{:else}
    <MaterialTextInput label={active === "website" ? "inputs.url" : "inputs.video_id"} value={data.id || ""} placeholder={active === "website" ? "https://example.com" : "e.g. X-AJdKty74M"} disabled={!!(data.id && editId)} on:change={(e) => setValue("id", e.detail)} autofocus={!data.id} pasteBtn={!data.id} />
    {#if !editId}
        <MaterialTextInput label="inputs.name" value={data.name} disabled={!data.name && !data.id} on:change={(e) => setValue("name", e.detail)} />
    {/if}
{/if}
