<script lang="ts">
    import { activePopup, outLocked, outputs, popupData } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { encodeFilePath } from "../../helpers/media"
    import { getAllActiveOutputs } from "../../helpers/output"
    import MaterialButton from "../../inputs/MaterialButton.svelte"

    const { path, type, show } = $popupData

    let failed = false
    let onScreen = false
    $: if ($outputs) onScreen = getAllActiveOutputs().some((a) => (a.out?.background?.path || a.out?.background?.id) === path)

    function toggle() {
        show()
        activePopup.set(null)
    }
</script>

{#if failed}
    <p role="alert">This file could not be played.</p>
{:else if type === "video"}
    <!-- svelte-ignore a11y-media-has-caption -->
    <video src={encodeFilePath(path)} controls autoplay muted loop playsinline on:error={() => (failed = true)} />
{:else}
    <img src={encodeFilePath(path)} alt={$popupData.popupTitle} on:error={() => (failed = true)} />
{/if}

<MaterialButton variant="contained" style="margin-top: 15px;" disabled={$outLocked} on:click={toggle}>
    {onScreen ? translateText("clear.general") : "Show on screen"}
</MaterialButton>

<style>
    video,
    img {
        width: 100%;
        max-height: 60vh;
        object-fit: contain;
        background: #000;
    }
</style>
