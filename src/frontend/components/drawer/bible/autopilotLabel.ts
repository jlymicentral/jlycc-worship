// The toolbar must not claim "ON" while Autopilot has no speech model to hear with.
export function autopilotLabel(mode: string, modelReady: boolean | null) {
    if (mode === "off") return "Autopilot off"
    if (modelReady === false) return "Autopilot no model"
    return mode === "auto" ? "Autopilot ON" : "Autopilot SUGGEST"
}
