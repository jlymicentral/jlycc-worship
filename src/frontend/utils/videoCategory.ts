// Order matters: first match wins, so specific seasons come before generic words.
const RULES: [string, RegExp][] = [
    ["Christmas", /\b(christmas|xmas|nativity|bethlehem|manger|noel|advent)\b/i],
    ["Easter & Cross", /\b(easter|cross(es)?|calvary|crucifixion|crucified|resurrection|risen|good friday|empty tomb)\b/i],
    ["Heaven & Clouds", /\b(heaven(ly)?|clouds?|cloudy|sky|skies)\b/i],
    ["Nature", /\b(nature|forests?|oceans?|seas?|beach(es)?|waves?|water|rivers?|lakes?|mountains?|waterfalls?|flowers?|fields?|trees?|grass|rain|sunsets?|sunrises?|sun)\b/i],
    ["Space", /\b(space|galaxy|galaxies|stars?|nebula|cosmos|cosmic|planet|universe|milky way)\b/i],
    ["Particles & Abstract", /\b(particles?|abstract|bokeh|dust|sparkles?|sparkling|glitter|geometric|shapes?|gradients?|lights?|glow(ing)?)\b/i]
]

export const OTHER_CATEGORY = "Other"
export const VIDEO_CATEGORIES = [...RULES.map(([name]) => name), OTHER_CATEGORY]

/** Category for a video from its title keywords. */
export function videoCategory(title: string): string {
    return RULES.find(([, re]) => re.test(title || ""))?.[0] || OTHER_CATEGORY
}
