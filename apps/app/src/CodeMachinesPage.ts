import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ageOf, harnessLabel, MachinesOnline, RevokeMachine } from "./Code.ts"
import { failureText, GetMe, Machines, People, TeamCodeSessions } from "./Kira.ts"
import type { Failure } from "./kira/Client.ts"
import { codeSessionHref } from "./routes.ts"
import { GetDoor } from "./Settings.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { nowOf, nowSource } from "./Now.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"

// The machines people connected to run Code sessions on. Everyone sees every machine, whether it
// is reachable, and the sessions on it; each has an address to link. Only its owner disconnects one.

const styles = stylex.create({
	page: {
		display: "grid",
		gridTemplateRows: "auto minmax(0, 1fr)",
		height: "100%",
		minHeight: 0,
	},
	header: {
		display: "flex",
		alignItems: "center",
		height: 44,
		paddingInline: space.xl,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	title: { margin: 0, fontSize: font.sm, fontWeight: weight.medium, color: color.fg },
	body: {
		overflow: "auto",
		paddingInline: space.xl,
		paddingBlock: space.xl,
		display: "flex",
		flexDirection: "column",
		gap: space.xl,
		maxInlineSize: 760,
		inlineSize: "100%",
		marginInline: "auto",
		boxSizing: "border-box",
	},
	card: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		padding: space.lg,
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.raised,
		scrollMarginBlockStart: space.xl,
	},
	row: { display: "flex", alignItems: "center", gap: space.sm, minWidth: 0 },
	name: {
		margin: 0,
		fontSize: font.base,
		fontWeight: weight.semibold,
		color: color.fg,
		textDecoration: "none",
	},
	meta: { fontSize: font.meta, color: color.muted },
	grow: { flexGrow: 1 },
	dot: {
		inlineSize: 8,
		blockSize: 8,
		borderRadius: "50%",
		flexShrink: 0,
		backgroundColor: color.muted,
	},
	dotLive: { backgroundColor: color.success },
	sessions: {
		margin: 0,
		padding: 0,
		listStyle: "none",
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
	},
	session: {
		display: "flex",
		gap: space.sm,
		alignItems: "baseline",
		fontSize: font.sm,
		color: color.fg,
		textDecoration: "none",
	},
	note: { margin: 0, fontSize: font.sm, lineHeight: 1.5, color: color.muted },
	command: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		paddingInline: space.md,
		paddingBlock: space.sm,
		borderRadius: corner.control,
		backgroundColor: color.app,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
		fontSize: font.meta,
		color: color.fg,
		overflowX: "auto",
		whiteSpace: "nowrap",
	},
	error: { margin: 0, fontSize: font.sm, color: color.danger },
})

const MachinesMessage = UiSchema.TaggedEnum({
	ClickedDisconnect: { id: Schema.String },
	Disconnected: { error: Schema.NullOr(Schema.String) },
})

/** Where herdr-core, which keeps the terminals on a machine, is installed from. */
const INSTALL_CORE = "curl -fsSL https://releases.herdr.dev/core/install.sh | sh"

