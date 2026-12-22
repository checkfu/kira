import { RuntimeContext } from "alchemy/RuntimeContext"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"

// Capturing the whole initialization context would replace the caller's services and span.
export const workspaceRuntime = Effect.map(RuntimeContext, (runtime) =>
	Context.make(RuntimeContext, runtime),
)
