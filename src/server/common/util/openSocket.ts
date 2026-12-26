import { io, type Socket } from "socket.io-client"

// the web copy of a page (myworship.jlycc.org/remote) brings its own link through the relay
export const openSocket = (): Socket => (window as any).mwSocket?.() ?? io()
