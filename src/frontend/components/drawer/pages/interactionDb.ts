// The upstream project's cloud database is disabled: nothing is sent and nothing is read.
// Audience interactions need our own backend behind these functions before they can start.

export async function createInteractionDb(_dbid: string, _secret: string, _initialData: any): Promise<boolean> {
    return false
}

export async function updateInteractionDb(_dbid: string, _secret: string, _updateData: any): Promise<boolean> {
    return false
}

export async function deleteInteractionDb(_dbid: string, _secret: string): Promise<boolean> {
    return false
}

export async function getInteractionDb(_dbid: string, _secret: string): Promise<any> {
    return null
}

export function subscribeInteraction(_dbid: string, _secret: string, _callback: (data: any | null) => void): () => void {
    return () => {}
}
