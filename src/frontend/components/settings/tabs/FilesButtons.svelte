<script lang="ts">
    import { activePopup, outputs } from "../../../stores"
    import { save } from "../../../utils/save"
    import { splitLibrary, undoSplitLibrary } from "../../../utils/twoLinesLibrary"
    import Icon from "../../helpers/Icon.svelte"
    import T from "../../helpers/T.svelte"
    import InputRow from "../../input/InputRow.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"

    // disable if currently Live streaming
    $: isLive = Object.values($outputs).some((out) => out?.rtmpData?.streaming || out?.webrtcData?.streaming)

    function backup() {
        save(false, { backup: true })
    }
</script>

<InputRow>
    <MaterialButton style="flex: 1;font-size: 1.1em;padding: 20px !important;" title="settings.backup_info" on:click={backup}>
        <Icon id="export" size={1.3} />
        <p><T id="settings.backup_all" /></p>
    </MaterialButton>
    <MaterialButton style="flex: 1;font-size: 1.1em;padding: 20px !important;" disabled={isLive} on:click={() => activePopup.set("restore")}>
        <Icon id="import" size={1.3} />
        <p><T id="settings.restore" /></p>
    </MaterialButton>
</InputRow>

<InputRow>
    <MaterialButton style="flex: 1;padding: 12px !important;" disabled={isLive} on:click={splitLibrary}>
        <Icon id="slide" size={1.3} />
        <p>Split songs to 2 lines</p>
    </MaterialButton>
    <MaterialButton style="flex: 1;padding: 12px !important;" disabled={isLive} on:click={undoSplitLibrary}>
        <Icon id="reset" size={1.3} />
        <p>Undo 2-line split</p>
    </MaterialButton>
</InputRow>
