import { Command, UiSchema } from "effect/ui"
import { Asked, BUSY, ended, IDLE } from "./Asked.ts"
import { Html, HtmlHead } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { REFUSALS } from "@kira/board/Refused"
import { JoinWorkspace, Machines, RefreshAll, Whoami } from "./Kira.ts"
import { ModelKeysOf } from "./ModelKeys.ts"
import {
	answered,
	asking,
	KeepOnboarding,
	Onboarding,
	ReadOnboarding,
	skippedRest,
	STARTED,
} from "./Onboarding.ts"
import { tabIcon } from "./SessionsMark.ts"
import { SetupConnect, SetupKey, SetupMachine } from "./SetupScreens.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

/** A first name to offer from an address: "vivian.huang@x.com" is "Vivian Huang". */
const nameFromEmail = (email: string): string =>
	(email.split("@")[0] ?? "")
		.split(/[._-]+/)
		.filter((word) => word !== "")
		.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
		.join(" ")

// Welcome: the screen someone the gate let in sees until they join: they join under a name, and
// whoever is first starts the workspace and picks its issue prefix.

const WelcomeMessage = UiSchema.TaggedEnum({
	TypedName: { name: Schema.String },
	TypedPrefix: { prefix: Schema.String },
	ClickedJoin: {},
	/** the board answered the join: joined (null), or not, with why; and whether it started the workspace */
	JoinSettled: { error: Schema.NullOr(Schema.String), starting: Schema.Boolean },
})

/** The person started the workspace, and it has an agent service: the setup is theirs to be offered. */
export const WelcomeEvents = UiSchema.TaggedEnum({ Started: {} })

/**
 * Joining, one state at a time: an ask's own (Idle, Busy, Failed), and
 * Joined: the board took the join, and the welcome stays, its button still saying so, until the
 * app reads them as a member and takes the screen. Never a bare page between the two.
 */
const Joining = Schema.Union([...Asked.members, Schema.TaggedStruct("Joined", {})])
type Joining = typeof Joining.Type
const JOINED: Joining = { _tag: "Joined" }

/** Whether the form waits: an ask is on its way, or the app is about to take the screen. */
const waiting = (asked: Joining): boolean => asked._tag === "Busy" || asked._tag === "Joined"

/** Why the last ask did not happen; null otherwise. */
const failureOf = (asked: Joining): string | null => (asked._tag === "Failed" ? asked.text : null)

/** Typing again takes down a failure, and nothing else. */
const withoutFailure = (asked: Joining): Joining => (asked._tag === "Failed" ? IDLE : asked)

const styles = stylex.create({
	cover: {
		position: "fixed",
		inset: 0,
		display: "grid",
		placeItems: "center",
		padding: space.xxl,
		backgroundColor: color.app,
		overflowY: "auto",
	},
	card: {
		display: "flex",
		flexDirection: "column",
		gap: space.xl,
		width: "100%",
		maxWidth: "420px",
	},
	heading: { margin: 0, fontSize: font.xl, color: color.fg },
	hint: { margin: 0, fontSize: font.sm, color: color.muted },
	row: { display: "flex", gap: space.md },
	field: { display: "flex", flexDirection: "column", gap: space.xs },
	label: { fontSize: font.sm, color: color.fg },
	prefix: { width: "96px", textTransform: "uppercase" },
})

/**
 * Where the person signed in stands with this workspace, from what the board answers about them:
 * - Member: they have joined; the app is theirs.
 * - Claiming: nobody has joined yet, and they may: they start it, and pick its issue prefix.
 * - Joining: they are invited: they join under a name.
 * - Outside: they may not join: nothing to fill in, only who to ask.
 */
export const Standing = Schema.Union([
	Schema.TaggedStruct("Member", {}),
	Schema.TaggedStruct("Claiming", {}),
	Schema.TaggedStruct("Joining", {}),
	Schema.TaggedStruct("Outside", {}),
])
export type Standing = typeof Standing.Type

/** Where they stand, from the board's answer: one place reads its fields, the screens read this. */
export const standingOf = (me: {
	readonly name: string | null
	readonly mayJoin: boolean
	readonly claiming: boolean
}): Standing =>
	me.name !== null
		? { _tag: "Member" }
		: !me.mayJoin
			? { _tag: "Outside" }
			: me.claiming
				? { _tag: "Claiming" }
				: { _tag: "Joining" }

