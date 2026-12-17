import { scriptWords, stayWords } from "@kira/board/StayWords"
import { startFailedWords } from "@kira/board/CodeSessions"
import { factLink, factWords } from "./HeaderFacts.ts"
import type { CodeSession } from "@kira/board/CodeSessions"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { harnessLabel } from "./Code.ts"
import { CodeGet, GetMe, Machines } from "./Kira.ts"
import { MachineTerminals, SETUP_TAB } from "./MachineTerminals.ts"
import { OpenIn } from "./OpenIn.ts"
import { machineHref } from "./routes.ts"
import { SessionCarry } from "./SessionCarry.ts"
import { CodeRunOf, SessionRun } from "./SessionRun.ts"
import { CodeSetupOf, SessionSetup } from "./SessionSetup.ts"
import { KeptState, LineState, TerminalView } from "./Terminal.ts"
import { terminal } from "./terminal.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { sx, visuallyHidden } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// The body of a Code session that runs on a machine: its terminal, as it is there, inside the
// session page's own frame. Its owner types in it; everyone else in the workspace watches. What
// it says before there is a terminal, and after, is said as the page says such things of a
// session on the agents' host.

const spin = stylex.keyframes({ to: { transform: "rotate(360deg)" } })

const styles = stylex.create({
	// the page's content column, with the page's paddings
	body: {
		flexGrow: 1,
		minHeight: 0,
		minWidth: 0,
		display: "flex",
		flexDirection: "column",
		paddingInline: space.xl,
		paddingBlock: space.lg,
		boxSizing: "border-box",
	},
	// the terminal's surface: a card of the page, dark in both themes as its programs expect
	surface: {
		flexGrow: 1,
		minHeight: 0,
		minWidth: 0,
		display: "flex",
		flexDirection: "column",
		overflow: "hidden",
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: terminal.ground,
	},
	terminal: {
		flexGrow: 1,
		minHeight: 0,
		minWidth: 0,
		paddingInline: space.md,
		paddingBlock: space.sm,
	},
	// what is said in place of a terminal: where the conversation's own notes sit
	words: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		maxInlineSize: 760,
		marginInline: "auto",
		inlineSize: "100%",
		paddingInline: space.xl,
		paddingBlock: space.xxl,
		boxSizing: "border-box",
	},
	starting: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		margin: 0,
		fontSize: font.sm,
		color: color.muted,
	},
	spinner: {
		inlineSize: "0.9em",
		blockSize: "0.9em",
		flexShrink: 0,
		borderRadius: "50%",
		borderWidth: 1.5,
		borderStyle: "solid",
		borderColor: color.line,
		borderTopColor: color.muted,
		animationName: spin,
		animationDuration: "800ms",
		animationTimingFunction: "linear",
		animationIterationCount: "infinite",
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	// a path is long and has no spaces: it breaks anywhere, never the page
	path: { overflowWrap: "anywhere" },
	above: { marginBlockEnd: space.sm },
	// where it works: the words, then the path on its own line
	place: { display: "flex", flexDirection: "column", minWidth: 0 },
	pathRow: { display: "flex", alignItems: "center", gap: space.xs, minWidth: 0 },
	// a path cut in the middle: its head gives way with an ellipsis, its end stays
	pathText: {
		display: "flex",
		minWidth: 0,
		fontFamily: family.mono,
		fontSize: font.xs,
		color: color.muted,
		whiteSpace: "nowrap",
	},
	pathHead: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "pre" },
	pathTail: { flexShrink: 0, whiteSpace: "pre" },
	// the sentences over what was kept of a terminal
	aboveKept: { display: "flex", flexDirection: "column", gap: space.xs, marginBlockEnd: space.sm },
	// one quiet chip, as the page's other chips are
	dot: {
		inlineSize: 7,
		blockSize: 7,
		borderRadius: "50%",
		flexShrink: 0,
		backgroundColor: color.muted,
	},
	up: { backgroundColor: color.success },
})

