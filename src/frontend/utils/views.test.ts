import { describe, expect, it } from "vitest"
import { viewCards } from "./views"

describe("view cards", () => {
    it("keeps each connection's default: preacher off, operator on", () => {
        const [preacher, operator] = viewCards("10.0.0.5", { disabled: {}, data: { remote: { password: "1234" } }, ports: {} })
        expect([preacher.on, operator.on]).toEqual([false, true])
        expect([preacher.url, operator.url]).toEqual(["http://10.0.0.5:5512", "http://10.0.0.5:5510"])
        expect([preacher.password, operator.password]).toEqual(["No password", "Password: 1234"])
    })

    it("follows the switches and custom ports, and always warns about the preacher page", () => {
        const [preacher, operator] = viewCards("pc.local", { disabled: { controller: false, remote: true }, data: {}, ports: { controller: 6000 } })
        expect([preacher.on, operator.on, preacher.url]).toEqual([true, false, "http://pc.local:6000"])
        expect(preacher.warning).toContain("whatever is live")
        expect(operator.warning).not.toBe("")
    })
})
