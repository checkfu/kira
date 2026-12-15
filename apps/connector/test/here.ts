import { NodeServices } from "@effect/platform-node"
import * as Effect from "effect/Effect"
import * as Checkpoints from "../src/Checkpoints.ts"
import * as Landing from "../src/Landing.ts"
import * as Places from "../src/Places.ts"

// Places, git and the code host's program as they are on this machine, for the tests that run
// against git itself.

const here = <A>(made: Effect.Effect<A, never, NodeServices.NodeServices>) =>
	Effect.runSync(Effect.provide(made, NodeServices.layer))

export const git = here(Places.makeGit)
export const runHere = here(Landing.makeRun)
export const makePlaces = (run: Places.Git = git) => here(Places.makePlaces(run))
export const makeCheckpoints = (run: Places.Git) => here(Checkpoints.makeCheckpoints(run))
export const makeLanding = (places: Pick<Places.Places, "landing">, run: Landing.Run) =>
	here(Landing.makeLanding(places, run))
