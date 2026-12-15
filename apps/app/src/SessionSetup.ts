import { plainly, SetupAnswer, SetupShown } from "@kira/board/SetupWords"
import type { SetupPlan, SetupState } from "@kira/board/SetupWords"
import * as stylex from "@stylexjs/stylex"
import { Effect, Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Command, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { ALLOW_SETUP } from "./CodeConnect.ts"
import { call } from "./CodeRun.ts"
import { CodeGet } from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// What makes a session's new worktree ready on a person's machine, on the session's page. Before the
// agent starts: the machine's owner reads the very text that would run and how to allow it on the
// machine itself, watches it, and decides when it failed. After, it is the Setup tab: what was copied and what it wrote.
// Everyone else reads how far it is.

const READ_EVERY = "3 seconds"
/** Nothing said yet (a machine that is away, or a connector from before this), or over. */
const AWAITED = "10 seconds"

/** How far it is, read again until the agent has started. */
export class CodeSetupOf extends Query.Service<CodeSetupOf>()("kira/CodeSetupOf", {
	args: { id: Schema.String },
	success: SetupShown,
	/** the server's words for why not */
	error: Schema.String,
	staleTime: 0,
	refetchInterval: (result) =>
		AsyncResult.isSuccess(result) &&
		result.value.state !== null &&
		result.value.state._tag !== "Ready"
			? READ_EVERY
			: AWAITED,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(http, HttpClientRequest.get(`/api/code/sessions/${id}/setup`), SetupShown),
		),
	)
}

/** The machine's owner says no, again or anyway. A yes is said on the machine. */
export class AnswerSetup extends AppCommand.Service<AnswerSetup>()("kira/AnswerSetup", {
	args: { id: Schema.String, answer: SetupAnswer },
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [CodeSetupOf, CodeGet],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, answer }) =>
					HttpClientRequest.post(`/api/code/sessions/${id}/setup`).pipe(
						HttpClientRequest.bodyJson(answer),
						Effect.mapError(() => "This couldn't be sent."),
						Effect.flatMap((request) => call(http, request, Schema.Unknown)),
						Effect.asVoid,
					),
		),
	)
}

export const SetupLayers = Layer.mergeAll(CodeSetupOf.layer, AnswerSetup.layer)

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	head: { margin: 0, fontSize: font.base, fontWeight: 500, color: color.fg },
	note: { margin: 0, fontSize: font.sm, lineHeight: 1.5, color: color.muted },
	label: { margin: 0, fontSize: font.sm, color: color.fg },
	part: { display: "flex", flexDirection: "column", gap: space.xs, minWidth: 0 },
	text: {
		margin: 0,
		padding: space.md,
		maxBlockSize: 360,
		overflow: "auto",
		borderRadius: corner.control,
		backgroundColor: color.raised,
		color: color.fg,
		fontFamily: family.mono,
		fontSize: font.sm,
		lineHeight: 1.5,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	ends: { display: "flex", flexWrap: "wrap", gap: space.sm },
	command: { display: "flex", alignItems: "center", gap: space.sm },
	words: {
		minWidth: 0,
		fontFamily: family.mono,
		fontSize: font.sm,
		overflowWrap: "anywhere",
	},
})

/** Which files were copied, in words: their names, never what they hold. Null for none. */
export const copiedWords = ({ names, count }: { names: ReadonlyArray<string>; count: number }) => {
	if (count === 0) {
		return null
	}
	const more = count - names.length
	return `Copied from the repository's folder: ${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}.`
}

/** How it went, or stands, in words. */
export const setupWords = (state: SetupState, machine: string, yours: boolean): string => {
	switch (state._tag) {
		case "Asks": {
			return yours
				? `Waiting for your yes on ${machine}. This project makes a new worktree ready before the agent starts. It runs on ${machine} as you, and anyone here can change it, so read it first. You allow it on ${machine} itself, and again if it changes.`
				: `Waiting for the owner of ${machine} to allow this project's setup. With no answer in 10 minutes the agent starts without it.`
		}
		case "Running": {
			return `The setup script runs on ${machine}. The agent starts when it's done.`
		}
		case "Failed": {
			const how =
				state.code === null
					? "The setup script was cut off."
					: `The setup script failed (exit code ${state.code}).`
			return yours ? how : `${how} The owner of ${machine} decides what happens next.`
		}
		case "Ready": {
			switch (state.script) {
				case "none": {
					return "The worktree was made ready. There was no setup script."
				}
				case "refused": {
					return "The agent started without this project's setup."
				}
				case "unanswered": {
					return "Nobody allowed this project's setup in time, so the agent started without it."
				}
				case "passed": {
					return "The setup script ran before the agent started."
				}
				case "failed": {
					return "The setup script failed, and the agent was started anyway."
				}
			}
		}
	}
}

