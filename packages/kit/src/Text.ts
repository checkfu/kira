import * as Domain from "@alchemy.run/domain"
import { vaultOver } from "@alchemy.run/domain/Vault"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

export class TextStore extends Context.Service<
	TextStore,
	{
		readonly put: (record: string, digest: string, text: string) => Effect.Effect<void>
		readonly get: (record: string, digest: string) => Effect.Effect<Option.Option<string>>
		/** Many texts in as few reads as the store can: a list opening its titles. Missing ones are left out. */
		readonly getMany: (
			names: ReadonlyArray<TextName>,
		) => Effect.Effect<ReadonlyArray<TextName & { readonly body: string }>>
		readonly erase: (record: string) => Effect.Effect<void>
	}
>()("Kit/TextStore") {}

/** One stored text: the record it belongs to and its digest. */
export interface TextName {
	readonly record: string
	readonly digest: string
}

const REFERENCE = "text."

/** The digest a sealed text's box names, or undefined for a box that is not a text reference. */
export const digestIn = (box: string) =>
	box.startsWith(REFERENCE) ? box.slice(REFERENCE.length) : undefined

export const TextReference = Schema.String

export const digestOf = (text: string) =>
	Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).pipe(
		Effect.map((hash) =>
			Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join(""),
		),
	)

export const TextVault = Layer.effect(
	Domain.Vault,
	Effect.gen(function* () {
		const store = yield* TextStore
		return vaultOver({
			seal: (record, text) =>
				digestOf(text).pipe(
					Effect.tap((digest) => store.put(record, digest, text)),
					Effect.map((digest) => REFERENCE + digest),
				),
			open: (record, reference) =>
				reference.startsWith(REFERENCE)
					? store.get(record, reference.slice(REFERENCE.length))
					: Effect.fail(
							Domain.VaultError.make({ subject: record, reason: "not a text reference" }),
						),
			shred: store.erase,
		})
	}),
)

export const TextStoreInMemory = Layer.sync(TextStore, () => {
	const texts = new Map<string, Map<string, string>>()
	return {
		put: (record, digest, text) =>
			Effect.sync(() => {
				texts.set(record, new Map(texts.get(record)).set(digest, text))
			}),
		get: (record, digest) =>
			Effect.sync(() => Option.fromUndefinedOr(texts.get(record)?.get(digest))),
		getMany: (names) =>
			Effect.sync(() =>
				names.flatMap(({ record, digest }) => {
					const body = texts.get(record)?.get(digest)
					return body === undefined ? [] : [{ record, digest, body }]
				}),
			),
		erase: (record) =>
			Effect.sync(() => {
				texts.delete(record)
			}),
	}
})
