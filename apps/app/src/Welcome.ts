import { Command, UiSchema } from "effect/ui"
import { Asked, BUSY, ended, IDLE } from "./Asked.ts"
import { Html, HtmlHead } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { hasRole } from "@kira/board/People"
import { REFUSALS } from "@kira/board/Refused"
import { SIGN_OUT_PATH } from "@kira/board/ScreensDoor"
import { JoinWorkspace, Machines, People, peopleOf, RefreshAll, Whoami } from "./Kira.ts"
import { ImportsOf } from "./kira/Imports.ts"
import { ModelKeysOf } from "./ModelKeys.ts"
import {
	AgentStep,
	INVITED,
	KeepOnboarding,
	Onboarding,
	ReadOnboarding,
	remaining,
	started,
	Step,
	STEP_ROLES,
} from "./Onboarding.ts"
import { AppRoute } from "./routes.ts"
import { tabIcon } from "./SessionsMark.ts"
import {
	SKIP_MACHINE,
	SKIP_CONNECT,
	SKIP_KEY,
	SetupConnect,
	SetupKey,
	SetupMachine,
} from "./SetupScreens.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { safeArea } from "./ui/uicontext/components/safeArea.stylex.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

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
	/** the board answered the join: joined (null), or not, with why; and the first steps to offer */
	JoinSettled: { error: Schema.NullOr(Schema.String), setup: Onboarding },
})

