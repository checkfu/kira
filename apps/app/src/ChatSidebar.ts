import { lookingOf, lookingSource } from "./Looking.ts"
import * as stylex from "@stylexjs/stylex"
import {
	Asked,
	askedAtRest,
	BUSY,
	ended,
	failureOf,
	IDLE,
	isBusy,
	withoutFailure,
} from "./Asked.ts"
import { Effect, Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Router, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { CreateChannel, directName, homeLabel, StartDirect } from "./Chat.ts"
import type { MessageFound } from "@kira/board/Messages"
import { DIRECT_MOST } from "@kira/board/Channels"
import type { ChannelListed } from "@kira/board/Channels"
import type { Found } from "@kira/board/Api"
import {
	Channels,
	Everything,
	failureText,
	GetMe,
	liveProjectsOf,
	People,
	peopleOf,
	Projects,
	ProjectThreads,
	nothingRead,
	readFailed,
	ThreadsMine,
} from "./Kira.ts"
import type { Person } from "./Issue.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { excerpt } from "./Search.ts"
import type { Failure } from "./kira/Client.ts"
import {
	AppRoute,
	channelAtHref,
	channelHref,
	messageAnchor,
	projectHref,
	threadsHref,
} from "./routes.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import {
	archivedShelf,
	Shelf,
	SHUT,
	sidebar,
	sidebarHeading,
	sidebarIcon,
	sidebarLink,
	toggledShelf,
} from "./Sidebar.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Avatar } from "./ui/uicontext/components/Glyph.ts"
import { channelMark, mutedMark } from "./ChannelMark.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { plural } from "./Plural.ts"
import { stillOpen } from "./StillOpen.ts"

// Chat's sidebar: the channels by name, each with how much is new to the reader, a field to make
// one; the reader's direct conversations, named by who else is in them, and a field to start one;
// and the projects, whose own talk is their thread. At the foot, folded away until asked for and
// there only while the reader has one, the archived channels: each opens its page, which offers
// Restore. A direct conversation archived is not listed there.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2, minHeight: 0, overflow: "auto" },
	// an avatar where a channel's row has its mark (ChannelMark.ts), as wide
	mark: {
		display: "flex",
		justifyContent: "center",
		inlineSize: 15,
		flexShrink: 0,
		textAlign: "center",
		color: color.faint,
	},
	unread: { color: color.fg, fontWeight: weight.semibold },
	muted: { color: color.faint },
	// a count after a link's name sits at the row's end
	after: { marginInlineStart: "auto" },
	name: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	count: {
		flexShrink: 0,
		minInlineSize: 18,
		paddingInline: 5,
		borderRadius: 9,
		textAlign: "center",
		fontSize: font.meta,
		fontWeight: weight.semibold,
		color: color.fg,
		backgroundColor: color.selected,
	},
	// the count of messages that call the reader, in the colour that calls
	calls: {
		color: color.accentFg,
		backgroundColor: color.accent,
	},
	form: { paddingInline: space.sm, paddingBlock: space.xs },
	// a dim line under New message's button
	aside: { margin: 0, marginBlockStart: space.xs, fontSize: font.sm, color: color.muted },
	search: { paddingBlockEnd: space.xs },
	// the search field as a row among the sidebar's rows: no ring at rest, a row's hover, the focus
	// ring with the caret
	searchField: {
		blockSize: density.navRow,
		minBlockSize: density.navRow,
		paddingInline: 8,
		borderRadius: 6,
		fontSize: font.base,
		borderColor: {
			default: "transparent",
			":focus-visible": color.focusRing,
		},
		backgroundColor: {
			default: "transparent",
			":hover": color.hover,
			":focus-visible": "transparent",
		},
	},
	note: {
		margin: 0,
		paddingInline: space.md,
		paddingBlock: space.sm,
		fontSize: font.sm,
		color: color.muted,
	},
	// a message found: its words around what was asked, then where it was said
	hit: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		paddingInline: space.md,
		paddingBlock: space.sm,
		borderRadius: 6,
		color: color.fg,
		textDecoration: "none",
		fontSize: font.sm,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	hitWords: {
		overflow: "hidden",
		textOverflow: "ellipsis",
		display: "-webkit-box",
		WebkitLineClamp: 2,
		WebkitBoxOrient: "vertical",
	},
	hitWhere: { fontSize: font.meta, color: color.muted },
	// the notice of a failed change, in line with the rows
	error: { paddingInline: space.sm },
	// the people a new direct conversation may be with, under the field naming them
	pick: { display: "flex", flexDirection: "column", gap: 2 },
	// a person chosen: a check at the row's end
	chosen: { display: "flex", marginInlineStart: "auto", color: color.fg },
	open: { inlineSize: "100%" },
	pickRow: {
		inlineSize: "100%",
		textAlign: "start",
		borderWidth: 0,
		font: "inherit",
		cursor: "pointer",
	},
})

