import { assert, describe, it } from "vitest"
import { nearestColor } from "../src/TrackerImport.ts"

describe("a label's colour from another tool", () => {
	it("is the nearest of kira's by hue, and gray where there is hardly any", () => {
		const named: ReadonlyArray<readonly [string, string]> = [
			["d73a4a", "red"],
			["e4e669", "yellow"],
			["ff9f1c", "orange"],
			["008672", "green"],
			["0075ca", "blue"],
			["4b3fe0", "indigo"],
			["d876e3", "purple"],
			["ededed", "gray"],
			["000000", "gray"],
			["", "gray"],
		]
		assert.deepStrictEqual(
			named.map(([hex]) => nearestColor(hex)),
			named.map(([, color]) => color),
		)
	})
})