const SetupMessage = UiSchema.TaggedEnum({
	Answered: { answer: SetupAnswer },
	Settled: { error: Schema.NullOr(Schema.String) },
})

export const SessionSetup = Html.component({
	name: "SessionSetup",
	props: Schema.Struct({ id: Schema.String, machine: Schema.String }),
	model: Schema.Struct({
		/** an answer is on its way: no second one meanwhile */
		sending: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: SetupMessage,
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({ ...model, sending: false }),
	queries: { setup: { query: CodeSetupOf, args: ({ props }) => ({ id: props.id }) } },
}).make({
	init: () => ({ sending: false, error: null }),
	update: ($, message) =>
		SetupMessage.match(message, {
			Answered: ({ answer }) =>
				$.model.sending
					? $.model
					: $.evolve({ sending: true, error: null }).run(
							AnswerSetup.make({ id: $.props.id, answer }).pipe(
								Command.match({
									onSuccess: () => SetupMessage.Settled({ error: null }),
									onFailure: (error: string) => SetupMessage.Settled({ error }),
								}),
							),
						),
			Settled: ({ error }) => $.evolve({ sending: false, error }),
		}),
	view: (h, model) => {
		const shown = Option.getOrUndefined(AsyncResult.value(h.queries.setup))
		const state = shown?.state ?? null
		if (shown === undefined || state === null) {
			return h.div.attrs({ hidden: "" })
		}
		const { machine } = h.props
		const part = (label: string, text: string) =>
			h.div
				.key(label)
				.attrs(sx(styles.part))
				.children(
					h.p.attrs(sx(styles.label)).children(label),
					h.pre
						.attrs({ role: "region", "aria-label": label, tabindex: "0", ...sx(styles.text) })
						.children(plainly(text)),
				)
		const press = (label: string, answer: SetupAnswer, main: boolean) =>
			Button(h, { size: "sm", ...(main ? { tone: "accent" } : { emphasis: "ghost" }) })
				.key(label)
				.disabled(model.sending)
				.on("click", SetupMessage.Answered({ answer }))
				.children(label)
		const asked: SetupPlan | null = shown.asked
		const copied = "copied" in state ? copiedWords(state.copied) : null
		return h.section.attrs({ "aria-label": "Setup", ...sx(styles.root) }).children(
			h.h2
				.attrs(sx(styles.head))
				.children(state._tag === "Asks" ? `Allow setup on ${machine}?` : "Setup"),
			h.p
				.attrs({ role: "status", ...sx(styles.note) })
				.children(setupWords(state, machine, shown.yours)),
			asked !== null && asked.script !== null && part("Script to run", asked.script),
			asked !== null && asked.copy !== null && part("Files to copy into the worktree", asked.copy),
			asked !== null &&
				h.div
					.key("allow")
					.attrs(sx(styles.part))
					.children(
						h.p
							.attrs(sx(styles.label))
							.children(`To allow it, run this in a terminal on ${machine}`),
						h.div.attrs(sx(styles.command)).children(
							h.code.attrs(sx(styles.words)).children(ALLOW_SETUP),
							CopyButton(h, {
								key: "copy-allow",
								props: { value: ALLOW_SETUP, label: "Copy the command", iconOnly: true },
							}),
						),
						h.p
							.attrs(sx(styles.note))
							.children(
								"If it is not found there, install the connector again from Code, Machines.",
							),
					),
			asked !== null &&
				h.p
					.key("without")
					.attrs(sx(styles.note))
					.children("With no answer in 10 minutes the agent starts without it."),
			copied !== null && h.p.key("copied").attrs(sx(styles.note)).children(copied),
			"output" in state && state.output !== "" && part("What the script wrote", state.output),
			asked !== null &&
				h.div
					.key("answers")
					.attrs(sx(styles.ends))
					.children(press("Start without it", { _tag: "No", plan: asked }, false)),
			state._tag === "Failed" &&
				shown.yours &&
				h.div
					.key("failed")
					.attrs(sx(styles.ends))
					.children(
						press("Run again", { _tag: "RunAgain", run: state.run }, true),
						press("Start the agent anyway", { _tag: "StartAnyway", run: state.run }, false),
					),
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
		)
	},
})
