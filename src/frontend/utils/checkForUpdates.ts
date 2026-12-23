interface UpdateData {
    latestVersion: string
    changelog: string
    hasUpdate: boolean
}

// Remote update checks disabled for offline-first My Worship builds.
export async function getUpdateData(currentVersion: string, _includeBeta: boolean): Promise<UpdateData> {
    return {
        latestVersion: currentVersion,
        changelog: "",
        hasUpdate: false
    }
}

export function checkForUpdates(_currentVersion: string) {
    return
}
