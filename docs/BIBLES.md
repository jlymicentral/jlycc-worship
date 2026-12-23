# Bundled Bible Translations & Licenses

JLY Worship bundles two verified public-domain Bible translations in normalized JSON format under `assets/bibles/`, plus a runtime loader for user-supplied JSON files.

## 1. King James Version (1769) — `assets/bibles/kjv.json`
- **Short name**: `KJV`
- **Language**: English (`en`)
- **Coverage**: 66 books, 31,102 verses
- **Source**: `https://raw.githubusercontent.com/thiagobodruk/bible/master/json/en_kjv.json` (repository `thiagobodruk/bible`, MIT license on tooling/structure; underlying 1769 KJV text is public domain).
- **License / Status**: Public Domain worldwide (note: inside the United Kingdom, Crown letters patent historically govern commercial printing of the Authorized Version; outside the UK, including the Philippines, it is public domain).
- **Downloaded**: 2026-12-23

## 2. Ang Dating Biblia (1905) — `assets/bibles/adb1905.json`
- **Short name**: `ADB`
- **Language**: Tagalog (`tl`)
- **Coverage**: 66 books, 31,102 verses
- **Source**: `https://api.getbible.net/v2/tagalog.json` (CrossWire / GetBible v2, SHA `fe1bd9651dc4db39be3315b80e80f6eb250bbca6`, metadata from `https://api.getbible.net/v2/translations.json`).
- **Attribution in upstream metadata**: Philippine Bible Society (1905); "Typed from the Ang Biblia Tagalog by Richard & Dolores Long."
- **License / Status**: `Public Domain` (explicitly marked `distribution_license: "Public Domain"` in GetBible v2 metadata; 1905 publication).
- **Downloaded**: 2026-12-23

## User-Supplied Bibles
Users can import additional Bible translations in the Scriptures tab using **Import Bible JSON**. Supported shapes:
1. Canonical JLY Worship format: `{ id, name, shortName, language, books: [{ name, chapters: string[][] }] }`
2. `thiagobodruk/bible` format: `[{ abbrev, name, chapters: string[][] }]`
3. GetBible v2 format: `{ books: [{ nr, name, chapters: [{ chapter, verses: [{ verse, text }] }] }] }`