export const CodeMachinesPage = Html.component({
	name: "CodeMachinesPage",
	props: Schema.Struct({}),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: MachinesMessage,
	reads: { now: nowSource },
	queries: {
		me: { query: GetMe, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
		online: { query: MachinesOnline, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		sessions: { query: TeamCodeSessions, args: () => ({}) },
		door: { query: GetDoor, args: () => ({}) },
	},
})
	.make({
		init: () => ({ error: null }),
		update: ($, message) =>
			MachinesMessage.match(message, {
				ClickedDisconnect: ({ id }) =>
					$.evolve({ error: null }).run(
						RevokeMachine.make({ id }).pipe(
							Command.match({
								onSuccess: () => MachinesMessage.Disconnected({ error: null }),
								onFailure: (failure: typeof Failure.Type) =>
									MachinesMessage.Disconnected({ error: failureText(failure) }),
							}),
						),
					),
				Disconnected: ({ error }) => $.evolve({ error }),
			}),
		head: () => [Head.title("Machines")],
		view: (h, model) => {
			const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
			const machines = Option.getOrElse(AsyncResult.value(h.queries.machines), () => [])
			const online = Option.getOrElse(
				AsyncResult.value(h.queries.online),
				(): ReadonlyArray<string> => [],
			)
			const people = Option.getOrElse(AsyncResult.value(h.queries.people), () => [])
			const sessions = Option.getOrElse(AsyncResult.value(h.queries.sessions), () => [])
			const door = Option.getOrUndefined(AsyncResult.value(h.queries.door))?.url ?? null
			// run from a checkout of Kira until the connector has a release of its own
			const connect = `bun apps/connector/src/main.ts connect ${door ?? "<the door address in Settings>"}`
			const now = nowOf(h)
			return h.div.attrs(sx(styles.page)).children(
				h.header
					.attrs(sx(styles.header))
					.children(h.h1.attrs(sx(styles.title)).children("Machines")),
				h.div.attrs(sx(styles.body)).children(
					model.error !== null && h.p.attrs(sx(styles.error)).children(model.error),
					// said once the list is read, not while it loads
					AsyncResult.isSuccess(h.queries.machines) &&
						machines.length === 0 &&
						h.p
							.attrs(sx(styles.note))
							.children(
								"No machine is connected yet. Connect your laptop or a machine in the cloud to run Code sessions there, on the coding tools you are already signed in to.",
							),
					machines.map((machine) => {
						const up = online.includes(machine.id)
						const owner = people.find((each) => each.email === machine.owner)
						const here = sessions.filter((each) => each.machine === machine.id && !each.archived)
						return h.section
							.key(machine.id)
							.attrs({ id: machine.id, "aria-label": machine.name, ...sx(styles.card) })
							.children(
								h.div.attrs(sx(styles.row)).children(
									h.span.attrs({
										role: "img",
										"aria-label": up ? "Online" : "Offline",
										...sx(styles.dot, up && styles.dotLive),
									}),
									h.a.attrs({ href: `#${machine.id}`, ...sx(styles.name) }).children(machine.name),
									h.span
										.attrs(sx(styles.meta))
										.children(
											`${owner?.name ?? machine.owner} · ${up ? "online" : machine.lastSeenAt === null ? "never seen" : now === null ? "offline" : `seen ${ageOf(machine.lastSeenAt, now)} ago`}`,
										),
									h.span.attrs(sx(styles.grow)),
									machine.owner === me?.email &&
										Button(h, { size: "sm" })
											.on("click", MachinesMessage.ClickedDisconnect({ id: machine.id }))
											.children("Disconnect"),
								),
								here.length === 0
									? h.p.attrs(sx(styles.note)).children("No sessions here.")
									: h.ul
											.attrs(sx(styles.sessions))
											.children(
												here.map((session) =>
													h.li
														.key(session.id)
														.children(
															h.a
																.attrs({ href: codeSessionHref(session.id), ...sx(styles.session) })
																.children(
																	session.title || "Session",
																	h.span
																		.attrs(sx(styles.meta))
																		.children(
																			`${harnessLabel(session.harness)} · ${ageOf(session.updatedAt, now)}`,
																		),
																),
														),
												),
											),
							)
					}),
					h.section.attrs({ "aria-label": "Connect a machine", ...sx(styles.card) }).children(
						h.h2.attrs(sx(styles.name)).children("Connect a machine"),
						h.p
							.attrs(sx(styles.note))
							.children(
								"On the computer that should run your sessions, install herdr-core, which keeps the terminals, then run the Kira connector from a checkout of Kira and say yes in the browser. Your coding tools stay signed in there; Kira is given none of those sign-ins. Everyone in this workspace can watch the sessions on a connected machine; only you can type in yours.",
							),
						h.div.attrs(sx(styles.command)).children(
							h.span.attrs(sx(styles.grow)).children(INSTALL_CORE),
							CopyButton(h, {
								key: "copy-core",
								props: { value: INSTALL_CORE, label: "Copy", iconOnly: true },
							}),
						),
						h.div.attrs(sx(styles.command)).children(
							h.span.attrs(sx(styles.grow)).children(connect),
							CopyButton(h, {
								key: "copy-connect",
								props: { value: connect, label: "Copy", iconOnly: true },
							}),
						),
					),
				),
			)
		},
	})
	.pipe(Component.provide(RevokeMachine.layer))
