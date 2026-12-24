import { describe, expect, it } from "vitest"
import { sortLocalIPs } from "./localIps"

describe("sortLocalIPs", () => {
    it("puts the real LAN address before Tailscale, Docker, WSL and link-local", () => {
        const ips = sortLocalIPs([
            { name: "vEthernet (WSL)", address: "172.29.144.1" },
            { name: "tailscale0", address: "100.122.91.90" },
            { name: "docker0", address: "172.17.0.1" },
            { name: "br-8c89b2a62d49", address: "172.19.0.1" },
            { name: "Ethernet 2", address: "169.254.10.4" },
            { name: "enp6s0", address: "192.168.0.129" }
        ])
        expect(ips[0]).toBe("192.168.0.129")
        expect(ips.indexOf("100.122.91.90")).toBeLessThan(ips.indexOf("172.17.0.1"))
        expect(ips.at(-1)).toBe("172.17.0.1")
        expect(ips).toHaveLength(6)
    })

    it("orders private ranges 192.168 > 10 > 172.16-31 and prefers en0/Wi-Fi on ties", () => {
        expect(
            sortLocalIPs([
                { name: "Ethernet", address: "172.16.5.2" },
                { name: "eth1", address: "10.0.0.8" },
                { name: "en1", address: "192.168.1.20" },
                { name: "Wi-Fi", address: "192.168.1.21" }
            ])
        ).toEqual(["192.168.1.21", "192.168.1.20", "10.0.0.8", "172.16.5.2"])
    })

    it("deprioritizes Linux KVM, WireGuard, OpenVPN, and Podman interfaces", () => {
        const ips = sortLocalIPs([
            { name: "virbr0", address: "192.168.122.1" },
            { name: "wg0", address: "10.8.0.2" },
            { name: "tun0", address: "10.9.0.2" },
            { name: "tap0", address: "10.10.0.2" },
            { name: "podman0", address: "10.88.0.1" },
            { name: "enp3s0", address: "10.0.0.5" }
        ])
        expect(ips[0]).toBe("10.0.0.5")
    })

    it("returns [] when there is no interface", () => {
        expect(sortLocalIPs([])).toEqual([])
    })
})
