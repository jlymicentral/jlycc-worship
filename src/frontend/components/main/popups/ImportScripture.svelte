<script lang="ts">
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain, sendMain } from "../../../IPC/main"
    import { popupData, scriptures } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import T from "../../helpers/T.svelte"
    import BibleCatalog from "./BibleCatalog.svelte"
    import HRule from "../../input/HRule.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialMultiChoice from "../../inputs/MaterialMultiChoice.svelte"

    let importType: string = $popupData.importType || ""
    popupData.set({})
    const importTypes = [
        { id: "online", name: "Download", icon: "download" },
        { id: "local", name: translateText("cloud.local"), icon: "folder" } // scripture
    ]

    let localBibles: { path: string; name: string }[] = []
    $: if (importType === "local") getLocalBibles()
    async function getLocalBibles() {
        localBibles = (await requestMain(Main.READ_BIBLES_FOLDER)) || []
        const existingBibles = Object.values($scriptures).map((a) => a.name.replace(/\.fsb$/i, ""))
        // remove already existing
        localBibles = localBibles.filter((a) => !existingBibles.includes(a.name))
    }
    function importBible(path: string) {
        sendMain(Main.IMPORT_FILES, { id: "BIBLE", paths: [path] })
    }
</script>

{#if importType}
    <MaterialButton class="popup-back" icon="back" iconSize={1.3} title="actions.back" on:click={() => (importType = "")} />
{/if}

<<<<<<< HEAD
{#if importType === "api"}
    {#if error}
        <p style="white-space: normal;opacity: 0.85;">This online Bible is not available right now. Open Settings &gt; Scripture to download it from the My Worship catalog, or import a Bible file.</p>
    {:else}
        <div class="info">
            {translateText("captions.powered_by")} API.Bible & YouVersion
        </div>

        <MaterialTextInput label="main.search" id="scriptureApiSearchInput" value="" on:input={search} autofocus />

        <div class="list">
            {#if searchedRecommendedBibles.length}
                {#each searchedRecommendedBibles as bible}
                    <MaterialCheckbox label={bible.name} title="{bible.source === 'youversion' ? '[YouVersion] ' : ''}{bible.name}" data={bible.description} style={bible.source === "youversion" ? "border-left: 2px solid #4a3a30;" : bible.source === "api.bible" ? "border-left: 2px solid #253354;" : ""} checked={!!Object.values($scriptures).find((a) => a.id === bible.sourceKey)} on:change={() => toggleScripture(bible)} />
                {/each}

                {#if searchedBibles.length}
                    <hr />
                {/if}
            {/if}

            {#if bibles.length}
                {#if searchedBibles.length}
                    {#each searchedBibles as bible}
                        <MaterialCheckbox label={bible.name} title="{bible.source === 'youversion' ? '[YouVersion] ' : ''}{bible.name}" data={bible.description} style={bible.source === "youversion" ? "border-left: 2px solid #4a3a30;" : bible.source === "api.bible" ? "border-left: 2px solid #253354;" : ""} checked={!!Object.values($scriptures).find((a) => a.id === bible.sourceKey)} on:change={() => toggleScripture(bible)} />
                    {/each}
                {:else if !searchedRecommendedBibles.length}
                    <Center faded>
                        <T id="empty.search" />
                    </Center>
                {/if}
            {:else}
                <Center>
                    <Loader />
                </Center>
            {/if}
        </div>
    {/if}
=======
{#if importType === "online"}
    <BibleCatalog />
>>>>>>> feat/own-bibles
{:else if importType === "local"}
    {#if localBibles.length}
        <div class="existingBiblesList">
            {#each localBibles as localBible}
                <MaterialButton variant="outlined" icon="import" style="justify-content: left;" on:click={() => importBible(localBible.path)} white>
                    {localBible.name}
                </MaterialButton>
            {/each}
        </div>

        <HRule />
    {/if}

    <p style="font-size: 1.1em;"><T id="scripture.supported_formats" /></p>
    <ul style="list-style: inside;">
        <li>
            <span style="font-size: 0.9em;font-weight: bold;">XML</span>
            <span style="font-size: 0.8em;opacity: 0.8;margin-left: 10px;">Zefania/OSIS/Beblia/OpenSong</span>
        </li>
        <li>
            <span style="font-size: 0.9em;font-weight: bold;">JSON</span>
            <span style="font-size: 0.8em;opacity: 0.8;margin-left: 10px;">My Worship</span>
        </li>
    </ul>

    <p style="margin: 20px 0;opacity: 0.9;">Import Bible versions from local files.</p>

    <MaterialButton variant="outlined" icon="import" on:click={() => sendMain(Main.IMPORT, { channel: "BIBLE", format: { name: "Bible", extensions: ["xml", "xmm", "json", "fsb"] } })}>
        <T id="scripture.local" />
    </MaterialButton>
{:else}
    <MaterialMultiChoice options={importTypes} on:click={(e) => (importType = e.detail)} />
{/if}

<style>
    .existingBiblesList {
        display: flex;
        flex-direction: column;
        gap: 5px;
    }
</style>
