import { RUN_LINES_KEPT, RUN_PORTS, RunLog, RunLogTold, RunShown } from "@kira/board/RunWords"
import type { RunState } from "@kira/board/RunWords"
import { plainly } from "@kira/board/SetupWords"
import * as stylex from "@stylexjs/stylex"
import { Effect, Layer, Option, Queue, Schema, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, Mount, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { call, readFrom, Unread, unreadWords } from "./CodeRun.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { codeSessionHref } from "./routes.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// A project's run script in a session on a person's machine, for its owner: Run, which becomes Stop,
// in the session's header, and a panel with what the script wrote and where the app answers. The
// script is allowed on the machine itself first. Both are read from the machine as the panel is open.

const runPath = (id: string) => `/api/code/sessions/${id}/run`

/** How a session's run stands, read more often while something of it is still to come. */
export class CodeRunOf extends Query.Service<CodeRunOf>()("kira/CodeRunOf", {
	args: { id: Schema.String },
	success: RunShown,
	/** the server's words for why not */
	error: Unread,
	staleTime: 0,
	refetchInterval: (result) => {
		const run = AsyncResult.isSuccess(result) ? result.value.run : null
		const isSettled =
			run === null || run.state._tag === "Over" || (run.state._tag === "Going" && !run.stopping)
		return isSettled ? "10 seconds" : "2 seconds"
	},
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					readFrom(http, HttpClientRequest.get(runPath(id)), RunShown),
		),
	)
}

/** What a page has read of a run's output. */
const RunHeard = Schema.Struct({
	/** the place of the first of `lines` in all it wrote */
	from: Schema.Int,
	lines: Schema.Array(Schema.String),
	going: Schema.Boolean,
	ports: RunLog.fields.ports,
	/** its machine keeps nothing of it any more: what was read before stays */
	gone: Schema.Boolean,
	/** why it can't be read just now, in the server's words */
	trouble: Schema.NullOr(Schema.String),
})
type RunHeard = typeof RunHeard.Type
const NOTHING_HEARD: RunHeard = {
	from: 0,
	lines: [],
	going: true,
	ports: [],
	gone: false,
	trouble: null,
}

/** What was read with what its machine told next. */
export const heardMore = (heard: RunHeard, told: RunLogTold): RunHeard => {
	if (told._tag === "Gone") {
		return { ...heard, going: false, ports: [], gone: true, trouble: null }
	}
	const { from, lines, going, ports } = told.log
	// where lines between were let go, those read before them go too: no gap is passed over in silence
	const follows = from === heard.from + heard.lines.length
	const all = follows ? [...heard.lines, ...lines] : lines
	const cut = Math.max(0, all.length - RUN_LINES_KEPT)
	return {
		from: (follows ? heard.from : from) + cut,
		lines: all.slice(cut),
		going,
		ports,
		gone: false,
		trouble: null,
	}
}

const isSame = (one: RunHeard, two: RunHeard): boolean =>
	one.from === two.from &&
	one.lines.length === two.lines.length &&
	one.going === two.going &&
	one.gone === two.gone &&
	one.trouble === two.trouble &&
	JSON.stringify(one.ports) === JSON.stringify(two.ports)

interface Following {
	readonly heard: RunHeard
	/** how long until it is read again, in milliseconds */
	readonly wait: number
}
const READ_AGAIN = 1000
const TROUBLED = 5000

/** Reads a run's output as it is written, from its first line kept to its end. */
const following = (read: (after: number) => Effect.Effect<RunLogTold, string>) =>
	Stream.paginate<Following, RunHeard>({ heard: NOTHING_HEARD, wait: 0 }, ({ heard, wait }) =>
		Effect.gen(function* () {
			yield* Effect.sleep(wait)
			const told = yield* Effect.result(read(heard.from + heard.lines.length))
			const now =
				told._tag === "Failure"
					? { ...heard, trouble: told.failure }
					: heardMore(heard, told.success)
			const more = told._tag === "Success" && told.success._tag === "Log" && told.success.log.more
			const isOver = told._tag === "Success" && !now.going && !more
			return [
				heard !== NOTHING_HEARD && isSame(heard, now) ? [] : [now],
				isOver
					? Option.none()
					: Option.some({
							heard: now,
							wait: more ? 0 : now.trouble === null ? READ_AGAIN : TROUBLED,
						}),
			] as const
		}),
	)

