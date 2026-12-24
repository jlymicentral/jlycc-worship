// the only place with the catalog address, can be changed in Settings > Connection
export const DEFAULT_BIBLES_URL = "https://myworship.jlycc.org/bibles/"

export interface CatalogBible {
    id: string
    name: string
    abbreviation: string
    language: string
    year: number
    license: string
    copyright: string
    size: number // bytes to download
    sha256: string // of the downloaded file
    file: string
}
