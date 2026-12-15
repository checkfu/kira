import { Context, Effect, Layer, Option, Schema } from "effect"

// What the browser keeps for a person: how they show their lists, what Enter does. One service, so
// the storage it is in is named once and what a browser refuses is let go of in one place: where it
// keeps nothing, everything starts as it would for someone new, and a choice holds on its page.

/** The browser's own storage, or this tab's, which ends with it. */
export type KeptWhere = "browser" | "tab"

/** A thing kept: its name there, how it is written, and what it is for a person who never chose. */
export interface KeptValue<A, None> {
	readonly key: string
	readonly where: KeptWhere
	readonly as: Schema.Codec<A, string>
	readonly otherwise: None
}

interface KeptReads {
	/** What is kept, or its `otherwise` for nothing kept, or for what no longer reads. */
	readonly read: <A, None>(value: KeptValue<A, None>) => Effect.Effect<A | None>
	readonly keep: <A, None>(value: KeptValue<A, None>, to: A) => Effect.Effect<void>
}

type Opened = Pick<Storage, "getItem" | "setItem">

/** The browser would not read or write: its storage is off, refused to this page, or full. */
class NotKept extends Schema.TaggedError<NotKept, { readonly brand: unique symbol }>()("NotKept", {
	cause: Schema.Unknown,
}) {}

/** Kept in what `open` gives, asked for at each use: a browser may refuse even to name it. */
export const keptIn = (open: (where: KeptWhere) => Opened): KeptReads => ({
	read: ({ key, where, as, otherwise }) =>
		Effect.try({
			try: () => open(where).getItem(key),
			catch: (cause) => new NotKept({ cause }),
		}).pipe(
			Effect.map((text) => Option.getOrElse(Schema.decodeUnknownOption(as)(text), () => otherwise)),
			Effect.orElseSucceed(() => otherwise),
		),
	keep: ({ key, where, as }, to) =>
		Schema.encodeEffect(as)(to).pipe(
			Effect.flatMap((text) =>
				Effect.try({
					try: () => {
						open(where).setItem(key, text)
					},
					catch: (cause) => new NotKept({ cause }),
				}),
			),
			Effect.ignore,
		),
})

export class Kept extends Context.Service<Kept, KeptReads>()("kira/Kept") {
	static readonly layer = Layer.succeed(
		Kept,
		keptIn((where) => (where === "tab" ? sessionStorage : localStorage)),
	)
}