/** What a run wrote and where it answers, followed while a page shows it. */
export class RunLogOf extends Query.StreamService<RunLogOf>()("kira/RunLogOf", {
	args: { id: Schema.String, run: Schema.String },
	success: RunHeard,
	server: false,
	idleTimeToLive: "10 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, run }) =>
					following((after) =>
						call(
							http,
							HttpClientRequest.get(`${runPath(id)}/${run}/log?after=${after}`),
							RunLogTold,
						),
					),
		),
	)
}

/** Which log to follow, as the session's run stands: none before its script began. */
export const runLogWanted = (id: string, shown: AsyncResult.AsyncResult<RunShown, unknown>) => {
	const read = Option.getOrUndefined(stillOpen(shown))
	const run = read?.run ?? null
	// what it wrote is its owner's alone to read
	return read?.yours !== true ||
		run === null ||
		run.state._tag === "Sent" ||
		run.state._tag === "Asks"
		? undefined
		: { id, run: run.id }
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
						HttpClientRequest.post(runPath(id)).pipe(HttpClientRequest.bodyJsonUnsafe({ id: run })),
						Schema.Unknown,
					)
				})
		}),
	)
}

/** They stop it. */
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
						call(http, HttpClientRequest.delete(`${runPath(id)}/${run}`), Schema.Unknown),
					),
		),
	)
}

/** They let members open the app it started, or no more. */
export class ShareRun extends AppCommand.Service<ShareRun>()("kira/ShareRun", {
	args: { id: Schema.String, run: Schema.String, shared: Schema.Boolean },
	success: Schema.Void,
	error: Schema.String,
	invalidates: () => [CodeRunOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, run, shared }) =>
					Effect.asVoid(
						call(
							http,
							HttpClientRequest.post(`${runPath(id)}/${run}/shared`).pipe(
								HttpClientRequest.bodyJsonUnsafe({ shared }),
							),
							Schema.Unknown,
						),
					),
		),
	)
}

/** Where a browser is sent on to the app a run started, from any device. */
export const previewHref = (
	id: string,
	run: string,
	{
		port,
		picked,
		to,
		pick,
	}: {
		readonly port: number
		readonly picked: boolean
		readonly to: string
		/** where its machine shows it with the picker in it */
		readonly pick?: number
	},
): string =>
	`${runPath(id)}/${run}/preview?${new URLSearchParams({
		port: String(port),
		to,
		...(picked ? { picked: "yes" } : {}),
		...(pick === undefined ? {} : { pick: String(pick) }),
	}).toString()}`

export const RunLayers = Layer.mergeAll(
	CodeRunOf.layer,
	RunLogOf.layer,
	StartRun.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
	StopRun.layer,
	ShareRun.layer,
)

/** What a machine's owner types there to allow what kira may do on it: run a script, open terminals. */
export const ALLOW = "bun connector setup"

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
			return `The run script could not be started on ${machine}.`
		}
	}
}