/** Said to someone signed in where nobody has started the workspace yet, and who may not. */
export const NOT_STARTED =
	"This workspace has not been started. Only someone on the Cloudflare account it runs on can start it."

/** Why Join did not go on: a field it needs was left empty. */
const NAME_NEEDED = "Type the name others will see."
const PREFIX_NEEDED = "Type one to five capitals for the issue prefix."

/** What the one button says: whoever is first starts the workspace, everyone after joins it. */
const joinWords = (claiming: boolean, busy: boolean): string =>
	claiming ? (busy ? "Starting…" : "Start workspace") : busy ? "Joining…" : "Join"

/** Covers the app until the person signed in has joined; shows nothing once they have. */
export const Welcome = Html.component({
	name: "Welcome",
	reads: { locale: localeSource },
	model: Schema.Struct({
		/** what the person typed; null until they type, so their address's name shows */
		name: Schema.NullOr(Schema.String),
		/** the issue prefix the claimer picks; null until they type, so KIR shows */
		prefix: Schema.NullOr(Schema.String),
		/** joining: on its way, joined, or why it did not happen */
		asked: Joining,
	}),
	message: WelcomeMessage,
	events: WelcomeEvents,
	queries: { whoami: { query: Whoami, args: () => ({}) } },
}).make({
	init: () => ({ name: null, prefix: null, asked: IDLE }),
	update: ($, message) => {
		return WelcomeMessage.match(message, {
			// typing again takes down why the last Join did not go on
			TypedName: ({ name }) => $.evolve({ name, asked: withoutFailure($.model.asked) }),
			// capitals only, as the board takes them
			TypedPrefix: ({ prefix }) =>
				$.evolve({
					prefix: prefix.toUpperCase().replaceAll(/[^A-Z]/gu, ""),
					asked: withoutFailure($.model.asked),
				}),
			ClickedJoin: () => {
				const me = Option.getOrUndefined(AsyncResult.value($.queries.whoami))
				const name = ($.model.name ?? nameFromEmail(me?.email ?? "")).trim()
				// only the claimer sends one: the board refuses a prefix from anyone else
				const prefix =
					me !== undefined && standingOf(me)._tag === "Claiming"
						? ($.model.prefix ?? me.prefix)
						: undefined
				if (waiting($.model.asked)) {
					return $.model
				}
				// an empty field does not go on, and the form says what it needs
				if (name === "") {
					return $.evolve({ asked: ended(NAME_NEEDED) })
				}
				if (prefix === "") {
					return $.evolve({ asked: ended(PREFIX_NEEDED) })
				}
				// read now, not when the board answers: by then the join has made them a member
				const starting = prefix !== undefined && me?.agentService === true
				return $.evolve({ asked: BUSY }).run(
					JoinWorkspace.make(prefix === undefined ? { name } : { name, prefix }).pipe(
						Command.map(({ error }) => WelcomeMessage.JoinSettled({ error, starting })),
					),
				)
			},
			// joined: what the screens hold is read again for a member, and the welcome stays until
			// the app takes the screen
			JoinSettled: ({ error, starting }) =>
				error === null
					? starting
						? // the setup is kept before the app takes the screen, so it is what they see next
							$.evolve({ asked: JOINED })
								.emit(WelcomeEvents.Started())
								.run(RefreshAll.make({}).pipe(Command.asNoop))
						: $.evolve({ asked: JOINED }).run(RefreshAll.make({}).pipe(Command.asNoop))
					: $.evolve({ asked: ended(error) }),
		})
	},
	view: (h, model) => {
		const busy = waiting(model.asked)
		const failed = failureOf(model.asked)
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.whoami))
		const standing = me === undefined ? null : standingOf(me)
		if (me === undefined || standing === null || standing._tag === "Member") {
			return h.span.attrs({ hidden: "" })
		}
		if (standing._tag === "Outside") {
			// signed in, but not invited (or, in a workspace not yet started, not of the account that
			// may start it): say so, and offer nothing to fill in
			return h.div
				.attrs(sx(styles.cover))
				.children(
					h.section
						.attrs({ "aria-label": "Not invited", ...sx(styles.card) })
						.children(
							h.h1.attrs(sx(styles.heading)).children("Welcome to kira"),
							h.p
								.attrs(sx(styles.hint))
								.children(
									`You're signed in as ${me.email}. ${me.claiming ? NOT_STARTED : REFUSALS.NotInvited}`,
								),
						),
				)
		}
		const name = model.name ?? nameFromEmail(me.email)
		const claiming = standing._tag === "Claiming"
		return h.div.attrs(sx(styles.cover)).children(
			h.form
				.attrs({ "aria-label": "Join", ...sx(styles.card) })
				.on("submit", () => WelcomeMessage.ClickedJoin(), { preventDefault: true })
				.children(
					h.h1.attrs(sx(styles.heading)).children("Welcome to kira"),
					h.p
						.attrs(sx(styles.hint))
						.children(
							claiming
								? `You're signed in as ${me.email}, and you are the first person here, so you start this workspace. Pick the name others will see, and the letters before each issue's number (as in KIR-12).`
								: `You're signed in as ${me.email}. Pick the name others will see.`,
						),
					h.label.attrs(sx(styles.field)).children(
						h.span.attrs(sx(styles.label)).children("Your name"),
						Input(h)
							.attrs({
								name: "name",
								autocomplete: "name",
								autofocus: "",
								readonly: busy ? "" : undefined,
							})
							.value(name)
							.on("input", ({ value }) => WelcomeMessage.TypedName({ name: value })),
					),
					claiming &&
						h.div.attrs(sx(styles.field)).children(
							// the hint describes the field; it is not part of its name
							h.label.attrs(sx(styles.field)).children(
								h.span.attrs(sx(styles.label)).children("Issue prefix"),
								Input(h, { style: styles.prefix })
									.attrs({
										name: "prefix",
										maxlength: "5",
										autocomplete: "off",
										spellcheck: "false",
										"aria-describedby": "welcome-prefix-hint",
										readonly: busy ? "" : undefined,
									})
									.value(model.prefix ?? me.prefix)
									.on("input", ({ value }) => WelcomeMessage.TypedPrefix({ prefix: value })),
							),
							h.span
								.attrs({ id: "welcome-prefix-hint", ...sx(styles.hint) })
								.children(
									`One to five capitals, as in ${model.prefix === null || model.prefix === "" ? me.prefix : model.prefix}-12. You can change it later, in Settings.`,
								),
						),
					h.div.attrs(sx(styles.row)).children(
						Button(h, { tone: "primary", type: "submit" })
							.attrs({ disabled: busy ? "" : undefined })
							.children(joinWords(claiming, busy)),
					),
					failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
				),
		)
	},
})

