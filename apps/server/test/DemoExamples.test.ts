import { Acts } from "@kira/board/DoorSchemas"
import { Schema } from "effect"
import { assert, it } from "vitest"
import { APP_MCP_STEPS } from "../../www/src/scripts/demo-steps.ts"
import { DoorTools } from "../src/DoorTools.ts"

const check = (schema: Schema.ConstraintDecoder<unknown>, value: unknown) =>
	Schema.decodeUnknownSync(schema)(value, { onExcessProperty: "error" })

const validate = (fn: string, args: unknown) => {
	const tool = Object.entries(DoorTools.tools).find(([name]) => name === fn)?.[1]
	assert.isDefined(tool, fn)
	check(tool.parametersSchema, args)
	if (fn === "act") {
		const { command, input } = Schema.decodeUnknownSync(DoorTools.tools.act.parametersSchema)(args)
		check(Acts[command].input, input)
	}
}
for (const [tab, steps] of APP_MCP_STEPS) {
	for (const step of steps) {
		it(tab + " / " + step.label, () => {
			for (const call of [step.call, step.then]) {
				if (call === undefined) {
					continue
				}
				if (call.fn === "UI demo") {
					assert.isString(call.args)
				} else {
					validate(call.fn, call.args)
				}
			}
		})
	}
}
it("rejects invented tools, fields and incomplete actions", () => {
	assert.throws(() => validate("read", { issue: "KIR-12" }))
	assert.throws(() => validate("get", { session: "s_fix" }))
	assert.throws(() =>
		validate("act", {
			command: "AutomationRun",
			input: { automation: "auto_triage", name: "Triage" },
		}),
	)
	assert.throws(() =>
		validate("act", { command: "DocSuggest", input: { doc: "doc_notes", summary: "Launch" } }),
	)
})
