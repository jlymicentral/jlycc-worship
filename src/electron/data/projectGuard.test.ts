import { describe, expect, it } from "vitest"
import { guardProjects, hasBrokenProjects, recoverProjects } from "./projectGuard"

const good = { projects: { a: { name: "Sunday", shows: [{ id: "1" }, { id: "2" }] }, b: { name: "Midweek", shows: [] } }, folders: {}, projectTemplates: {} }
const damaged = { ...good, projects: { ...good.projects, a: { name: "Sunday", shows: { id: "9" } } } } as any

describe("service file guard", () => {
    it("never lets a single item replace the list of a service", () => {
        expect(guardProjects(damaged, good).projects.a.shows).toEqual([{ id: "1" }, { id: "2" }, { id: "9" }])
    })

    it("keeps every service when the new value is not a list of services", () => {
        expect(guardProjects({ projects: null } as any, good).projects).toEqual(good.projects)
    })

    it("still lets the operator delete a service or empty it", () => {
        const next = { ...good, projects: { a: { name: "Sunday", shows: [] } } }
        expect(guardProjects(next, good).projects).toEqual(next.projects)
    })

    it("recovers a damaged file from the newest backup that has the service", () => {
        const older = { projects: { a: { shows: [{ id: "old" }] } } }
        const result = recoverProjects(damaged, [{ projects: {} }, good, older])
        expect(result.data.projects.a.shows).toEqual([{ id: "1" }, { id: "2" }, { id: "9" }])
        expect(result.restored).toEqual(["Sunday"])
        expect(hasBrokenProjects(result.data)).toBe(false)
    })

    it("makes the service open again when no backup has it", () => {
        const result = recoverProjects(damaged, [])
        expect(result.data.projects.a.shows).toEqual([{ id: "9" }])
        expect(result.emptied).toEqual(["Sunday"])
    })
})
