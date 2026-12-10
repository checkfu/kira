import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Membership } from "./Person/Membership.middleware.ts"
import { Session } from "./Session.middleware.ts"

const AnyText = Domain.Sealed(Schema.String)

const TextReference = Schema.Struct({ subject: Schema.String, box: Schema.String })

/**
 * Opens stored text for an active person. Every record is visible to every
 * active person today; the check that the caller may see each record comes
 * with audiences (private teams).
 */
export class OpenTexts extends Domain.Query("OpenTexts", {
	input: { texts: Schema.Array(TextReference) },
	success: Schema.Record(Schema.String, Schema.String),
	middleware: [Session, Membership],
}) {}

export const OpenTextsLive = OpenTexts.toLayer(
	Effect.gen(function* () {
		const vault = yield* Domain.Vault
		return Effect.fn(function* ({ texts }) {
			const opened: Record<string, string> = {}
			for (const text of texts) {
				const value = yield* vault.open(AnyText, text).pipe(Effect.orDie)
				if (Option.isSome(value)) {
					opened[text.box] = value.value
				}
			}
			return opened
		})
	}),
)
