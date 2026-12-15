import { Schema } from "effect"
import { runInThisContext } from "node:vm"

/** A step's script run as the agent service runs it: handed the trigger and each step's answer. */
export const ranScript = (script: string, trigger: Schema.Json, nodes: Schema.Json): Schema.Json =>
	Schema.decodeUnknownSync(Schema.Json)(
		runInThisContext(
			`((trigger, nodes) => {${script}\n})(${JSON.stringify(trigger)}, ${JSON.stringify(nodes)})`,
		),
	)