/** How a run stands, in words, for its owner. */
export const runWords = (
	{ state, stopping }: NonNullable<RunShown["run"]>,
	{ machine, up }: { readonly machine: string; readonly up: boolean },
): string => {
	if (state._tag === "Over") {
		return overWords(state, machine)
	}
	if (stopping) {
		return up ? "Stopping." : `${machine} is offline. This stops when it is back.`
	}
	switch (state._tag) {
		case "Sent": {
			return up ? `Starting on ${machine}.` : `${machine} is offline. This starts when it is back.`
		}
		case "Asks": {
			return `Waiting for your yes on ${machine}. This script runs there as you, and anyone here can change it, so read it first. You allow it on ${machine} itself, and again if it changes.`
		}
		case "Going": {
			return up
				? `Running on ${machine}, with ports ${state.port} to ${state.port + RUN_PORTS - 1}.`
				: // what it said last may be so no more: nothing is known of it until its machine is back
					`${machine} can't be reached, so whether this still runs isn't known.`
		}
	}
}

const styles = stylex.create({
	buttons: { display: "contents" },
	panel: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0, minHeight: 0 },
	words: {
		margin: 0,
		fontSize: font.sm,
		lineHeight: 1.5,
		color: color.muted,
		overflowWrap: "anywhere",
	},
	script: {
		margin: 0,
		padding: space.md,
		maxBlockSize: 240,
		overflow: "auto",
		borderRadius: corner.control,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		fontFamily: family.mono,
		fontSize: font.sm,
		lineHeight: 1.5,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	command: { display: "flex", alignItems: "center", gap: space.sm, minWidth: 0 },
	code: {
		flexGrow: 1,
		minWidth: 0,
		fontFamily: family.mono,
		fontSize: font.sm,
		overflowWrap: "anywhere",
	},
	ports: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" },
	port: { display: "flex", alignItems: "center", gap: space.sm, minHeight: 32, minWidth: 0 },
	tools: { display: "flex", gap: space.sm, alignItems: "center", flexWrap: "wrap" },
	grow: { flex: 1, minWidth: 140 },
	// turned over, so it stays at its end as lines are added, and where a person scrolled to otherwise
	log: {
		display: "flex",
		flexDirection: "column-reverse",
		flexGrow: 1,
		flexShrink: 1,
		minBlockSize: 160,
		overflow: "auto",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.control,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	lines: {
		margin: 0,
		padding: space.md,
		fontFamily: family.mono,
		fontSize: font.sm,
		lineHeight: 1.5,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
})

const ButtonsMessage = UiSchema.TaggedEnum({
	PressedRun: {},
	PressedStop: { run: Schema.String },
	PressedLog: {},
	PressedPreview: {},
	Started: {},
	Settled: { why: Schema.NullOr(Schema.String) },
})

/** Whether someone other than its owner may look at the app a run started. */
const isShared = ({ run, away }: RunShown): boolean =>
	away && run?.shared === true && run.state._tag === "Going"

export const RunEvents = UiSchema.TaggedEnum({
	/** it was started: its panel opens */
	Started: {},
	/** the log's panel, or the app's, is opened or closed */
	Toggled: {},
	ToggledPreview: {},
	/** why the press did nothing; null as the next is made */
	Refused: { why: Schema.NullOr(Schema.String) },
})

/** Run, Stop and the way to the log, among the buttons of a session's header. Nothing for a project with no script. */
export const RunButtons = Html.component({
	name: "RunButtons",
	props: Schema.Struct({
		id: Schema.String,
		/** whether its machine is connected */
		up: Schema.Boolean,
		/** whether the session is over: nothing is started in it */
		over: Schema.Boolean,
		/** which of its panels is open */
		open: Schema.NullOr(Schema.Literals(["log", "preview"])),
	}),
	model: Schema.Struct({
		/** a press is on its way: no second one meanwhile */
		sending: Schema.Boolean,
	}),
	message: ButtonsMessage,
	events: RunEvents,
	reads: { looking: lookingSource },
	restore: () => ({ sending: false }),
	queries: { run: { query: CodeRunOf, args: ({ props }) => ({ id: props.id }) } },
}).make({
	init: () => ({ sending: false }),
	update: ($, message) => {
		const { id } = $.props
		return ButtonsMessage.match(message, {
			PressedRun: () =>
				$.model.sending
					? $.model
					: $.evolve({ sending: true })
							.emit(RunEvents.Refused({ why: null }))
							.run(
								StartRun.make({ id }).pipe(
									Command.match({
										onSuccess: () => ButtonsMessage.Started(),
										onFailure: (why: string) => ButtonsMessage.Settled({ why }),
									}),
								),
							),
			PressedStop: ({ run }) =>
				$.model.sending
					? $.model
					: $.evolve({ sending: true })
							.emit(RunEvents.Refused({ why: null }))
							.run(
								StopRun.make({ id, run }).pipe(
									Command.match({
										onSuccess: () => ButtonsMessage.Settled({ why: null }),
										onFailure: (why: string) => ButtonsMessage.Settled({ why }),
									}),
								),
							),
			PressedLog: () => $.set($.model).emit(RunEvents.Toggled()),
			PressedPreview: () => $.set($.model).emit(RunEvents.ToggledPreview()),
			Started: () => $.evolve({ sending: false }).emit(RunEvents.Started()),
			Settled: ({ why }) => $.evolve({ sending: false }).emit(RunEvents.Refused({ why })),
		})
	},
	view: (h, { sending }) => {
		const shown = Option.getOrUndefined(stillOpen(h.queries.run))
		const { open, over, up } = h.props
		// anyone else has only the app to look at, and only where its owner shares it
		if (shown === undefined || !(shown.yours || isShared(shown) || open === "preview")) {
			return h.span.attrs({ hidden: "" })
		}
		const { run, script } = shown
		// one who became a viewer starts and stops nothing here, their own included
		const yours = shown.yours && !lookingOf(h)
		const goes = run !== null && run.state._tag !== "Over"
		return h.span.attrs(sx(styles.buttons)).children(
			yours &&
				!goes &&
				!over &&
				script !== null &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.key("run")
					.attrs(up ? {} : { title: "Its machine is offline" })
					.disabled(sending || !up)
					.on("click", ButtonsMessage.PressedRun())
					.children("Run"),
			yours &&
				goes &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.key("stop")
					.disabled(sending || run.stopping)
					.on("click", ButtonsMessage.PressedStop({ run: run.id }))
					.children(run.stopping ? "Stopping run" : "Stop run"),
			((goes && run.state._tag === "Going") || open === "preview") &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.key("preview")
					.attrs({ "aria-pressed": open === "preview" ? "true" : "false" })
					.on("click", ButtonsMessage.PressedPreview())
					.children("Preview"),
			yours &&
				(run !== null || open === "log") &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.key("log")
					.attrs({ "aria-pressed": open === "log" ? "true" : "false" })
					.on("click", ButtonsMessage.PressedLog())
					.children("Run log"),
		)
	},
})

const PanelMessage = UiSchema.TaggedEnum({
	TypedFilter: { text: Schema.String },
	/** words of the log were picked; "" once none are */
	Picked: { text: Schema.String },
	/** the press goes to the button without taking the words' selection away */
	HeldSelection: {},
	PressedAdd: { text: Schema.String },
})

/** Says which words of the log are picked, as they are picked. */
const FollowPickedLines = Mount.makeStream("RunPanel.FollowPicked", {}, (node: HTMLElement) =>
	Stream.callback<typeof PanelMessage.Type>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const page = node.ownerDocument
				let last = ""
				const say = () => {
					const selection = page.getSelection()
					const isHere =
						selection !== null &&
						node.contains(selection.anchorNode) &&
						node.contains(selection.focusNode)
					const text = isHere ? selection.toString().trim() : ""
					if (text !== last) {
						last = text
						Queue.offerUnsafe(queue, PanelMessage.Picked({ text }))
					}
				}
				page.addEventListener("selectionchange", say)
				return () => page.removeEventListener("selectionchange", say)
			}),
			(stop) => Effect.sync(stop),
		),
	),
)

