import fs from "node:fs"
import { describe, expect, it } from "vitest"
import { pickInput } from "./input"

// run the real worklet file with stand-ins for the audio globals
function processor() {
    const posted: any[] = []
    let Ctor: any
    new Function("AudioWorkletProcessor", "registerProcessor", fs.readFileSync("public/assets/stt-processor.js", "utf8"))(
        class {
            port = { postMessage: (m: any) => posted.push(m) }
        },
        (_: string, c: any) => (Ctor = c)
    )
    return { node: new Ctor(), posted }
}
const feed = (node: any, value: number) => node.process([[new Float32Array(1600).fill(value)]])

describe("line input from a mixer", () => {
    it("flags a clipping frame only", () => {
        const { node, posted } = processor()
        feed(node, 0.5)
        feed(node, 1)
        expect(posted.map((m) => m.clip)).toEqual([false, true])
    })
    it("keeps the saved input when it is unplugged, and says so", () => {
        const inputs = [{ deviceId: "laptop", label: "Laptop mic" }]
        expect(pickInput("mixer", inputs, "laptop")).toEqual({ id: "laptop", save: false, missing: true })
        expect(pickInput("laptop", inputs, "laptop")).toEqual({ id: "laptop", save: false, missing: false })
        expect(pickInput("", inputs, "laptop")).toEqual({ id: "laptop", save: true, missing: false })
    })
})
