// Rank LAN IPv4s so the QR/connect URL uses the address a phone on the same Wi-Fi can reach.
// Without this, Linux/Windows can list Tailscale, Docker, WSL or Hyper-V adapters first.

const VIRTUAL_NAME = /docker|^br-|^veth|vethernet|wsl|hyper-v|tailscale|zerotier|utun|vmnet|virtualbox|vbox|vmware|^virbr|^wg\d|^tun\d|^tap\d|podman/i
const PREFERRED_NAME = /^(en0|eth0|wi-?fi|wlan0)$/i

function rangeRank(ip: string) {
    const [a, b] = ip.split(".").map(Number)
    if (a === 192 && b === 168) return 0
    if (a === 10) return 1
    if (a === 172 && b >= 16 && b <= 31 && b !== 17) return 2 // 172.17 = default Docker bridge
    if (a === 100 && b >= 64 && b <= 127) return 4 // CGNAT, used by Tailscale
    if (a === 172 && b === 17) return 5
    if (a === 169 && b === 254) return 6 // link-local, no DHCP
    return 3
}

export function sortLocalIPs(entries: { name: string; address: string }[]): string[] {
    const score = ({ name, address }: { name: string; address: string }) => rangeRank(address) + (VIRTUAL_NAME.test(name) ? 10 : 0) - (PREFERRED_NAME.test(name) ? 0.5 : 0)
    // Array.sort is stable, so interface order breaks ties
    return [...new Set([...entries].sort((x, y) => score(x) - score(y)).map((e) => e.address))]
}