/** The most lines put in a message at once, the last ones: an agent reads the rest itself. */
const ADDED_MOST = 60

/** Lines as a message holds them: marked as what wrote them, in a block they can't end. */
export const asMessage = (text: string, whose = "What the project's run script wrote:"): string => {
	const longest = Math.max(2, ...Array.from(text.matchAll(/`+/gu), ([ticks]) => ticks.length))
	const fence = "`".repeat(longest + 1)
	return `${whose}\n${fence}\n${text}\n${fence}\n\n`
}

/** The lines that hold the text (case does not matter). */
export const linesWith = (lines: ReadonlyArray<string>, text: string): ReadonlyArray<string> => {
	const needle = text.trim().toLowerCase()
	return needle === "" ? lines : lines.filter((line) => line.toLowerCase().includes(needle))
}

/** What a run wrote, and where the app answers. */
export const RunPanel = Html.component({
	name: "RunPanel",
	props: Schema.Struct({
		id: Schema.String,
		machine: Schema.String,
		/** whether its machine is connected */
		up: Schema.Boolean,
		/** whether there is a message to add lines to */
		writes: Schema.Boolean,
	}),
	model: Schema.Struct({ filter: Schema.String, picked: Schema.String }),
	message: PanelMessage,
	events: UiSchema.TaggedEnum({ Added: { text: Schema.String } }),
	restore: (model) => ({ ...model, picked: "" }),
	queries: {
		run: { query: CodeRunOf, args: ({ props }) => ({ id: props.id }) },
		log: {
			query: RunLogOf,
			args: ({ props, queries }) => runLogWanted(props.id, queries.run),
			restore: false,
		},
	},
}).make({
	init: () => ({ filter: "", picked: "" }),
	update: ($, message) =>
		PanelMessage.match(message, {
			TypedFilter: ({ text }) => $.evolve({ filter: text }),
			Picked: ({ text }) => $.evolve({ picked: text }),
			HeldSelection: () => $.model,
			PressedAdd: ({ text }) => $.set($.model).emit({ _tag: "Added", text: asMessage(text) }),
		}),
	view: (h, { filter, picked }) => {
		const { machine, up, writes } = h.props
		const shown = Option.getOrUndefined(stillOpen(h.queries.run))
		if (shown === undefined) {
			return h.p
				.attrs({ role: "status", ...sx(styles.words) })
				.children(
					Option.getOrElse(
						Option.map(AsyncResult.error(h.queries.run), unreadWords),
						() => "Reading how the run stands…",
					),
				)
		}
		const { instead, run, script } = shown
		const state = run?.state
		const heard =
			run === null ? NOTHING_HEARD : Option.getOrElse(stillOpen(h.queries.log), () => NOTHING_HEARD)
		// one whose machine started again since is told by the end of it that kira was sent
		const wrote =
			heard.lines.length === 0 && state?._tag === "Over" && state.output !== ""
				? state.output.split("\n")
				: heard.lines
		const lines = linesWith(wrote, filter)
		const text = plainly(lines.join("\n"))
		const adds = picked === "" ? plainly(lines.slice(-ADDED_MOST).join("\n")) : plainly(picked)
		return h.section.attrs({ "aria-label": "Run", ...sx(styles.panel) }).children(
			h.p
				.attrs({ role: "status", ...sx(styles.words) })
				.children(
					run === null
						? script === null
							? "This project has no run script. Add one on its page."
							: "Nothing runs here now. Run starts the project's app where this session works."
						: runWords(run, { machine, up }),
				),
			instead !== null &&
				state?._tag !== "Going" &&
				h.p
					.key("instead")
					.attrs(sx(styles.words))
					.children(
						"This project runs one at a time on a machine, and ",
						h.a.attrs({ href: codeSessionHref(instead.id) }).children(instead.title),
						" has its run now. It is stopped when this one starts.",
					),
			state?._tag === "Asks" &&
				run?.stopping === false &&
				script !== null &&
				h.div
					.key("allow")
					.attrs(sx(styles.panel))
					.children(
						h.pre
							.attrs({
								role: "region",
								"aria-label": "Run script",
								tabindex: "0",
								...sx(styles.script),
							})
							.children(plainly(script)),
						h.div.attrs(sx(styles.command)).children(
							h.code
								.attrs({
									"aria-label": `To allow it, run this in a terminal on ${machine}`,
									...sx(styles.code),
								})
								.children(ALLOW),
							CopyButton(h, {
								key: "copy-allow",
								props: { value: ALLOW, label: "Copy the command", iconOnly: true },
							}),
						),
					),
			state?._tag === "Going" &&
				up &&
				h.div.key("ports").children(
					heard.ports.length > 0 &&
						h.ul.attrs({ "aria-label": "Where it answers", ...sx(styles.ports) }).children(
							heard.ports.map(({ port, kept }) =>
								h.li
									.key(String(port))
									.attrs(sx(styles.port))
									.children(
										h.span.attrs(sx(styles.code)).children(`localhost:${port}`),
										!kept &&
											h.span.attrs(sx(styles.words)).children("not one of the ports kept for it"),
										ButtonLink(h, `http://localhost:${port}`, { size: "sm", emphasis: "outline" })
											.attrs({
												target: "_blank",
												rel: "noopener noreferrer",
												"data-outside": "",
												"aria-label": `Open localhost:${port}`,
											})
											.children("Open"),
									),
							),
						),
					h.p
						.attrs(sx(styles.words))
						.children(
							heard.ports.length === 0
								? "It answers on no port yet."
								: `Open works on ${machine} itself, where the session runs.`,
						),
				),
			heard.trouble !== null && InlineNotice(h, { tone: "warning", text: heard.trouble }),
			(wrote.length > 0 || state?._tag === "Going") && [
				h.div
					.key("tools")
					.attrs(sx(styles.tools))
					.children(
						Input(h, { size: "sm", style: styles.grow })
							.attrs({
								type: "search",
								"aria-label": "Filter the lines",
								placeholder: "Filter the lines",
								autocomplete: "off",
								spellcheck: "false",
							})
							.value(filter)
							.on("input", ({ value }) => PanelMessage.TypedFilter({ text: value })),
						CopyButton(h, {
							key: "copy-log",
							props: {
								value: text,
								label: "Copy",
								accessibleName: "Copy the lines shown",
								emphasis: "quiet",
							},
						}),
						writes &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({
									title:
										picked === ""
											? `Puts the last ${ADDED_MOST} lines shown in your message`
											: "Puts the picked words in your message",
								})
								.disabled(adds === "")
								.on("mousedown", PanelMessage.HeldSelection(), { preventDefault: true })
								.on("click", PanelMessage.PressedAdd({ text: adds }))
								.children("Add to message"),
					),
				heard.from > 0 &&
					h.p
						.key("cut")
						.attrs(sx(styles.words))
						.children(`The first ${heard.from} lines were let go: only the last are kept.`),
				lines.length === 0
					? // one that can't be read has said why, just above
						(wrote.length > 0 || heard.trouble === null) &&
						EmptyState(h, {
							title: wrote.length === 0 ? "Nothing written yet" : "No lines like that",
							hint:
								wrote.length === 0
									? "What the script writes is shown here as it comes."
									: "Change the filter to see the rest.",
							density: "compact",
						})
					: h.div
							.key("log")
							.attrs({
								role: "region",
								"aria-label": "What the run script wrote",
								tabindex: "0",
								...sx(styles.log),
							})
							.onMount(FollowPickedLines())
							.children(h.pre.attrs(sx(styles.lines)).children(text)),
				h.p
					.key("kept")
					.attrs(sx(styles.words))
					.children(
						`Kept on ${machine} and read from there, by you alone. What looks like a secret is hidden, but not every secret looks like one.`,
					),
			],
		)
	},
})
