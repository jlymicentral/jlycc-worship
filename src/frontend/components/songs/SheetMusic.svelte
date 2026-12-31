<script lang="ts">
    // A song's sheet file for the band: ABC and MusicXML are engraved (and transpose), PDF and pictures show as they are.
    import { Main } from "../../../types/IPC/Main"
    import { requestMain } from "../../IPC/main"
    import { encodeFilePath } from "../helpers/media"
    import { sheetKind } from "../../show/sheetKind"
    import { pdfPages } from "./sheetPages"

    export let path: string
    export let transpose = 0
    export let svg = "" // the engraved staff, for the printed lead sheet

    let holder: HTMLDivElement
    let error = ""
    let turn = 0

    $: kind = sheetKind(path)
    $: if (holder) void draw(path, transpose)

    // large libraries: only read when a staff is first shown
    const loaded: { [src: string]: Promise<void> } = {}
    const script = (src: string) =>
        (loaded[src] ||= new Promise((resolve, reject) => {
            const tag = document.createElement("script")
            tag.src = src
            tag.onload = () => resolve()
            tag.onerror = () => (delete loaded[src], reject(new Error("could not load the notation library")))
            document.head.appendChild(tag)
        }))

    // on screen the libraries position their drawing inside its box; on paper it has to take up room itself
    function flowing(drawing: SVGElement) {
        const copy = drawing.cloneNode(true) as SVGElement
        if (copy.getAttribute("viewBox")) {
            copy.removeAttribute("style")
            copy.removeAttribute("height")
            copy.setAttribute("width", "100%")
        }
        return copy.outerHTML
    }

    async function draw(file: string, step: number) {
        const current = ++turn
        error = svg = ""
        holder.innerHTML = ""
        const target = document.createElement("div")
        holder.appendChild(target)
        try {
            if (kind === "image") {
                const image = new Image()
                image.alt = "Sheet music"
                image.style.maxWidth = "100%"
                image.src = encodeFilePath(file)
                target.appendChild(image)
            } else if (kind === "pdf") {
                const pages = await pdfPages(file)
                if (current !== turn) return
                pages.forEach((canvas) => ((canvas.style.width = "100%"), target.appendChild(canvas)))
            } else {
                const content = (await requestMain(Main.READ_FILE, { path: file }))?.content
                if (!content) throw new Error("the file is empty or gone")
                if (kind === "abc") {
                    await script("./assets/notation/abcjs-basic-min.js")
                    if (current !== turn) return
                    ;(window as any).ABCJS.renderAbc(target, content, { visualTranspose: step, responsive: "resize" })
                } else {
                    await script("./assets/notation/opensheetmusicdisplay.min.js")
                    if (current !== turn) return
                    const library = (window as any).opensheetmusicdisplay
                    const staff = new library.OpenSheetMusicDisplay(target, { autoResize: false, backend: "svg", drawTitle: false })
                    staff.TransposeCalculator = new library.TransposeCalculator()
                    await staff.load(content)
                    if (current !== turn) return
                    staff.Sheet.Transpose = step
                    staff.updateGraphic()
                    staff.render()
                }
                svg = Array.from(target.querySelectorAll("svg"), flowing).join("")
            }
        } catch (err) {
            if (current === turn) error = `This sheet could not be shown: ${err instanceof Error ? err.message : String(err)}`
        }
    }
</script>

{#if error}<p role="alert">{error}</p>{/if}
{#if kind === "pdf" || kind === "image"}<p class="note">Shown as it is: an attached sheet does not transpose.</p>{/if}
<div class="sheet" data-testid="sheet-music" bind:this={holder} />

<style>
    .sheet {
        background: #fff;
        color: #000;
        padding: 0 16px;
    }
    .note {
        margin: 0;
        padding: 4px 16px;
        font-size: 12px;
        color: #555;
    }
    p[role="alert"] {
        color: #c92a2a;
        padding: 4px 16px;
    }
</style>
