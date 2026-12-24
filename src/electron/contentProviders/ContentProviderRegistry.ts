import { getContentProviderAccess } from "../data/contentProviders"
import { CanvaProvider } from "./canva/CanvaProvider"
import type { ContentProvider } from "./base/ContentProvider"
import { ContentProviderFactory } from "./base/ContentProvider"
import type { ContentProviderId } from "./base/types"

export class ContentProviderRegistry {
    private static initialized = false

    static initialize(): void {
        if (this.initialized) return
        ContentProviderFactory.register("canva", CanvaProvider)
        this.initialized = true
    }

    static getProvider<T extends ContentProvider = ContentProvider>(providerId: ContentProviderId): T | null {
        this.ensureInitialized()
        return ContentProviderFactory.getProvider<T>(providerId)
    }

    static getAvailableProviders(): ContentProviderId[] {
        this.ensureInitialized()
        return ContentProviderFactory.getRegisteredProviders()
    }

    static getConnectedProviders(): { [key in ContentProviderId]?: boolean } {
        this.ensureInitialized()

        const connections: { [key in ContentProviderId]?: boolean } = {}
        this.getAvailableProviders().forEach((providerId) => {
            const provider = this.getProvider(providerId)
            const hasAccess = (provider?.supportedScopes || []).some((scope) => !!getContentProviderAccess(providerId, scope))
            if (hasAccess) connections[providerId] = true
        })

        return connections
    }

    static async connect(providerId: ContentProviderId, scope: string): Promise<boolean> {
        this.ensureInitialized()

        const provider = this.getProvider(providerId)
        if (!provider) return false

        try {
            const result = await provider.connect(scope as any)
            return !!result
        } catch (error) {
            console.error(`Failed to connect to ${providerId}:`, error)
            return false
        }
    }

    static disconnect(providerId: ContentProviderId, scope?: string): void {
        this.ensureInitialized()

        const provider = this.getProvider(providerId)
        if (!provider) return

        try {
            provider.disconnect(scope as any)
        } catch (error) {
            console.error(`Failed to disconnect from ${providerId}:`, error)
        }
    }

    static async loadServices(providerId: ContentProviderId, cloudOnly: boolean, data: any): Promise<void> {
        this.ensureInitialized()

        const provider = this.getProvider(providerId)
        if (!provider) return

        if (cloudOnly) {
            await this.connect(providerId, provider.supportedScopes[0])
            return
        }

        try {
            await provider.loadServices(data)
        } catch (error) {
            console.error(`Failed to load services from ${providerId}:`, error)
            throw error
        }
    }

    static async startupLoad(providerId: ContentProviderId, scope: string, data?: any, cloudOnly?: boolean): Promise<void> {
        this.ensureInitialized()

        const provider = this.getProvider(providerId)
        if (!provider || !getContentProviderAccess(providerId, scope)) return

        if (cloudOnly) {
            await this.connect(providerId, provider.supportedScopes[0])
            return
        }

        try {
            await provider.startupLoad(scope as any, data)
        } catch (error) {
            console.error(`Failed to perform startup load for ${providerId}:`, error)
        }
    }

    static async exportData(providerId: ContentProviderId, data: any): Promise<void> {
        this.ensureInitialized()

        const provider = this.getProvider(providerId)
        if (!provider?.exportData) return

        try {
            await provider.exportData(data)
        } catch (error) {
            console.error(`Failed to export data to ${providerId}:`, error)
            throw error
        }
    }

    static supportsScope(providerId: ContentProviderId, scope: string): boolean {
        this.ensureInitialized()
        const provider = this.getProvider(providerId)
        return provider ? provider.supportedScopes.includes(scope) : false
    }

    static getSupportedScopes(providerId: ContentProviderId): readonly string[] {
        this.ensureInitialized()
        const provider = this.getProvider(providerId)
        return provider ? provider.supportedScopes : []
    }

    private static ensureInitialized(): void {
        if (!this.initialized) this.initialize()
    }
}

ContentProviderRegistry.initialize()
