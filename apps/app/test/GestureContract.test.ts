import { assert, describe, it } from "vitest"
import { contract, judge, RUNNERS, runsIn, scenes } from "./gestures/contract.ts"
import type { Scenario } from "./gestures/contract.ts"
import { known, listed } from "./gestures/known.ts"
import { board } from "./gestures/reducer.ts"

// The contract's whiteboard scenarios, replayed through the reducer alone: each act is said as the
// DOM would say it, `Track.step` answers as it does in the browser, and what the acts did is read
// off the board's own shapes and the reducer's own events. A design's stage has no reducer replay
// yet: its scenarios are the browser's. What fails here and in the browser is the DOM and the
// geometry disagreeing, which is a bug either way; what is listed in known.ts is a finding whose
// fix has yet to land.

const check = (scenario: Scenario): Array<string> => {
	const seed = scenes[scenario.scene]
	if (seed === undefined || seed.app !== "board") {
		throw new Error(`The scene ${scenario.scene} is not a whiteboard`)
	}
	const zoom = [...scenario.acts].reverse().find((act) => act.act === "zoom")?.zoom ?? 1
	const made = board(seed.shapes, zoom, scenario.pointer)
	const before = made.boxes()
	for (const act of scenario.acts) {
		made.act(act)
	}
	return judge(scenario, {
		zoom,
		picked: made.picked(),
		before,
		after: made.boxes(),
		excused: made.named(),
		menuTarget: made.menuTarget(),
		typing: made.typing(),
		commentOn: made.commentOn(),
		arrowEnds: made.arrowEnds(),
	})
}

describe("the gesture contract, by the reducer alone", () => {
	// what is listed in known.ts may fail here, and must; what is not listed may not
	for (const scenario of contract) {
		if (!runsIn(scenario.app, "reducer")) {
			continue
		}
		it(`${scenario.name} [${scenario.id}]`, () => {
			const wrong = check(scenario)
			const open = listed(scenario.name, "reducer")
			if (wrong.length > 0 && !open) {
				throw new Error(`${scenario.name} is not in known.ts: ${wrong.join("; ")}`)
			}
			if (wrong.length === 0 && open) {
				throw new Error(`${scenario.name} holds now: take it out of known.ts`)
			}
		})
	}
	it("leaves no app's scenarios unchecked: the browser runs every app, and the replay only the whiteboard", () => {
		assert.deepStrictEqual(
			Object.entries(RUNNERS).filter(([, runners]) => !new Set<string>(runners).has("browser")),
			[],
		)
		assert.deepStrictEqual(
			[runsIn("board", "reducer"), runsIn("design", "reducer"), runsIn("design", "invariants")],
			[true, false, false],
		)
	})
	it("names each scenario once, since known.ts lists them by name", () => {
		const names = contract.map((scenario) => scenario.name)
		assert.deepEqual(
			names.filter((name, i) => names.indexOf(name) !== i),
			[],
		)
	})
	it("seeds a scene for every scenario, of the app the scenario runs on", () => {
		for (const scenario of contract) {
			const seed = scenes[scenario.scene]
			assert.ok(seed !== undefined, `${scenario.name} names no scene`)
			assert.equal(seed.app, scenario.app, `${scenario.name} runs on the ${scenario.app}`)
		}
	})
	it("lists only scenarios the contract has", () => {
		const names = new Set(contract.map((scenario) => scenario.name))
		assert.deepEqual(
			Object.keys(known).filter((name) => !names.has(name)),
			[],
		)
	})
})
