// Cloud presence/chat socket disabled (no third-party ChurchApps messaging).
export const DEFAULT_DISPLAY_NAME = "User"

export class SocketHelper {
    constructor(_connection?: any) {}
    connect() {}
    disconnect() {}
    isConnected() {
        return false
    }
    sendMessage(_topic: string, _data: { [key: string]: any } = {}) {}
    on(_event: string, _cb: (...args: any[]) => void) {}
}
