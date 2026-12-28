<script lang="ts">
    import { Main } from "../../../../types/IPC/Main"
    import { sendMain } from "../../../IPC/main"
    import MaterialButton from "../../../components/inputs/MaterialButton.svelte"
    import MaterialToggleSwitch from "../../../components/inputs/MaterialToggleSwitch.svelte"
    import Tip from "../../../components/main/Tip.svelte"
    import { convertText } from "../../../converters/txt"
    import { activePopup, ai, popupData, sttTempDisabled } from "../../../stores"
    import { formatImportedSongText, parseAiSongImportJson, type ImportedSong } from "../../../utils/aiJsonImport"
    import { newToast } from "../../../utils/common"
    import { translateText } from "../../../utils/language"
    import { openAiConnectSafely } from "../../llm/llmManager"
    import AutoScriptureOptions from "./AutoScriptureOptions.svelte"
    import STTOptions from "./STTOptions.svelte"

    $: isEnabled = $ai.enabled

    let importStatus = ""
    let importedSongs: ImportedSong[] = []
    let dragging = false
    let keyHelpOpen = false

    function updateValue(key: string, value: any) {
        ai.update((a) => {
            a[key] = value
            return a
        })

        if (key === "enabled" && value) {
            sttTempDisabled.set(false)
            popupData.set({ mode: "setup" })
            activePopup.set("ai_model_manager")
        }
    }

    async function handleJsonFile(file: File | undefined) {
        if (!file) return
        const text = await file.text()
        const result = parseAiSongImportJson(text)
        if (!result.ok || !result.songs) {
            importedSongs = []
            importStatus = result.error || "Invalid JSON."
            return
        }
        importedSongs = result.songs
        let savedCount = 0
        for (const song of result.songs) {
            convertText({
                name: song.title,
                category: "song",
                text: formatImportedSongText(song),
                noFormatting: true,
                open: false
            })
            savedCount += 1
        }
        const msg = `Imported ${savedCount} song${savedCount === 1 ? "" : "s"}`
        importStatus = `${msg} into Songs library (offline).`
        newToast(msg)
    }

    function onDrop(e: DragEvent) {
        e.preventDefault()
        dragging = false
        handleJsonFile(e.dataTransfer?.files?.[0])
    }
</script>

<div class="experimental">EXPERIMENTAL!</div>

<MaterialToggleSwitch label={translateText("actions.enable_specific", null, ["settings.ai"])} checked={isEnabled} on:change={(e) => updateValue("enabled", e.detail)} />

<div style="margin: 10px 0;">
    <MaterialButton variant="outlined" icon="ai" on:click={() => openAiConnectSafely()}>Connect AI (Google / OpenRouter / Claude / OpenAI)</MaterialButton>
</div>

<details class="key-help" bind:open={keyHelpOpen}>
    <summary>How to get your free key (Google AI Studio &amp; OpenRouter)</summary>
    {#if keyHelpOpen}
        <p><strong>Google AI Studio (Main):</strong> <button type="button" class="link-btn" aria-label="Open Google AI Studio" on:click={() => sendMain(Main.URL, "https://aistudio.google.com/api-keys")}>Open Google AI Studio</button></p>
        <ol>
            <li>Open the link in your browser and sign in with Google.</li>
            <li>Click Create API key (choose or create a project if asked).</li>
            <li>Copy the key, open Connect AI above, paste it, and click Test.</li>
        </ol>
        <p><strong>OpenRouter (Free Fallback):</strong> <button type="button" class="link-btn" aria-label="Open OpenRouter keys" on:click={() => sendMain(Main.URL, "https://openrouter.ai/workspaces/default/keys")}>Open OpenRouter keys</button></p>
        <ol>
            <li>Click Connect OpenRouter (or open the keys link) and sign in or create an account.</li>
            <li>Click Create Key, copy it, paste it in Connect AI, and click Test.</li>
        </ol>
    {/if}
</details>

<MaterialToggleSwitch label="Paid API key (enable Premium AI help)" checked={!!$ai.paidKeyEnabled} on:change={(e) => updateValue("paidKeyEnabled", e.detail)} />

{#if isEnabled}
    <MaterialToggleSwitch label="Show floating AI button" checked={!!$ai.showOrb} on:change={(e) => updateValue("showOrb", e.detail)} />

    <STTOptions />

    <AutoScriptureOptions />
{:else}
    <Tip type="info" value="ai.hint" top={20} />
    <Tip type="warning" value="ai.privacy_details" top={10} />
{/if}

<!-- Offline JSON Song Import Dropzone (no cloud calls unless user configures a key) -->
<div
    class="mw-dropzone"
    class:dragging
    role="region"
    aria-label="Song JSON Import"
    on:dragover={(e) => {
        e.preventDefault()
        dragging = true
    }}
    on:dragleave={() => (dragging = false)}
    on:drop={onDrop}
>
    <strong>Song Import JSON (Offline)</strong>
    <p>Drop a song JSON file here (<code>&#123; title, slides: [...] &#125;</code>) or select a file. No cloud call is made unless you add a key.</p>
    <input type="file" aria-label="Import settings from a JSON file" accept=".json,application/json" on:change={(e) => handleJsonFile(e.currentTarget.files?.[0])} />
    {#if importStatus}
        <div class="status">{importStatus}</div>
    {/if}
    {#if importedSongs.length}
        <ul class="song-list">
            {#each importedSongs.slice(0, 5) as song}
                <li>{song.title} ({song.slides.length} slides)</li>
            {/each}
        </ul>
    {/if}
</div>

<style>
    .experimental {
        color: red;
        text-align: center;
        font-weight: bold;
        margin-bottom: 20px;
    }

    .mw-dropzone {
        margin-top: 18px;
        padding: 14px;
        border: 2px dashed var(--primary-lighter);
        border-radius: 6px;
        background: var(--primary-darker);
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12.5px;
    }
    .mw-dropzone.dragging {
        border-color: var(--secondary);
    }
    .mw-dropzone p {
        margin: 0;
        opacity: 0.8;
    }
    .status {
        margin-top: 4px;
        font-weight: 500;
    }
    .song-list {
        margin: 4px 0 0 18px;
        padding: 0;
        font-size: 12px;
        opacity: 0.9;
    }
    .key-help {
        margin: 8px 0 12px;
        padding: 8px 10px;
        border: 1px solid var(--primary-lighter);
        border-radius: 6px;
        background: var(--primary-darker);
        font-size: 12px;
    }
    .key-help summary { cursor: pointer; font-weight: 600; }
    .key-help p { margin: 8px 0 4px; white-space: normal; }
    .key-help ol { margin: 0 0 6px 18px; padding: 0; line-height: 1.45; }
    .key-help li { white-space: normal; }
    .link-btn {
        background: transparent;
        border: none;
        color: var(--secondary);
        text-decoration: underline;
        font: inherit;
        cursor: pointer;
        padding: 0 4px;
    }
</style>
