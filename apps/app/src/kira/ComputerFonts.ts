import { Data, Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

// The fonts on this computer, where the browser shows them to a page (Chromium does, others
// don't). It asks the person the first time, and only from a press or a key of their own.

interface ComputerFont {
	readonly family: string
	readonly fullName: string
	readonly blob: () => Promise<Blob>
}

declare global {
	// eslint-disable-next-line no-var -- how a global is declared
	var queryLocalFonts: (() => Promise<ReadonlyArray<ComputerFont>>) | undefined
}

/** The browser has no way to show them, or the person said no. */
class NoComputerFonts extends Data.TaggedError("NoComputerFonts")<{
	readonly unsupported: boolean
}> {}

const computerFonts = Effect.suspend(() => {
	const asked = globalThis.queryLocalFonts
	return asked === undefined
		? Effect.fail(new NoComputerFonts({ unsupported: true }))
		: Effect.tryPromise({
				try: () => asked(),
				catch: () => new NoComputerFonts({ unsupported: false }),
			})
})

/** Whether a page may ask for them at all. */
export const showsComputerFonts = (): boolean => globalThis.queryLocalFonts !== undefined

/** The most files of one family brought in. */
const FILES_MOST = 20

/** A family's files, each read when it is wanted. */
export const filesOfFamily = (family: string) =>
	Effect.map(computerFonts, (fonts) =>
		fonts
			.values()
			.filter((font) => font.family === family)
			.take(FILES_MOST)
			.map((font) => ({
				name: font.fullName,
				bytes: Effect.tryPromise({
					try: async () => (await font.blob()).arrayBuffer(),
					catch: () => new NoComputerFonts({ unsupported: false }),
				}),
			}))
			.toArray(),
	)

/** What came of asking. */
export const ComputerFontsTold = UiSchema.TaggedEnum({
	Listed: { families: Schema.Array(Schema.String) },
	/** the person, or their browser, said no */
	Refused: {},
})

export class ListComputerFonts extends Command.Service<ListComputerFonts>()(
	"kira/ListComputerFonts",
	{ args: {}, success: ComputerFontsTold },
) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			computerFonts.pipe(
				Effect.match({
					onSuccess: (fonts) =>
						ComputerFontsTold.Listed({
							families: [...new Set(fonts.map((font) => font.family))].toSorted((one, other) =>
								one.localeCompare(other),
							),
						}),
					onFailure: () => ComputerFontsTold.Refused(),
				}),
			),
		),
	)
}
