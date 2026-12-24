import { get } from "svelte/store"
import { uid } from "uid"
import type { Item, Slide } from "../../../../types/Show"
import { ShowObj } from "../../../classes/Show"
import { activeProject, activeShow, interactions, openedInteractionId, shows, showsCache } from "../../../stores"
import { clone } from "../../helpers/array"
import { history } from "../../helpers/history"
import { loadShows } from "../../helpers/setShow"
import { checkName } from "../../helpers/show"

type SlideTypes = "players" | "question" | "leaderboard" | "chart"

export async function generateSlide(type: SlideTypes) {
    const id = get(openedInteractionId)
    if (!id) return

    const showId = await createInteractionShow(id)
    if (!showId) return

    if (get(activeShow)?.id !== showId) activeShow.set({ id: showId })

    let slide: Slide | null = null
    if (type === "players") slide = generatePlayersSlide()
    else if (type === "question") slide = generateQuestionSlide()
    else if (type === "leaderboard") slide = generateLeaderboardSlide()
    else if (type === "chart") slide = generateChartSlide(id)

    if (!slide) return

    const currentShow = get(showsCache)[showId]
    const activeLayout = currentShow?.settings?.activeLayout
    history({ id: "SLIDES", newData: { data: [slide] }, location: { page: "show", show: { id: showId }, layout: activeLayout } })
}

async function createInteractionShow(id: string) {
    const showId = `interaction-${id}`

    // might exist already
    if (get(shows)[showId]) {
        await loadShows([showId])
        return showId
    }

    const interaction = get(interactions)[id]
    if (!interaction) return null

    const category = "presentation"
    const layoutId = uid()
    let show = new ShowObj(false, category, layoutId, Date.now(), false)
    show.name = checkName(interaction.name || "")

    show.origin = "interaction"
    show.reference = { type: "interaction", data: { name: interaction.name || "", id } }

    const selectedIndex = typeof get(activeShow)?.index !== "number" ? undefined : get(activeShow)!.index! + 1
    history({ id: "UPDATE", newData: { data: show, remember: { project: get(activeProject), index: selectedIndex } }, oldData: { id: showId }, location: { page: "show", id: "show" } })
    return showId
}

const BG_item: Item = { type: "text", style: "left: 0;top: 0;width: 1920px;height: 1080px;background: radial-gradient(circle,rgba(11, 46, 99, 1) 0%, rgba(2, 9, 23, 1) 100%);", lines: [] }
function generatePlayersSlide() {
    const slide: Slide = {
        group: "Players",
        color: null,
        settings: {},
        notes: "",
        items: [
            BG_item,
            { type: "text", style: "top:72.50px;left:461.00px;height:152.67px;width:998.00px;", lines: [{ align: "", text: [{ style: "font-weight:bold;font-size:120px;text-shadow:0 0 0 rgb(0 0 0 / 0);-webkit-text-stroke-width:15px;", value: "Players" }] }] },

            // these dynamic values use the show reference to get the correct interaction id - otherwise fallback to first active
            { type: "text", style: "top:285.02px;left:50.00px;height:706.98px;width:1820.00px;", lines: [{ align: "", text: [{ style: "font-size:80px;text-shadow:0 0 0 rgb(0 0 0 / 0);-webkit-text-stroke-width:10px;", value: "{interaction_players?Waiting...}" }] }] },
            { type: "text", style: "top:55.17px;height:170.00px;width:245.38px;left:1625.00px;", lines: [{ align: "", text: [{ style: "font-feature-settings: 'tnum' 1;font-family:monospace;font-weight:bold;text-shadow:0 0 0 rgb(0 0 0 / 0);-webkit-text-stroke-width: 4px;font-size:90px;", value: "{interaction_players_count}" }] }] }
        ]
    }

    return clone(slide)
}

function generateQuestionSlide() {
    const slide: Slide = {
        group: "Question",
        color: null,
        settings: {},
        notes: "",
        items: [
            BG_item,
            { type: "text", style: "top:117.50px;left:194.50px;height:846.00px;width:1534.08px;", lines: [{ align: "", text: [{ style: "font-weight:bold;font-size:120px;text-shadow:0 0 0 rgb(0 0 0 / 0);-webkit-text-stroke-width:15px;", value: "{interaction_question}" }] }] },
            { type: "text", style: "top:800px;left:194.50px;height:100px;width:1534.08px;", lines: [{ align: "", text: [{ style: "font-size:90px;text-shadow:0 0 0 rgb(0 0 0 / 0);-webkit-text-stroke-width:15px;", value: "Answer: {interaction_answer}" }] }], conditions: { showItem: [[[[{ element: "dynamicValue", elementId: "interaction_answer", operator: "isNot", value: "" }]]]] } },
            { type: "text", style: "top:79.64px;left:1406.85px;height:197.02px;width:451.60px;", lines: [{ align: "", text: [{ style: "font-feature-settings: 'tnum' 1;font-family:monospace;font-weight:bold;text-shadow:0 0 0 rgb(0 0 0 / 0);-webkit-text-stroke-width: 4px;color:linear-gradient(120deg, #FF851B 0%, #b91533 70%);font-size:120px;", value: "{interaction_time}" }] }] }
        ]
    }

    return clone(slide)
}

function generateLeaderboardSlide() {
    const slide: Slide = {
        group: "Leaderboard",
        color: null,
        settings: {},
        notes: "",
        items: [
            BG_item,
            { type: "text", style: "top:72.50px;left:461.00px;height:152.67px;width:998.00px;", lines: [{ align: "", text: [{ style: "font-weight:bold;font-size:120px;text-shadow:0 0 0 rgb(0 0 0 / 0);-webkit-text-stroke-width:15px;", value: "Leaderboard" }] }] },
            { type: "text", style: "top:285.02px;left:80.00px;height:706.98px;width:1760.00px;", align: "align-items:flex-start;", lines: [{ align: "text-align: left;", text: [{ style: "font-size:80px;text-shadow:0 0 0 rgb(0 0 0 / 0);-webkit-text-stroke-width:10px;", value: "{interaction_leaderboard}" }] }] }
        ]
    }

    return clone(slide)
}

function generateChartSlide(id: string) {
    const interaction = get(interactions)[id]
    let optionsCount = 4
    if (interaction && interaction.inputs) {
        const mcInput = interaction.inputs.find((inp: any) => inp.type === "multi_choice") as any
        if (mcInput && mcInput.options) {
            optionsCount = mcInput.options.length
        }
    }

    const defaultColors = ["#3b82f6", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#f43f5e", "#06b6d4", "#14b8a6"]
    const grid: string[][] = []
    for (let i = 0; i < optionsCount; i++) {
        const optionIdx = i + 1
        const color = defaultColors[i % defaultColors.length]
        grid.push([`{interaction_input_options#${optionIdx}?}`, `{interaction_option_percentages#${optionIdx}}`, color])
    }

    const slide: Slide = {
        group: "Chart",
        color: null,
        settings: {},
        notes: "",
        items: [BG_item, { type: "text", style: "top:60px;left:194.50px;height:120.00px;width:1534.08px;", lines: [{ align: "", text: [{ style: "font-weight:bold;font-size:80px;text-shadow:0 0 0 rgb(0 0 0 / 0);-webkit-text-stroke-width:10px;", value: "{interaction_question}" }] }] }, { type: "chart", style: "top:220.00px;left:194.50px;height:760.00px;width:1534.08px;", chart: { type: "pie", data: JSON.stringify(grid) } }]
    }

    return clone(slide)
}
