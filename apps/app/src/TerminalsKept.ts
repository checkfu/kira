import { ShellId } from "@kira/board/MachineWords"
import { Effect, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { Kept } from "./Kept.ts"
import type { KeptValue } from "./Kept.ts"

/** Which shells of a session are shown at once, at most two, how they lie, and the names given to some. */
export const Looked = Schema.Struct({
	panes: Schema.Array(ShellId),
	split: Schema.Literals(["right", "down"]),
	names: Schema.Record(Schema.String, Schema.String),
})
export type Looked = typeof Looked.Type

export const keptFor = (id: string): KeptValue<Looked, null> => ({
	key: `session-terminals:${id}`,
	where: "tab",
	as: Schema.fromJsonString(Looked),
	otherwise: null,
})

/** Keeps how a session's terminals are shown, while its tab is open. */
export class KeepTerminals extends AppCommand.Service<KeepTerminals>()("kira/KeepTerminals", {
	args: { id: Schema.String, looked: Looked },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(store) =>
				({ id, looked }) =>
					store.keep(keptFor(id), looked),
		),
	)
}
