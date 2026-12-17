import { PORTS_EACH, RunShown } from "@kira/board/RunWords"
import type { RunState } from "@kira/board/RunWords"
import { plainly } from "@kira/board/SetupWords"
import * as stylex from "@stylexjs/stylex"
import { Effect, Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { ALLOW_SETUP } from "./CodeConnect.ts"
import { call } from "./CodeRun.ts"
import { codeSessionHref } from "./routes.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A project's run script in a session on a person's machine: Run, which becomes Stop; where the app
// answers; and how it went once it ended. Its machine's owner runs and stops it, and allows the script
// on the machine itself first. Everyone else reads how it stands, and may watch its terminal.

/** How a session's run stands, read more often while something of it is still to come. */
export class CodeRunOf extends Query.Service<CodeRunOf>()("kira/CodeRunOf", {
	args: { id: Schema.String },
	success: RunShown,
	/** the server's words for why not */
	error: Schema.String,
	staleTime: 0,
	refetchInterval: (result) => {
		const run = AsyncResult.isSuccess(result) ? result.value.run : null
		const isSettled =
			run === null ||
			(!run.stopping &&
				(run.state._tag === "Over" || (run.state._tag === "Going" && run.state.address !== null)))
		return isSettled ? "10 seconds" : "3 seconds"
	},
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(http, HttpClientRequest.get(`/api/code/sessions/${id}/run`), RunShown),
		),
	)
}

/** The machine's owner runs the project's run script in a session there. */
export class StartRun extends AppCommand.Service<StartRun>()("kira/StartRun", {
	args: { id: Schema.String },
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [CodeRunOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({ id }) =>
				Effect.gen(function* () {
					const run = `run_${(yield* random.uuidV4()).replaceAll("-", "")}`
					yield* call(
						http,
						HttpClientRequest.post(`/api/code/sessions/${id}/run`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ id: run }),
						),
						Schema.Unknown,
					)
				})
		}),
	)
}

/** They stop it, or put away what is left of one that ended. */
export class StopRun extends AppCommand.Service<StopRun>()("kira/StopRun", {
	args: { id: Schema.String, run: Schema.String },
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [CodeRunOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, run }) =>
					Effect.asVoid(
						call(
							http,
							HttpClientRequest.delete(`/api/code/sessions/${id}/run/${run}`),
							Schema.Unknown,
						),
					),
		),
	)
}

export const RunLayers = Layer.mergeAll(
	CodeRunOf.layer,
	StartRun.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
	StopRun.layer,
)

const styles = stylex.create({
	root: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		minWidth: 0,
		marginBlockEnd: space.sm,
	},
	// on a phone the words take the line, and the buttons the next
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm, minWidth: 0 },
	words: {
		margin: 0,
		flexGrow: 1,
		flexBasis: 240,
		minWidth: 0,
		fontSize: font.sm,
		lineHeight: 1.5,
		color: color.muted,
		overflowWrap: "anywhere",
	},
	ends: { display: "flex", flexWrap: "wrap", gap: space.xs },
	text: {
		margin: 0,
		padding: space.md,
		maxBlockSize: 240,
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
	command: { display: "flex", alignItems: "center", gap: space.sm, minWidth: 0 },
	code: {
		minWidth: 0,
		fontFamily: family.mono,
		fontSize: font.sm,
		overflowWrap: "anywhere",
	},
})

/** How a run ended, in words. */
const overWords = (
	state: Extract<RunState, { readonly _tag: "Over" }>,
	machine: string,
): string => {
	switch (state.why) {
		case "exited": {
			return state.code === null
				? "The run script was cut off."
				: `The run script ended by itself (exit code ${state.code}).`
		}
		case "stopped": {
			return "The run script was stopped."
		}
		case "replaced": {
			return "Stopped, because another session of this project was run. This project runs one at a time."
		}
		case "no_script": {
			return "Nothing was run: this project has no run script any more."
		}
		case "no_ports": {
			return `Nothing was run: no free ports were found on ${machine}.`
		}
		case "not_started": {
			return `The run script could not be started on ${machine}. The connector there says why.`
		}
	}
}

/** How a run stands, in words. */
export const runWords = (
	run: NonNullable<RunShown["run"]>,
	{
		machine,
		up,
		yours,
	}: { readonly machine: string; readonly up: boolean; readonly yours: boolean },
): string => {
	const { state, stopping } = run
	if (state._tag === "Over") {
		return overWords(state, machine)
	}
	if (stopping) {
		return up ? "Stopping." : `${machine} is offline. This stops when it is back.`
	}
	if (state._tag === "Sent") {
		return up ? `Starting on ${machine}.` : `${machine} is offline. This starts when it is back.`
	}
	if (state._tag === "Asks") {
		return yours
			? `Waiting for your yes on ${machine}. This script runs there as you, and anyone here can change it, so read it first. You allow it on ${machine} itself, and again if it changes.`
			: `Waiting for the owner of ${machine} to allow this project's run script.`
	}
	// what it said last may be so no more: nothing is known of it until its machine is back
	if (!up) {
		return `${machine} can't be reached, so whether this still runs isn't known. It is looked at when ${machine} is back.`
	}
	const ports = `${state.port} to ${state.port + PORTS_EACH - 1}`
	return state.address === null
		? `Running on ${machine}, with ports ${ports}.`
		: `Running on ${machine} at ${state.address}, which opens only on that machine.`
}

