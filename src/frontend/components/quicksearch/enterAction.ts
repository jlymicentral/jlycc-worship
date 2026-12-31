// Songs and verses: the first Enter previews, the second Enter on the same result goes live. Pure.
export type EnterAction = "preview" | "live" | "open"

export const resultKey = (value: { type: string; id: string }) => `${value.type}:${value.id}`

export function enterAction(value: { type: string; id: string }, previewed: string): EnterAction {
    if (value.type !== "show" && value.type !== "bible") return "open"
    return resultKey(value) === previewed ? "live" : "preview"
}
