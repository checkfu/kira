import { NodeServices } from "@effect/platform-node"
import * as Effect from "effect/Effect"
import { thisMachine } from "../src/Machine.ts"

/** This machine as a test has it: the real git and files, taken from the services Node gives. */
export const here = Effect.runSync(Effect.provide(thisMachine, NodeServices.layer))

/** git on this machine. */
export const git = here.git