/** The most people the field that starts a direct conversation offers at once. */
const PICKED_MOST = 8
/** The most others a direct conversation has, as the board takes it. */
const DIRECT_OTHERS_MOST = DIRECT_MOST - 1

/** How many letters before a message is looked for: fewer finds nearly everything. */
const FIND_FROM = 2
/** How many messages a search shows. */
const FOUND = 20

/**
 * Where a message found was said, if it is chat: a channel, a direct conversation (named by who
 * else is in it) or a project's thread, opened at the message.
 */
const chatPlace = (message: MessageFound, named: (home: { id: string; title: string }) => string) =>
	message.homeType === "channel"
		? {
				href: channelAtHref(message.home, message.id),
				where: named({ id: message.home, title: message.homeTitle }),
			}
		: message.homeType === "project"
			? {
					href: `${projectHref(message.home)}#${messageAnchor(message.id)}`,
					where: message.homeTitle,
				}
			: undefined

/** The messages found in chat, each a link to where it was said; or why there are none. */
const foundView = <M>(
	h: Html.H<M>,
	found: AsyncResult.AsyncResult<Found, unknown>,
	query: string,
	people: ReadonlyArray<Person>,
	named: (home: { id: string; title: string }) => string,
) => {
	if (readFailed(found)) {
		return NotLoaded(h, { key: "not-loaded", props: { what: "the messages" } })
	}
	if (query.trim().length < FIND_FROM || AsyncResult.isInitial(found)) {
		return h.p.attrs(sx(styles.note)).children("Searching…")
	}
	const hits =
		Option.getOrElse(stillOpen(found), () => undefined)?.messages.flatMap((message) => {
			const place = chatPlace(message, named)
			return place === undefined ? [] : [{ message, ...place }]
		}) ?? []
	return hits.length === 0
		? h.p.attrs({ role: "status", ...sx(styles.note) }).children("No messages with those words")
		: h.nav.attrs({ "aria-label": "Messages found", ...sx(styles.root) }).children(
				hits.map(({ message, href, where }, at) =>
					(at === 0 ? h.a.ref(FirstFound) : h.a)
						.key(message.id)
						.attrs({ href, ...sx(styles.hit) })
						.children(
							h.span.attrs(sx(styles.hitWords)).children(excerpt(message.body, query, people)),
							h.span
								.attrs(sx(styles.hitWhere))
								.children(message.homeArchived ? `${where} · Archived` : where),
						),
				),
			)
}

const ChatSidebarMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	PressedKey: { key: Schema.String },
	TypedName: { name: Schema.String },
	SubmittedName: {},
	Created: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	/** words typed to find a message by */
	TypedQuery: { query: Schema.String },
	/**
	 * the words to find by, committed: the field's clear button, pressed while the field has no
	 * focus, sends only this (no input), so it alone empties the search
	 */
	ChangedQuery: { query: Schema.String },
	/** Enter or Down in the search field: on to the first message found, which Enter then opens */
	PressedFoundKey: {},
	/** the row that starts a direct conversation, opened as a field */
	ClickedWrite: {},
	TypedWho: { who: Schema.String },
	PressedWhoKey: { key: Schema.String },
	/** a person offered, chosen for the conversation or taken out of it */
	ToggledPerson: { email: Schema.String },
	/** start it with everyone chosen; with nobody chosen yet, with this person */
	Opened: { first: Schema.NullOr(Schema.String) },
	Started: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	/** the archived list's name, pressed: it opens, or folds away */
	ToggledArchived: {},
})

/**
 * The reader's direct conversations, latest talk first, each named by who else is in it with
 * their avatar; and the row that starts one, opened as a field that finds a person by name.
 */
