import { Schema } from "effect"
import type { Change } from "./Values.ts"

// A session's model, or what else its agent lets be set, changed while it goes, or its conversation
// made shorter. Kept as a line of its
// history, so a reader of the conversation knows why the agent went on differently.

/** The history line's field: noted there alone, and no column of the session. */
export const SETTING = "setting"

export const SettingChanged = Schema.Union([
	/** a session on the host runs on another model, by the host's ids; `from` null for the host's first */
	Schema.TaggedStruct("Model", { model: Schema.String, from: Schema.NullOr(Schema.String) }),
	/** the host would not take the model its person picked: it goes on with the one it had */
	Schema.TaggedStruct("ModelRefused", { model: Schema.String }),
	/** an agent on a machine stands otherwise: what of it, and how it stands now, in its own words */
	Schema.TaggedStruct("Option", { name: Schema.String, to: Schema.String }),
	/** a session on the host had its older messages made shorter: its agent reads a summary of them */
	Schema.TaggedStruct("Compacted", {}),
])
export type SettingChanged = typeof SettingChanged.Type

const Kept = Schema.fromJsonString(SettingChanged)
export const writeSetting = Schema.encodeSync(Kept)
const read = Schema.decodeUnknownOption(Kept)

/** Each time something was set otherwise, the oldest first. */
export const settingsIn = (
	history: ReadonlyArray<Change>,
): ReadonlyArray<{ readonly set: SettingChanged; readonly seq: number; readonly at: number }> =>
	history
		.filter((line) => line.field === SETTING)
		.toSorted((one, other) => one.seq - other.seq)
		.flatMap((line) => {
			const kept = read(line.now)
			return kept._tag === "Some" ? [{ set: kept.value, seq: line.seq, at: line.at }] : []
		})
