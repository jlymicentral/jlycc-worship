import fs from "fs"
import { describe, expect, it } from "vitest"

describe("web servers", () => {
    it("serves the now-playing cover only to the stage page, which is its one reader", () => {
        const source = fs.readFileSync("src/electron/servers.ts", "utf8")
        expect(source.match(/app\.get\("\/nowplayingcover"/g)).toHaveLength(1)
        // inside the STAGE block: nothing closes it between the condition and the route
        expect(source).toMatch(/if \(id === "STAGE"\) \{\n( {8}.*\n)*? {8}app\.get\("\/nowplayingcover"/)
    })
})