const RunMessage = UiSchema.TaggedEnum({
	PressedRun: {},
	PressedStop: { run: Schema.String },
	Settled: { error: Schema.NullOr(Schema.String) },
})

export const SessionRun = Html.component({
	name: "SessionRun",
	props: Schema.Struct({
		id: Schema.String,
		machine: Schema.String,
		/** whether its machine is connected */
		up: Schema.Boolean,
	}),
	model: Schema.Struct({
		/** a press is on its way: no second one meanwhile */
		sending: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: RunMessage,
	queries: { run: { query: CodeRunOf, args: ({ props }) => ({ id: props.id }) } },
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({ ...model, sending: false }),
}).make({
	init: () => ({ sending: false, error: null }),
	update: ($, message) => {
		const { id } = $.props
		const settled = {
			onSuccess: () => RunMessage.Settled({ error: null }),
			onFailure: (error: string) => RunMessage.Settled({ error }),
		}
		return RunMessage.match(message, {
			PressedRun: () =>
				$.model.sending
					? $.model
					: $.evolve({ sending: true, error: null }).run(
							StartRun.make({ id }).pipe(Command.match(settled)),
						),
			PressedStop: ({ run }) =>
				$.model.sending
					? $.model
					: $.evolve({ sending: true, error: null }).run(
							StopRun.make({ id, run }).pipe(Command.match(settled)),
						),
			Settled: ({ error }) => $.evolve({ sending: false, error }),
		})
	},
	view: (h, model) => {
		const shown = Option.getOrUndefined(AsyncResult.value(h.queries.run))
		const { machine, up } = h.props
		if (shown === undefined || (shown.run === null && (shown.script === null || !shown.yours))) {
			return h.div.attrs({ hidden: "" })
		}
		const { run, script, yours, instead } = shown
		const state = run?.state ?? null
		const isOver = state?._tag === "Over"
		const runs = (label: string) =>
			Button(h, { size: "sm" })
				.key("run")
				.disabled(model.sending || !up)
				.on("click", RunMessage.PressedRun())
				.children(label)
		const block = (label: string, text: string) =>
			h.pre
				.key(label)
				.attrs({ role: "region", "aria-label": label, tabindex: "0", ...sx(styles.text) })
				.children(plainly(text))
		return h.section.attrs({ "aria-label": "Run", ...sx(styles.root) }).children(
			h.div.attrs(sx(styles.row)).children(
				run !== null &&
					h.p
						.attrs({ role: "status", ...sx(styles.words) })
						.children(runWords(run, { machine, up, yours })),
				// one at a time: whose it is that a press here stops
				instead !== null &&
					yours &&
					script !== null &&
					(run === null || isOver || state?._tag === "Sent" || state?._tag === "Asks") &&
					h.p
						.key("instead")
						.attrs(sx(styles.words))
						.children(
							"This project runs one at a time on a machine, and ",
							h.a.attrs({ href: codeSessionHref(instead.id) }).children(instead.title),
							" has its run now. It is stopped when this one starts.",
						),
				h.div.attrs(sx(styles.ends)).children(
					state?._tag === "Going" &&
						up &&
						state.address !== null &&
						ButtonLink(h, state.address, { size: "sm", emphasis: "ghost" })
							.key("open")
							.attrs({
								target: "_blank",
								rel: "noopener noreferrer",
								"data-outside": "",
								title: `Opens only on ${machine}`,
							})
							.children("Open"),
					yours && run === null && runs("Run"),
					yours && isOver && script !== null && runs("Run again"),
					yours &&
						run !== null &&
						(isOver || !run.stopping) &&
						Button(h, { size: "sm", ...(isOver ? { emphasis: "ghost" } : {}) })
							.key("stop")
							.attr("aria-label", isOver ? "Dismiss" : "Stop the run")
							.disabled(model.sending)
							.on("click", RunMessage.PressedStop({ run: run.id }))
							.children(isOver ? "Dismiss" : "Stop"),
				),
			),
			state?._tag === "Asks" &&
				yours &&
				run?.stopping === false &&
				script !== null &&
				block("Run script", script),
			state?._tag === "Asks" &&
				yours &&
				run?.stopping === false &&
				h.div
					.key("allow")
					.attrs(sx(styles.command))
					.children(
						h.code
							.attrs({
								"aria-label": `To allow it, run this in a terminal on ${machine}`,
								...sx(styles.code),
							})
							.children(ALLOW_SETUP),
						CopyButton(h, {
							key: "copy-allow",
							props: { value: ALLOW_SETUP, label: "Copy the command", iconOnly: true },
						}),
					),
			state?._tag === "Over" && state.output !== "" && block("What the script wrote", state.output),
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
		)
	},
})
