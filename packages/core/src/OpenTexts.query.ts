import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { digestIn, openTexts, textKey, TextStore } from "@kira/kit/Text"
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
		// Where the vault keeps texts in a store, a list's texts are read together, through the kit.
		const store = yield* Effect.serviceOption(TextStore)
		const one = (text: typeof TextReference.Type) =>
			vault.open(AnyText, text).pipe(
				Effect.orDie,
				Effect.map((value) => [text.box, value] as const),
			)
		return Effect.fn(function* ({ texts }) {
			const stored = Option.isNone(store)
				? []
				: texts.filter((text) => digestIn(text.box) !== undefined)
			const opened = Option.isNone(store)
				? new Map<string, string>()
				: yield* Effect.provideService(openTexts(stored), TextStore, store.value)
			const together = new Set(stored)
			const others = yield* Effect.forEach(
				texts.filter((text) => !together.has(text)),
				one,
			)
			return Object.fromEntries([
				...stored.flatMap((text) => {
					const body = opened.get(textKey(text))
					return body === undefined ? [] : [[text.box, body] as const]
				}),
				...others.flatMap(([box, value]) =>
					Option.isSome(value) ? [[box, value.value] as const] : [],
				),
			])
		})
	}),
)
