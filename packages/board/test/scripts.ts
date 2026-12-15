import { Schema } from "effect"

/** A step's script run as the agent service runs it: handed the trigger and each step's answer. */
export const ranScript = (script: string, trigger: Schema.Json, nodes: Schema.Json): Schema.Json =>
	Schema.decodeUnknownSync(Schema.Json)(
		Reflect.apply(new Function("trigger", "nodes", script), undefined, [trigger, nodes]),
	)