const NameField = Html.ref("ChatSidebar.name", "input")
const SearchField = Html.ref("ChatSidebar.search", "input")
/** The first message found: Enter or Down in the search field takes the caret there. */
const FirstFound = Html.ref("ChatSidebar.firstFound", "a")
const WhoField = Html.ref("ChatSidebar.who", "input")

const directGroup = <M>(
	h: Html.H<M | typeof ChatSidebarMessage.Type>,
	given: {
		readonly directs: ReadonlyArray<ChannelListed>
		readonly me: string | null
		readonly people: ReadonlyArray<Person>
		readonly current: string | null
		readonly writing: boolean
		readonly who: string
		readonly chosen: ReadonlyArray<string>
		readonly busy: boolean
		readonly failed: string | null
		/** the read of who is here failed and left nobody to offer */
		readonly unread: boolean
		readonly looking: boolean
	},
) => {
	const { me, people } = given
	const latest = [...given.directs].sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0))
	const typed = given.who.trim().toLowerCase()
	const { chosen } = given
	// the people chosen stay at the top whatever is typed; under them, who the words find
	const offered = [
		...chosen.flatMap((email) => people.filter((person) => person.email === email)),
		...people
			.filter(
				(person) =>
					person.email !== me &&
					!chosen.includes(person.email) &&
					(person.state ?? "active") === "active" &&
					(typed === "" ||
						person.name.toLowerCase().includes(typed) ||
						person.email.toLowerCase().includes(typed)),
			)
			.slice(0, PICKED_MOST),
	]
	const first = offered.find((person) => !chosen.includes(person.email))
	// whether anyone else is here to write to at all, whatever is typed
	const alone = !people.some(
		(person) => person.email !== me && (person.state ?? "active") === "active",
	)
	return h.nav.attrs({ "aria-label": "Direct messages", ...sx(sidebar.group) }).children(
		h.h3.attrs(sx(sidebar.groupName)).children("Direct messages"),
		latest.map((direct) => {
			const name = directName(direct.members, me, people)
			const others = direct.members.filter((member) => member !== me)
			const current = given.current === direct.id
			return h.a
				.key(direct.id)
				.attrs({
					href: channelHref(direct.id),
					"aria-current": current ? "page" : undefined,
					...sx(
						sidebar.link,
						current && sidebar.current,
						direct.unread > 0 && !direct.muted && styles.unread,
						direct.muted && styles.muted,
					),
				})
				.children(
					h.span
						.attrs({ "aria-hidden": "true", ...sx(styles.mark) })
						.children(Avatar(h, { id: others[0] ?? me ?? direct.id, name }, 16)),
					h.span.attrs(sx(styles.name)).children(name),
					direct.muted && mutedMark(h),
					!direct.muted &&
						direct.unread > 0 &&
						h.span
							.attrs({ "aria-label": `${direct.unread} new`, ...sx(styles.count) })
							.children(String(direct.unread)),
				)
		}),
		given.writing && [
			h.div
				.key("write")
				.attrs(sx(styles.form))
				.children(
					Input(h)
						.ref(WhoField)
						.attrs({
							type: "search",
							name: "direct-who",
							"aria-label": "Who to write to",
							placeholder: "Find a person…",
							autocomplete: "off",
							maxlength: "80",
							readonly: given.busy ? "" : undefined,
						})
						.value(given.who)
						.on("input", ({ value }) => ChatSidebarMessage.TypedWho({ who: value }))
						// a key the input method is using is the input method's: the Enter that
						// settles a composed name must not open a conversation with whoever is first
						.on("keydown", ({ key, composing }) =>
							composing
								? undefined
								: key === "Enter"
									? ChatSidebarMessage.Opened({ first: first?.email ?? null })
									: ChatSidebarMessage.PressedWhoKey({ key }),
						),
				),
			// the people offered line up with the conversations above them
			h.div
				.key("people")
				.attrs({ role: "group", "aria-label": "People", ...sx(styles.pick) })
				.children(
					given.unread
						? NotLoaded(h, { key: "people-not-loaded", props: { what: "the people" } })
						: offered.length === 0
							? alone
								? // nobody else has joined: not a search that failed, and where to change it
									h.p.attrs({ role: "status", ...sx(styles.note) }).children(
										"You're the only person here so far. ",
										h.a
											.attrs({
												href: AppRoute.SettingsSection.href({ params: { section: "members" } }),
											})
											.children("Invite someone"),
										" to write to them.",
									)
								: h.p.attrs({ role: "status", ...sx(styles.note) }).children("Nobody by that name")
							: offered.map((person) =>
									h.button
										.key(person.email)
										.attrs({
											type: "button",
											"aria-pressed": chosen.includes(person.email) ? "true" : "false",
											title: chosen.length > 0 ? undefined : "Shift-click to add to a group",
											disabled: given.busy ? "" : undefined,
											...sx(sidebar.link, styles.pickRow),
										})
										// one person is one press: their conversation opens. Shift or Cmd (Ctrl) adds
										// them to a group instead, and once one is chosen every press adds or takes out,
										// opened with Message … below
										.on("click", ({ shift, ctrl, meta }) =>
											shift || ctrl || meta || chosen.length > 0
												? ChatSidebarMessage.ToggledPerson({ email: person.email })
												: ChatSidebarMessage.Opened({ first: person.email }),
										)
										.children(
											h.span
												.attrs({ "aria-hidden": "true", ...sx(styles.mark) })
												.children(Avatar(h, { id: person.email, name: person.name }, 16)),
											h.span.attrs(sx(styles.name)).children(person.name),
											chosen.includes(person.email) &&
												h.span
													.attrs({ "aria-hidden": "true", ...sx(styles.chosen) })
													.children(FrameIcon(h, "check", 14)),
										),
								),
				),
			// starts it with everyone chosen: one person, or a group of up to eight others
			h.div
				.key("open")
				.attrs(sx(styles.form))
				.children(
					// quiet (no fill) while nobody is chosen, filled once someone is, as the send button is
					Button(
						h,
						chosen.length === 0
							? { size: "sm", emphasis: "ghost", style: styles.open }
							: { size: "sm", tone: "primary", style: styles.open },
					)
						.attrs({
							"data-look": chosen.length === 0 ? "quiet" : "filled",
							disabled: chosen.length === 0 || given.busy ? "" : undefined,
						})
						.on("click", ChatSidebarMessage.Opened({ first: null }))
						.children(
							chosen.length === 0
								? "Choose who to write to"
								: `Message ${directName(chosen, me, people)}`,
						),
					// a bot is not among the people here: its chats are under Bots
					h.p.attrs(sx(styles.aside)).children("To talk to a bot, open Bots."),
				),
			// a pick past the most is not taken: what the form says while that many are chosen
			chosen.length >= DIRECT_OTHERS_MOST &&
				h.p
					.key("full")
					.attrs({ role: "status", ...sx(styles.note) })
					.children(`A direct message holds you and ${DIRECT_OTHERS_MOST} others at most.`),
			given.failed !== null &&
				h.p
					.key("failed")
					.attrs({ role: "alert", ...sx(styles.error) })
					.children(given.failed),
		],
		!given.writing &&
			!given.looking &&
			h.button
				.key("write")
				.attrs({ type: "button", ...sx(sidebar.link) })
				.on("click", ChatSidebarMessage.ClickedWrite())
				.children(sidebarIcon(h, "plus"), "New message"),
	)
}

