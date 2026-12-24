import { assert, describe, it } from "vitest"
import {
	actionsOf,
	actWords,
	appOf,
	CATALOG,
	CATALOG_APPS,
	catalogAction,
} from "../src/ActCatalog.ts"
import { actOf, actProblem } from "../src/AutomationActs.ts"
import { Acts } from "../src/DoorSchemas.ts"

// The catalog is how a step that does something in kira reads: every action is a command the door
// has, named once, under an app the picker lists.

describe("the automation catalog", () => {
	it("lists only commands the door has, each once", () => {
		const commands = CATALOG.map((each) => each.command)
		assert.strictEqual(new Set(commands).size, commands.length)
		for (const command of commands) {
			assert.isTrue(command in Acts, `${command} is not a door command`)
			// SEEN: "Give a bot a task" was offered, and refused at every save
			assert.isDefined(actOf(command), `${command} is not one a step may take`)
		}
	})

	it("asks where a message is posted before it is turned on", () => {
		assert.strictEqual(
			actProblem("MessagePost", { body: "Hello" }),
			"Say where it is posted: a channel, an issue, a project or a doc.",
		)
		assert.isNull(actProblem("MessagePost", { channel: "general", body: "Hello" }))
		assert.isNull(actProblem("MessagePost", { issue: "{{trigger.body.key}}", body: "Hello" }))
	})

	it("gives every app an action and every action an app and words", () => {
		for (const app of CATALOG_APPS) {
			assert.isAbove(actionsOf(app.key).length, 0, `${app.name} has no action`)
		}
		for (const each of CATALOG) {
			assert.isDefined(appOf(each))
			assert.notStrictEqual(each.name.trim(), "")
			assert.notStrictEqual(each.says.trim(), "")
		}
	})

	it("names an action once within its app, so the picker never lists a twin", () => {
		for (const app of CATALOG_APPS) {
			const names = actionsOf(app.key).map((each) => each.name)
			assert.strictEqual(new Set(names).size, names.length)
		}
	})

	it("has the steps that write a table's rows", () => {
		assert.deepStrictEqual(
			actionsOf("tables").map((each) => each.command),
			["RowAdd", "RowSet", "RowArchive"],
		)
	})

	it("finds an action by its command", () => {
		assert.strictEqual(catalogAction("IssueFile")?.name, "Create issue")
		assert.isUndefined(catalogAction("Undo"))
	})

	it("says what an action does in one line, its project and what it is about as written", () => {
		assert.strictEqual(
			actWords("IssueFile", { title: "{{trigger.body.title}}", project: "Website" }),
			"Create an issue in Website: {{trigger.body.title}}",
		)
		assert.strictEqual(
			actWords("MessagePost", { channel: "bugs", body: "A new bug: {{trigger.body.title}}\nmore" }),
			"Post a message: A new bug: {{trigger.body.title}}",
		)
		assert.strictEqual(actWords("IssueArchive", { issue: "KIR-1" }), "Archive an issue")
		assert.strictEqual(actWords("SomethingNew", {}), "SomethingNew")
		assert.strictEqual(actWords("IssueFile", "not an object"), "Create an issue")
	})
})
