import { assert, describe, it } from "vitest"
import { handleAt } from "../src/ui/uicontext/components/canvas/Hit.ts"
import { atPart, contract, scenes } from "./gestures/contract.ts"
import type { Scenario } from "./gestures/contract.ts"
import { known } from "./gestures/known.ts"
import { board } from "./gestures/reducer.ts"

// The contract's scenarios, replayed through the reducer alone. The scene and the camera say
// where everything is on screen, the messages carry nothing but points, and what the acts did is
// read off the board's own shapes. What fails here and in the browser is the DOM and the
// geometry disagreeing, which is a bug either way; what is listed in known.ts is a finding whose
// fix has yet to land.

const check = (scenario: Scenario): Array<string> => {
	const seed = scenes[scenario.scene]
	if (seed === undefined || seed.app !== "board") {
		throw new Error(`The scene ${scenario.scene} is not a whiteboard`)
	}
	const zoom = [...scenario.acts].reverse().find((act) => act.act === "zoom")?.zoom ?? 1
	const made = board(seed.shapes, zoom)
	const before = made.before()
	for (const act of scenario.acts) {
		made.act(act)
	}
	const after = made.after()
	const wrong: Array<string> = []
	if (scenario.expect.picked !== undefined) {
		const said = [...scenario.expect.picked].sort()
		const got = made.picked()
		if (said.join(" ") !== got.join(" ")) {
			wrong.push(
				`picked ${got.length > 0 ? got.join(", ") : "nothing"}, wanted ${said.join(", ") || "nothing"}`,
			)
		}
	}
	for (const move of scenario.expect.moved ?? []) {
		const was = before[move.shape]
		const now = after[move.shape]
		if (was === undefined || now === undefined) {
			wrong.push(`${move.shape} has no box ${was === undefined ? "before" : "after"}`)
			continue
		}
		const dx = (now.x - was.x) * zoom
		const dy = (now.y - was.y) * zoom
		if (Math.abs(dx - move.by[0]) > 2 || Math.abs(dy - move.by[1]) > 2) {
			wrong.push(
				`${move.shape} went ${Math.round(dx)},${Math.round(dy)}, wanted ${move.by[0]},${move.by[1]}`,
			)
		}
	}
	const movedNames = new Set((scenario.expect.moved ?? []).map((each) => each.shape))
	for (const [id, was] of Object.entries(before)) {
		if (movedNames.has(id) || (scenario.expect.excused ?? []).includes(id)) {
			continue
		}
		const now = after[id]
		if (now === undefined) {
			wrong.push(`${id} is gone`)
			continue
		}
		if (now.x !== was.x || now.y !== was.y || now.w !== was.w || now.h !== was.h) {
			wrong.push(`${id} went from ${was.x},${was.y} to ${now.x},${now.y} unasked`)
		}
	}
	// what the picked selection offers where a handle is said: the same rule the press and the
	// hover use, and what the drawn handles say
	for (const each of scenario.expect.handles ?? []) {
		const b = after[each.at.shape]
		if (b === undefined) {
			wrong.push(`${each.at.shape} has no box for a handle`)
			continue
		}
		const screen = { x: b.x * zoom, y: b.y * zoom, w: b.w * zoom, h: b.h * zoom }
		const on = handleAt(
			{ x: 0, y: 0, zoom },
			{ x: b.x, y: b.y, w: b.w, h: b.h },
			0,
			atPart(screen, each.at.part),
			// what a single editable shape's selection shows, as the canvas draws it
			{ resizable: true, rotatable: true, reach: 6 },
		)
		const got = on ?? null
		if (got !== each.name) {
			wrong.push(
				`the selection offers ${got ?? "no handle"} at the ${each.at.part}, wanted ${each.name ?? "no handle"}`,
			)
		}
	}
	return wrong
}

describe("the gesture contract, by the reducer alone", () => {
	// what is listed in known.ts may fail here, until its fix lands; what is not listed may not
	const held: Record<string, { failed: number; passed: number }> = {}
	for (const scenario of contract) {
		if (scenario.app !== "board") {
			continue
		}
		it(`${scenario.name} [${scenario.id}]`, () => {
			const wrong = check(scenario)
			const book = (held[scenario.id] ??= { failed: 0, passed: 0 })
			if (wrong.length === 0) {
				book.passed += 1
				return
			}
			book.failed += 1
			if (known[scenario.id] === undefined) {
				throw new Error(`${scenario.id} is not in known.ts: ${wrong.join("; ")}`)
			}
		})
	}
	it("keeps known.ts honest", () => {
		const healed = Object.keys(known).filter(
			(id) => held[id] !== undefined && held[id].failed === 0,
		)
		assert.deepEqual(
			healed,
			[],
			"these findings fail nothing here any more: their fixes have landed, take them out of known.ts",
		)
	})
})