const ForMembersMessage = UiSchema.TaggedEnum({
	/** what this browser kept of the setup, read as the app starts */
	ReadSetup: { stage: Schema.NullOr(Onboarding) },
	/** the owners of the machines that are online, as the board read them while the machine step is asked */
	SawMachines: { owners: Schema.Array(Schema.String) },
	SawKeys: { held: Schema.Boolean },
	/** the person started the workspace here: the setup is offered to them */
	Started: {},
	/** the step being asked ended, done or skipped */
	Answered: { answer: Schema.Literals(["Done", "Skipped"]) },
	/** every step still being asked was skipped */
	SkippedRest: {},
})

/**
 * The app for a member; for anyone else, the welcome alone. Someone who has not joined sees no
 * rail, sidebar, bottom bar, Search or Settings, by address or by key: none of it is drawn, so
 * nothing behind the welcome offers them a way in or asks the board for what it would refuse
 * them. Until the board has said who they are, the app draws as for a member: the board refuses
 * what they may not read, and a failed read is not a reason to show nothing.
 *
 * The person who has just started the workspace, where it has an agent service, is asked three
 * things before the app (Onboarding.ts): where that stands is kept by this browser, and the app
 * takes the screen once all are answered or skipped.
 */
export const ForMembers = Html.component({
	name: "ForMembers",
	model: Schema.Struct({
		/** where the setup stands; null when it was never offered here, or is not read yet */
		setup: Schema.NullOr(Onboarding),
		/**
		 * whether the machine step has looked for the reader's machines yet. Only that first look
		 * can skip the step: one who connects a machine on the step stays to see it connected.
		 */
		machines: Schema.Literals(["NotRead", "Read"]),
		/**
		 * whether the key step has looked at the workspace's keys yet. Only that first look can
		 * skip the step: one who saves a key on it is moved on by the step itself, once.
		 */
		keys: Schema.Literals(["NotRead", "Read"]),
	}),
	message: ForMembersMessage,
	slots: ["content"],
	queries: {
		whoami: { query: Whoami, args: () => ({}) },
		// read only while the key step is asked: a workspace given a key at deploy time is not asked
		keys: {
			query: ModelKeysOf,
			args: ({ model, queries }) => {
				const me = Option.getOrUndefined(AsyncResult.value(queries.whoami))
				return model.setup?._tag === "AskingKey" &&
					me !== undefined &&
					standingOf(me)._tag === "Member"
					? {}
					: undefined
			},
			onChange: (result) => {
				const listed = Option.getOrUndefined(AsyncResult.value(result))
				return listed === undefined
					? undefined
					: ForMembersMessage.SawKeys({
							held: listed.providers.some((each) => each.state !== "none"),
						})
			},
		},
		// read only while the machine step is asked: one who already has a machine is not asked
		machines: {
			query: Machines,
			args: ({ model }) => (model.setup?._tag === "AskingMachine" ? {} : undefined),
			onChange: (result) => {
				const list = Option.getOrUndefined(AsyncResult.value(result))
				return list === undefined
					? undefined
					: ForMembersMessage.SawMachines({
							owners: list.filter((each) => each.online).map((each) => each.owner),
						})
			},
		},
	},
}).make({
	init: ($) =>
		$.set({ setup: null, machines: "NotRead", keys: "NotRead" }).run(
			ReadOnboarding.make({}).pipe(Command.map((stage) => ForMembersMessage.ReadSetup({ stage }))),
		),
	update: ($, message) =>
		ForMembersMessage.match(message, {
			// what the browser kept is read once; a setup begun since is not replaced by it
			ReadSetup: ({ stage }) => ($.model.setup === null ? $.evolve({ setup: stage }) : $.model),
			// the workspace already holds a model key: the step is not asked, it is answered as done
			SawKeys: ({ held }) => {
				const stage = $.model.setup
				if ($.model.keys === "Read" || stage === null || stage._tag !== "AskingKey") {
					return $.model
				}
				if (!held) {
					return $.evolve({ keys: "Read" })
				}
				const next = answered(stage, "Done")
				return $.evolve({ setup: next, keys: "Read" }).run(
					KeepOnboarding.make({ stage: next }).pipe(Command.asNoop),
				)
			},
			// a machine of theirs is already connected: the step is not asked, it is answered as done
			SawMachines: ({ owners }) => {
				const me = Option.getOrUndefined(AsyncResult.value($.queries.whoami))
				const stage = $.model.setup
				if (
					$.model.machines === "Read" ||
					stage === null ||
					stage._tag !== "AskingMachine" ||
					me === undefined
				) {
					return $.model
				}
				if (!owners.includes(me.email)) {
					return $.evolve({ machines: "Read" })
				}
				const next = answered(stage, "Done")
				return $.evolve({ setup: next, machines: "Read" }).run(
					KeepOnboarding.make({ stage: next }).pipe(Command.asNoop),
				)
			},
			Started: () =>
				$.evolve({ setup: STARTED }).run(
					KeepOnboarding.make({ stage: STARTED }).pipe(Command.asNoop),
				),
			SkippedRest: () => {
				if ($.model.setup === null) {
					return $.model
				}
				const next = skippedRest($.model.setup)
				return $.evolve({ setup: next }).run(
					KeepOnboarding.make({ stage: next }).pipe(Command.asNoop),
				)
			},
			Answered: ({ answer }) => {
				if ($.model.setup === null) {
					return $.model
				}
				const next = answered($.model.setup, answer)
				return $.evolve({ setup: next }).run(
					KeepOnboarding.make({ stage: next }).pipe(Command.asNoop),
				)
			},
		}),
	head: () => [
		HtmlHead.link({ rel: "icon", type: "image/svg+xml", href: tabIcon("none"), key: "icon" }),
	],
	view: (h, model) => {
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.whoami))
		if (me !== undefined && standingOf(me)._tag !== "Member") {
			return Welcome(h, {
				key: "welcome",
				onEmit: { Started: () => ForMembersMessage.Started() },
			})
		}
		const onEnd = {
			Answered: ({ answer }: { readonly answer: "Done" | "Skipped" }) =>
				ForMembersMessage.Answered({ answer }),
			SkippedRest: () => ForMembersMessage.SkippedRest(),
		}
		return me !== undefined && asking(model.setup)
			? model.setup._tag === "AskingKey"
				? SetupKey(h, { key: "setup-key", onEmit: onEnd })
				: model.setup._tag === "AskingConnect"
					? SetupConnect(h, { key: "setup-connect", onEmit: onEnd })
					: SetupMachine(h, { key: "setup-machine", onEmit: onEnd })
			: h.slots.content
	},
})
