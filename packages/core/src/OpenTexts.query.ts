import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { digestIn, TextStore } from "@kira/kit/Text"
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

/** A stored text is the JSON the vault sealed: a string, for every text a screen opens. */
const decodeText = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.String))

export const OpenTextsLive = OpenTexts.toLayer(
	Effect.gen(function* () {
		const vault = yield* Domain.Vault
		// Where the vault keeps texts in a store, a list's texts are read together, not one by one.
		const store = yield* Effect.serviceOption(TextStore)
		const one = (text: typeof TextReference.Type) =>
			vault.open(AnyText, text).pipe(
				Effect.orDie,
				Effect.map((value) => [text.box, value] as const),
			)
		return Effect.fn(function* ({ texts }) {
			const stored = Option.isNone(store)
				? []
				: texts.flatMap((text) => {
						const digest = digestIn(text.box)
						return digest === undefined ? [] : [{ text, record: text.subject, digest }]
					})
			const bodies = Option.isNone(store)
				? []
				: yield* store.value.getMany(stored.map(({ record, digest }) => ({ record, digest })))
			const found = new Map(
				bodies.map(({ record, digest, body }) => [`${record}\n${digest}`, body]),
			)
			const together = new Set(stored.map(({ text }) => text))
			const others = yield* Effect.forEach(
				texts.filter((text) => !together.has(text)),
				one,
			)
			return Object.fromEntries([
				...stored.flatMap(({ text, record, digest }) => {
					const body = found.get(`${record}\n${digest}`)
					const value = body === undefined ? Option.none() : decodeText(body)
					return Option.isSome(value) ? [[text.box, value.value] as const] : []
				}),
				...others.flatMap(([box, value]) =>
					Option.isSome(value) ? [[box, value.value] as const] : [],
				),
			])
		})
	}),
)
