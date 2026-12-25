<script lang="ts">
    import { autoFireEnabled } from "../../../utils/autoFire"
    import { updateReadyText } from "../../../../electron/updateLogic"
    import { Main } from "../../../../types/IPC/Main"
    import { sendMain } from "../../../IPC/main"
    import { autoUpdate, autoUpdateConsent, dictionary, fullColors, groups, labelsDisabled, language, special, timeFormat } from "../../../stores"
    import { listenUpdateStatus, updateStatus } from "../../../utils/updateStatus"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import { getLanguageList, setLanguage, translateText } from "../../../utils/language"
    import { isGroupHidden } from "../../../utils/profile"
    import { sortByName } from "../../helpers/array"
    import Title from "../../input/Title.svelte"
    import { DEFAULT_QUICK_MESSAGES, AUTO_CLEAR_OPTIONS } from "../../chat/quickMessageTimer"
    import { clampFadeMs, FAIL_SAFE_FADE_DEFAULT, FAIL_SAFE_FADE_MAX } from "../../output/failSafe"
    import { imageExtensions } from "../../../values/extensions"
    import MaterialDropdown from "../../inputs/MaterialDropdown.svelte"
    import MaterialFilePicker from "../../inputs/MaterialFilePicker.svelte"
    import MaterialNumberInput from "../../inputs/MaterialNumberInput.svelte"
    import MaterialTextarea from "../../inputs/MaterialTextarea.svelte"
    import MaterialPopupButton from "../../inputs/MaterialPopupButton.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"

    function updateSpecial(value: any, key: string, allowEmpty = false) {
        special.update((a) => {
            if (!allowEmpty && !value) delete a[key]
            else a[key] = value

            return a
        })
    }

    function updateFailSafe(key: "logo" | "fadeMs", value: any) {
        special.update((a) => {
            a.failSafe = { ...(a.failSafe || {}), [key]: value }
            return a
        })
    }

    /////

    // WIP set calendar starting day
    // WIP change date format (DD.MM.YYYY, YYYY-MM-DD)

    listenUpdateStatus()
    function toggleAutoUpdate(value: boolean) {
        autoUpdate.set(value)
        sendMain(Main.AUTO_UPDATE_ENABLED, value)
    }
    function toggleAutoUpdateConsent(value: boolean) {
        autoUpdateConsent.set(value)
        sendMain(Main.AUTO_UPDATE_CONSENT, value)
    }
    const updateLabels = { idle: "", checking: "Checking for updates...", available: "Downloading", downloaded: "", error: "" }
    $: updateLabel = $updateStatus.state === "available" && $updateStatus.url ? "New version available" : updateLabels[$updateStatus.state]
    $: updateText = $updateStatus.state === "error" ? $updateStatus.message || "" : $updateStatus.state === "downloaded" ? updateReadyText($updateStatus.version, $autoUpdateConsent) : `${updateLabel}${$updateStatus.version ? ` v${$updateStatus.version}` : ""}`

    $: groupsString = updateGroups($groups, $dictionary)
    function updateGroups(groups: any, _updater: any) {
        const groupsList: { label: string; color: string }[] = []
        Object.entries(groups).forEach(([id, a]: [string, any]) => {
            if (isGroupHidden(id)) return
            groupsList.push({ label: a.default ? translateText(`groups.${a.name}`) || a.name : a.name, color: a.color })
        })

        const strings: string[] = []
        sortByName(groupsList, "label").forEach((a) => {
            if (a.label) strings.push(`<span style="color: ${a.color};">${a.label}</span>`)
        })

        return strings.join(`<span style="opacity: 0.4;"> | </span>`)
    }
</script>

<MaterialDropdown label="settings.language" value={$language} options={getLanguageList()} on:change={(e) => setLanguage(e.detail)} flags />
<MaterialToggleSwitch label="settings.use24hClock" checked={$timeFormat === "24"} on:change={(e) => timeFormat.set(e.detail ? "24" : "12")} />
<MaterialToggleSwitch label="settings.disable_labels" checked={$labelsDisabled} defaultValue={false} on:change={(e) => labelsDisabled.set(e.detail)} />
<MaterialToggleSwitch label="settings.full_colors" checked={$fullColors} defaultValue={false} on:change={(e) => fullColors.set(e.detail)} />

