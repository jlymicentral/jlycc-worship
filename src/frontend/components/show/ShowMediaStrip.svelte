<script lang="ts">
    import { activePopup, outLocked } from "../../stores"
    import { clearBackground } from "../output/clear"
    import { setOutput } from "../helpers/output"

    let collapsed = false
    let selectedId = "dusk"

    const swatches = [
        { id: "black", name: "Black", bg: "#060709" },
        { id: "midnight", name: "Midnight", bg: "linear-gradient(160deg,#0c1c3d,#080d1d)" },
        { id: "plum", name: "Plum", bg: "linear-gradient(160deg,#3d1239,#140818)" },
        { id: "forest", name: "Forest", bg: "linear-gradient(160deg,#0f3524,#081410)" },
        { id: "dusk", name: "Dusk", bg: "linear-gradient(160deg,#1c2a5e,#3c1659)" },
        { id: "candle", name: "Candle", bg: "radial-gradient(circle at 50% 45%,#6e4c1e,#140f08)" },
        { id: "morning", name: "Morning", bg: "linear-gradient(180deg,#183a63,#3e6487)" },
        { id: "slate", name: "Slate", bg: "linear-gradient(160deg,#34384a,#5a4b6b)" }
    ]

    function applyColor(s: { id: string; bg: string }) {
        if ($outLocked) return
        selectedId = s.id
        setOutput("background", { type: "color", path: s.bg })
    }

    function handleClear() {
        if ($outLocked) return
        selectedId = ""
        clearBackground()
    }
</script>

<section class="media-strip" class:collapsed aria-label="Quick media strip">
    <div class="strip-bar">
        <div class="strip-left">
            <span class="strip-title">Media</span>
            <button type="button" class="pill clear" disabled={$outLocked} on:click={handleClear}>Clear</button>
            <button type="button" class="pill" on:click={() => activePopup.set("import")}>+ Import</button>
        </div>
        <button type="button" class="pill" on:click={() => (collapsed = !collapsed)}>{collapsed ? "Show strip" : "Hide"}</button>
    </div>

    {#if !collapsed}
        <div class="swatches">
            {#each swatches as s}
                <button type="button" class="swatch" class:selected={selectedId === s.id} style="background: {s.bg};" disabled={$outLocked} on:click={() => applyColor(s)}>
                    <span>{s.name}</span>
                </button>
            {/each}
        </div>
    {/if}
</section>

<style>
    .media-strip {
        border-top: 1px solid var(--line, #2a2e37);
        background: var(--primary-darker, #101217);
        padding: 7px 12px 9px;
        display: flex;
        flex-direction: column;
        gap: 7px;
        flex-shrink: 0;
    }
    .strip-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .strip-left {
        display: flex;
        align-items: center;
        gap: 6px;
    }
    .strip-title {
        font-size: 12px;
        font-weight: 700;
        margin-right: 4px;
    }
    .pill {
        height: 24px;
        padding: 0 9px;
        border-radius: 999px;
        border: 1px solid var(--line, #2a2e37);
        background: var(--primary, #181b21);
        color: var(--text);
        font: inherit;
        font-size: 11px;
        cursor: pointer;
    }
    .pill.clear {
        border-color: rgba(229, 72, 50, 0.6);
        color: #f08878;
    }
    .swatches {
        display: grid;
        grid-template-columns: repeat(8, minmax(0, 1fr));
        gap: 6px;
    }
    .swatch {
        aspect-ratio: 1920 / 822;
        border-radius: 5px;
        border: 1px solid var(--line, #2a2e37);
        display: flex;
        align-items: flex-end;
        padding: 3px 6px;
        font: inherit;
        font-size: 10.5px;
        color: #eef0f4;
        cursor: pointer;
        overflow: hidden;
    }
    .swatch.selected {
        border: 2px solid var(--secondary, #e04a32);
    }
</style>
