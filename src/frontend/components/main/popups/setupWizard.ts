import type { DisplayInfo } from "../../settings/externalDisplay"

export type SetupWizardStepId = "language" | "bible" | "mic" | "output" | "ai"

export interface SetupWizardStep {
    id: SetupWizardStepId
    label: string
    title: string
    skippable: boolean
}

export const SETUP_WIZARD_STEPS: SetupWizardStep[] = [
    { id: "language", label: "Language", title: "Choose your language", skippable: false },
    { id: "bible", label: "Bible", title: "Set up a Bible", skippable: true },
    { id: "mic", label: "Mic test", title: "Test your microphone", skippable: true },
    { id: "output", label: "Output", title: "Choose an output screen", skippable: true },
    { id: "ai", label: "AI key", title: "Connect AI (optional)", skippable: true }
]

export function clampStep(index: number): number {
    if (!Number.isFinite(index)) return 0
    return Math.min(SETUP_WIZARD_STEPS.length - 1, Math.max(0, Math.floor(index)))
}

export function nextStep(index: number): number {
    return clampStep(clampStep(index) + 1)
}

export function prevStep(index: number): number {
    return clampStep(clampStep(index) - 1)
}

export function isReopenMode(popupData: { reopen?: boolean } | null | undefined): boolean {
    return Boolean(popupData?.reopen)
}

export function formatDisplayLabel(display: DisplayInfo, index: number, isExternal: boolean): string {
    const size = `${display.bounds.width}×${display.bounds.height}`
    const role = isExternal ? "External" : display.primary ? "Primary" : display.internal ? "Built-in" : "Display"
    return `Screen ${index + 1} (${size}) · ${role}`
}

export function pickPrimaryOutputId(outputs: Record<string, { invisible?: boolean; stageOutput?: string }>): string {
    const entries = Object.entries(outputs || {})
    const main = entries.find(([, out]) => !out?.invisible && !out?.stageOutput)
    return main?.[0] || entries[0]?.[0] || ""
}

export function listInstalledBibles(
    scriptures: Record<string, { name?: string; api?: boolean; metadata?: { abbreviation?: string; language?: string } }>,
    missingIds: string[] = []
): { id: string; name: string; abbreviation: string }[] {
    const missing = new Set(missingIds)
    return Object.entries(scriptures || {})
        .filter(([id, s]) => Boolean(s) && !s.api && !missing.has(id))
        .map(([id, s]) => ({
            id,
            name: s.name || id,
            abbreviation: s.metadata?.abbreviation || ""
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
}
