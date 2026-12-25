// Build the AI "skill" markdown from openapi.json (x-myworship-actions). Pure: no I/O.

function paramList(schema) {
    const props = schema?.properties || {}
    const required = new Set(schema?.required || [])
    const names = Object.keys(props)
    if (!names.length) return "none"
    return names.map((n) => `\`${n}\` (${props[n]?.type || "any"}${required.has(n) ? ", required" : ""})`).join(", ")
}

const SONG_STEPS = [
    '## Making a song ("Gumawa ng kanta")',
    "",
    "1. Search the library first: call `get_shows` and match the title. If the song is there, use it and stop.",
    "2. If it is not there, search the web yourself and show the operator the source link with the lyrics you found.",
    "3. Wait for the operator to review and approve. Never call `create_show` before approval.",
    "4. Never invent or complete lyrics or chords from memory. My Worship ships no lyrics.",
    "5. Call `create_show` with `[Verse]` and `[Chorus]` headers. My Worship puts 2 lines on each slide.",
    ""
]

export function buildSkillMarkdown(spec) {
    const actions = Array.isArray(spec?.["x-myworship-actions"]) ? spec["x-myworship-actions"] : []
    const lines = ["# My Worship control skill", "", "Use the `my-worship` MCP server to control My Worship presentation software.", "Call `list_actions` to search the tools. Each tool below runs one My Worship action.", "", ...SONG_STEPS, "## Tools", "", "- `list_actions`: List all available actions and their descriptions. Params: `filter` (string)"]
    for (const a of actions) {
        if (!a?.name) continue
        const description = String(a.description || "")
            .split("\n")[0]
            .trim()
        lines.push(`- \`${a.name}\`: ${description || "No description."} Params: ${paramList(a.inputSchema)}`)
    }
    return lines.join("\n") + "\n"
}
