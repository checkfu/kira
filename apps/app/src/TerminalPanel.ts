import type { OpenShell, ShellsTold } from "@kira/board/MachineWords"
import { SHELLS_MOST, ShellId } from "@kira/board/MachineWords"
import { plainly } from "@kira/board/SetupWords"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Mount, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { Kept } from "./Kept.ts"
import { ALLOW, asMessage } from "./SessionRun.ts"
import { terminal } from "./terminal.stylex.ts"
import { Standing } from "./TerminalLine.ts"
import { CloseShell, ShellsOf, StartShell } from "./TerminalShells.ts"
import { KeepTerminals, keptFor, Looked } from "./TerminalsKept.ts"
import {
	ClearTerminal,
	FindInTerminal,
	FocusTerminal,
	ReadSelection,
	ShowTerminal,
	TerminalAt,
	TerminalSaid,
} from "./TerminalView.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { unreadWords } from "./CodeRun.ts"
import { stillOpen } from "./StillOpen.ts"

// Terminals in a session's folder, on its person's own machine and for them alone: a shell for what
// they do themselves, beside the conversation. Its agent never sees one and never writes in one. The
// machine has the shells; this tab keeps only which are shown, how, and what its person calls them.

const START: Looked = { panes: [], split: "right", names: {} }

/**
 * The shells shown, of the ones picked: those that are open, and `fresh`, which was opened just now
 * and may not be listed yet. The first there is, where none of them is.
 */
export const panesOf = (
	picked: ReadonlyArray<string>,
	shells: ReadonlyArray<OpenShell>,
	fresh: string | null,
): ReadonlyArray<string> => {
	const open = picked.filter((id) => id === fresh || shells.some((shell) => shell.id === id))
	return open.length > 0 ? open : shells.slice(0, 1).map(({ id }) => id)
}

const openOf = (told: ShellsTold | undefined): ReadonlyArray<OpenShell> =>
	told?._tag === "Shells" ? told.shells : []

/** Which of the ones shown the buttons are about. */
const inUseOf = (at: string | null, panes: ReadonlyArray<string>): string | null =>
	at !== null && panes.includes(at) ? at : (panes[0] ?? null)

const NAME_MOST = 40
/** The most tabs whose names can be read side by side in a narrow panel; more are a list to pick from. */
const TABS_MOST = 4

const PanelMessage = UiSchema.TaggedEnum({
	Read: { looked: Schema.NullOr(Looked) },
	/** a new one is opened: in the place of the one in use, or beside it */
	PressedNew: { where: Schema.Literals(["here", "right", "down"]) },
	Started: { shell: ShellId, where: Schema.Literals(["here", "right", "down"]) },
	PressedClose: { shell: ShellId },
	Closed: { shell: ShellId },
	NotDone: { why: Schema.String },
	PickedTab: { shell: ShellId },
	/** only the one in use is shown again */
	PressedAlone: { shell: ShellId },
	/** one shown is typed into, or read */
	Entered: { shell: ShellId },
	Said: { shell: ShellId, said: TerminalSaid },
	/** the press goes to the button without taking the selection away */
	HeldSelection: {},
	PressedAdd: { shell: ShellId },
	Took: { text: Schema.String },
	PressedClear: { shell: ShellId },
	ToggledFind: {},
	LeftFind: { shell: ShellId },
	TypedFind: { text: Schema.String },
	PressedFind: { shell: ShellId, way: Schema.Literals(["up", "down"]) },
	Found: { found: Schema.Boolean },
	PressedRename: { name: Schema.String },
	TypedName: { text: Schema.String },
	SavedName: { shell: ShellId },
	LeftName: { shell: ShellId },
})

const FindField = Html.ref("TerminalPanel.find", "input")
const NameField = Html.ref("TerminalPanel.name", "input")

