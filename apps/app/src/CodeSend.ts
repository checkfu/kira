import { Effect, Schema } from "effect"
import { HttpClient } from "effect/http"
import { AppCommand } from "./AppCommand.ts"
import { sendCode } from "./CodeSending.ts"
import { WhileRunning } from "./EnterKept.ts"

/**
 * Send a message to a session, with pictures when some were picked, or (with no text) stop its
 * turn. A message with none goes as words alone, as it always has.
 */
export class SendCode extends AppCommand.Service<SendCode>()("kira/SendCode", {
	args: {
		id: Schema.String,
		text: Schema.NullOr(Schema.String),
		local: Schema.optional(Schema.Boolean),
		files: Schema.optional(Schema.Array(Schema.instanceOf(globalThis.File))),
		/** while its agent works: steer the turn it is in, or wait for it to end; none: as the server has it */
		how: Schema.optional(WhileRunning),
		/** the composer's name for it (`Sent.id`): sent again after no answer, it is the same message */
		said: Schema.optional(Schema.String),
		/** whether it goes again by itself after no answer: to the host, which knows it by its name */
		again: Schema.optional(Schema.Boolean),
	},
	/** what the server says of it besides taking it ("it could only wait its turn"), or null */
	success: Schema.NullOr(Schema.String),
	/** the server's words for why not, or why the pictures can't go */
	error: Schema.String,
}) {
	static readonly layer = this.toLayer(Effect.map(Effect.service(HttpClient.HttpClient), sendCode))
}
