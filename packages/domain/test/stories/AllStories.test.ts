import { readdirSync } from "node:fs"
import { expect, it } from "@effect/vitest"
import { TOTAL } from "./Stories.ts"

it("every story has one file, named by its number", () => {
	const files = readdirSync(import.meta.dirname).filter((name) => name.endsWith(".story.test.ts"))
	const wanted = Array.from(
		{ length: TOTAL },
		(_, i) => `${String(i + 1).padStart(2, "0")}.story.test.ts`,
	)
	expect(files.toSorted()).toEqual(wanted)
})