/** The person joined: these first steps are theirs to be offered. */
export const WelcomeEvents = UiSchema.TaggedEnum({ Started: { setup: Onboarding } })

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
	checklist: {
		position: "fixed",
		bottom: { default: space.xxl, "@media (max-width: 639px)": `calc(64px + ${safeArea.bottom})` },
		right: space.md,
		width: "min(320px, 90vw)",
		maxHeight: "70vh",
		overflowY: "auto",
		backgroundColor: color.app,
		boxShadow: "0 4px 20px rgba(0,0,0,0.18)",
		padding: space.lg,
		borderRadius: "12px",
		display: "grid",
		gap: space.md,
	},
	contents: { display: "contents" },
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
				const me = Option.getOrUndefined(stillOpen($.queries.whoami))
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
				const setup = prefix === undefined ? INVITED : started(me?.agentService === true)
				return $.evolve({ asked: BUSY }).run(
					JoinWorkspace.make(prefix === undefined ? { name } : { name, prefix }).pipe(
						Command.map(({ error }) => WelcomeMessage.JoinSettled({ error, setup })),
					),
				)
			},
			// joined: what the screens hold is read again for a member, and the welcome stays until
			// the app takes the screen
			JoinSettled: ({ error, setup }) =>
				error === null
					? // the setup is kept before the app takes the screen, so it is what they see next
						$.evolve({ asked: JOINED })
							.emit(WelcomeEvents.Started({ setup }))
							.run(RefreshAll.make({}).pipe(Command.asNoop))
					: $.evolve({ asked: ended(error) }),
		})
	},
	view: (h, model) => {
		const busy = waiting(model.asked)
		const failed = failureOf(model.asked)
		const me = Option.getOrUndefined(stillOpen(h.queries.whoami))
		const standing = me === undefined ? null : standingOf(me)
		if (me === undefined || standing === null || standing._tag === "Member") {
			return h.span.attrs({ hidden: "" })
		}
		if (standing._tag === "Outside") {
			// signed in, but not invited (or, in a workspace not yet started, not of the account that
			// may start it): say so, and offer only the way to come back as somebody else
			return h.div.attrs(sx(styles.cover)).children(
				h.section.attrs({ "aria-label": "Not invited", ...sx(styles.card) }).children(
					h.h1.attrs(sx(styles.heading)).children("Welcome to kira"),
					h.p
						.attrs(sx(styles.hint))
						.children(
							`You're signed in as ${me.email}. ${me.claiming ? NOT_STARTED : REFUSALS.NotInvited}`,
						),
					h.div.attrs(sx(styles.row)).children(
						// the browser follows it, not the app: it ends the sign-in, and asks for another
						ButtonLink(h, SIGN_OUT_PATH, { emphasis: "outline" })
							.attrs({ rel: "external" })
							.children("Sign in as somebody else"),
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
	Started: { setup: Onboarding },
	Open: { step: AgentStep },
	Finish: {},
	Skip: { step: Step },
	Dismiss: {},
})
const choices = {
	key: ["Add a model key", SKIP_KEY],
	connect: ["Connect an AI app", SKIP_CONNECT],
	machine: ["Connect a machine", SKIP_MACHINE],
} as const

/** The first step: a link to where imports are started, and its own way to skip it. */
const bringIn = (h: Html.H<typeof ForMembersMessage.Type>) =>
	h.div.children(
		ButtonLink(h, AppRoute.SettingsSection.href({ params: { section: "import" } }), {
			emphasis: "ghost",
		}).children("Bring your work in"),
		Button(h, { emphasis: "ghost", type: "button" })
			.attrs({ "aria-label": "Skip bringing your work in" })
			.on("click", ForMembersMessage.Skip({ step: "import" }))
			.children("Skip"),
		h.p
			.attrs(sx(styles.hint))
			.children(
				"Bots know only what is here. Import issues, docs or chats now, or any time in Settings → Import.",
			),
	)

export const ForMembers = Html.component({
	name: "ForMembers",
	model: Schema.Struct({
		setup: Schema.NullOr(Onboarding),
		open: Schema.NullOr(AgentStep),
	}),
	message: ForMembersMessage,
	slots: ["content"],
	queries: {
		whoami: { query: Whoami, args: () => ({}) },
		people: {
			query: People,
			args: ({ model, queries }) => {
				const me = Option.getOrUndefined(stillOpen(queries.whoami))
				return me !== undefined &&
					standingOf(me)._tag === "Member" &&
					remaining(model.setup).length > 0
					? {}
					: undefined
			},
		},
		imports: {
			query: ImportsOf,
			args: ({ model, queries }) => {
				const me = Option.getOrUndefined(stillOpen(queries.whoami))
				return me !== undefined &&
					standingOf(me)._tag === "Member" &&
					remaining(model.setup).includes("import")
					? {}
					: undefined
			},
		},
		keys: {
			query: ModelKeysOf,
			args: ({ model, queries }) => {
				const me = Option.getOrUndefined(stillOpen(queries.whoami))
				return me !== undefined &&
					standingOf(me)._tag === "Member" &&
					remaining(model.setup).includes("key")
					? {}
					: undefined
			},
		},
		machines: {
			query: Machines,
			args: ({ model, queries }) => {
				const me = Option.getOrUndefined(stillOpen(queries.whoami))
				return me !== undefined &&
					standingOf(me)._tag === "Member" &&
					remaining(model.setup).includes("machine")
					? {}
					: undefined
			},
		},
	},
}).make({
	init: ($) =>
		$.set({ setup: null, open: null }).run(
			ReadOnboarding.make({}).pipe(Command.map((stage) => ForMembersMessage.ReadSetup({ stage }))),
		),
	update: ($, message) => {
		const keep = (stage: Onboarding) =>
			$.set({ setup: stage, open: null }).run(KeepOnboarding.make({ stage }).pipe(Command.asNoop))
		const without = (ended: Step | null) =>
			keep({
				_tag: "Checklist",
				remaining: remaining($.model.setup).filter((step) => step !== ended),
			})
		return ForMembersMessage.match(message, {
			ReadSetup: ({ stage }) => ($.model.setup === null ? $.evolve({ setup: stage }) : $.model),
			Started: ({ setup }) => keep(setup),
			Open: ({ step }) => $.evolve({ open: step }),
			Finish: () => without($.model.open),
			Skip: ({ step }) => without(step),
			Dismiss: () => keep({ _tag: "Checklist", remaining: [] }),
		})
	},
	head: () => [
		HtmlHead.link({ rel: "icon", type: "image/svg+xml", href: tabIcon("none"), key: "icon" }),
	],
	view: (h, model) => {
		const me = Option.getOrUndefined(stillOpen(h.queries.whoami))
		if (me !== undefined && standingOf(me)._tag !== "Member") {
			return Welcome(h, {
				key: "welcome",
				onEmit: { Started: ({ setup }) => ForMembersMessage.Started({ setup }) },
			})
		}
		const onEnd = {
			Answered: () => ForMembersMessage.Finish(),
		}
		// one place for the app, whether or not first steps stand beside it: moved to another, it would
		// start again, and what was being typed in it would be gone
		if (me === undefined) {
			return h.div.attrs(sx(styles.contents)).children(h.slots.content)
		}
		switch (model.open) {
			case "key":
				return SetupKey(h, { key: "setup-key", onEmit: onEnd })
			case "connect":
				return SetupConnect(h, { key: "setup-connect", onEmit: onEnd })
			case "machine":
				return SetupMachine(h, { key: "setup-machine", onEmit: onEnd })
			case null:
				break
		}
		const imports = Option.getOrUndefined(stillOpen(h.queries.imports))
		const keys = Option.getOrUndefined(stillOpen(h.queries.keys))
		const machines = Option.getOrUndefined(stillOpen(h.queries.machines))
		const configured = {
			import: imports?.some((each) => each.state === "done"),
			key: keys?.providers.some((each) => each.state !== "none"),
			machine: machines?.some((each) => each.owner === me.email && each.online),
			connect: false,
		}
		const role = peopleOf(h.queries.people).find((person) => person.email === me.email)?.role
		// nothing is offered before the role is read
		const pending = remaining(model.setup).filter(
			(step) => role !== undefined && hasRole(role, STEP_ROLES[step]) && !configured[step],
		)
		return h.div
			.attrs(sx(styles.contents))
			.children(
				h.slots.content,
				pending.length > 0 &&
					h.aside
						.attrs(sx(styles.checklist))
						.children(
							h.strong.children("Finish setting up"),
							...pending.map((step) =>
								step === "import"
									? bringIn(h)
									: h.div.children(
											Button(h, { emphasis: "ghost", type: "button" })
												.on("click", ForMembersMessage.Open({ step }))
												.children(choices[step][0]),
											h.p.attrs(sx(styles.hint)).children(choices[step][1]),
										),
							),
							Button(h, { emphasis: "ghost", type: "button" })
								.on("click", ForMembersMessage.Dismiss())
								.children("Dismiss"),
						),
			)
	},
})
