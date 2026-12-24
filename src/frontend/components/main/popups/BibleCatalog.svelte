<script lang="ts">
    import { onMount } from "svelte"
    import type { CatalogBible } from "../../../../types/BibleCatalog"
    import { Main } from "../../../../types/IPC/Main"
    import { setActiveScripture } from "../../../converters/bible"
    import { requestMain } from "../../../IPC/main"
    import { mediaDownloads, notFound, scriptures, special } from "../../../stores"
    import { addDownloadedBible } from "../../drawer/bible/scripture"
    import Icon from "../../helpers/Icon.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import Center from "../../system/Center.svelte"
    import Loader from "../Loader.svelte"

    const DOWNLOAD_TIMEOUT = 30 * 60 * 1000 // the main process stops a stalled download much earlier

    let bibles: CatalogBible[] | null = null
    let error = ""
    let errors: { [id: string]: string } = {}

    onMount(loadCatalog)
    async function loadCatalog() {
        bibles = null
        error = ""
        const result = await requestMain(Main.BIBLE_CATALOG, { url: $special.biblesUrl }, undefined, 60 * 1000)
        error = result?.error || (result?.bibles ? "" : "The Bible catalog did not answer. Please retry.")
        bibles = result?.bibles || []
    }

    async function download(bible: CatalogBible) {
        errors[bible.id] = ""
        const result = await requestMain(Main.BIBLE_DOWNLOAD, { bible, url: $special.biblesUrl }, undefined, DOWNLOAD_TIMEOUT)

        if (!result?.name) {
            errors[bible.id] = result?.error || "The download did not finish. Please retry."
            return
        }
        addDownloadedBible(bible, result.name)
        setActiveScripture(bible.id)
    }
</script>

{#if error}
    <Center padding={20}>
        <p class="error" role="alert">{error}</p>
        <MaterialButton variant="outlined" icon="refresh" on:click={loadCatalog}>Retry</MaterialButton>
    </Center>
{:else if !bibles}
    <Center padding={20}><Loader /></Center>
{:else}
    <p class="info">Downloaded Bibles work without internet.</p>
    <div class="list">
        {#each bibles as bible (bible.id)}
            {@const installed = !!$scriptures[bible.id] && !$scriptures[bible.id].api && !$notFound.bible.includes(bible.id)}
            {@const progress = $mediaDownloads.get(`bible:${bible.id}`)}
            {@const percent = progress ? Math.round((progress.progress / progress.total) * 100) : 0}
            <div class="bible" data-id={bible.id}>
                <div class="details">
                    <strong>{bible.name}</strong>
                    <span class="meta">
                        {bible.language} · {bible.abbreviation} · {bible.year} · {(bible.size / 1024 / 1024).toFixed(1)} MB
                        <span class="badge" title={bible.copyright}>{bible.license}</span>
                    </span>
                    {#if bible.copyright !== bible.license}<span class="meta">{bible.copyright}</span>{/if}
                    {#if errors[bible.id]}<span class="error" role="alert">{errors[bible.id]}</span>{/if}
                </div>

                {#if progress?.status === "downloading"}
                    <div class="progress" role="progressbar" aria-label={bible.name} aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent}>
                        <div class="fill" style="width: {percent}%;" />
                        <span>{percent}%</span>
                    </div>
                {:else if installed}
                    <span class="installed"><Icon id="check" /> Installed</span>
                {:else}
                    <MaterialButton variant="outlined" icon={errors[bible.id] ? "refresh" : "download"} title="Download {bible.name}" on:click={() => download(bible)}>{errors[bible.id] ? "Retry" : "Download"}</MaterialButton>
                {/if}
            </div>
        {:else}
            <Center faded>This catalog is empty.</Center>
        {/each}
    </div>
{/if}

<style>
    .info {
        opacity: 0.7;
        font-size: 0.9em;
        margin-bottom: 10px;
    }

    .list {
        display: flex;
        flex-direction: column;
        max-height: 55vh;
        overflow: auto;
        background-color: var(--primary-darker);
        border-radius: 8px;
    }

    .bible {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding: 10px 16px;
    }
    .bible:not(:last-child) {
        border-bottom: 1px solid var(--primary-lighter);
    }

    .details {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
    }

    .meta {
        font-size: 0.8em;
        opacity: 0.8;
        white-space: normal;
    }

    .badge {
        margin-left: 6px;
        padding: 1px 8px;
        border-radius: 10px;
        background-color: var(--primary-lighter);
    }

    .error {
        color: #ff8f8f;
        font-size: 0.9em;
        white-space: normal;
    }
    p.error {
        margin-bottom: 12px;
    }

    .progress {
        position: relative;
        flex-shrink: 0;
        width: 110px;
        height: 26px;
        border-radius: 6px;
        overflow: hidden;
        background-color: var(--primary-darkest);
    }
    .progress .fill {
        height: 100%;
        background-color: var(--secondary);
        opacity: 0.6;
    }
    .progress span {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 0.85em;
    }

    .installed {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
        opacity: 0.8;
    }
</style>
