import * as Domain from "@alchemy.run/domain"
import { identifier } from "@kira/kit/Identifier"
import * as Schema from "effect/Schema"

/** What a session is called: its first words, until someone renames it. */
export const CodeTitle = Domain.Sealed(
	Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
)
export type CodeTitle = typeof CodeTitle.Type

/** Which coding agent runs the session on Checkfu. */
export const CodeHarness = Schema.Literals(["pi", "claude-code", "codex"])
export type CodeHarness = typeof CodeHarness.Type

/** The model the agent runs on, as Checkfu names it: "claude-sonnet-5-5", "openrouter/anthropic/claude-sonnet-5.5". */
export const CodeModel = Schema.String.check(
	Schema.isMinLength(1),
	Schema.isMaxLength(200),
).annotate(identifier)
export type CodeModel = typeof CodeModel.Type

/** The Checkfu session that runs it: one Kira session is one Checkfu session. */
export const CheckfuSessionId = Schema.String.annotate(identifier)
export type CheckfuSessionId = typeof CheckfuSessionId.Type

/** What the person asked for when they started the session, kept so a failed start can be tried again. */
export const CodePrompt = Domain.Sealed(
	Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100_000)),
)
export type CodePrompt = typeof CodePrompt.Type

/**
 * Why Checkfu did not start a session's run: it said no (a model or key it won't take), or it could not be
 * reached or failed.
 */
export const CodeStartFailure = Schema.Literals(["refused", "unreachable"])
export type CodeStartFailure = typeof CodeStartFailure.Type
