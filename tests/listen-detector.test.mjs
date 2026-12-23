import assert from "node:assert/strict"
import test from "node:test"
import { detectReferences } from "../src/frontend/components/drawer/bible/listenDetector.ts"
import { WHISPER_MODELS, validateModelUrl } from "../src/frontend/components/drawer/bible/listenModels.ts"

test("detector matrix: >=45 English, Tagalog, Taglish, spoken numbers, ranges, and false positives", () => {
    const positives = [
        ["turn to Romans chapter 8 verse 28", "Romans 8:28"],
        ["turn to Romans chapter eight verse twenty eight", "Romans 8:28"],
        ["Romans 8:28", "Romans 8:28"],
        ["open to John 3:16", "John 3:16"],
        ["John chapter three verse sixteen", "John 3:16"],
        ["John three sixteen", "John 3:16"],
        ["John 3:16-18", "John 3:16-18"],
        ["John chapter 3 verses 16 to 18", "John 3:16-18"],
        ["John 3:16 through 18", "John 3:16-18"],
        ["buksan natin ang Juan kabanata 3 talata 16", "John 3:16"],
        ["buksan natin ang Juan kabanata tatlo talata labing anim", "John 3:16"],
        ["tayo ay pumunta sa Roma 8:28", "Romans 8:28"],
        ["Roma kabanata 8 talata 28", "Romans 8:28"],
        ["Roma chapter 12 verses 1 to 2", "Romans 12:1-2"],
        ["turn to Psalms chapter 23 verses 1 to 6", "Psalms 23:1-6"],
        ["turn to Psalm 23", "Psalms 23"],
        ["Awit 23:1-6", "Psalms 23:1-6"],
        ["Mga Awit kabanata 23 talata 1 hanggang 6", "Psalms 23:1-6"],
        ["Psalms one hundred nineteen verse 105", "Psalms 119:105"],
        ["Awit isang daan at labinsiyam talata 105", "Psalms 119:105"],
        ["turn to Genesis 1:1", "Genesis 1:1"],
        ["Genesis kabanata isa talata isa", "Genesis 1:1"],
        ["First Corinthians chapter 13 verse 4", "1 Corinthians 13:4"],
        ["1st Cor 13:4-7", "1 Corinthians 13:4-7"],
        ["1 Corinto 13:4", "1 Corinthians 13:4"],
        ["Unang Corinto kabanata 13 talata 4 hanggang 7", "1 Corinthians 13:4-7"],
        ["Second Corinthians 5:17", "2 Corinthians 5:17"],
        ["2 Corinto 5:17", "2 Corinthians 5:17"],
        ["turn to Matthew 28:19-20", "Matthew 28:19-20"],
        ["Mateo kabanata 28 talata 19", "Matthew 28:19"],
        ["Marcos 16:15", "Mark 16:15"],
        ["Lucas 10:27", "Luke 10:27"],
        ["Mga Gawa 1:8", "Acts 1:8"],
        ["Efeso 2:8-9", "Ephesians 2:8-9"],
        ["Filipos 4:13", "Philippians 4:13"],
        ["Santiago 1:5", "James 1:5"],
        ["1 Pedro 5:7", "1 Peter 5:7"],
        ["1 Juan 1:9", "1 John 1:9"],
        ["Pahayag 21:4", "Revelation 21:4"],
        ["open your bibles to Isaiah 41:10", "Isaiah 41:10"],
        ["basahin natin ang Kawikaan 3:5-6", "Proverbs 3:5-6"],
        ["let us read Hebrews 11:1", "Hebrews 11:1"],
        ["pumunta tayo sa Roma 8 28", "Romans 8:28"],
        ["John chapter 14 verse 6", "John 14:6"],
        ["Juan 3:16", "John 3:16"]
    ]

    assert.ok(positives.length >= 45)
    for (const [phrase, expectedRef] of positives) {
        const res = detectReferences(phrase, { threshold: 0.65, language: "both" })
        assert.equal(res.detected, true, `Expected detection for: "${phrase}"`)
        assert.equal(res.top.reference, expectedRef, `Wrong ref for "${phrase}": got "${res.top.reference}"`)
    }

    const falsePositives = [
        "John said three things yesterday",
        "Mark my words carefully",
        "Acts of kindness matter every day",
        "Job well done everyone",
        "Good morning church welcome home",
        "Grace is free for everyone today",
        "We love singing together as one family",
        "Thank you Lord for this beautiful Sunday"
    ]

    for (const phrase of falsePositives) {
        const res = detectReferences(phrase, { threshold: 0.65, language: "both" })
        assert.equal(res.detected, false, `False positive triggered for: "${phrase}" -> ${res.top?.reference}`)
    }
})

test("detector rejects out-of-range chapters", () => {
    assert.equal(detectReferences("John 99:1").detected, false)
    assert.equal(detectReferences("Jude 5:1").detected, false)
})

test("whisper model catalog uses HTTPS URLs and valid SHA-256 checksums", () => {
    assert.equal(validateModelUrl("http://example.com/model.bin").ok, false)
    assert.equal(validateModelUrl("https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin").ok, true)
    assert.ok(WHISPER_MODELS.length >= 3)
    for (const m of WHISPER_MODELS) {
        assert.ok(m.url.startsWith("https://"))
        assert.match(m.sha256, /^[0-9a-f]{64}$/)
        assert.ok(m.sizeWarning.length > 0)
    }
})
