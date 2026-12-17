import type { SaidPicture } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import type { CoreError, Terminal } from "./Core.ts"
import type { Pictures } from "./Pictures.ts"

// The words a session's owner sends its agent from kira, as they are typed into its terminal, and
// what the core's refusal to type them says. Delivering.ts types them. No log line has them.

/** Finds a session's live terminal, if it has one. */
export type Find = (session: string) => Effect.Effect<Terminal | undefined, CoreError>

/**
 * The words as they are pasted: line breaks and tabs as they are, and no other control
 * character, so none of them is a key to the program.
 */
const pasted = (text: string): string =>
	text.replaceAll(/\r\n?/gu, "\n").replaceAll(/[^\P{Cc}\n\t]/gu, "")

/** What typing a message came to; `working` for one that went to work just before it went in. */
type Typed = "sent" | "asks" | "working" | "no_terminal" | "failed"

export const typedAs = (error: CoreError): Typed => {
	switch (error.kind) {
		case "blocked": {
			return "asks"
		}
		case "status_mismatch": {
			return "working"
		}
		case "not_found":
		case "finished": {
			return "no_terminal"
		}
		default: {
			return "failed"
		}
	}
}

/** A message as it is typed: its words, then where each picture sent with them is kept. */
export const wordsWith = (
	keep: Pictures["keep"],
	session: string,
	said: string,
	pictures: ReadonlyArray<SaidPicture>,
) =>
	Effect.map(
		pictures.length === 0 ? Effect.succeed<ReadonlyArray<string>>([]) : keep(session, pictures),
		(paths) => pasted([said, ...paths].filter((part) => part !== "").join("\n")),
	)
