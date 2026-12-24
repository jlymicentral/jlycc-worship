import type { Bible, Book, Chapter, Verse } from "json-bible/lib/Bible"
import { uid } from "uid"
import { formatToFileName } from "../components/helpers/show"
import { scriptures, scripturesCache } from "./../stores"
import { setActiveScripture } from "./bible"
import { defaultBibleBookNames } from "./bibleReference"
import { xml2json } from "./xml"
import { confirmCustom, promptCustom } from "../utils/popup"

export async function convertBebliaBible(data: any[]) {
    for (const bible of data) {
        const obj = await convertToBible(xml2json(bible.content))
        if (!obj.name) obj.name = bible.name
        obj.name = formatToFileName(obj.name)

        const id = uid()
        // create folder & file
        scripturesCache.update((a) => {
            a[id] = obj
            return a
        })

        scriptures.update((a) => {
            a[id] = { name: obj.name, id }
            return a
        })

        setActiveScripture(id)
    }
}

async function convertToBible(content: any) {
    const bible: Bible = {
        name: content.bible["@name"] || content.bible["@translation"] || "",
        metadata: { copyright: content.bible["@info"] || "" },
        books: []
    }

    let testaments = content.bible.testament
    // some files might be missing <testament>
    if (testaments === undefined) testaments = [{ book: content.bible.book }]
    else if (!Array.isArray(testaments)) testaments = [testaments]
    const books: Book[] = []

    testaments.forEach((a) => {
        books.push(...getBooks(a.book))
    })
    bible.books = books

    // request manual translate
    const booksWithNoName = bible.books.filter((a) => !a.name)
    if (booksWithNoName.length > 0) {
        if (await confirmCustom("Books are missing names, and are defaulting to English.<br>Would you like to translate them?")) {
            let newBooks: Book[] = []

            // prompt each book with no name
            for (const book of booksWithNoName) {
                if (book.name) {
                    newBooks.push(book)
                    continue
                }

                const defaultName = defaultBibleBookNames[book.number] || ""
                const newName = await promptCustom(`Name book ${book.number} (${defaultName}):`)
                newBooks.push({ ...book, name: newName || defaultName })
            }

            bible.books = newBooks
        } else {
            bible.books = bible.books.map((a) => ({ ...a, name: a.name || defaultBibleBookNames[a.number] || "" }))
        }
    }

    return bible
}

function getBooks(oldBooks: any[]) {
    const books: Book[] = []

    if (!Array.isArray(oldBooks)) oldBooks = [oldBooks]
    // console.log("Books:", oldBooks)
    oldBooks.forEach((book) => {
        if (!book) return
        const currentBook = {
            number: book["@number"],
            name: book["@name"] || "",
            chapters: getChapters(book.chapter)
        }

        books.push(currentBook)
    })

    return books
}

function getChapters(oldChapters: any[]) {
    const chapters: Chapter[] = []

    if (!Array.isArray(oldChapters)) oldChapters = [oldChapters]
    // console.log("Chapters:", oldChapters)
    oldChapters.forEach((chapter) => {
        const currentChapter = {
            number: chapter["@number"],
            verses: getVerses(chapter.verse || [])
        }

        chapters.push(currentChapter)
    })

    return chapters
}

function getVerses(oldVerses: any[]) {
    const verses: Verse[] = []

    if (!Array.isArray(oldVerses)) oldVerses = [oldVerses]
    // console.log("Verses:", oldVerses)
    oldVerses.forEach((verse) => {
        const currentVerse = {
            number: verse["@number"],
            text: verse["#text"] || ""
        }

        verses.push(currentVerse)
    })

    return verses.filter((a) => a.text.trim() !== "")
}
