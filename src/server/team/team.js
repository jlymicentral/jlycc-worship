// My Worship Team Chat phone client (LAN socket.io + Web relay mwSocket; walkie-talkie voice + text; XSS-safe via textContent only)
;(() => {
    const MAX_LEN = 300
    const MAX_VOICE_MS = 30000
    const MAX_VOICE_BYTES = 256 * 1024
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
    const muteBtn = document.getElementById("muteBtn")
    const pttBtn = document.getElementById("pttBtn")
    const pttNote = document.getElementById("pttNote")

    let senderName = ""
    let joinCode = ""
    let joined = false
    let canControlSlides = false
    let socket = null
    let muted = false
    let activeAudio = null
    let activeVoiceId = ""
    let lastAutoPlayedId = ""
    let recorder = null
    let recStream = null
    let recChunks = []
    let recStart = 0
    let recTimer = null
    const blobUrls = new Map()

    const micSupported = Boolean(window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof MediaRecorder !== "undefined")
    if (pttBtn && !micSupported) {
        pttBtn.disabled = true
        if (pttNote) {
            pttNote.textContent = window.isSecureContext
                ? "Voice recording is not supported in this browser."
                : "Mic needs HTTPS: use the Web link to talk. You can still play and share voice notes here."
        }
    }

    if (isWeb && codeInput) {
        codeInput.classList.add("hidden")
        codeInput.required = false
    }

    function fmtTime(ts) {
        return new Date(ts || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    }

    function fmtDur(ms) {
        const s = Math.max(1, Math.round((ms || 0) / 1000))
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
    }

    function pickMime() {
        const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]
        for (const m of candidates) {
            if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) return m
        }
        return ""
    }

    function extForMime(mime) {
        if (/mp4/i.test(mime)) return "m4a"
        if (/ogg/i.test(mime)) return "ogg"
        if (/mpeg/i.test(mime)) return "mp3"
        return "webm"
    }

    function voiceBlob(voice) {
        const bin = atob(voice.audio)
        const bytes = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
        return new Blob([bytes], { type: voice.mime || "audio/webm" })
    }

    function voiceUrl(id, voice) {
        if (blobUrls.has(id)) return blobUrls.get(id)
        const url = URL.createObjectURL(voiceBlob(voice))
        blobUrls.set(id, url)
        return url
    }

    function playVoice(id, voice, btn) {
        if (activeAudio) {
            activeAudio.pause()
            activeAudio = null
            const wasSame = activeVoiceId === id
            activeVoiceId = ""
            document.querySelectorAll(".voice-btn.playing").forEach((el) => {
                el.classList.remove("playing")
                el.textContent = "▶ Play"
            })
            if (wasSame) return
        }
        try {
            const audio = new Audio(voiceUrl(id, voice))
            activeAudio = audio
            activeVoiceId = id
            if (btn) {
                btn.classList.add("playing")
                btn.textContent = "■ Stop"
            }
            audio.onended = () => {
                if (activeVoiceId === id) {
                    activeAudio = null
                    activeVoiceId = ""
                }
                if (btn) {
                    btn.classList.remove("playing")
                    btn.textContent = "▶ Play"
                }
            }
            audio.play().catch(() => {
                if (btn) {
                    btn.classList.remove("playing")
                    btn.textContent = "▶ Play"
                }
            })
        } catch {}
    }

    async function shareVoice(m) {
        if (!m?.voice) return
        const blob = voiceBlob(m.voice)
        const ext = extForMime(m.voice.mime)
        const safeSender = String(m.sender || "team").replace(/[^a-z0-9_-]/gi, "_").slice(0, 20) || "team"
        const filename = `myworship-${safeSender}-${m.id || Date.now()}.${ext}`
        try {
            const file = new File([blob], filename, { type: blob.type })
            if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
                await navigator.share({ files: [file], title: `Voice from ${m.sender || "Team"}` })
                return
            }
        } catch (err) {
            if (err && err.name === "AbortError") return
        }
        const a = document.createElement("a")
        a.href = voiceUrl(m.id || filename, m.voice)
        a.download = filename
        document.body.appendChild(a)
        a.click()
        a.remove()
    }

    function updateBadge() {
        if (!joined) {
            statusBadge.textContent = "Chat only"
            return
        }
        statusBadge.textContent = canControlSlides ? `Slides granted · ${senderName}` : `Connected · ${senderName}`
    }

    function appendMessageText(el, raw) {
        const text = String(raw || "").slice(0, MAX_LEN)
        const parts = text.split(/(https?:\/\/[^\s<>'"]+)/g)
        for (const part of parts) {
            if (!part) continue
            if (/^https?:\/\//i.test(part)) {
                const match = part.match(/^(.*?)([.,)!?]+)?$/)
                const clean = match ? match[1] : part
                const trail = match && match[2] ? match[2] : ""
                let safeHref = ""
                try {
                    const parsed = new URL(clean)
                    if (parsed.protocol === "https:" || parsed.protocol === "http:") safeHref = parsed.href
                } catch {}
                if (safeHref) {
                    const a = document.createElement("a")
                    a.className = "chat-link"
                    a.href = safeHref
                    a.target = "_blank"
                    a.rel = "noopener noreferrer"
                    a.textContent = clean
                    el.appendChild(a)
                    if (trail) el.appendChild(document.createTextNode(trail))
                    continue
                }
            }
            el.appendChild(document.createTextNode(part))
        }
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
        const slice = list.slice(-40)
        let newestIncomingVoice = null
        for (const m of slice) {
            const row = document.createElement("div")
            row.className = "msg" + (m.sender === senderName ? " me" : "")
            const meta = document.createElement("div")
            meta.className = "meta"
            meta.textContent = `${String(m.sender || "Team")} · ${fmtTime(m.timestamp)}`
            row.appendChild(meta)

            if (m.voice && m.voice.audio) {
                const vrow = document.createElement("div")
                vrow.className = "voice-row"
                const playBtn = document.createElement("button")
                playBtn.type = "button"
                playBtn.className = "voice-btn" + (activeVoiceId === m.id ? " playing" : "")
                playBtn.textContent = activeVoiceId === m.id ? "■ Stop" : "▶ Play"
                playBtn.addEventListener("click", () => playVoice(m.id, m.voice, playBtn))
                const dur = document.createElement("span")
                dur.className = "voice-dur"
                dur.textContent = fmtDur(m.voice.durationMs)
                const shareBtn = document.createElement("button")
                shareBtn.type = "button"
                shareBtn.className = "voice-share"
                shareBtn.textContent = "Share"
                shareBtn.addEventListener("click", () => shareVoice(m))
                vrow.append(playBtn, dur, shareBtn)
                row.appendChild(vrow)
                if (m.sender !== senderName) newestIncomingVoice = { id: m.id, voice: m.voice, btn: playBtn }
            } else {
                const body = document.createElement("div")
                appendMessageText(body, m.text)
                row.appendChild(body)
            }
            feed.appendChild(row)
        }
        feed.scrollTop = feed.scrollHeight

        if (newestIncomingVoice && newestIncomingVoice.id !== lastAutoPlayedId) {
            lastAutoPlayedId = newestIncomingVoice.id
            if (!muted) playVoice(newestIncomingVoice.id, newestIncomingVoice.voice, newestIncomingVoice.btn)
        }
    }

    function reasonText(reason) {
        if (reason === "locked") return "Too many wrong codes. Wait 1 minute."
        if (reason === "wrong_code") return "Wrong code. Try again."
        if (reason === "inactive") return "Team chat is not active."
        if (reason === "bad_name") return "Enter your name."
        if (reason === "rate_limited") return "Sending too fast. Wait a moment."
        if (reason === "too_long") return "Message or voice clip too long (max 30s)."
        if (reason === "too_large") return "Voice clip too large (max 256 KB)."
        if (reason === "bad_type" || reason === "bad_audio") return "Unsupported voice audio format."
        if (reason === "forbidden") return "Slide control not granted by operator."
        return "Could not join."
    }

    function showEnded(text) {
        joined = false
        canControlSlides = false
        slideControls.classList.add("hidden")
        input.disabled = true
        if (pttBtn) pttBtn.disabled = true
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
        socket.emit("TEAM", { channel: "TEAM_JOIN", data: { code, name: senderName } })
    }

    function attachSocket(s) {
        socket = s
        socket.on("connect", () => {
            if (senderName && (isWeb || joinCode)) sendJoin()
        })
        socket.on("disconnect", () => {
            if (joined) statusBadge.textContent = "Disconnected"
        })
        socket.on("TEAM", (msg) => {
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
                    if (pttBtn && micSupported) pttBtn.disabled = false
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
                if (pttNote && joined) pttNote.textContent = reasonText(msg.data?.reason)
                else joinError.textContent = reasonText(msg.data?.reason)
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
        else if (typeof window.io === "function") attachSocket(window.io())
    }

    function sendText(raw) {
        const text = String(raw || "").trim().slice(0, MAX_LEN)
        if (!text || !joined || !socket || !socket.connected) return
        socket.emit("TEAM", { channel: "TEAM_MSG", data: { text } })
    }

    let pttHeld = false
    let pttPending = false

    function cleanupRecorder() {
        if (recTimer) {
            clearInterval(recTimer)
            recTimer = null
        }
        if (recStream) {
            recStream.getTracks().forEach((t) => t.stop())
            recStream = null
        }
        recorder = null
        pttPending = false
        if (pttBtn) {
            pttBtn.classList.remove("rec")
            pttBtn.textContent = "Hold to talk (max 30s)"
        }
    }

    async function startTalk() {
        if (!micSupported || !joined || !socket?.connected || recorder || pttPending) return
        pttHeld = true
        pttPending = true
        if (pttNote) pttNote.textContent = ""
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
            pttPending = false
            // Released before getUserMedia resolved: discard immediately so mic never stays on
            if (!pttHeld) {
                stream.getTracks().forEach((t) => t.stop())
                cleanupRecorder()
                return
            }
            recStream = stream
            const mime = pickMime()
            recChunks = []
            recStart = Date.now()
            recorder = mime ? new MediaRecorder(recStream, { mimeType: mime, audioBitsPerSecond: 24000 }) : new MediaRecorder(recStream)
            recorder.ondataavailable = (e) => {
                if (e.data && e.data.size > 0) recChunks.push(e.data)
            }
            recorder.onstop = async () => {
                const durationMs = Math.min(MAX_VOICE_MS, Math.max(0, Date.now() - recStart))
                const actualMime = (recorder && recorder.mimeType) || mime || "audio/webm"
                const chunks = recChunks.slice()
                cleanupRecorder()
                if (durationMs < 200 || !chunks.length) return
                const blob = new Blob(chunks, { type: actualMime })
                if (blob.size > MAX_VOICE_BYTES) {
                    if (pttNote) pttNote.textContent = "Voice clip too large (max 256 KB)."
                    return
                }
                const buf = new Uint8Array(await blob.arrayBuffer())
                let bin = ""
                for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i])
                const audio = btoa(bin)
                if (joined && socket?.connected) {
                    socket.emit("TEAM", { channel: "TEAM_VOICE", data: { audio, mime: actualMime, durationMs } })
                }
            }
            recorder.start()
            pttBtn.classList.add("rec")
            pttBtn.textContent = "Recording 0:00 / 0:30 — Release to send"
            recTimer = setInterval(() => {
                const elapsed = Date.now() - recStart
                if (elapsed >= MAX_VOICE_MS) {
                    stopTalk()
                    return
                }
                if (pttBtn) pttBtn.textContent = `Recording ${fmtDur(elapsed)} / 0:30 — Release to send`
            }, 250)
        } catch {
            pttHeld = false
            cleanupRecorder()
            if (pttNote) pttNote.textContent = "Microphone permission denied."
        }
    }

    function stopTalk() {
        pttHeld = false
        if (recorder && recorder.state !== "inactive") {
            try {
                recorder.stop()
            } catch {
                cleanupRecorder()
            }
        } else if (!pttPending) {
            cleanupRecorder()
        }
    }

    if (muteBtn) {
        muteBtn.addEventListener("click", () => {
            muted = !muted
            muteBtn.classList.toggle("muted", muted)
            muteBtn.setAttribute("aria-pressed", String(muted))
            muteBtn.textContent = muted ? "Autoplay: OFF" : "Autoplay: ON"
            if (muted && activeAudio) activeAudio.pause()
        })
    }

    if (pttBtn) {
        pttBtn.addEventListener("pointerdown", (e) => {
            e.preventDefault()
            try { pttBtn.setPointerCapture(e.pointerId) } catch {}
            startTalk()
        })
        pttBtn.addEventListener("pointerup", () => stopTalk())
        pttBtn.addEventListener("pointercancel", () => stopTalk())
        pttBtn.addEventListener("lostpointercapture", () => stopTalk())
        window.addEventListener("blur", () => stopTalk())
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
        socket.emit("TEAM", { channel: "TEAM_SLIDE", data: { action: btn.getAttribute("data-slide") } })
    })
})()
