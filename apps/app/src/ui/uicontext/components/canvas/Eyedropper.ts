import { Data, Effect } from "effect"

// The screen's eyedropper, where the browser has one: the next press anywhere on the screen gives
// that point's color. It opens only from a press or a key of the person's own.

interface EyeDropperApi {
	readonly open: () => Promise<{ readonly sRGBHex: string }>
}

declare global {
	// eslint-disable-next-line no-var -- how a global is declared
	var EyeDropper: (new () => EyeDropperApi) | undefined
}

/** No color came of it: the browser has no eyedropper, or it was put away (Escape). */
export class NoColorPicked extends Data.TaggedError("NoColorPicked")<{
	readonly unsupported: boolean
}> {}

export const hasEyedropper = /* @__PURE__ */ Effect.sync(() => globalThis.EyeDropper !== undefined)

/** A color off the screen, as #rrggbb. */
export const colorFromScreen: Effect.Effect<string, NoColorPicked> = /* @__PURE__ */ Effect.suspend(
	() => {
		const Picker = globalThis.EyeDropper
		return Picker === undefined
			? Effect.fail(new NoColorPicked({ unsupported: true }))
			: Effect.tryPromise({
					try: () => new Picker().open(),
					catch: () => new NoColorPicked({ unsupported: false }),
				}).pipe(Effect.map((picked) => picked.sRGBHex))
	},
)
