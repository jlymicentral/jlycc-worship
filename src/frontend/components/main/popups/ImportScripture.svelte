<script lang="ts">
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain, sendMain } from "../../../IPC/main"
    import { popupData, scriptures } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import T from "../../helpers/T.svelte"
    import BibleCatalog from "./BibleCatalog.svelte"
    import ApiBibleKeyCard from "./ApiBibleKeyCard.svelte"
    import HRule from "../../input/HRule.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialMultiChoice from "../../inputs/MaterialMultiChoice.svelte"

    let importType: string = $popupData.importType || ""
    popupData.set({})
    const importTypes = [
        { id: "online", name: "Download", icon: "download" },
        { id: "api_bible", name: "Online Bibles", icon: "cloud" },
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

{#if importType === "online"}
    <BibleCatalog />
{:else if importType === "api_bible"}
    <ApiBibleKeyCard />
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