<MaterialToggleSwitch label="Auto Fire: a clicked song or Bible verse goes live at once" checked={autoFireEnabled($special)} defaultValue={true} on:change={(e) => updateSpecial(e.detail, "autoFire", true)} />
<MaterialToggleSwitch label="Verse of the day" checked={$special.votd !== false} defaultValue={true} on:change={(e) => updateSpecial(e.detail, "votd", true)} />

<!-- FAIL-SAFE LOGO (F8) -->
<Title label="Fail-safe logo" icon="shield" />
<MaterialFilePicker label="Fail-safe logo picture" value={$special.failSafe?.logo} filter={{ name: "Images", extensions: imageExtensions }} on:change={(e) => updateFailSafe("logo", e.detail)} allowEmpty />
<MaterialNumberInput label="Fade time (ms)" value={clampFadeMs($special.failSafe?.fadeMs)} defaultValue={FAIL_SAFE_FADE_DEFAULT} min={0} max={FAIL_SAFE_FADE_MAX} step={50} on:change={(e) => updateFailSafe("fadeMs", clampFadeMs(e.detail))} />

<!-- STAGE QUICK MESSAGES -->
<Title label="Stage messages" icon="message" />
<MaterialTextarea label="Quick messages (one per line)" value={$special.quickMessages ?? DEFAULT_QUICK_MESSAGES.join("\n")} rows={6} on:change={(e) => updateSpecial(e.detail, "quickMessages")} />
<MaterialDropdown label="Clear message after" value={$special.quickMessageClear || "never"} options={AUTO_CLEAR_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} on:change={(e) => updateSpecial(e.detail, "quickMessageClear")} />
<MaterialToggleSwitch label="Flash message on stage screens" checked={!!$special.quickMessageFlash} defaultValue={false} on:change={(e) => updateSpecial(e.detail, "quickMessageFlash")} />

<!-- UPDATES -->
<Title label="Updates" icon="download" />
<MaterialToggleSwitch label="Automatic updates" checked={$autoUpdate} defaultValue={true} on:change={(e) => toggleAutoUpdate(e.detail)} />
<MaterialToggleSwitch label="Install updates automatically" checked={$autoUpdateConsent} defaultValue={false} on:change={(e) => toggleAutoUpdateConsent(e.detail)} />
<MaterialButton variant="outlined" icon="refresh" disabled={!$autoUpdate || $updateStatus.state === "checking" || ($updateStatus.state === "available" && !$updateStatus.url)} on:click={() => sendMain(Main.AUTO_UPDATE)}>Check for updates</MaterialButton>
{#if updateText}
    <div style="font-size: 0.8em;opacity: 0.8;margin-top: 4px;">{updateText}</div>
{/if}

<!-- SLIDES -->

<!-- info.slides -->
<Title label="tools.slide" icon="slide" />

<MaterialPopupButton label={translateText("popup.manage_groups", $dictionary)} name={groupsString} value={groupsString ? "." : ""} popupId="manage_groups" icon="groups" />

<!-- shortcuts: -->
<MaterialToggleSwitch label="settings.next_item_on_last_slide" checked={$special.nextItemOnLastSlide !== false} defaultValue={true} on:change={(e) => updateSpecial(e.detail, "nextItemOnLastSlide", true)} />
<MaterialToggleSwitch label="settings.slide_number_keys" checked={$special.numberKeys} defaultValue={false} on:change={(e) => updateSpecial(e.detail, "numberKeys")} />
<MaterialToggleSwitch label="settings.auto_shortcut_first_letter" checked={$special.autoLetterShortcut} defaultValue={false} on:change={(e) => updateSpecial(e.detail, "autoLetterShortcut")} />

<!-- when disabled: no ./F2 to clear, F5 clears slide timer instead of next slide, no PageUp/PageDown/Home/End for slide navigation -->
<!-- <Checkbox checked={$special.disablePresenterControllerKeys} on:change={(e) => updateSpecial(e.target.checked, "disablePresenterControllerKeys")} /> -->
