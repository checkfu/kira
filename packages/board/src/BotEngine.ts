import { Schema } from "effect"
import { MachineId } from "./Machines.ts"

/**
 * What runs a bot's conversations with its own person, and its tasks, in place of the agent service: a
 * coding tool on a computer of theirs, on the plan they pay that tool's maker for. Null is the service.
 * What others set off (a watch, a mention, a teammate, an app) runs on the service all the same: words
 * that are not its person's never reach their computer by themselves.
 */
export const BotEngine = Schema.Struct({
	machine: MachineId,
	/** which of the machine's tools runs it, by the id the machine knows it by */
	tool: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
	/** and what its person calls that tool */
	name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
})
export type BotEngine = typeof BotEngine.Type

const EngineJson = Schema.fromJsonString(BotEngine)
/** It as a bot's row keeps it. */
export const engineText = ({ machine, tool, name }: BotEngine): string =>
	JSON.stringify({ machine, tool, name })
/** The same read back; the service where nothing is kept, or nothing that can be read. */
export const engineOf = (text: string | null): BotEngine | null => {
	const read = text === null ? undefined : Schema.decodeOption(EngineJson)(text)
	return read?._tag === "Some" ? read.value : null
}
/** The field of a bot's record that holds it. */
export const EngineText = Schema.String.check(
	Schema.makeFilter((text: string) => Schema.decodeOption(EngineJson)(text)._tag === "Some"),
)

/** The run of a conversation that is on its person's machine: it is no session of the agent service's. */
const ON_A_MACHINE = "machine:"
export const machineRun = (chat: string): string => `${ON_A_MACHINE}${chat}`
/** The conversation such a run is, or null for a run of the agent service's. */
export const chatOfMachineRun = (run: string): string | null =>
	run.startsWith(ON_A_MACHINE) ? run.slice(ON_A_MACHINE.length) : null
