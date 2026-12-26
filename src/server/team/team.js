// My Worship Team Chat phone client (LAN socket.io + Web relay mwSocket; chat-only unless operator grants slides; XSS-safe via textContent only)
;(() => {
    const MAX_LEN = 300
    const isWeb = typeof window.mwSocket === "function"
    const feed = document.getElementById("feed")
    const form = document.getElementById("chatForm")
    const input = document.getElementById("chatInput")
    const quicks = document.getElementById("quicks")
    const slideControls = document.getElementById("slideControls")
    const joinGate = document.getElementById("joinGate")
    const nameInput = document.getElementById("nameInput")
    const codeInput = document.getElementById("codeInput")
    const joinError = document.getElementById("joinError")
    const endedGate = document.getElementById("endedGate")
    const endedMsg = document.getElementById("endedMsg")
    const statusBadge = document.getElementById("statusBadge")

    let senderName = ""
    let joinCode = ""
    let joined = false
    let canControlSlides = false
    let socket = null

    if (isWeb && codeInput) {
        codeInput.classList.add("hidden")
        codeInput.required = false
    }

    function fmtTime(ts) {
        return new Date(ts || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    }

    function updateBadge() {
        if (!joined) {
            statusBadge.textContent = "Chat only"
            return
        }
        statusBadge.textContent = canControlSlides ? `Slides granted · ${senderName}` : `Connected · ${senderName}`
    }

    function renderMessages(list) {
        feed.textContent = ""
        if (!Array.isArray(list) || !list.length) {
            const empty = document.createElement("div")
            empty.className = "meta"
            empty.textContent = "Connected. Messages here go only to the operator and team."
            feed.appendChild(empty)
            return
        }
        for (const m of list.slice(-40)) {
            const row = document.createElement("div")
            row.className = "msg" + (m.sender === senderName ? " me" : "")
            const meta = document.createElement("div")
            meta.className = "meta"
            meta.textContent = `${String(m.sender || "Team")} · ${fmtTime(m.timestamp)}`
            const body = document.createElement("div")
            body.textContent = String(m.text || "").slice(0, MAX_LEN)
            row.append(meta, body)
            feed.appendChild(row)
        }
        feed.scrollTop = feed.scrollHeight
    }

    function reasonText(reason) {
        if (reason === "locked") return "Too many wrong codes. Wait 1 minute."
        if (reason === "wrong_code") return "Wrong code. Try again."
        if (reason === "inactive") return "Team chat is not active."
        if (reason === "bad_name") return "Enter your name."
        if (reason === "rate_limited") return "Sending too fast. Wait a moment."
        if (reason === "too_long") return "Message too long (max 300 chars)."
        if (reason === "forbidden") return "Slide control not granted by operator."
        return "Could not join."
    }

    function showEnded(text) {
        joined = false
        canControlSlides = false
        slideControls.classList.add("hidden")
        input.disabled = true
        statusBadge.textContent = "Access ended"
        if (endedMsg) endedMsg.textContent = text || "Access was ended by the operator."
        endedGate.classList.remove("hidden")
    }

    function sendJoin() {
        if (!socket || !socket.connected || !senderName) return
        let code = joinCode
        if (isWeb && !code) {
            const [room] = location.hash.slice(1).split(".")
            code = sessionStorage.getItem("mw-pin-" + room) || ""
        }
        socket.emit("STAGE", { channel: "TEAM_JOIN", data: { code, name: senderName } })
    }

    function attachSocket(s) {
        socket = s
        socket.on("connect", () => {
            if (senderName && (isWeb || joinCode)) sendJoin()
        })
        socket.on("disconnect", () => {
            if (joined) statusBadge.textContent = "Disconnected"
        })
        socket.on("STAGE", (msg) => {
            if (!msg || typeof msg !== "object") return
            if (msg.channel === "TEAM_JOIN_RESULT") {
                if (msg.data?.ok) {
                    joined = true
                    canControlSlides = Boolean(msg.data?.member?.canControlSlides)
                    slideControls.classList.toggle("hidden", !canControlSlides)
                    joinError.textContent = ""
                    joinGate.classList.add("hidden")
                    endedGate.classList.add("hidden")
                    input.disabled = false
                    updateBadge()
                } else {
                    joined = false
                    joinError.textContent = reasonText(msg.data?.reason)
                    joinGate.classList.remove("hidden")
                }
                return
            }
            if (msg.channel === "TEAM_PERMS") {
                canControlSlides = Boolean(msg.data?.canControlSlides)
                slideControls.classList.toggle("hidden", !canControlSlides)
                updateBadge()
                return
            }
            if (msg.channel === "TEAM_KICKED") {
                showEnded("Access was ended by the operator. Ask for a new code to rejoin.")
                return
            }
            if (msg.channel === "TEAM_ERROR") {
                joinError.textContent = reasonText(msg.data?.reason)
                return
            }
            if (msg.channel === "CHAT" && joined) {
                renderMessages(msg.data)
            }
        })
    }

    function ensureSocket() {
        if (socket) return
        if (isWeb) attachSocket(window.mwSocket())
        else if (typeof window.io === "function") attachSocket(window.io({ query: { mode: "team" } }))
    }

    function sendText(raw) {
        const text = String(raw || "").trim().slice(0, MAX_LEN)
        if (!text || !joined || !socket || !socket.connected) return
        socket.emit("STAGE", { channel: "TEAM_MSG", data: { text } })
    }

    joinGate.addEventListener("submit", (e) => {
        e.preventDefault()
        const cleaned = String(nameInput.value || "").trim().slice(0, 32)
        if (!cleaned) {
            joinError.textContent = "Enter your name."
            return
        }
        senderName = cleaned
        joinError.textContent = ""
        if (isWeb) {
            joinGate.classList.add("hidden")
            ensureSocket()
            if (socket?.connected) sendJoin()
            return
        }
        joinCode = String(codeInput.value || "").trim()
        ensureSocket()
        if (socket?.connected) sendJoin()
    })

    form.addEventListener("submit", (e) => {
        e.preventDefault()
        sendText(input.value)
        input.value = ""
    })

    quicks.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-q]")
        if (btn) sendText(btn.getAttribute("data-q"))
    })

    slideControls.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-slide]")
        if (!btn || !joined || !canControlSlides || !socket?.connected) return
        socket.emit("STAGE", { channel: "TEAM_SLIDE", data: { action: btn.getAttribute("data-slide") } })
    })
})()
