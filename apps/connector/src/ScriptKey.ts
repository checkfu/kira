import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { paths } from "./Paths.ts"
import { doorOf, keepOwn, keptPath, SignInError } from "./SignIn.ts"

/**
 * The key a person made for their scripts in kira's settings, and the door it opens. It is read from
 * KIRA_DOOR and KIRA_KEY, or from a file only this account can read, and never from what is typed after
 * a command, which other programs here can see and a shell remembers. It is not this machine's sign-in:
 * that holds the machine's line and opens nothing a key does.
 */
export interface ScriptKey {
	readonly door: string
	readonly key: Redacted.Redacted
}

const isKey = Schema.is(Schema.String.check(Schema.isPattern(/^ksk_[0-9a-f]{64}$/u)))
const KeyFile = Schema.fromJsonString(Schema.Struct({ door: Schema.String, key: Schema.String }))

/** Where it is kept: beside the machine's sign-in. */
export const scriptKeyPath = () => paths.join(paths.dirname(keptPath()), "key.json")

const failed = (message: string) => new SignInError({ message })

/** A key and a door as they were given, or why they are none. */
export const scriptKeyOf = (address: string, given: string) =>
	Effect.gen(function* () {
		const door = doorOf(address)
		const key = given.trim()
		if (door === undefined) {
			return yield* failed(
				"That is not kira's door address. Settings, Connect an AI app shows it: it begins with https://.",
			)
		}
		if (!isKey(key)) {
			return yield* failed(
				"That is not a key for scripts. Make one in kira's Settings, Connect an AI app: it begins with ksk_.",
			)
		}
		return { door, key: Redacted.make(key) } satisfies ScriptKey
	})

export const keepScriptKey = ({ door, key }: ScriptKey) =>
	keepOwn(scriptKeyPath(), { door, key: Redacted.value(key) })

/** The key to call with. */
export const scriptKey = Effect.gen(function* () {
	const { KIRA_DOOR: door, KIRA_KEY: key } = process.env
	if (door !== undefined && key !== undefined) {
		return yield* scriptKeyOf(door, key)
	}
	if (door !== undefined || key !== undefined) {
		return yield* failed("Set KIRA_DOOR and KIRA_KEY together, or neither.")
	}
	const files = yield* FileSystem.FileSystem
	const stored = yield* Effect.option(files.readFileString(scriptKeyPath()))
	const kept = Option.getOrUndefined(Option.flatMap(stored, Schema.decodeOption(KeyFile)))
	if (kept === undefined) {
		return yield* failed(
			"There is no key here yet. Make one in kira's Settings, Connect an AI app, then run: bun connector key <door address>",
		)
	}
	return yield* scriptKeyOf(kept.door, kept.key)
})
