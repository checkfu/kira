import { Schema, SchemaAST } from "effect"
import { assert, describe, it } from "vitest"
import { Acts, decode, fieldsOf, withoutRefusedNulls } from "../src/DoorSchemas.ts"

// KIR-644: null in an optional field means the field left out, for every command and at every depth.

/** The names of a command's fields that a schema takes as text or a value but not as null. */
const optionalFieldsOf = (name: keyof typeof Acts) =>
	fieldsOf(Acts[name].input).filter((field) => field.optional)

/** Whether a field's schema takes null itself (a field that may be cleared). */
const takesNull = (name: keyof typeof Acts, field: string) => {
	const ast = Acts[name].input.ast
	if (!SchemaAST.isObjects(ast)) {
		return false
	}
	const found = ast.propertySignatures.find((each) => String(each.name) === field)
	return (
		found !== undefined && Schema.is(Schema.make<Schema.Codec<unknown, unknown>>(found.type))(null)
	)
}

describe("null where a field is optional", () => {
	it("is taken for the field left out, in every optional field of every command, unless the field takes null itself", () => {
		const checked: Array<string> = []
		for (const name of Object.keys(Acts).filter(
			(each): each is keyof typeof Acts => each in Acts,
		)) {
			for (const field of optionalFieldsOf(name)) {
				const sent = { [field.name]: null }
				const read = withoutRefusedNulls(Acts[name].input, sent)
				if (takesNull(name, field.name)) {
					assert.deepStrictEqual(read, sent, `${name}.${field.name} may be null: it stays`)
				} else {
					assert.deepStrictEqual(read, {}, `${name}.${field.name} null reads as left out`)
				}
				checked.push(`${name}.${field.name}`)
			}
		}
		assert.isAbove(checked.length, 100)
	})

	it("is taken for the field left out at depth: a definition's bot, the case an agent met", () => {
		const read = decode(Acts.AutomationSaveDraft.input, {
			automation: "a1",
			was: 0,
			definition: {
				trigger: { kind: "manual" },
				start: "go",
				steps: {},
				bot: null,
				budget: 0,
			},
		})
		assert.isUndefined(read.definition.bot)
	})

	it("leaves a null in a needed field as it was, refused in words, and a null the schema takes as it is", () => {
		// the issue a comment is on is needed
		assert.throws(() => decode(Acts.IssueRename.input, { issue: null, title: "x" }))
		// a due date may be cleared by null: it is kept, not read as left out
		const read = decode(Acts.IssueSetDue.input, { issue: "KIR-1", due: null })
		assert.strictEqual(read.due, null)
	})
})
