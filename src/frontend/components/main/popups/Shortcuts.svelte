<script>
    import { os, special } from "../../../stores"
    import { currentKey, readKeymap } from "../../../utils/keymap"
    import { keyLabel } from "../../../utils/keytips"
    import { translateText } from "../../../utils/language"
    import HRule from "../../input/HRule.svelte"

    const shortcuts = {
        "actions.selectAll": "Ctrl+A",
        "edit._title_bold": "Ctrl+B",
        "actions.copy": "Ctrl+C",
        "actions.duplicate": "Ctrl+D",
        "actions.toggle_drawer": "Ctrl+D",
        "actions.export": "Ctrl+E",
        "main.search": "Ctrl+F",
        "actions.find_replace": "Ctrl+F", // only in editor
        "main.quick_search": "Ctrl+G",
        "popup.history": "Ctrl+H",
        "edit._title_italic": "Ctrl+I",
        "actions.import": "Ctrl+I",
        "preview._lock": "Ctrl+L",
        "actions.mute": "Ctrl+M",
        "new.create": "Ctrl+N",
        "actions.toggle_output_windows": "Ctrl+O",
        "preview._update": "Ctrl+R",
        "actions.save": "Ctrl+S",
        "actions.toggle_panels": "Ctrl+T",
        "edit._title_underline": "Ctrl+U",
        "actions.paste": "Ctrl+V",
        "actions.cut": "Ctrl+X",
        "actions.redo": "Ctrl+Y", // or Ctrl+Shift+Z
        "actions.undo": "Ctrl+Z",
        "popup.shortcuts": "Ctrl+/",

        shift: "SEPARATOR",

        "actions.focus_mode": "Ctrl+`",
        "show.change_view": "Ctrl+,",

        "Show Import from Clipboard": "Ctrl+]",

        "actions.cut_in_half": "Ctrl+\\",

        clear: "SEPARATOR",

        "actions.remove_selection": "Esc",
        "clear.all": "Esc",
        "clear.background": "F1",
        "actions.rename": "F2",
        "clear.slide": "F2",
        "clear.overlays": "F3",
        "clear.audio": "F4",
        // F11 does not mean fullscreen on macOS (shortcuts.ts)
        ...($os.platform === "darwin" ? {} : { "actions.fullscreen": "F11" }),

        num: "SEPARATOR",

        // arrow keys, space, tabs, enter, ...
        "actions.change_tab": "Alt+1-5",
        "Go Live": "Alt+L",
        "Black screens": "Alt+B",
        "Clear slide / show again": "Alt+C",
        "Group, slide or action shortcut": "Alt+letter",
        "Previous slide of a group": "Alt+Shift+letter",
        "Slide by number (when turned on)": "Alt+number",
        "Bible verse / Live Sermon suggestion": "Alt+1-9",
        "actions.change_drawer_tab": "Ctrl+1-8",
        "actions.change_slide": "← / →",
        "actions.change_project_item": "↑ / ↓",
        "actions.change_drawer_item": "Ctrl+← / →",
        "actions.change_drawer_category": "Ctrl+↑ / ↓",

        "tabs.search_tip": "SEPARATOR",

        "context.addToProject": "Enter",
        "media.play": "Ctrl+Enter"
    }

    // rows that follow the user's keys (text formatting keys are fixed)
    $: map = readKeymap($special.keymap)
    function bound(id, shortcut) {
        const resolved = id.startsWith("edit._title") ? shortcut : currentKey(shortcut, map)
        return keyLabel(resolved, $os.platform === "darwin")
    }
</script>

<main>
    {#each Object.entries(shortcuts) as [id, shortcut]}
        {#if shortcut === "SEPARATOR"}
            <HRule title={id.includes(".") ? translateText(id) : ""} />
        {:else}
            <div>
                <p>{translateText(id)}</p>
                <span class="shortcut">{map && bound(id, shortcut)}</span>
            </div>
        {/if}
    {/each}
</main>

<style>
    main {
        display: flex;
        flex-direction: column;
        gap: 5px;
    }

    main div {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
        padding-inline-start: 10px;
    }
    main div:nth-child(odd) {
        background-color: rgb(0 0 20 / 0.08);
    }

    .shortcut {
        background-color: var(--primary-darker);
        border: 2px solid var(--primary-lighter);
        border-radius: 3px;

        font-size: 0.9em;
        text-align: center;

        padding: 4px 10px;
        min-width: 160px;
    }
</style>
