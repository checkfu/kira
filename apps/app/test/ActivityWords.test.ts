import { NO_CLOUD } from "@kira/board/CloudEnvironment"
import type { CloudEnvironment } from "@kira/board/CloudEnvironment"
import { ProjectField } from "@kira/board/Projects"
import { assert, describe, it } from "vitest"
import { saidOf } from "../src/ActivityFeed.ts"
import type { ActivityLine } from "../src/Issue.ts"

// What a project's Activity says of a setting it changed: in words. Never the setting's own text (JSON,
// the host's ids), which a person cannot read and is not theirs to see.

const project = { what: "project", fields: [] }

const line = (field: string, was: ActivityLine["was"], now: ActivityLine["now"]): ActivityLine => ({
	seq: 1,
	type: "project",
	record: "p1",
	field,
	was,
	now,
	by: "ben@example.com",
	kind: "person",
	for: null,
	door: "screen",
	at: 1,
	undoes: null,
	outside: false,
	along: null,
	run: null,
	cut: false,
	called: null,
})

const stored = (cloud: Partial<CloudEnvironment>, env = "env_00000000000000000000000001") =>
	JSON.stringify({ cloud: { ...NO_CLOUD, ...cloud }, env })

const said = (field: string, was: ActivityLine["was"], now: ActivityLine["now"]) =>
	saidOf(line(field, was, now), project, [])

/** An id the host made, or a value's own text: nothing a person reads. */
const RAW = /[{}[\]]|\b(?:env|vlt|vault|agent)_[0-9a-z]{6,}/u

describe("what a project's activity says of its settings", () => {
	it("says the cloud environment in words: what was added or taken away, not its JSON", () => {
		const added = said("cloud", null, stored({ apt: ["ripgrep"] }))
		assert.strictEqual(added, "changed the cloud environment: added ripgrep")
		const more = said(
			"cloud",
			stored({ apt: ["ripgrep"] }),
			stored({ apt: ["jq"], size: "standard-2" }),
		)
		assert.strictEqual(
			more,
			"changed the cloud environment: added jq; removed ripgrep; set the machine size to standard-2",
		)
		assert.strictEqual(said("cloud", stored({}), null), "removed the cloud environment")
		assert.strictEqual(
			said("cloud", stored({}), stored({}, "env_00000000000000000000000002")),
			"changed the cloud environment",
		)
	})

	it("says the vaults and the environment picked, without the ids", () => {
		assert.strictEqual(
			said("vaults", null, "vlt_000001 vlt_000002"),
			"chose the passwords and keys its sessions get",
		)
		assert.strictEqual(
			said("vaults", "vlt_000001", null),
			"removed the passwords and keys its sessions get",
		)
		assert.strictEqual(
			said("environment", null, "env_00000000000000000000000001"),
			"chose a cloud environment of the agent service",
		)
		assert.strictEqual(
			said("environment", "env_1", null),
			"took back the cloud environment it chose",
		)
	})

	it("never prints JSON or a host's id for any setting a project has, whatever it was set to", () => {
		const raw = [
			stored({ apt: ["ripgrep"] }),
			"vlt_000001",
			"env_00000000000000000000000001",
			'{"a":1}',
			'["x"]',
		]
		// a title is what its person typed: shown as they typed it
		for (const field of ProjectField.literals.filter((one) => one !== "title")) {
			for (const now of raw) {
				for (const was of [null, ...raw]) {
					const text = said(field, was, now)
					assert.notMatch(text, RAW, `${field}: ${was} -> ${now} said "${text}"`)
				}
			}
		}
	})
})

describe("what an issue's activity says of a field whose values are ids", () => {
	const issue = {
		what: "issue",
		fields: [
			{
				key: "project",
				label: "Project",
				kind: "select" as const,
				options: [{ value: "project_774bee59c0ce41a2", label: "Launch" }],
			},
		],
	}

	it("names the project its option names (KIR-1038)", () => {
		const moved = { ...line("project", null, "project_774bee59c0ce41a2"), type: "issue" }
		assert.strictEqual(saidOf(moved, issue, []), "set the project to Launch")
	})

	it("says only that it changed when no option names it", () => {
		const gone = { ...line("project", null, "project_000000000000dead"), type: "issue" }
		assert.strictEqual(saidOf(gone, issue, []), "changed the project")
	})
})
