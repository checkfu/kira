import { Effect, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { Kept } from "./Kept.ts"
import type { KeptValue } from "./Kept.ts"

// The setup offered once to the person who started the workspace, after they started it: a model
// key, then connecting an AI app, then running coding sessions on this computer, each skippable. Where they stand is one state with a case for
// each step, kept by this browser so a reload goes on where it was, and a step answered or skipped
// is not asked again. What was skipped stays in it (`Done` holds each answer), for Settings to say
// what is not set up.

/** How a step ended: done, or skipped. */
const Answer = Schema.Literals(["Done", "Skipped"])
type Answer = typeof Answer.Type

/**
 * Where the setup stands:
 * - AskingKey: the model key is being asked.
 * - AskingConnect: the key is answered (`key`); connecting an AI app is being asked.
 * - AskingMachine: both are answered; running coding sessions on this computer is being asked.
 * - Done: all are answered, and nothing is asked again. A state kept before the machine step
 *   existed has no `machine`: it reads as done, since that person has finished.
 * A step that comes later is one more case.
 */
export const Onboarding = Schema.Union([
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

/** The setup of someone who has just started the workspace. */
export const STARTED: Onboarding = { _tag: "AskingKey" }

/** Where the setup goes on from, once the step being asked is answered. */
export const answered = (stage: Onboarding, answer: Answer): Onboarding => {
	switch (stage._tag) {
		case "AskingKey": {
			return { _tag: "AskingConnect", key: answer }
		}
		case "AskingConnect": {
			return { _tag: "AskingMachine", key: stage.key, connect: answer }
		}
		case "AskingMachine": {
			return { _tag: "Done", key: stage.key, connect: stage.connect, machine: answer }
		}
		case "Done": {
			return stage
		}
	}
}

/** Where the setup stands once every step still being asked is skipped: done, with the answers given kept. */
export const skippedRest = (stage: Onboarding): Onboarding =>
	stage._tag === "Done" ? stage : skippedRest(answered(stage, "Skipped"))

/** Whether a step is being asked: the screen the setup shows, rather than the app. */
export const asking = (stage: Onboarding | null): stage is Exclude<Onboarding, { _tag: "Done" }> =>
	stage !== null && stage._tag !== "Done"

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
