// Build the AI "skill" markdown from openapi.json (x-myworship-actions). Pure: no I/O.

function paramList(schema) {
    const props = schema?.properties || {}
    const required = new Set(schema?.required || [])
    const names = Object.keys(props)
    if (!names.length) return "none"
    return names.map((n) => `\`${n}\` (${props[n]?.type || "any"}${required.has(n) ? ", required" : ""})`).join(", ")
}

export function buildSkillMarkdown(spec) {
    const actions = Array.isArray(spec?.["x-myworship-actions"]) ? spec["x-myworship-actions"] : []
    const lines = ["# My Worship control skill", "", "Use the `my-worship` MCP server to control My Worship presentation software.", "Call `list_actions` to search the tools. Each tool below runs one My Worship action.", "", "## Tools", "", "- `list_actions`: List all available actions and their descriptions. Params: `filter` (string)"]
    for (const a of actions) {
        if (!a?.name) continue
        const description = String(a.description || "")
            .split("\n")[0]
            .trim()
        lines.push(`- \`${a.name}\`: ${description || "No description."} Params: ${paramList(a.inputSchema)}`)
    }
    return lines.join("\n") + "\n"
}
