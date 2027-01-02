<script lang="ts">
    import { onDestroy, onMount } from "svelte"
    import { uid } from "uid"
    import { OUTPUT } from "../../../../types/Channels"
    import { Main } from "../../../../types/IPC/Main"
    import type { PlayerVideo } from "../../../../types/Tabs"
    import { sendMain } from "../../../IPC/main"
    import { activeFocus, activePopup, activePlayerTagFilter, activeShow, focusMode, mediaDownloads, outLocked, outputs, playerTags, playerVideos, popupData } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { destroy, receive } from "../../../utils/request"
    import { clone, sortByName } from "../../helpers/array"
    import Icon from "../../helpers/Icon.svelte"
    import { encodeFilePath } from "../../helpers/media"
    import { findMatchingOut, setOutput } from "../../helpers/output"
    import T from "../../helpers/T.svelte"
    import Button from "../../inputs/Button.svelte"
    import { clearBackground, clearSlide } from "../../output/clear"
    import Center from "../../system/Center.svelte"
    import SelectElem from "../../system/SelectElem.svelte"
    import Card from "../Card.svelte"
    import { singleClick } from "../media/singleClick"
    import { checkSavedFiles, downloadKey, downloads, isSaved, missingFiles, saveOffline } from "./saveOffline"
    import { videoCategory, VIDEO_CATEGORIES } from "../../../utils/videoCategory"

    export let active: string
    export let searchValue = ""

    $: videos = sortByName(
        Object.entries($playerVideos)
            .map(([id, video]) => ({ rid: id, ...video }))
            .filter((a) => a.type === active)
    )

    // categories (YouTube only): operator choice wins over the title keywords
    const categoryOf = (video: PlayerVideo) => video.category || videoCategory(video.name)
    let activeCategory = ""
    $: categoryCounts = active === "youtube" ? VIDEO_CATEGORIES.map((name) => ({ name, count: videos.filter((v) => categoryOf(v) === name).length })).filter((c) => c.count) : []
    $: if (!categoryCounts.find((c) => c.name === activeCategory)) activeCategory = ""

    // search
    $: if (videos || searchValue !== undefined || $activePlayerTagFilter || activeCategory !== undefined) filterSearch()
    const filter = (s: string) => s.toLowerCase().replace(/[.,\/#!?$%\^&\*;:{}=\-_`~()]/g, "")
    let fullFilteredVideos: (PlayerVideo & { rid: string })[] = []
    function filterSearch() {
        fullFilteredVideos = clone(videos)

        // filter by tag
        if ($activePlayerTagFilter.length) {
            fullFilteredVideos = fullFilteredVideos.filter((a) => a.tags?.length && !$activePlayerTagFilter.find((tagId) => !a.tags!.includes(tagId)))
        }

        if (activeCategory) fullFilteredVideos = fullFilteredVideos.filter((a) => categoryOf(a) === activeCategory)

        if (searchValue.length > 1) fullFilteredVideos = fullFilteredVideos.filter((a) => filter(a.name).includes(searchValue))
    }

    let loaded: { [key: string]: boolean } = {}

    // thumbnail
    // https://stackoverflow.com/a/20542029
    // https://stackoverflow.com/a/61662687
    function getThumbnail(videoId: string) {
        if (!videoId) return ""

        if (active === "youtube") {
            return `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`
        }
        if (active === "vimeo") {
            return `https://vumbnail.com/${videoId}_medium.jpg`
        }

        return ""
    }

    let iconClicked: NodeJS.Timeout | null = null

    function downloadCard(rid: string) {
        iconClicked = setTimeout(() => (iconClicked = null), 500)
        void saveOffline(rid)
    }
    function removeStyle(key: string, id: string | undefined) {
        if (!id) return
        iconClicked = setTimeout(() => (iconClicked = null), 50)

        playerVideos.update((a) => {
            if (!a[id]) return a

            if (key === "tags") {
                a[id].tags = []
            }

            return a
        })
    }

    // a saved file can disappear while the app runs
    $: if (active === "youtube" || active === "vimeo") void checkSavedFiles()

    const preview = singleClick()
    onDestroy(preview.cancel)

    function showOnScreen(rid: string) {
        if ($outLocked) return
        if (findMatchingOut(rid, $outputs)) {
            clearBackground()
            return
        }

        // YouTube: muted looping background behind the lyrics (slide stays)
        if ($playerVideos[rid]?.type === "youtube") {
            setOutput("background", { id: rid, type: "player", muted: true, loop: true, startAt: 0, isStandalone: false })
            return
        }

        // set as "standalone" type (clear slide & ignore "background" layer)
        clearSlide(true)
        setOutput("background", { id: rid, type: "player", muted: false, loop: false, startAt: 0, isStandalone: true })
    }

    function openPreview(video: PlayerVideo & { rid: string }) {
        // only YouTube has a popup preview, the others open in the main view
        if (video.type !== "youtube") {
            if ($focusMode) activeFocus.set({ id: video.rid, type: "player" })
            else activeShow.set({ id: video.rid, type: "player" })
            return
        }

        ;(document.activeElement as HTMLElement | null)?.blur()
        popupData.set({
            popupTitle: video.name || "Preview",
            path: video.rid,
            type: "player",
            videoId: video.id,
            showLabel: "Use as looping background",
            show: () => showOnScreen(video.rid)
        })
        activePopup.set("media_preview")
    }

    // WEBSITE (Thumbnail)

    const THUMBNAIL_MAX_AGE = 30 * 24 * 60 * 60 * 1000 // 30 days
    const requestedThumbnails = new Set<string>()
    const listenerId = "WEBSITE_THUMBS_" + uid()

    onMount(() => {
        receive(
            OUTPUT,
            {
                WEBSITE_THUMBNAIL: (data: { websiteId: string; path: string; updated: number }) => {
                    if (!data?.websiteId || !data.path) return
                    playerVideos.update((a) => {
                        if (!a[data.websiteId]) return a
                        a[data.websiteId].thumbnail = data.path
                        a[data.websiteId].thumbnailUpdated = data.updated
                        return a
                    })
                }
            },
            listenerId
        )
    })
    onDestroy(() => destroy(OUTPUT, listenerId))

    $: if (active === "website" && videos.length) {
        const now = Date.now()
        for (const video of videos) {
            if (!video.id || requestedThumbnails.has(video.rid)) continue
            if (!video.thumbnail || !video.thumbnailUpdated || now - video.thumbnailUpdated > THUMBNAIL_MAX_AGE) {
                requestedThumbnails.add(video.rid)
                sendMain(Main.WEBSITE_CAPTURE, { id: video.rid, action: "thumbnail", url: video.id })
            }
        }
    }
</script>

{#if categoryCounts.length > 1}
    <div class="categories" role="toolbar" aria-label="Categories">
        <button type="button" class:active={!activeCategory} on:click={() => (activeCategory = "")}>All <b>{videos.length}</b></button>
        {#each categoryCounts as c}
            <button type="button" class:active={activeCategory === c.name} on:click={() => (activeCategory = c.name)}>{c.name} <b>{c.count}</b></button>
        {/each}
    </div>
{/if}

{#if fullFilteredVideos.length}
    {#each fullFilteredVideos as video}
        {@const tags = video.tags || []}

        <Card
            loaded={active === "website" || loaded[video.rid]}
            class="context #player_button"
            preview={$activeShow?.id === video.rid}
            active={findMatchingOut(video.rid, $outputs) !== null}
            outlineColor={findMatchingOut(video.rid, $outputs)}
            label={video.name || ""}
            renameId="player_{video.rid}"
            title={video.id || ""}
            showPlayOnHover
            on:click={(e) => {
                if (e.ctrlKey || e.metaKey || e.shiftKey || iconClicked) return
                if (e.target?.closest?.(".edit")) return
                if (video.type === "youtube") {
                    preview.run(() => openPreview(video))
                    return
                }
                showOnScreen(video.rid)
            }}
            on:dblclick={() => {
                preview.cancel()
                if (iconClicked) return
                openPreview(video)
            }}
        >
            {#if video.type === "youtube" || video.type === "vimeo"}
                {@const key = downloadKey(video)}
                {@const saved = isSaved(video, $missingFiles)}
                {@const label = saved ? "Saved on this computer" : "Download"}
                <button type="button" class="save" class:saved title={label} aria-label={label} disabled={$downloads[key]?.status === "downloading"} data-testid="save-offline" on:click|stopPropagation={() => downloadCard(video.rid)} on:dblclick|stopPropagation>
                    {#if $downloads[key]?.status === "downloading"}
                        {$mediaDownloads.get(key)?.progress || 0}%
                    {:else}
                        <Icon id={saved ? "check" : "download"} size={0.9} white />
                        {#if !saved}<span>Download</span>{/if}
                    {/if}
                </button>
            {/if}

            <!-- icons -->
            <div class="icons">
                {#if tags.length}
                    <div style="max-width: 100%;">
                        <div class="button">
                            <Button style="padding: 3px;" redHover title={translateText("actions.remove")} on:click={() => removeStyle("tags", video.rid)}>
                                <Icon id="tag" size={0.9} white />
                            </Button>
                        </div>
                        <span style="max-width: 100%;">
                            <p>{tags.length === 1 ? $playerTags[tags[0]]?.name || "—" : tags.length}</p>
                        </span>
                    </div>
                {/if}
            </div>

            <SelectElem id="player" data={video.rid} style="width: 100%;height: 100%;" draggable>
                {#if active === "website" && !video.thumbnail}
                    <div class="website" data-title={video.id || ""}><Icon id="web" size={3} white /></div>
                {:else}
                    <img src={active === "website" ? `${encodeFilePath(video.thumbnail || "")}?v=${video.thumbnailUpdated || 0}` : getThumbnail(video.id || "")} alt="Thumbnail for {video.name || 'video'}" style="width: 100%;height: 100%;aspect-ratio: 19/9;object-fit: cover;" on:load={() => (loaded[video.rid] = true)} />
                {/if}
            </SelectElem>
        </Card>
    {/each}
{:else}
    <Center size={1.2} faded>
        <T id="empty.{videos.length ? 'search' : 'general'}" />
    </Center>
{/if}

<style>
    .categories {
        width: 100%;
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        padding: 2px 2px 6px;
    }
    .categories button {
        border: 1px solid var(--primary-lighter);
        border-radius: 12px;
        padding: 3px 10px;
        background: var(--primary-darker);
        color: var(--text);
        font-size: 0.85em;
        cursor: pointer;
    }
    .categories button.active {
        background: var(--secondary);
        color: var(--secondary-text);
    }
    .categories b {
        opacity: 0.7;
        margin-left: 3px;
    }

    .website {
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        background-color: var(--primary-darker);
        opacity: 0.8;
    }

    .save {
        position: absolute;
        right: 3px;
        top: 3px;
        z-index: 2;
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 5px;
        border: 0;
        border-radius: 4px;
        background-color: rgb(0 0 0 / 0.7);
        color: white;
        font-size: 0.75em;
        cursor: pointer;
    }
    .save.saved {
        background-color: #1d7a3a;
    }

    /* icons */

    .icons {
        pointer-events: none;
        display: flex;
        flex-direction: column;
        position: absolute;
        left: 0;
        z-index: 1;
        font-size: 0.9em;

        height: 80%;
        flex-wrap: wrap;

        max-width: calc(100% - 21px);
    }
    .icons div {
        opacity: 0.9;
        display: flex;
    }
    .icons .button {
        background-color: rgb(0 0 0 / 0.6);
        pointer-events: all;
    }
    .icons span {
        pointer-events: all;
        background-color: rgb(0 0 0 / 0.6);
        padding: 3px;
        font-size: 0.75em;
        font-weight: bold;
        display: flex;
        align-items: center;
    }
</style>
