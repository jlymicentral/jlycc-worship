import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { buildSkillMarkdown } from "./skill.mjs"

describe("buildSkillMarkdown", () => {
    it("lists each action with a one-line description and its params", () => {
        const md = buildSkillMarkdown({
            "x-myworship-actions": [
                {
                    name: "index_select_project",
                    description: "Select a project by 1-based index.\nMore text.",
                    inputSchema: {
                        type: "object",
                        properties: { index: { type: "number" } },
                        required: ["index"]
                    }
                },
                { name: "next_slide", description: "Go to the next slide." }
            ]
        })
        expect(md).toContain("- `index_select_project`: Select a project by 1-based index. Params: `index` (number, required)")
        expect(md).not.toContain("More text.")
        expect(md).toContain("- `next_slide`: Go to the next slide. Params: none")
        expect(md).toContain("`list_actions`")
    })

    it("handles a missing or broken spec", () => {
        expect(buildSkillMarkdown(undefined)).toContain("# My Worship control skill")
        expect(buildSkillMarkdown({ "x-myworship-actions": "nope" })).not.toContain("undefined")
    })

    it("covers every action in the shipped openapi.json, with no secrets", () => {
        const spec = JSON.parse(readFileSync("public/openapi.json", "utf8"))
        const md = buildSkillMarkdown(spec)
        for (const a of spec["x-myworship-actions"]) expect(md).toContain(`- \`${a.name}\`:`)
        expect(md).not.toMatch(/Bearer |password|MYWORSHIP_KEY/i)
    })
})