/**
 * The sidebar's two starts are forms, and one is open at a time: nothing, a new channel's name, or
 * who a new message is to. Opening one closes the other and lets go of what was typed in it.
 */
const Form = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	// a small team's workspace: every channel is open, so the form asks only its name. A form kept
	// by an earlier build with an access in it still reads: a stored key the form has not is dropped
	Schema.TaggedStruct("Channel", { name: Schema.String }),
	Schema.TaggedStruct("Message", {
		/** the words the people it may be with are found by */
		who: Schema.String,
		/** the people chosen for it so far, by address */
		chosen: Schema.Array(Schema.String),
	}),
])
const CLOSED: typeof Form.Type = { _tag: "Closed" }

export const ChatSidebar = Html.component({
	name: "ChatSidebar",
	reads: { looking: lookingSource },
	props: Schema.Struct({
		current: Schema.NullOr(Schema.String),
		/** The person's threads page is open. */
		onThreads: Schema.Boolean,
		/** on Chat's own page, where a phone has no sidebar beside it: the page already says "Chat" */
		bare: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({
		/** which of the two starts is open as a form, with what was typed into it */
		form: Form,
		/** what the open form last asked (make the channel, start the conversation): on its way, or why not */
		asked: Asked,
		/** the words a message is looked for by; while there are any, what was found shows in place of the channels */
		query: Schema.String,
		/** the archived channels at the foot; a sidebar kept in the browser's history by an earlier build has them folded away */
		archived: Shelf.pipe(Schema.withDecodingDefaultKey(Effect.succeed(SHUT))),
	}),
	message: ChatSidebarMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		// the archived ones too: those the reader may read wait in the list at the foot
		channels: { query: Channels, args: () => ({ archived: true }) },
		projects: { query: Projects, args: () => ({}) },
		talked: { query: ProjectThreads, args: () => ({}) },
		// asked of the server as the person types, one read when the typing pauses
		found: {
			query: Everything,
			args: ({ model }) =>
				model.query.trim().length < FIND_FROM
					? undefined
					: { text: model.query.trim(), take: FOUND },
			debounce: "150 millis",
		},
		threads: { query: ThreadsMine, args: () => ({}) },
		// who a message found mentions, by name; who a direct conversation is with
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
})
	.make({
		init: () => ({
			form: CLOSED,
			asked: IDLE,
			query: "",
			archived: SHUT,
		}),
		update: ($, message) =>
			ChatSidebarMessage.match(message, {
				// the form that opens takes the caret: the next keys are its words
				ClickedNew: () =>
					$.evolve({
						form: { _tag: "Channel", name: "" },
						asked: withoutFailure,
					}).run(HtmlCommand.focus(NameField, () => Component.noop)),
				// Escape puts the row back
				PressedKey: ({ key }) =>
					key === "Escape" ? $.evolve({ form: CLOSED, asked: withoutFailure }) : $.model,
				TypedName: ({ name }) =>
					$.model.form._tag === "Channel"
						? $.evolve({ form: { ...$.model.form, name }, asked: withoutFailure })
						: $.model,
				SubmittedName: () => {
					const { form } = $.model
					return form._tag !== "Channel" || isBusy($.model.asked) || form.name.trim() === ""
						? $.model
						: $.evolve({ asked: BUSY }).run(
								CreateChannel.make({ title: form.name }).pipe(
									Command.match({
										onSuccess: (channel) =>
											ChatSidebarMessage.Created({ id: channel.id, error: null }),
										onFailure: (failure: typeof Failure.Type) =>
											ChatSidebarMessage.Created({ id: null, error: failureText(failure) }),
									}),
								),
							)
				},
				// a new channel opens at once
				Created: ({ id, error }) =>
					id === null
						? $.evolve({ asked: ended(error) })
						: $.evolve({ form: CLOSED, asked: IDLE }).run(
								Router.push(AppRoute, AppRoute.Channel({ params: { id } })).pipe(Command.asNoop),
							),
				TypedQuery: ({ query }) => $.evolve({ query }),
				// nothing found yet, the caret stays: focusing a link not drawn finds nothing
				PressedFoundKey: () =>
					$.evolve({}).run(HtmlCommand.focus(FirstFound, () => Component.noop)),
				// emptied by its clear button: the list comes back at once, and the caret stays in the
				// field for the next words
				ChangedQuery: ({ query }) =>
					query === $.model.query
						? $.model
						: query === ""
							? $.evolve({ query }).run(HtmlCommand.focus(SearchField, () => Component.noop))
							: $.evolve({ query }),
				ClickedWrite: () =>
					$.evolve({ form: { _tag: "Message", who: "", chosen: [] }, asked: withoutFailure }).run(
						HtmlCommand.focus(WhoField, () => Component.noop),
					),
				TypedWho: ({ who }) =>
					$.model.form._tag === "Message"
						? $.evolve({ form: { ...$.model.form, who }, asked: withoutFailure })
						: $.model,
				PressedWhoKey: ({ key }) =>
					key === "Escape" ? $.evolve({ form: CLOSED, asked: withoutFailure }) : $.model,
				ToggledPerson: ({ email }) => {
					const { form } = $.model
					if (form._tag !== "Message") {
						return $.model
					}
					const { chosen } = form
					return $.evolve({
						asked: withoutFailure,
						form: {
							...form,
							// the board takes up to DIRECT_OTHERS_MOST others; the form says so once that many are chosen
							chosen: chosen.includes(email)
								? chosen.filter((each) => each !== email)
								: chosen.length >= DIRECT_OTHERS_MOST
									? chosen
									: [...chosen, email],
						},
					})
				},
				Opened: ({ first }) => {
					const { form } = $.model
					if (form._tag !== "Message") {
						return $.model
					}
					const others = form.chosen.length > 0 ? form.chosen : first === null ? [] : [first]
					return isBusy($.model.asked) || others.length === 0
						? $.model
						: $.evolve({ asked: BUSY }).run(
								StartDirect.make({ with: others }).pipe(
									Command.match({
										onSuccess: (channel) =>
											ChatSidebarMessage.Started({ id: channel.id, error: null }),
										onFailure: (failure: typeof Failure.Type) =>
											ChatSidebarMessage.Started({ id: null, error: failureText(failure) }),
									}),
								),
							)
				},
				ToggledArchived: () => $.evolve({ archived: toggledShelf }),
				// the conversation opens at once, a new one or the one there was
				Started: ({ id, error }) =>
					id === null
						? $.evolve({ asked: ended(error) })
						: $.evolve({ form: CLOSED, asked: IDLE }).run(
								Router.push(AppRoute, AppRoute.Channel({ params: { id } })).pipe(Command.asNoop),
							),
			}),
		view: (h, model) => {
			const failed = failureOf(model.asked)
			// every channel the reader may read, archived ones too: a found message's home is named
			// from these, and only the live ones are listed above the foot
			const every = Option.getOrElse(stillOpen(h.queries.channels), () => [])
			const live = every.filter((channel) => !channel.archived)
			const channels = live.filter((channel) => !channel.direct)
			// a direct conversation archived stays out of sight: it is its people's, not a channel
			const archived = every.filter((channel) => channel.archived && !channel.direct)
			const people = peopleOf(h.queries.people)
			const me = Option.getOrUndefined(stillOpen(h.queries.me))?.email ?? null
			const named = (home: { id: string; title: string }) => homeLabel(home, every, me, people)
			const projects = liveProjectsOf(h.queries.projects)
			const talked = Option.getOrElse(stillOpen(h.queries.talked), () => [])
			// threads with replies new to the person; a muted channel's wait until they look
			const fresh = Option.getOrElse(stillOpen(h.queries.threads), () => []).filter(
				(thread) => thread.unread > 0 && !thread.muted,
			).length
			const finding = model.query.trim() !== ""
			const field = Input(h, { style: styles.searchField })
				.ref(SearchField)
				.attrs({
					type: "search",
					name: "chat-search",
					"aria-label": "Search messages",
					placeholder: "Search messages…",
					autocomplete: "off",
					maxlength: "200",
				})
				.value(model.query)
				.on("input", ({ value }) => ChatSidebarMessage.TypedQuery({ query: value }))
				.on("change", ({ value }) => ChatSidebarMessage.ChangedQuery({ query: value }))
				.on(
					"keydown",
					({ key, composing }) =>
						composing
							? undefined
							: key === "Escape"
								? ChatSidebarMessage.TypedQuery({ query: "" })
								: key === "Enter" || key === "ArrowDown"
									? ChatSidebarMessage.PressedFoundKey()
									: undefined,
					{ preventDefault: true },
				)
			const search = h.div.key("search").attrs(sx(styles.search)).children(field)
			if (finding) {
				return h.div
					.attrs(sx(styles.root))
					.children(
						h.props.bare !== true && sidebarHeading(h, "Chat"),
						search,
						foundView(h, h.queries.found, model.query, people, named),
					)
			}
			return h.div.attrs(sx(styles.root)).children(
				h.props.bare !== true && sidebarHeading(h, "Chat"),
				search,
				sidebarLink(
					h,
					{
						href: threadsHref(),
						current: h.props.onThreads,
						icon: "thread",
						label: "Threads",
						// a reply new to the person, in a thread they are in: bold, with how many threads
						fresh: fresh > 0,
					},
					fresh > 0 &&
						h.span
							.attrs({
								"aria-label": `${fresh} with new replies`,
								...sx(styles.count, styles.after),
							})
							.children(String(fresh)),
				),
				h.nav.attrs({ "aria-label": "Channels", ...sx(sidebar.group) }).children(
					h.h3.attrs(sx(sidebar.groupName)).children("Channels"),
					channels.map((channel) =>
						h.a
							.key(channel.id)
							.attrs({
								href: channelHref(channel.id),
								"aria-current": h.props.current === channel.id ? "page" : undefined,
								...sx(
									sidebar.link,
									h.props.current === channel.id && sidebar.current,
									channel.unread > 0 && !channel.muted && styles.unread,
									channel.muted && styles.muted,
								),
								title: channel.muted ? "Muted: it tells you only of a mention" : undefined,
							})
							.children(
								channelMark(h),
								h.span.attrs(sx(styles.name)).children(channel.title),
								// a muted channel shows no count, but its mark: it waits until you look
								channel.muted && mutedMark(h),
								// what calls the reader shows by itself, in the colour that calls; else the count
								channel.mentions > 0
									? h.span
											.attrs({
												role: "status",
												"aria-label": plural(channel.mentions, "mention"),
												...sx(styles.count, styles.calls),
											})
											.children(String(channel.mentions))
									: !channel.muted &&
											channel.unread > 0 &&
											h.span
												.attrs({ "aria-label": `${channel.unread} new`, ...sx(styles.count) })
												.children(String(channel.unread)),
							),
					),

					// its add sits under them, as New message does under the conversations
					model.form._tag === "Channel"
						? h.form
								.attrs(sx(styles.form))
								.on("submit", () => ChatSidebarMessage.SubmittedName())
								.children(
									Input(h)
										.ref(NameField)
										.attrs({
											type: "text",
											name: "channel-name",
											"aria-label": "New channel's name",
											placeholder: "Name, then Enter",
											autocomplete: "off",
											maxlength: "80",
											readonly: isBusy(model.asked) ? "" : undefined,
										})
										.value(model.form._tag === "Channel" ? model.form.name : "")
										.on("input", ({ value }) => ChatSidebarMessage.TypedName({ name: value }))
										.on("keydown", ({ key }) => ChatSidebarMessage.PressedKey({ key })),
								)
						: !lookingOf(h) &&
								h.button
									.attrs({ type: "button", ...sx(sidebar.link) })
									.on("click", ChatSidebarMessage.ClickedNew())
									.children(sidebarIcon(h, "plus"), "New channel"),
				),
				failed !== null &&
					model.form._tag !== "Message" &&
					InlineNotice(h, { tone: "danger", size: "sm", text: failed, style: styles.error }),
				directGroup(h, {
					directs: live.filter((channel) => channel.direct),
					me,
					people,
					current: h.props.current,
					writing: model.form._tag === "Message",
					who: model.form._tag === "Message" ? model.form.who : "",
					chosen: model.form._tag === "Message" ? model.form.chosen : [],
					busy: isBusy(model.asked),
					failed: model.form._tag === "Message" ? failed : null,
					unread: nothingRead(h.queries.people),
					looking: lookingOf(h),
				}),
				// a project's own talk is its thread, on its page: only the ones with talk in them,
				// latest first; the rest are a click away, on the projects page
				talked.length > 0 &&
					h.nav.attrs({ "aria-label": "Project threads", ...sx(sidebar.group) }).children(
						h.h3.attrs(sx(sidebar.groupName)).children("Projects"),
						talked.map((project) =>
							sidebarLink(h, {
								href: `${projectHref(project.id)}#thread`,
								current: false,
								icon: "cube",
								label: project.title,
							}).key(project.id),
						),
						projects.length > talked.length &&
							sidebarLink(h, {
								href: AppRoute.Projects.href(),
								current: false,
								icon: "more",
								label: "More projects",
							}).key("more"),
					),
				archivedShelf(h, {
					shelf: model.archived,
					onToggle: ChatSidebarMessage.ToggledArchived(),
					rows: archived.map((channel) => ({
						id: channel.id,
						title: channel.title,
						href: channelHref(channel.id),
						current: h.props.current === channel.id,
						mark: channelMark(h),
					})),
				}),
			)
		},
	})
	.pipe(
		Component.provide(
			Layer.mergeAll(CreateChannel.layer, StartDirect.layer).pipe(
				Layer.provide(SecureRandom.layerWebCrypto),
			),
		),
	)
