import * as Effect from "effect/Effect"
import * as Path from "effect/Path"

/**
 * Effect's `Path`, got once, for the places that make a path as plain text with no effect around
 * them. The connector runs on macOS and Linux, where the layer's own paths are the machine's.
 */
export const paths: Path.Path = Effect.runSync(
	Effect.provide(Effect.service(Path.Path), Path.layer),
)

/** What separates the folders of `PATH`. */
export const PATH_DELIMITER = ":"