const styles = stylex.create({
	panel: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		minWidth: 0,
		minHeight: 0,
		flexGrow: 1,
	},
	bar: { display: "flex", alignItems: "center", gap: space.xs, flexWrap: "wrap" },
	field: { flex: 1, minWidth: 140 },
	words: { margin: 0, fontSize: font.sm, lineHeight: 1.5, color: color.muted },
	command: { display: "flex", alignItems: "center", gap: space.sm, minWidth: 0 },
	code: { fontFamily: family.mono, fontSize: font.sm },
	panes: { display: "flex", flexGrow: 1, minWidth: 0, minHeight: 240, gap: space.sm },
	right: { flexDirection: "row" },
	down: { flexDirection: "column" },
	pane: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		flexGrow: 1,
		flexBasis: 0,
		minWidth: 0,
		minHeight: 0,
	},
	// the terminal is fitted to this: it takes its size from the panel, never from what is in it
	screen: {
		flexGrow: 1,
		flexBasis: 0,
		minWidth: 0,
		minHeight: 0,
		overflow: "hidden",
		padding: space.sm,
		backgroundColor: terminal.ground,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: { default: color.line, ":focus-within": color.focusRing },
		borderRadius: corner.control,
	},
})

/** What is said over a terminal that can't be typed into; nothing over one that can. */
const standingWords = (standing: Standing | undefined, machine: string): string => {
	switch (standing?._tag) {
		case undefined:
		case "Joining": {
			return "Connecting…"
		}
		case "Open": {
			return ""
		}
		case "Away": {
			return `${machine} is not connected. The terminal comes back when it is.`
		}
		case "Lost": {
			return "The connection broke. Trying again."
		}
		case "Ended": {
			return standing.why
		}
	}
}

