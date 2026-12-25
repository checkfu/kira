import type { Role } from "@kira/board/People"
import { Effect, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { Kept } from "./Kept.ts"
import type { KeptValue } from "./Kept.ts"

/** The steps with a screen of their own, all about agents. */
export const AgentStep = Schema.Literals(["key", "connect", "machine"])
type AgentStep = typeof AgentStep.Type
const AGENT_STEPS: ReadonlyArray<AgentStep> = ["key", "connect", "machine"]

export const Step = Schema.Literals(["import", "key", "connect", "machine"])
export type Step = typeof Step.Type

/** What whoever starts a workspace is offered: a model key only where bots can run to use it. */
export const started = (agentService: boolean): Onboarding => ({
	_tag: "Checklist",
	remaining: agentService ? ["import", ...AGENT_STEPS] : ["import", "connect", "machine"],
})

/** What everyone who joins after that is offered: the two that are their own. */
export const INVITED: Onboarding = { _tag: "Checklist", remaining: ["connect", "machine"] }

/** The role each step needs: nobody is offered one they can't finish. */
export const STEP_ROLES = {
	import: "admin",
	key: "admin",
	connect: "member",
	machine: "member",
} as const satisfies Record<Step, Role>

// Older browsers kept the next screen in a fixed sequence.
const Answer = Schema.Literals(["Done", "Skipped"])
export const Onboarding = Schema.Union([
	Schema.TaggedStruct("Checklist", { remaining: Schema.Array(Step) }),
	Schema.TaggedStruct("AskingKey", {}),
	Schema.TaggedStruct("AskingConnect", { key: Answer }),
	Schema.TaggedStruct("AskingMachine", { key: Answer, connect: Answer }),
	Schema.TaggedStruct("Done", {
		key: Answer,
		connect: Answer,
		machine: Answer.pipe(Schema.withDecodingDefaultKey(Effect.succeed("Done" as const))),
	}),
])
export type Onboarding = typeof Onboarding.Type

export const remaining = (stage: Onboarding | null): ReadonlyArray<Step> => {
	switch (stage?._tag) {
		case undefined:
		case "Done":
			return []
		case "AskingKey":
			return AGENT_STEPS
		case "AskingConnect":
			return ["connect", "machine"]
		case "AskingMachine":
			return ["machine"]
		case "Checklist":
			return stage.remaining
	}
}

/** Nothing kept: the setup was never offered here, and is not. */
const SETUP: KeptValue<Onboarding, null> = {
	key: "setup",
	where: "browser",
	as: Schema.fromJsonString(Onboarding),
	otherwise: null,
}

/** Reads where the setup stands in this browser: null when it was never offered. */
export class ReadOnboarding extends AppCommand.Service<ReadOnboarding>()("kira/ReadOnboarding", {
	args: {},
	success: Schema.NullOr(Onboarding),
}) {
	static readonly layer = this.toLayer(
		Effect.map(Effect.service(Kept), (kept) => () => kept.read(SETUP)),
	)
}

/** Keeps where the setup stands. */
export class KeepOnboarding extends AppCommand.Service<KeepOnboarding>()("kira/KeepOnboarding", {
	args: { stage: Onboarding },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(kept) =>
				({ stage }) =>
					kept.keep(SETUP, stage),
		),
	)
}
