import { assert, describe, it } from "@effect/vitest"
import * as Schema from "effect/Schema"
import {
	CURRENT_HOST,
	lacksOf,
	OpenApi,
	releaseOf,
	RUN_DIFF,
	takesBudgets,
} from "../src/HostCan.ts"
import live from "./fixtures/openapi-fc9c5a06.json" with { type: "json" }
import newest from "./fixtures/openapi-bce2a9f6.json" with { type: "json" }

// The fixtures are the documents two releases of the agent service publish, cut to every path and
// the requests kira chooses a shape for, without their descriptions.

const read = (document: unknown) => releaseOf(Schema.decodeUnknownSync(OpenApi)(document))

describe("what the agent service's release can do", () => {
	it("is read from the newest release as everything kira asks of it", () => {
		const release = read(newest)
		assert.deepStrictEqual(release.can, CURRENT_HOST)
		assert.isTrue(release.routes.has(`get ${RUN_DIFF}`))
		assert.deepStrictEqual(lacksOf(release), [])
	})

	it("is read from the release before as all but what came since, said in sentences", () => {
		const release = read(live)
		// both hold a bot to a monthly limit; one with no such route has none to offer
		assert.isTrue(takesBudgets(release))
		assert.include(lacksOf(read({ paths: {} })), "A bot can't be given a monthly limit.")
		assert.include(
			lacksOf(read({ paths: {} })),
			"Model keys can't be managed from kira on this agent service: update Checkfu.",
		)
		assert.deepStrictEqual(release.can, {
			...CURRENT_HOST,
			machines: false,
			whileRunning: false,
		})
		assert.deepStrictEqual(lacksOf(release), [
			"A project can't set its machines' size, or when they sleep.",
			"A message sent while an agent works is read when its turn is over, not at once.",
			"A hosted session's changes can't be read.",
			"A hosted session's files can't be opened.",
			"A hosted session's files can't be put back to before a turn.",
		])
	})

	it("says a held call's words may be changed only on a release that names it", () => {
		assert.isFalse(CURRENT_HOST.editedInput)
		const post = { properties: { edited_input: {} } }
		assert.isTrue(read({ paths: { "/v1/sessions/{session_id}/events": { post } } }).can.editedInput)
	})

	it("is found where a request refers to a shape written elsewhere, even one that holds itself", () => {
		const release = read({
			paths: {
				"/v1/sessions/{session_id}/events": { post: { $ref: "#/components/schemas/Send" } },
			},
			components: {
				schemas: {
					Send: { properties: { while_running: {}, next: { $ref: "#/components/schemas/Send" } } },
				},
			},
		})
		assert.isTrue(release.can.whileRunning)
		assert.isFalse(release.can.editedInput)
		// a word only in a description is not the word
		assert.isFalse(
			read({ paths: { "/v1/environments": { post: { description: "no browser yet" } } } }).can
				.browsers,
		)
	})
})
