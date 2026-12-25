<script lang="ts">
    import { onMount } from "svelte"
    import type { TabsObj } from "../../../types/Tabs"
    import { activeEdit, activePage, activePopup, activeShow, cloudUsers, drawer, drawerOpenedInEdit, editMode, focusMode, popupData, refreshEditSlide, selected, showsCache, slideNotesActive, special, templates } from "../../stores"
    import { isActiveShowInUseByCloudUser } from "../../utils/cloudSync"
    import { getAccess } from "../../utils/profile"
    import Icon from "../helpers/Icon.svelte"
    import { getLayoutRef } from "../helpers/show"
    import FloatingInputs from "../input/FloatingInputs.svelte"
    import MaterialButton from "../inputs/MaterialButton.svelte"
    import Splash from "../main/Splash.svelte"
    import Tabs from "../main/Tabs.svelte"
    import TextEditor from "../show/TextEditor.svelte"
    import AudioEditor from "./editors/AudioEditor.svelte"
    import CameraEditor from "./editors/CameraEditor.svelte"
    import EffectEditor from "./editors/EffectEditor.svelte"
    import MediaEditor from "./editors/MediaEditor.svelte"
    import OverlayEditor from "./editors/OverlayEditor.svelte"
    import SceneEditor from "./editors/SceneEditor.svelte"
    import SlideEditor from "./editors/SlideEditor.svelte"
    import TemplateEditor from "./editors/TemplateEditor.svelte"
    import { clone } from "../helpers/array"
    import { history } from "../helpers/history"
    import EwEditorModal from "./EwEditorModal.svelte"
    import ItemAddMenu from "./ItemAddMenu.svelte"
    import { addItem } from "./scripts/itemHelpers"
    import { translateText } from "../../utils/language"
    import { getSlideChords } from "./scripts/chords"
    import { getSlideText } from "./scripts/textStyle"

    $: currentShowId = $activeShow?.id || $activeEdit.showId || ""
    $: currentShow = $showsCache[currentShowId]
    $: ref = getLayoutRef(currentShowId, currentShow)
    $: Slide = currentShow?.slides && $activeEdit.slide != null ? currentShow.slides[ref[$activeEdit.slide]?.id] : null

    $: profile = getAccess("shows")
    $: isLocked = currentShow?.locked || Slide?.locked || profile.global === "read" || profile[currentShow?.category || ""] === "read"

    $: chordCount = Slide ? getSlideChords(Slide).length : 0

    // no need to add chords on scripture/events
    $: chordsHidden = !!currentShow?.reference?.type
    $: chordsDisabled = !Slide || isLocked || (chordCount < 1 && !getSlideText(Slide))

    $: if ($editMode === "chords" && (chordsHidden || chordsDisabled)) editMode.set("default")

    $: if ($refreshEditSlide) {
        setTimeout(() => refreshEditSlide.set(false), 100)
    }

    // TODO: could add more tabs, like to edit slide layers (like background media)
    $: editTabs = {
        default: { name: "tools.slide", icon: "slide" }, // example.default
        ...(!chordsHidden && { chords: { name: "edit.chords", icon: "chords", data: chordCount > 0 ? chordCount : undefined, disabled: chordsDisabled } }),
        text_edit: { name: "show.text", tooltip: "show.text [Ctrl+J]", icon: "text_edit" }
    } as TabsObj

    onMount(() => {
        // close drawer
        if (!$drawerOpenedInEdit) {
            const minHeight = 40
            if ($drawer.height > minHeight) drawer.set({ height: minHeight, stored: $drawer.height, autoclosed: true })
        }

        // mainly for overlay preview
        const isOverlay = $activeShow?.type === "overlay" || $activeEdit?.type === "overlay"
        if ($activeShow?.id && ($activeShow.type || "show") !== "show" && (!isOverlay ? !$activeEdit.id || $activeEdit.type === $activeShow.type : !$activeEdit.id)) {
            activeEdit.set({ id: $activeShow.id, type: $activeShow.type, items: [] } as any)
        }
    })

    let hideCloudConflict = false
    let ewZoom = 100
    let songSnapshot: any = null
    let themeSnapshot: any = null

    $: if (currentShow && !songSnapshot && $activeEdit.slide !== undefined) {
        songSnapshot = clone(currentShow)
    }
    $: if ($activeEdit.type === "template" && $activeEdit.id && !themeSnapshot && $templates[$activeEdit.id]) {
        themeSnapshot = clone($templates[$activeEdit.id])
    }

    $: ewSections =
        $activeEdit.type === "template"
            ? [{ index: 0, label: "Master", preview: $templates[$activeEdit.id || ""]?.name || "" }]
            : ref.map((r: any, idx: number) => {
                  const s = currentShow?.slides?.[r.id]
                  return { index: idx, label: s?.group || `Slide ${idx + 1}`, preview: s ? getSlideText(s).replace(/\s+/g, " ").slice(0, 48) : "" }
              })

    function handleEwMeta(e: CustomEvent<{ title: string; author: string; copyright: string }>) {
        const { title, author, copyright } = e.detail
        if ($activeEdit.type === "template" && $activeEdit.id) {
            history({ id: "UPDATE", newData: { data: title, key: "name" }, oldData: { id: $activeEdit.id }, location: { page: "edit", id: "template" } })
            return
        }
        if (currentShowId) {
            showsCache.update((a) => {
                if (!a[currentShowId]) return a
                a[currentShowId].name = title
                a[currentShowId].meta = { ...(a[currentShowId].meta || {}), author, copyright }
                return a
            })
        }
    }

    function handleEwTool(e: CustomEvent<string>) {
        const template = $activeEdit.type === "template"
        if (e.detail === "text") {
            if (template) addItem("text", null, {}, translateText("example.text"))
            else editMode.set("text_edit")
        } else if (e.detail === "media") {
            editMode.set("default")
            addItem("media")
        } else if (e.detail === "animate") {
            // the selected boxes' transition, else the slide's (a theme: the general one)
            if ($activeEdit.items.length) popupData.set({ action: "transition" })
            else if (!template) selected.set({ id: "slide", data: [{ index: $activeEdit.slide }] })
            activePopup.set("transition")
        }
    }

    function handleEwLeftTab(e: CustomEvent<"words" | "slides">) {
        editMode.set(e.detail === "words" ? "text_edit" : "default")
    }

    function handleEwSelectSection(e: CustomEvent<number>) {
        if ($activeEdit.type === "template") return
        activeEdit.update((a) => ({ ...a, slide: e.detail, items: [] }))
    }

    function closeEwModal() {
        songSnapshot = null
        themeSnapshot = null
        activePage.set("show")
    }

    function cancelEwModal() {
        if ($activeEdit.type === "template" && $activeEdit.id && themeSnapshot) {
            templates.update((a) => {
                a[$activeEdit.id!] = themeSnapshot
                return a
            })
        } else if (currentShowId && songSnapshot) {
            showsCache.update((a) => {
                a[currentShowId] = songSnapshot
                return a
            })
        }
        closeEwModal()
    }
