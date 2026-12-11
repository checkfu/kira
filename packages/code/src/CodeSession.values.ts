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