/** Where a session on a machine runs, in its header: the machine's name, and whether it is up. */
export const RunsOnMachine = Html.component({
	name: "RunsOnMachine",
	props: Schema.Struct({ machine: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { machines: { query: Machines, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const machine = Option.getOrElse(AsyncResult.value(h.queries.machines), () => []).find(
			(each) => each.id === h.props.machine,
		)
		// a machine since disconnected is not listed: its sessions still say they ran on one
		const name = machine?.name ?? "A machine"
		const online = machine?.online === true
		return h.a
			.attrs({
				href: machineHref(h.props.machine),
				"aria-label": `Runs on ${name}, ${online ? "online" : "offline"}`,
				// the dot's phrase on hover, as every status dot has one
				title: `${name} is ${online ? "online" : "offline"}`,
				// one of the header's facts, in their one look: the dot where the others have an icon
				...sx(...factLink()),
			})
			.children(
				h.span.attrs({ "aria-hidden": "true", ...sx(styles.dot, online && styles.up) }),
				h.span.attrs(sx(factWords)).children(name),
			)
	},
})

const SessionTerminalMessage = UiSchema.TaggedEnum({
	/** `terminal`: the one it is the line to, since a session carried on is in another */
	LineChanged: { line: LineState, terminal: Schema.NullOr(Schema.String) },
	KeptRead: { kept: KeptState },
	/** which terminal to show: one besides its agent's, by its id, or null for its agent's */
	PickedTerminal: { terminal: Schema.NullOr(Schema.String) },
})

type Shown = (typeof CodeGet.success.Type)["shown"]

/** How much is kept, in words: whole kilobytes, and "under 1 KB" for less. */
const sizeWords = (bytes: number) =>
	bytes < 1024 ? "under 1 KB" : `${Math.floor(bytes / 1024)} KB`

/**
 * What the page says of a terminal that is over: what is kept of what it showed, and for
 * how long, or that nothing was (its machine sent none: a connector from before this, or
 * a terminal that showed nothing).
 */
export const shownWords = (shown: Shown, machine: string): string =>
	shown === null
		? `Its terminals on ${machine} are closed. Nothing they showed was kept.`
		: `Its terminals on ${machine} are closed. This is the end of what its agent's showed, as text (${sizeWords(shown.size)}), kept until this session is archived.`

type Place = CodeSession["place"]

/** Where a session works, as its page says it: the words, and the path they end at, said once. */
interface PlaceSaid {
	readonly words: string
	/** the folder or worktree on its machine; null where there is none to name (removed) */
	readonly path: string | null
}

/** Why a worktree did not begin where its session was asked to, in plain words. */
const fellBackWords = ({
	why,
	name,
}: {
	readonly why: string
	readonly name?: string | undefined
}) => {
	switch (why) {
		case "origin_unreachable":
			return `Origin could not be reached, so this started from your local copy of ${name ?? "the branch"}.`
		case "not_found":
			return `${name ?? "The branch"} is not on origin or here, so this started from the folder's own HEAD.`
		case "pull_unreachable":
			return `Pull request #${name ?? "?"} could not be fetched from origin, so this started from the folder's own HEAD.`
		case "bad_name":
			return "The branch asked for is not a branch name, so this started from the folder's own HEAD."
		case "bad_number":
			return "The pull request asked for is not a pull request's number, so this started from the folder's own HEAD."
		default:
			// a reason from a machine newer than this page
			return "It did not start where it was asked to, so its work may be on older code."
	}
}

/**
 * Where on its machine a session works: while it goes, and once it is over. The path is
 * apart from the words, so the page can cut it short and offer it to copy.
 * Nothing for one whose machine has not said (a connector from before places).
 */
export const placeSaid = (
	place: Place,
	machine: string,
	stands: { readonly over: boolean; readonly archived: boolean },
): PlaceSaid | null => {
	if (place === null) {
		return null
	}
	switch (place._tag) {
		case "Folder": {
			return {
				words: stands.over
					? `It worked in a folder on ${machine}. What it changed is there:`
					: `It works in a folder on ${machine}, beside anything else at work there:`,
				path: place.path,
			}
		}
		case "Worktree": {
			const { branch, path, script, stays } = place
			// it did not begin where it was asked to: said first, since the work may be on old code
			const fell = place.fellBack === undefined ? "" : `${fellBackWords(place.fellBack)} `
			const first = script === undefined ? "" : `${scriptWords(script)} `
			if (stays !== undefined && (stands.archived || stays === "not_all_back")) {
				return {
					words: stands.archived
						? `${first}Its worktree was kept on ${machine}: ${stayWords(stays)}. Its work is there, on branch ${branch}:`
						: `Its worktree is back on ${machine}, on branch ${branch}, but ${stayWords(stays)}. The rest is still saved there, and the connector's output says where:`,
					path,
				}
			}
			return {
				words: `${fell}${
					stands.over
						? `Its work is kept on ${machine}, on branch ${branch}, in its worktree:`
						: `It works on branch ${branch}, in a worktree of its own on ${machine}:`
				}`,
				path,
			}
		}
		case "Cleared": {
			return { words: clearedWords(place, machine, stands.archived), path: null }
		}
	}
}

const clearedWords = (
	{ branch, dropped, saved, script, stays }: Extract<Place, { readonly _tag: "Cleared" }>,
	machine: string,
	archived: boolean,
): string => {
	if (saved !== true) {
		return `It changed nothing, so its worktree and its branch ${branch} were removed from ${machine}.`
	}
	if (stays !== undefined) {
		return `Its work is saved on ${machine}, but ${stayWords(stays)}.${archived ? " Restore brings its work back." : ""}`
	}
	return archived
		? `Its work is saved on ${machine}, in its repository, and its worktree was removed. The files git ignores are kept beside it, but not installed packages. Restore brings its work back, on branch ${branch}.${dropped === true ? " That branch was deleted there, as all of it is on the remote, and Restore makes it again." : ""}${script === undefined ? "" : ` ${scriptWords(script)}`}`
		: `Its work is saved on ${machine}. Its worktree is made again, on branch ${branch}, when the connector there next looks.`
}

/** How much of a path's end always shows: its last letters, where one worktree differs from the next. */
const PATH_END = 20

/**
 * Where a session works, on the page: the words, then its path on a line of its own, cut
 * in the middle where it does not fit (whole in its title and to a screen reader), with a
 * button that copies it. `opens`: the machine it is on, for that machine's owner, who can open it
 * there in an editor of their own.
 */
const PlaceLine = <M>(h: Html.H<M>, said: PlaceSaid, above: boolean, opens: string | null) =>
	h.div.attrs(sx(styles.place, above && styles.above)).children(
		h.p.attrs(sx(styles.note, styles.path)).children(said.words),
		said.path !== null &&
			h.div.attrs(sx(styles.pathRow)).children(
				h.span
					.attrs({ title: said.path, ...sx(styles.pathText) })
					.children(
						h.span
							.attrs({ "aria-hidden": "true", ...sx(styles.pathHead) })
							.children(said.path.slice(0, Math.max(0, said.path.length - PATH_END))),
						h.span
							.attrs({ "aria-hidden": "true", ...sx(styles.pathTail) })
							.children(said.path.slice(-PATH_END)),
						h.span.attrs(sx(visuallyHidden)).children(said.path),
					),
				CopyButton(h, {
					key: "copy-path",
					props: {
						value: said.path,
						label: "Copy the path",
						emphasis: "quiet",
						iconOnly: true,
					},
				}),
				opens !== null && OpenIn(h, { key: "open-in", props: { path: said.path, machine: opens } }),
			),
	)

/**
 * What the page says under a session that ended with its terminal. `pushable`: its work is on a
 * branch of its own with something changed, which the page names over its terminal; then this
 * says where the way to push it is, not the branch again.
 */
export const machineEndedWords = (place: Place, pushable = false): string => {
	switch (place?._tag) {
		case "Worktree": {
			return pushable
				? "This session ended with its terminal. Changes says how to push its work and open a pull request. "
				: `This session ended with its terminal. Its work is kept on its machine, on branch ${place.branch}. `
		}
		case "Cleared": {
			return place.saved === true
				? "This session ended with its terminal. Its work is saved on its machine. "
				: "This session ended with its terminal, having changed nothing. "
		}
		case "Folder":
		case undefined: {
			return "This session ended with its terminal. What it changed is in its folder on its machine. "
		}
	}
}

/** What a machine's session shows where one on the host shows its conversation. */
export const SessionTerminal = Html.component({
	name: "SessionTerminal",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		line: Schema.NullOr(LineState),
		/** the terminal those are of: what was seen of the one before says nothing of the next */
		of: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** whether this page has shown the terminal live: then its last screen stays when it ends */
		live: Schema.Boolean,
		/** whether what was kept of its terminal could be read, once the page asked */
		kept: Schema.NullOr(KeptState),
		/** the terminal shown, where it is not its agent's */
		picked: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	message: SessionTerminalMessage,
	queries: {
		detail: { query: CodeGet, args: ({ props }) => ({ id: props.id }) },
		machines: { query: Machines, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		setup: { query: CodeSetupOf, args: ({ props }) => ({ id: props.id }) },
		run: { query: CodeRunOf, args: ({ props }) => ({ id: props.id }) },
	},
}).make({
	init: () => ({ line: null, of: null, live: false, kept: null, picked: null }),
	update: ($, message) =>
		SessionTerminalMessage.match(message, {
			LineChanged: ({ line, terminal }) =>
				$.evolve({
					line,
					of: terminal,
					live: ($.model.live && $.model.of === terminal) || (line.online && line.ended === null),
				}),
			KeptRead: ({ kept }) => $.evolve({ kept }),
			// its agent's is not drawn meanwhile: its line starts over when it is shown again, and if it
			// ended by then the page has what was kept of it
			PickedTerminal: ({ terminal: picked }) =>
				picked === $.model.picked ? $.model : $.evolve({ picked, line: null, live: false }),
		}),
	view: (h, model) => {
		const detail = Option.getOrUndefined(AsyncResult.value(h.queries.detail))
		const card: CodeSession | undefined = detail?.session
		if (detail === undefined || card === undefined) {
			return h.div.attrs(sx(styles.words))
		}
		const machine = Option.getOrElse(AsyncResult.value(h.queries.machines), () => []).find(
			(each) => each.id === card.machine,
		)
		const life = card.life
		const machineName = machine?.name ?? "its machine"
		const terminal = life._tag === "Closed" || life._tag === "Terminal" ? life.terminal : null
		const line = model.of === terminal ? model.line : null
		const live = model.of === terminal && model.live
		const tool = harnessLabel(card.harness)
		const up = line?.online ?? machine?.online === true
		const where = placeSaid(card.place, machineName, {
			over: life._tag === "Closed" || (line !== null && line.ended !== null),
			archived: card.archived,
		})
		const mine = card.owner === Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email
		const opensOn = mine ? machineName : null
		const carry = SessionCarry(h, {
			key: "carry",
			props: { id: card.id, tool, machine: machineName, up },
		})
		if (life._tag === "NotStarted") {
			// its machine could not start it: there was never a terminal
			return h.div.attrs(sx(styles.words)).children(
				InlineNotice(h, {
					tone: "danger",
					text: startFailedWords(life.why, { tool, machine: machineName }),
				}),
			)
		}
		const ready = Option.getOrUndefined(AsyncResult.value(h.queries.setup))?.state ?? null
		const setup = SessionSetup(h, {
			key: "setup",
			props: { id: card.id, machine: machineName },
		})
		// asked about, running or failed: the agent has not been started yet
		if (life._tag === "Starting" && ready !== null && ready._tag !== "Ready") {
			return h.div
				.attrs(sx(styles.words))
				.children(
					!up &&
						h.p
							.attrs({ role: "status", ...sx(styles.note) })
							.children(
								`${machineName} is offline. This goes on when it is back: run the kira connector there.`,
							),
					setup,
				)
		}
		if (life._tag === "Starting") {
			return h.div.attrs(sx(styles.words)).children(
				up
					? h.p
							.attrs({
								role: "status",
								"aria-label": "Starting the agent",
								...sx(styles.starting),
							})
							.children(h.span.attrs(sx(styles.spinner)), `Starting ${tool} on ${machineName}…`)
					: h.p
							.attrs({ role: "status", ...sx(styles.note) })
							.children(
								`${machineName} is offline. This session starts when it is back: run the kira connector there.`,
							),
			)
		}
		if ((life._tag === "Closed" || (line !== null && line.ended !== null)) && !live) {
			// it ended before this page saw it: what its machine sent of its terminal is shown where
			// the terminal was, read only; with none kept, the page says so
			const closedWords = h.p
				.attrs({ role: "status", ...sx(styles.note) })
				.children(shownWords(detail.shown, machineName))
			if (detail.shown === null) {
				return h.div
					.attrs(sx(styles.words))
					.children(closedWords, where !== null && PlaceLine(h, where, false, opensOn), carry)
			}
			return h.div.attrs(sx(styles.body)).children(
				h.div.attrs(sx(styles.aboveKept)).children(
					closedWords,
					where !== null && PlaceLine(h, where, false, opensOn),
					carry,
					model.kept !== null &&
						model.kept.read !== "shown" &&
						InlineNotice(h, {
							tone: "danger",
							text:
								model.kept.read === "gone"
									? "What its terminal showed is no longer kept."
									: "What its terminal showed could not be read. Reload to try again.",
						}),
				),
				h.div.attrs(sx(styles.surface)).children(
					TerminalView(h)
						.key(`kept:${card.id}`)
						.attrs({
							"aria-label": `What the terminal of ${card.title} showed`,
							...sx(styles.terminal),
						})
						.kept(card.id)
						.on("kept", (kept) => SessionTerminalMessage.KeptRead({ kept })),
				),
			)
		}
		const others = detail.terminals ?? []
		const other = others.find((each) => each.id === model.picked)
		const run = Option.getOrUndefined(AsyncResult.value(h.queries.run))?.run ?? null
		const going = run?.state?._tag === "Going" ? run.id : null
		// more may be opened while it goes on and its machine is there to open them
		const opens = mine && up && life._tag === "Terminal"
		return h.div.attrs(sx(styles.body)).children(
			// its machine gone: said over the terminal, which stays, and takes the line again when it is back
			!up &&
				h.p
					.attrs({ role: "status", ...sx(styles.note) })
					.children(
						`${machineName} is offline. This session goes on when it is back: run the kira connector there.`,
					),
			where !== null && PlaceLine(h, where, true, opensOn),
			carry,
			life._tag === "Terminal" &&
				SessionRun(h, { key: "run", props: { id: card.id, machine: machineName, up } }),
			(others.length > 0 || opens || going !== null || ready?._tag === "Ready") &&
				MachineTerminals(h, {
					key: "terminals",
					props: {
						session: card.id,
						agent: tool,
						terminals: others,
						setup: ready?._tag === "Ready",
						run: going,
						picked:
							model.picked === SETUP_TAB || (going !== null && model.picked === going)
								? model.picked
								: (other?.id ?? null),
						opens,
						closes: mine,
					},
					onEmit: ({ terminal }) => SessionTerminalMessage.PickedTerminal({ terminal }),
				}),
			model.picked === SETUP_TAB && ready?._tag === "Ready"
				? h.div.attrs(sx(styles.words)).children(setup)
				: going !== null && model.picked === going
					? h.div.attrs(sx(styles.surface)).children(
							TerminalView(h)
								.key(going)
								.attrs({ "aria-label": `Run, in ${card.title}`, ...sx(styles.terminal) })
								.session(card.id)
								.terminal(going),
						)
					: other !== undefined && other.terminal === null
						? h.div.attrs(sx(styles.words)).children(
								other.state === "failed"
									? InlineNotice(h, {
											tone: "danger",
											text: `${other.title} could not be started on ${machineName}. The connector there says why.`,
										})
									: h.p
											.attrs({ role: "status", ...sx(styles.note) })
											.children(
												up
													? `Starting ${other.title} on ${machineName}. If it doesn't open in a minute, update the kira connector there.`
													: `${machineName} is offline. ${other.title} opens when it is back.`,
											),
							)
						: other !== undefined
							? h.div.attrs(sx(styles.surface)).children(
									TerminalView(h)
										.key(other.id)
										.attrs({
											"aria-label": `${other.title}, in ${card.title}`,
											...sx(styles.terminal),
										})
										.session(card.id)
										.terminal(other.id),
								)
							: h.div.attrs(sx(styles.surface)).children(
									TerminalView(h)
										.key(`${card.id}:${terminal ?? ""}`)
										.attrs({ "aria-label": `Terminal of ${card.title}`, ...sx(styles.terminal) })
										.session(card.id)
										.on("line", (line) => SessionTerminalMessage.LineChanged({ line, terminal })),
								),
		)
	},
})