</script>

<div class="editor">
    {#key $refreshEditSlide}
        {#if $activeEdit.type === "overlay"}
            <OverlayEditor />

            <ItemAddMenu />
        {:else if $activeEdit.type === "template"}
            <EwEditorModal
                kind="theme"
                title={$templates[$activeEdit.id || ""]?.name || "Untitled"}
                sections={ewSections}
                bind:zoom={ewZoom}
                on:metaChange={handleEwMeta}
                on:tool={handleEwTool}
                on:leftTab={handleEwLeftTab}
                on:selectSection={handleEwSelectSection}
                on:ok={closeEwModal}
                on:cancel={cancelEwModal}
            >
                <TemplateEditor />
                <ItemAddMenu />
            </EwEditorModal>
        {:else if $activeEdit.type === "scene"}
            <SceneEditor />
        {:else if $activeEdit.type === "effect"}
            <EffectEditor />

            <FloatingInputs gradient style="width: 50px;height: 50px;border: none;">
                <MaterialButton
                    class="addButton"
                    title="edit.add_items"
                    style="width: 50px;height: 50px;"
                    on:click={() => {
                        activePopup.set("effect_items")
                        // const currentEffect = $effects[$activeEdit.id || ""] || {}
                        // const nextIndex = currentEffect?.items?.length || 0
                        // if (!openedMenus[nextIndex]) openedMenus[nextIndex] = true
                    }}
                >
                    <Icon id="add" size={1.5} white />
                </MaterialButton>
            </FloatingInputs>
        {:else if $activeEdit.type === "media"}
            <MediaEditor />
        {:else if $activeEdit.type === "camera"}
            {#key $activeEdit.id}
                <CameraEditor />
            {/key}
        {:else if $activeEdit.type === "audio"}
            <AudioEditor />
        {:else if $activeEdit.slide !== undefined}
            <EwEditorModal
                kind="song"
                title={currentShow?.name || "Untitled"}
                author={currentShow?.meta?.author || ""}
                copyright={currentShow?.meta?.copyright || ""}
                sections={ewSections}
                activeSection={$activeEdit.slide ?? 0}
                activeLeftTab={$editMode === "text_edit" ? "words" : "slides"}
                bind:zoom={ewZoom}
                on:metaChange={handleEwMeta}
                on:tool={handleEwTool}
                on:leftTab={handleEwLeftTab}
                on:selectSection={handleEwSelectSection}
                on:ok={closeEwModal}
                on:cancel={cancelEwModal}
            >
                {#if !hideCloudConflict && isActiveShowInUseByCloudUser({ $activeShow, $cloudUsers })}
                    <div class="darken">
                        <p style="text-align: center;font-size: 1.5em;display: block;background-color: black;padding: 10px;border-radius: 4px;">
                            Currently in use on another computer!<br />
                            <MaterialButton variant="outlined" icon="check" on:click={() => (hideCloudConflict = true)} />
                        </p>
                    </div>
                {/if}

                <div class="content">
                    {#if $editMode === "text_edit" && !$focusMode}
                        <TextEditor currentShow={$showsCache[$activeShow?.id || ""]} />
                    {:else}
                        <SlideEditor />

                        {#if $editMode === "default" && !$slideNotesActive && !$special.slideTimelineActive && !$focusMode}
                            <ItemAddMenu {isLocked} />
                        {/if}
                    {/if}
                </div>
            </EwEditorModal>
        {:else}
            <Splash />
        {/if}
    {/key}
</div>

<style>
    .editor {
        position: relative;
        height: 100%;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }

    .content {
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
    }

    .darken {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;

        background-color: rgba(0, 0, 0, 0.5);

        display: flex;
        align-items: center;
        justify-content: center;

        z-index: 200;
    }
</style>
