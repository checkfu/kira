import { Acts } from "@kira/board/DoorSchemas"
import { assert, describe, it } from "vitest"
import { CATALOG, CATALOG_APPS, actionsOf, appOf, catalogAction } from "../src/AutomationCatalog.ts"

// The catalog is how a step that does something in Kira reads: every action is a command the door
// has, named once, under an app the picker lists.

describe("the automation catalog", () => {
	it("lists only commands the door has, each once", () => {
		const commands = CATALOG.map((each) => each.command)
		assert.strictEqual(new Set(commands).size, commands.length)
		for (const command of commands) {
			assert.isTrue(command in Acts, `${command} is not a door command`)
		}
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

	it("finds an action by its command", () => {
		assert.strictEqual(catalogAction("IssueFile")?.name, "Create issue")
		assert.isUndefined(catalogAction("Undo"))
	})
})
