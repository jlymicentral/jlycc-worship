// Checks every Bible of the online catalog with the loader the app uses.
// Usage: node scripts/checkBibles.mjs [catalog folder]
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"
import JsonBible from "json-bible"

const folder = process.argv[2] || path.join(import.meta.dirname, "../../myworship-site/public/bibles")
const { bibles } = JSON.parse(fs.readFileSync(path.join(folder, "index.json"), "utf8"))

const files = fs.readdirSync(folder).filter((name) => name !== "index.json")
assert.deepEqual(files.sort(), bibles.map((a) => a.file).sort(), "files and index.json do not match")

const verseSource = fs.readFileSync(path.join(import.meta.dirname, "../src/frontend/components/main/votd/verses.ts"), "utf8")
const references = [...verseSource.matchAll(/^ {4}"(.+)",?$/gm)].map((a) => a[1])
assert.equal(references.length, 366)

for (const entry of bibles) {
    const data = fs.readFileSync(path.join(folder, entry.file))
    assert.equal(data.length, entry.size)
    assert.equal(createHash("sha256").update(data).digest("hex"), entry.sha256)

    const bible = await JsonBible(JSON.parse(gunzipSync(data)))
    const books = bible.data.books
    assert.deepEqual(
        books.map((a) => a.number),
        Array.from({ length: 66 }, (_, i) => i + 1)
    )

    let chapters = 0
    let verses = 0
    for (const book of books) {
        book.chapters.forEach((chapter, i) => {
            assert.equal(chapter.number, i + 1, `${entry.id} ${book.name}: chapter order`)
            let last = 0
            for (const verse of chapter.verses) {
                assert.ok(verse.number > last && verse.text.trim(), `${entry.id} ${book.name} ${chapter.number}:${verse.number}`)
                assert.doesNotMatch(verse.text, /<|>|&\w+;/, `${entry.id} ${book.name} ${chapter.number}:${verse.number}`)
                last = verse.number
                verses++
            }
        })
        chapters += book.chapters.length
    }
    assert.equal(chapters, 1189, entry.id)
    assert.equal(verses, entry.verses, entry.id)
    // newer translations leave out a few verses that are not in the oldest manuscripts
    if (["kjv", "adb1905"].includes(entry.id)) assert.equal(verses, 31102, entry.id)
    else assert.ok(verses >= 31080 && verses <= 31110, entry.id)

    const john = await (await bible.getBook(43)).getChapter(11)
    assert.match(john.getVerse(35).data.text, /wept|Tumangis|lloró|Augen/)

    // every verse of the day exists
    const bookIds = JSON.parse(gunzipSync(fs.readFileSync(path.join(folder, "kjv.json.gz")))).books
    for (const reference of references) {
        const [, name, chapter, start, end] = reference.match(/^(.+) (\d+):(\d+)(?:-(\d+))?$/)
        const book = books.find((a) => a.number === bookIds.find((b) => b.name === name.replace("Psalm", "Psalms"))?.number)
        for (let v = +start; v <= +(end || start); v++)
            assert.ok(
                book?.chapters[chapter - 1]?.verses.some((a) => a.number === v),
                `${entry.id}: ${reference}`
            )
    }
    console.log(`${entry.id}: 66 books, ${chapters} chapters, ${verses} verses, 366 verses of the day OK`)
}