export const TerminalPanel = Html.component({
	name: "TerminalPanel",
	props: Schema.Struct({
		id: Schema.String,
		machine: Schema.String,
		/** whether its machine is connected */
		up: Schema.Boolean,
	}),
	model: Schema.Struct({
		looked: Looked,
		/** the one last typed into or read, which the buttons are about */
		at: Schema.NullOr(ShellId),
		/** the one opened just now */
		fresh: Schema.NullOr(ShellId),
		standings: Schema.Record(Schema.String, Standing),
		/** the one that something is selected in */
		picked: Schema.NullOr(ShellId),
		finding: Schema.NullOr(Schema.Struct({ text: Schema.String, missed: Schema.Boolean })),
		/** the name being written */
		naming: Schema.NullOr(Schema.String),
		asked: Asked,
	}),
	message: PanelMessage,
	events: UiSchema.TaggedEnum({
		/** what was selected, as a message holds it */
		Added: { text: Schema.String },
	}),
	// the machine has the shells and the tab has how they are shown
	restore: false,
	queries: { shells: { query: ShellsOf, args: ({ props }) => ({ id: props.id }) } },
}).make({
	init: () => ({
		looked: START,
		at: null,
		fresh: null,
		standings: {},
		picked: null,
		finding: null,
		naming: null,
		asked: IDLE,
	}),
	subscriptions: ($) => [
		Subscription.make("terminals-kept", $.props.id, (id) =>
			Stream.fromEffect(
				Effect.flatMap(Effect.service(Kept), (store) => store.read(keptFor(id))),
			).pipe(Stream.map((looked) => PanelMessage.Read({ looked }))),
		),
	],
	update: ($, message) => {
		const { model, props } = $
		const { looked } = model
		const shells = openOf(Option.getOrUndefined(stillOpen($.queries.shells)))
		const panes = panesOf(looked.panes, shells, model.fresh)
		const inUse = inUseOf(model.at, panes)
		const keep = (next: Looked) =>
			KeepTerminals.make({ id: props.id, looked: next }).pipe(Command.asNoop)
		/** What was pressed or written in is gone from the page: the keys go to the terminal again. */
		const typeIn = (shell: string) => FocusTerminal.make({ shell }).pipe(Command.asNoop)
		return PanelMessage.match(message, {
			Read: ({ looked: kept }) => (kept === null ? model : $.evolve({ looked: kept })),
			PressedNew: ({ where }) =>
				isBusy(model.asked)
					? model
					: $.evolve({ asked: BUSY }).run(
							StartShell.make({ id: props.id }).pipe(
								Command.match({
									onSuccess: (shell) => PanelMessage.Started({ shell, where }),
									onFailure: (why) => PanelMessage.NotDone({ why }),
								}),
							),
						),
			Started: ({ shell, where }) => {
				const next: Looked = {
					...looked,
					...(where === "here"
						? { panes: inUse === null ? [shell] : panes.map((id) => (id === inUse ? shell : id)) }
						: { panes: [...panes.slice(0, 1), shell], split: where }),
				}
				return $.evolve({ looked: next, at: shell, fresh: shell, naming: null, asked: IDLE }).run(
					keep(next),
				)
			},
			PressedClose: ({ shell }) =>
				isBusy(model.asked)
					? model
					: $.evolve({ asked: BUSY }).run(
							CloseShell.make({ id: props.id, shell }).pipe(
								Command.match({
									onSuccess: () => PanelMessage.Closed({ shell }),
									onFailure: (why) => PanelMessage.NotDone({ why }),
								}),
							),
						),
			Closed: ({ shell }) => {
				const next: Looked = { ...looked, panes: panes.filter((id) => id !== shell) }
				return $.evolve({
					looked: next,
					fresh: (fresh) => (fresh === shell ? null : fresh),
					picked: (picked) => (picked === shell ? null : picked),
					naming: null,
					asked: IDLE,
				}).run(keep(next))
			},
			NotDone: ({ why }) => $.evolve({ asked: ended(why) }),
			PickedTab: ({ shell }) => {
				// a terminal takes the focus only as it is first opened: shown again, the tabs keep it
				const fresh = shells.some(({ id }) => id === model.fresh) ? null : model.fresh
				if (panes.includes(shell)) {
					return $.evolve({ at: shell, fresh, naming: null })
				}
				const next: Looked = {
					...looked,
					panes: inUse === null ? [shell] : panes.map((id) => (id === inUse ? shell : id)),
				}
				return $.evolve({ looked: next, at: shell, fresh, naming: null }).run(keep(next))
			},
			PressedAlone: ({ shell }) => {
				const next: Looked = { ...looked, panes: [shell] }
				return $.evolve({ looked: next, at: shell }).run(keep(next), typeIn(shell))
			},
			Entered: ({ shell }) => (model.at === shell ? model : $.evolve({ at: shell, naming: null })),
			Said: ({ shell, said }) =>
				TerminalSaid.match(said, {
					Stood: ({ standing }) =>
						$.evolve({
							standings: (standings) => ({ ...standings, [shell]: standing }),
							fresh: (fresh) => (standing._tag === "Ended" && fresh === shell ? null : fresh),
							// it is drawn anew, with nothing selected in it
							picked: (picked) => (standing._tag === "Joining" && picked === shell ? null : picked),
						}),
					Picked: ({ some }) =>
						$.evolve({ picked: (picked) => (some ? shell : picked === shell ? null : picked) }),
				}),
			HeldSelection: () => model,
			PressedAdd: ({ shell }) =>
				$.set(model).run(
					ReadSelection.make({ shell }).pipe(Command.map((text) => PanelMessage.Took({ text }))),
				),
			Took: ({ text }) =>
				text.trim() === ""
					? model
					: $.set(model).emit({
							_tag: "Added",
							text: asMessage(plainly(text.trimEnd()), "From my terminal:"),
						}),
			PressedClear: ({ shell }) =>
				$.set(model).run(ClearTerminal.make({ shell }).pipe(Command.asNoop)),
			ToggledFind: () =>
				model.finding === null
					? $.evolve({ finding: { text: "", missed: false }, naming: null }).run(
							HtmlCommand.focus(FindField, () => Component.noop),
						)
					: $.evolve({ finding: null }),
			LeftFind: ({ shell }) => $.evolve({ finding: null }).run(typeIn(shell)),
			TypedFind: ({ text }) => $.evolve({ finding: { text, missed: false } }),
			PressedFind: ({ shell, way }) =>
				model.finding === null || model.finding.text === ""
					? model
					: $.set(model).run(
							FindInTerminal.make({ shell, text: model.finding.text, way }).pipe(
								Command.map((found) => PanelMessage.Found({ found })),
							),
						),
			Found: ({ found }) =>
				$.evolve({
					finding: (finding) => (finding === null ? null : { ...finding, missed: !found }),
				}),
			PressedRename: ({ name }) =>
				$.evolve({ naming: name, finding: null }).run(
					HtmlCommand.focus(NameField, () => Component.noop),
				),
			TypedName: ({ text }) => $.evolve({ naming: text }),
			SavedName: ({ shell }) => {
				const name = (model.naming ?? "").trim().slice(0, NAME_MOST)
				const others = Object.entries(looked.names).filter(
					([id]) => id !== shell && shells.some((each) => each.id === id),
				)
				const next: Looked = {
					...looked,
					names: Object.fromEntries(name === "" ? others : [...others, [shell, name]]),
				}
				return $.evolve({ looked: next, naming: null }).run(keep(next), typeIn(shell))
			},
			LeftName: ({ shell }) => $.evolve({ naming: null }).run(typeIn(shell)),
		})
	},
	view: (h, model) => {
		const { id: session, machine, up } = h.props
		const { asked, finding, fresh, looked, naming, standings } = model
		const read = h.queries.shells
		const told = Option.getOrUndefined(stillOpen(read))
		if (told === undefined) {
			return !up
				? EmptyState(h, {
						title: `${machine} is offline`,
						hint: "Terminals there can be opened when it is back.",
						density: "compact",
					})
				: h.p
						.attrs({ role: "status", ...sx(styles.words) })
						.children(
							AsyncResult.isFailure(read)
								? Option.getOrElse(
										Option.map(AsyncResult.error(read), unreadWords),
										() => "Its terminals couldn't be read.",
									)
								: "Reading its terminals…",
						)
		}
		if (told._tag === "Off") {
			return h.section.attrs({ "aria-label": "Terminals", ...sx(styles.panel) }).children(
				h.p
					.attrs({ role: "status", ...sx(styles.words) })
					.children(
						`Terminals from kira are off on ${machine}. A terminal here can do all that you can do on that computer, so only you can turn them on, and only there. Run this on it, and type on when it asks:`,
					),
				h.div.attrs(sx(styles.command)).children(
					h.code.attrs(sx(styles.code)).children(ALLOW),
					CopyButton(h, {
						key: "copy-allow",
						props: { value: ALLOW, label: "Copy the command", iconOnly: true },
					}),
				),
			)
		}
		const shells = openOf(told)
		const panes = panesOf(looked.panes, shells, fresh)
		const inUse = inUseOf(model.at, panes)
		const busy = isBusy(asked)
		const full = shells.length >= SHELLS_MOST
		const failed = failureOf(asked)
		const nameOf = (id: string): string => {
			const number = shells.find((shell) => shell.id === id)?.number
			return looked.names[id] ?? (number === undefined ? "Terminal" : `Terminal ${number}`)
		}
		const opens = (where: "here" | "right" | "down", words: string) =>
			Button(h, { size: "sm", emphasis: "ghost" })
				.key(where)
				.attrs(full ? { title: `A session has ${SHELLS_MOST} terminals at most` } : {})
				.disabled(busy || full)
				.on("click", PanelMessage.PressedNew({ where }))
				.children(words)
		if (inUse === null) {
			return h.section.attrs({ "aria-label": "Terminals", ...sx(styles.panel) }).children(
				EmptyState(h, {
					title: "No terminal open",
					hint: `A terminal is a shell on ${machine}, in this session's folder. Its agent doesn't see it.`,
					density: "compact",
					actions: Button(h, { size: "sm" })
						.disabled(busy)
						.on("click", PanelMessage.PressedNew({ where: "here" }))
						.children("New terminal"),
				}),
				failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
			)
		}
		const { picked } = model
		return h.section.attrs({ "aria-label": "Terminals", ...sx(styles.panel) }).children(
			h.div.attrs(sx(styles.bar)).children(
				shells.length > TABS_MOST &&
					Select(h, { size: "sm", style: styles.field })
						.key("list")
						.attrs({ "aria-label": "Terminal" })
						.on("change", ({ value }) => PanelMessage.PickedTab({ shell: value }))
						.children(
							shells.map(({ id }) =>
								h.option
									.key(id)
									.attrs({ value: id, selected: id === inUse ? "" : undefined })
									.children(nameOf(id)),
							),
						),
				shells.length > 0 &&
					shells.length <= TABS_MOST &&
					SegmentedControl(h, {
						key: "tabs",
						label: "Terminal",
						size: "sm",
						value: inUse,
						options: shells.map(({ id }) => ({ value: id, label: nameOf(id) })),
						onChange: (shell) => PanelMessage.PickedTab({ shell }),
					}),
				opens("here", "New terminal"),
			),
			h.div
				.attrs({ role: "group", "aria-label": `Buttons for ${nameOf(inUse)}`, ...sx(styles.bar) })
				.children(
					panes.length === 1
						? [opens("right", "Split right"), opens("down", "Split down")]
						: Button(h, { size: "sm", emphasis: "ghost" })
								.key("alone")
								.on("click", PanelMessage.PressedAlone({ shell: inUse }))
								.children("Show one"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.key("find")
						.attrs({ "aria-pressed": finding === null ? "false" : "true" })
						.on("click", PanelMessage.ToggledFind())
						.children("Find"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.key("clear")
						.attrs({ title: "Lets go of the lines shown here above the one you type in" })
						.on("click", PanelMessage.PressedClear({ shell: inUse }))
						.children("Clear"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.key("rename")
						.on("click", PanelMessage.PressedRename({ name: nameOf(inUse) }))
						.children("Rename"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.key("close")
						.attrs({ title: "Ends it, and what runs in it" })
						.disabled(busy)
						.on("click", PanelMessage.PressedClose({ shell: inUse }))
						.children("Close"),
					picked !== null &&
						panes.includes(picked) &&
						Button(h, { size: "sm", emphasis: "outline" })
							.key("add")
							.on("mousedown", PanelMessage.HeldSelection(), { preventDefault: true })
							.on("click", PanelMessage.PressedAdd({ shell: picked }))
							.children("Add selection to message"),
				),
			finding !== null &&
				h.form
					.key("find-form")
					.attrs({ "aria-label": `Find in ${nameOf(inUse)}`, ...sx(styles.bar) })
					.on("submit", PanelMessage.PressedFind({ shell: inUse, way: "up" }), {
						preventDefault: true,
					})
					.children(
						Input(h, { size: "sm", style: styles.field })
							.ref(FindField)
							.attrs({
								type: "search",
								"aria-label": "Find",
								autocomplete: "off",
								spellcheck: "false",
							})
							.value(finding.text)
							.on("input", ({ value }) => PanelMessage.TypedFind({ text: value }))
							.on("keydown", ({ key, composing }) =>
								key === "Escape" && !composing
									? PanelMessage.LeftFind({ shell: inUse })
									: undefined,
							),
						Button(h, { size: "sm", emphasis: "ghost", type: "submit" })
							.disabled(finding.text === "")
							.children("Previous"),
						Button(h, { size: "sm", emphasis: "ghost" })
							.disabled(finding.text === "")
							.on("click", PanelMessage.PressedFind({ shell: inUse, way: "down" }))
							.children("Next"),
						InlineNotice(h, { text: finding.missed ? "Not found" : "" }),
					),
			naming !== null &&
				h.form
					.key("name-form")
					.attrs({ "aria-label": `Rename ${nameOf(inUse)}`, ...sx(styles.bar) })
					.on("submit", PanelMessage.SavedName({ shell: inUse }), { preventDefault: true })
					.children(
						Input(h, { size: "sm", style: styles.field })
							.ref(NameField)
							.attrs({ "aria-label": "Name", autocomplete: "off", maxlength: String(NAME_MOST) })
							.value(naming)
							.on("input", ({ value }) => PanelMessage.TypedName({ text: value }))
							.on("keydown", ({ key, composing }) =>
								key === "Escape" && !composing
									? PanelMessage.LeftName({ shell: inUse })
									: undefined,
							),
						Button(h, { size: "sm", emphasis: "ghost", type: "submit" }).children("Save"),
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", PanelMessage.LeftName({ shell: inUse }))
							.children("Cancel"),
					),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
			h.div
				.key("panes")
				.attrs(sx(styles.panes, styles[looked.split]))
				.children(
					panes.map((id) =>
						h.div
							.key(id)
							.attrs({ role: "group", "aria-label": nameOf(id), ...sx(styles.pane) })
							.on("focusin", PanelMessage.Entered({ shell: id }))
							.children(
								InlineNotice(h, { size: "sm", text: standingWords(standings[id], machine) }),
								h.div
									.ref(TerminalAt.at(id))
									.attrs(sx(styles.screen))
									.onMount(
										ShowTerminal({ session, shell: id, focus: id === fresh }).pipe(
											Mount.map((said) => PanelMessage.Said({ shell: id, said })),
										),
									),
							),
					),
				),
			h.p
				.attrs(sx(styles.words))
				.children(
					`On ${machine}, as you, in this session's folder. Its agent doesn't see it, and kira keeps nothing of it. It ends with the session, when the connector there restarts, or 30 minutes after this panel is closed. F6, then Tab, leaves it.`,
				),
		)
	},
})
