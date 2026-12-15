import { Effect, Layer } from "effect"
import { RepoAccessOf, SecretsOf } from "../src/ProjectSecrets.ts"
import { filePickerLayer } from "../src/ui/uicontext/components/FilePicker.core.ts"

// What a record's page asks for outside the board: the system's file picker, and, on a project's
// page, what the agent service holds of its repository access and secrets (none). A test that
// doesn't press them does not mind.

/** A world's services, with what a record's page needs from outside the board. */
export const withOutside = <A, E>(layer: Layer.Layer<A, E>) =>
	Layer.mergeAll(
		filePickerLayer({}),
		RepoAccessOf.toLayer(Effect.succeed(() => Effect.succeed({ _tag: "None" as const }))),
		SecretsOf.toLayer(Effect.succeed(() => Effect.succeed({ secrets: [] }))),
	).pipe(Layer.provideMerge(layer))
