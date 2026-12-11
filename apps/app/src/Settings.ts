import { ImportData } from "./ImportData.ts"
import { ImportTracker } from "./ImportTracker.ts"
import { Command, Component, Query, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { AgentId } from "@kira/board/Agents"
import type { Agent } from "@kira/board/Agents"
import { ChangeScheme, currentScheme, SchemeChoice } from "./ui/uicontext/components/AppTheme.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { changesSinceHref } from "./routes.ts"

const DAY = 86_400_000
import { ConfirmDialog, Dialog } from "./ui/uicontext/components/Dialog.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import { Switch } from "./ui/uicontext/components/Switch.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { ago } from "./ActivityFeed.ts"
import { Avatar } from "./ui/uicontext/components/Glyph.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { CopyText } from "./Clipboard.ts"
import {
	failureText,
	Agents,
	DisconnectAgent,
	DownloadBackup,
	GetMe,
	People,
	peopleOf,
	prefixShown,
	SetAgent,
	InvitePerson,
	AskNotifyPermission,
	NotifySettingsOf,
	notifyPermission,
	SetNotifySettings,
	WithdrawInvite,
	RemovePerson,
} from "./Kira.ts"
import { taskKey } from "./Task.ts"
import { text } from "./text.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

/** Where agents connect: the door's MCP endpoint, or null where the app can't tell (local dev). */
export class GetDoor extends Query.Service<GetDoor>()("kira/GetDoor", {
	success: Schema.Struct({ url: Schema.NullOr(Schema.String) }),
	staleTime: "1 hour",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)
			return () =>
				http.get("/api/door").pipe(
					Effect.flatMap(
						HttpClientResponse.schemaBodyJson(Schema.Struct({ url: Schema.NullOr(Schema.String) })),
					),
					Effect.orElseSucceed(() => ({ url: null })),
				)
		}),
	)
}

const Section = Schema.Literals([
	"appearance",
	"profile",
	"notifications",
	"workspace",
	"members",
	"import",
	"backup",
	"mcp",
])
type Section = typeof Section.Type

const groups: ReadonlyArray<{
	readonly label: string
	readonly items: ReadonlyArray<{
		readonly id: Section
		readonly label: string
		readonly icon: FrameIconName
	}>
}> = [
	{
		label: "Account",
		items: [
			{ id: "appearance", label: "Appearance", icon: "sun" },
			{ id: "profile", label: "Profile", icon: "person" },
			{ id: "notifications", label: "Notifications", icon: "bell" },
		],
	},
	{
		label: "Workspace",
		items: [
			{ id: "workspace", label: "General", icon: "building" },
			{ id: "members", label: "Members", icon: "people" },
			{ id: "import", label: "Import", icon: "upload" },
			{ id: "backup", label: "Backup", icon: "archive" },
		],
	},
	{
		label: "Agents",
		items: [{ id: "mcp", label: "MCP server", icon: "plug" }],
	},
]

export const SettingsMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	Picked: { section: Section },
	/** the account at the rail's foot: Settings, open at Profile */
	ClickedAccount: {},
	PickedScheme: { scheme: SchemeChoice },
	ClickedCopy: { text: Schema.String, title: Schema.String },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	ClickedDisconnect: { agentId: Schema.String },
	CanceledDisconnect: {},
	ConfirmedDisconnect: {},
	Disconnected: { reason: Schema.NullOr(Schema.String) },
	ClickedAgentChoice: {
		agentId: Schema.String,
		choice: Schema.Literals(["paused", "mayWrite", "trusted"]),
		to: Schema.Boolean,
	},
	ToggledBrowserNotify: { on: Schema.Boolean },
	Permitted: { state: Schema.String },
	NotifySaved: { reason: Schema.NullOr(Schema.String) },
	TypedInvite: { email: Schema.String },
	SubmittedInvite: {},
	ClickedWithdraw: { email: Schema.String },
	ClickedRemove: { email: Schema.String },
	CanceledRemove: {},
	ConfirmedRemove: {},
	PeopleChanged: { reason: Schema.NullOr(Schema.String), invited: Schema.Boolean },
	ClickedBackup: {},
	BackedUp: { error: Schema.NullOr(Schema.String) },
	Noop: {},
})

/** A phone's width: the dialog sits in the top layer, so this asks the viewport. */
const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	sections: { display: "flex", flexDirection: "column", gap: 24 },
	// its parts sit in the rail as its own items do
	foot: { display: "contents" },
	railButton: {
		display: "grid",
		placeItems: "center",
		width: 32,
		height: 32,
		padding: 0,
		borderRadius: 8,
		borderWidth: 0,
		color: { default: color.muted, ":hover": color.fg },
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		cursor: "pointer",
	},
	dialog: {
		width: "min(100%, 900px)",
		height: "min(85vh, 620px)",
		maxBlockSize: "min(85vh, 620px)",
		overflow: "hidden",
	},
	// a phone: the sections become one row that scrolls above the page, so the page keeps the width
	layout: {
		display: "grid",
		gridTemplateColumns: { default: "210px minmax(0, 1fr)", [NARROW]: "minmax(0, 1fr)" },
		gridTemplateRows: { default: null, [NARROW]: "auto minmax(0, 1fr)" },
		height: "100%",
	},
	nav: {
		display: "flex",
		flexDirection: { default: "column", [NARROW]: "row" },
		gap: { default: 1, [NARROW]: 4 },
		padding: { default: 12, [NARROW]: 8 },
		paddingBlockStart: { default: 16, [NARROW]: 8 },
		borderInlineEndWidth: { default: 1, [NARROW]: 0 },
		borderBlockEndWidth: { default: 0, [NARROW]: 1 },
		borderStyle: "solid",
		borderColor: color.line,
		overflow: "auto",
	},
	group: {
		display: { default: null, [NARROW]: "none" },
		margin: 0,
		paddingInline: 8,
		paddingBlock: "14px 6px",
		fontSize: text.base,
		fontWeight: 500,
		color: color.muted,
	},
	firstGroup: { paddingBlockStart: 0 },
	item: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		height: 28,
		paddingInline: 8,
		borderRadius: 6,
		borderWidth: 0,
		textAlign: "start",
		fontFamily: "inherit",
		fontSize: text.base,
		fontWeight: 500,
		color: color.fg,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		cursor: "pointer",
		flexShrink: 0,
		whiteSpace: "nowrap",
	},
	itemCurrent: { backgroundColor: color.hover },
	itemIcon: { display: "grid", color: color.muted },
	content: {
		overflow: "auto",
		paddingBlock: { default: "56px 48px", [NARROW]: "20px 32px" },
		paddingInline: { default: 64, [NARROW]: 16 },
	},
	column: { maxWidth: 560, marginInline: "auto", display: "flex", flexDirection: "column" },
	title: {
		margin: 0,
		fontSize: text.title,
		fontWeight: 500,
		letterSpacing: "-0.01em",
		color: color.fg,
	},
	lede: {
		margin: 0,
		marginBlockStart: 6,
		fontSize: text.base,
		color: color.muted,
		lineHeight: 1.5,
	},
	heading: {
		margin: 0,
		marginBlock: "32px 12px",
		fontSize: text.body,
		fontWeight: 500,
		color: color.fg,
	},
	card: {
		marginBlockStart: 24,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		backgroundColor: color.panel,
	},
	cardAfterHeading: { marginBlockStart: 0 },
	inviteForm: { display: "flex", gap: 8, alignItems: "center", marginBlock: "16px" },
	row: {
		display: "flex",
		alignItems: "center",
		gap: 12,
		minHeight: 56,
		boxSizing: "border-box",
		paddingBlock: 10,
		paddingInline: 14,
		borderBlockStartWidth: { default: 1, ":first-child": 0 },
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
	},
	// an agent: who it is on top, its three switches under it, wrapping on a narrow frame
	agent: {
		display: "flex",
		flexDirection: "column",
		gap: 10,
		boxSizing: "border-box",
		paddingBlock: 12,
		paddingInline: 14,
		borderBlockStartWidth: { default: 1, ":first-child": 0 },
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
	},
	agentHead: { display: "flex", alignItems: "center", gap: 12, minWidth: 0 },
	switches: { display: "flex", flexWrap: "wrap", columnGap: 24, rowGap: 6, paddingInlineStart: 36 },
	rowText: { flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 },
	label: { fontSize: text.base, fontWeight: 500, color: color.fg },
	hint: {
		fontSize: text.base,
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	value: { fontSize: text.base, color: color.muted },
	// a hint that is a sentence, not a value: it wraps rather than cut off
	hintWrap: { whiteSpace: "normal", lineHeight: 1.45 },
	named: { display: "flex", alignItems: "center", gap: 8 },
	code: {
		fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
		fontSize: 12,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	empty: { margin: 0, padding: 16, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
	error: { margin: 0, marginBlockStart: 12, fontSize: text.base, color: color.danger },
})

/** The workspace's name, until it is chosen at claim. */
const WORKSPACE_NAME = "Kira"

type DirectoryQuery = Parameters<typeof peopleOf>[0]
type AgentsQuery = AsyncResult.AsyncResult<ReadonlyArray<Agent>, unknown>

const agentsOf = (agents: AgentsQuery): ReadonlyArray<readonly [string, Agent]> =>
	Option.match(AsyncResult.value(agents), {
		onNone: () => [],
		onSome: (all) => all.map((agent) => [agent.id, agent] as const),
	})

const mcpUrlOf = (door: AsyncResult.AsyncResult<{ readonly url: string | null }, unknown>) =>
	Option.match(AsyncResult.value(door), {
		onNone: () => null,
		onSome: ({ url }) => (url === null ? null : `${url}/mcp`),
	})

type SettingsMessage = typeof SettingsMessage.Type
type H = Html.H<SettingsMessage>

const row = (
	h: H,
	label: string,
	hint: View.Input<SettingsMessage>,
	control: View.Input<SettingsMessage>,
) =>
	h.div
		.attrs(sx(styles.row))
		.children(
			h.div
				.attrs(sx(styles.rowText))
				.children(h.span.attrs(sx(styles.label)).children(label), hint),
			control,
		)

const copyButton = (h: H, value: string, title: string) =>
	Button(h, { size: "sm", emphasis: "outline" })
		.on("click", SettingsMessage.ClickedCopy({ text: value, title }))
		.children("Copy")

export const Settings = Html.component({
	name: "Settings",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource },
	model: Schema.Struct({
		open: Schema.Boolean,
		section: Section,
		scheme: SchemeChoice,
		error: Schema.NullOr(Schema.String),
		/** the address being typed to invite */
		invite: Schema.String,
		/** the member a confirmation asks to remove */
		removing: Schema.NullOr(Schema.String),
		/** the agent Disconnect was pressed for, until it is confirmed */
		disconnecting: Schema.NullOr(Schema.String),
		/** what this browser allows for notices: granted, denied, default or unsupported */
		permission: Schema.String,
	}),
	message: SettingsMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		// Settings sits in the shell on every screen: it reads these only while it is open.
		door: { query: GetDoor, args: ({ model }) => (model.open ? {} : undefined) },
		directory: { query: People, args: ({ model }) => (model.open ? {} : undefined) },
		agents: { query: Agents, args: ({ model }) => (model.open ? {} : undefined) },
		notify: {
			query: NotifySettingsOf,
			args: ({ model }) => (model.open && model.section === "notifications" ? {} : undefined),
		},
	},
})
	.make({
		init: () => ({
			open: false,
			section: "appearance" as const,
			scheme: currentScheme(),
			error: null,
			invite: "",
			removing: null,
			disconnecting: null,
			permission: notifyPermission(),
		}),
		update: ($, message) =>
			SettingsMessage.match(message, {
				ChangedOpen: ({ open }) => $.evolve({ open, error: null, scheme: currentScheme() }),
				Picked: ({ section }) => $.evolve({ section, error: null }),
				ClickedAccount: () => $.evolve({ open: true, section: "profile", error: null }),
				PickedScheme: ({ scheme }) =>
					$.evolve({ scheme }).run(
						ChangeScheme.make({ scheme }).pipe(Command.as(SettingsMessage.Noop())),
					),
				ClickedCopy: ({ text, title }) => $.run(CopyText.make({ text, title })),
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
				ClickedDisconnect: ({ agentId }) => $.evolve({ disconnecting: agentId, error: null }),
				CanceledDisconnect: () => $.evolve({ disconnecting: null }),
				ConfirmedDisconnect: () =>
					$.model.disconnecting === null
						? $.model
						: $.evolve({ disconnecting: null }).run(
								DisconnectAgent.make({ id: $.model.disconnecting }).pipe(
									Command.match({
										onSuccess: () => SettingsMessage.Disconnected({ reason: null }),
										onFailure: (failure) =>
											SettingsMessage.Disconnected({ reason: failureText(failure) }),
									}),
								),
							),
				Disconnected: ({ reason }) => $.evolve({ error: reason }),
				// turning it on asks the browser first: the switch says on only once it may show them
				ToggledBrowserNotify: ({ on }) =>
					on
						? $.evolve({ error: null }).run(
								AskNotifyPermission.make({}).pipe(
									Command.map((state) => SettingsMessage.Permitted({ state })),
								),
							)
						: $.evolve({ error: null }).run(
								SetNotifySettings.make({ browser: false }).pipe(
									Command.match({
										onSuccess: () => SettingsMessage.NotifySaved({ reason: null }),
										onFailure: (failure) =>
											SettingsMessage.NotifySaved({ reason: failureText(failure) }),
									}),
								),
							),
				Permitted: ({ state }) =>
					state === "granted"
						? $.evolve({ permission: state }).run(
								SetNotifySettings.make({ browser: true }).pipe(
									Command.match({
										onSuccess: () => SettingsMessage.NotifySaved({ reason: null }),
										onFailure: (failure) =>
											SettingsMessage.NotifySaved({ reason: failureText(failure) }),
									}),
								),
							)
						: $.evolve({ permission: state }),
				NotifySaved: ({ reason }) => $.evolve({ error: reason }),
				TypedInvite: ({ email }) => $.evolve({ invite: email }),
				SubmittedInvite: () =>
					$.model.invite.trim() === ""
						? $.model
						: $.evolve({ error: null }).run(
								InvitePerson.make({ email: $.model.invite.trim() }).pipe(
									Command.match({
										onSuccess: () => SettingsMessage.PeopleChanged({ reason: null, invited: true }),
										onFailure: (failure) =>
											SettingsMessage.PeopleChanged({
												reason: inviteRefusal(failure),
												invited: false,
											}),
									}),
								),
							),
				ClickedWithdraw: ({ email }) =>
					$.evolve({ error: null }).run(
						WithdrawInvite.make({ email }).pipe(
							Command.match({
								onSuccess: () => SettingsMessage.PeopleChanged({ reason: null, invited: false }),
								onFailure: (failure) =>
									SettingsMessage.PeopleChanged({ reason: failureText(failure), invited: false }),
							}),
						),
					),
				ClickedRemove: ({ email }) => $.evolve({ removing: email, error: null }),
				CanceledRemove: () => $.evolve({ removing: null }),
				ConfirmedRemove: () =>
					$.model.removing === null
						? $.model
						: $.evolve({ removing: null }).run(
								RemovePerson.make({ email: $.model.removing }).pipe(
									Command.match({
										onSuccess: () =>
											SettingsMessage.PeopleChanged({ reason: null, invited: false }),
										onFailure: (failure) =>
											SettingsMessage.PeopleChanged({
												reason: failureText(failure),
												invited: false,
											}),
									}),
								),
							),
				PeopleChanged: ({ reason, invited }) =>
					$.evolve(invited ? { error: reason, invite: "" } : { error: reason }),
				ClickedAgentChoice: ({ agentId, choice, to }) =>
					$.evolve({ error: null }).run(
						SetAgent.make({ id: AgentId.make(agentId), choice, to }).pipe(
							Command.match({
								onSuccess: () => SettingsMessage.Disconnected({ reason: null }),
								onFailure: (failure) =>
									SettingsMessage.Disconnected({ reason: failureText(failure) }),
							}),
						),
					),
				ClickedBackup: () =>
					$.evolve({ error: null }).run(
						DownloadBackup.make({}).pipe(
							Command.map(({ error }) => SettingsMessage.BackedUp({ error })),
						),
					),
				BackedUp: ({ error }) => $.evolve({ error }),
				Noop: () => $.model,
			}),
		view: (h, model) => {
			const page = pageOf(h, model.section, model.scheme, {
				me: Option.getOrUndefined(AsyncResult.value(h.queries.me)),
				prefix: prefixShown(h.queries.me),
				directory: h.queries.directory,
				agents: h.queries.agents,
				error: model.error,
				mcp: mcpUrlOf(h.queries.door),
				invite: model.invite,
				removing: model.removing,
				disconnecting: model.disconnecting,
				notify: Option.getOrUndefined(AsyncResult.value(h.queries.notify))?.browser,
				permission: model.permission,
			})
			const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
			const settings = Dialog(h, {
				key: "settings",
				open: model.open,
				onOpenChange: (open) => SettingsMessage.ChangedOpen({ open }),
				title: "Settings",
				hideTitle: true,
				size: "lg",
				style: styles.dialog,
				trigger: (dialog) =>
					dialog
						.trigger(
							h.button.attrs({
								type: "button",
								"aria-label": "Settings",
								title: "Settings",
								...sx(styles.railButton),
							}),
						)
						.children(FrameIcon(h, "settings", 16)),
				children: [
					h.div.attrs(sx(styles.layout)).children(
						h.nav.attrs({ "aria-label": "Settings", ...sx(styles.nav) }).children(
							groups.flatMap((group, index) => [
								h.h3
									.attrs(sx(styles.group, index === 0 && styles.firstGroup))
									.children(group.label),
								...group.items.map((item) =>
									h.button
										.attrs({
											type: "button",
											"aria-current": item.id === model.section ? "page" : undefined,
											...sx(styles.item, item.id === model.section && styles.itemCurrent),
										})
										.on("click", SettingsMessage.Picked({ section: item.id }))
										.children(
											h.span.attrs(sx(styles.itemIcon)).children(FrameIcon(h, item.icon, 15)),
											item.label,
										),
								),
							]),
						),
						h.div
							.attrs(sx(styles.content))
							.children(
								h.div
									.attrs(sx(styles.column))
									.children(
										page,
										model.error === null
											? null
											: h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
									),
							),
					),
				],
			})
			// Settings, then the account: both open this one dialog
			return h.div.attrs(sx(styles.foot)).children(
				settings,
				me !== undefined &&
					h.button
						.attrs({
							type: "button",
							"aria-label": `Account: ${me.name ?? me.email}`,
							title: me.name ?? me.email,
							...sx(styles.railButton),
						})
						.on("click", SettingsMessage.ClickedAccount())
						.children(Avatar(h, { id: me.email, name: me.name ?? me.email }, 20)),
			)
		},
	})
	.pipe(Component.provide(CopyText.layer))

/** A switch for one of a person's choices about their agent: it takes effect at once. */
const choiceSwitch = (
	h: H,
	agentId: string,
	choice: "paused" | "mayWrite" | "trusted",
	checked: boolean,
	label: string,
) =>
	Switch(h, {
		key: `${agentId}:${choice}`,
		size: "sm",
		checked,
		label,
		onToggle: (to) => SettingsMessage.ClickedAgentChoice({ agentId, choice, to }),
	})

interface PageData {
	readonly me: { readonly email: string; readonly name: string } | undefined
	readonly prefix: string
	readonly directory: DirectoryQuery
	readonly agents: AgentsQuery
	readonly error: string | null
	readonly mcp: string | null
	readonly invite: string
	readonly removing: string | null
	readonly disconnecting: string | null
	/** whether the person wants browser notices; undefined while it loads */
	readonly notify: boolean | undefined
	readonly permission: string
}

/** What a browser's answer means for the switch, in a sentence. */
const permissionHint = (permission: string) =>
	permission === "denied"
		? "This browser blocks notices from Kira. Allow them in its site settings, then turn this on."
		: permission === "unsupported"
			? "This browser can't show notices."
			: "Only while Kira is open in a tab that isn't in front. Nothing is sent when every tab is closed."

/** A refused invitation, said for this screen: an address that's already a member reads as that. */
const inviteRefusal = (failure: Parameters<typeof failureText>[0]) =>
	failure._tag === "Refused" && failure.tag === "NameTaken"
		? "They are already a member."
		: failureText(failure)

function pageOf(h: H, section: Section, scheme: SchemeChoice, data: PageData) {
	const header = (title: string, lede: string) => [
		h.h2.attrs(sx(styles.title)).children(title),
		h.p.attrs(sx(styles.lede)).children(lede),
	]
	switch (section) {
		case "appearance":
			return [
				...header("Appearance", "How Kira looks on this device."),
				h.div.attrs(sx(styles.card)).children(
					row(
						h,
						"Interface theme",
						h.span.attrs(sx(styles.hint)).children("Follow your system, or pick light or dark"),
						SegmentedControl(h, {
							label: "Interface theme",
							size: "sm",
							value: scheme,
							options: [
								{ value: "system", label: "System" },
								{ value: "light", label: "Light" },
								{ value: "dark", label: "Dark" },
							],
							onChange: (value) =>
								Option.match(Schema.decodeUnknownOption(SchemeChoice)(value), {
									onNone: () => SettingsMessage.Noop(),
									onSome: (picked) => SettingsMessage.PickedScheme({ scheme: picked }),
								}),
						}),
					),
				),
			]
		case "profile": {
			const me = data.me
			const name =
				me === undefined
					? ""
					: (peopleOf(data.directory).find((p) => p.email === me.email)?.name ?? me.name)
			return [
				...header("Profile", "You sign in to Kira with Cloudflare Access."),
				h.div
					.attrs(sx(styles.card))
					.children(
						row(
							h,
							"Name",
							null,
							me === undefined
								? null
								: h.div
										.attrs({ style: "display:flex;align-items:center;gap:8px" })
										.children(
											Avatar(h, { id: me.email, name }, 20),
											h.span.attrs(sx(styles.value)).children(name),
										),
						),
						row(h, "Email", null, h.span.attrs(sx(styles.value)).children(me?.email ?? "")),
					),
			]
		}
		case "notifications": {
			// on here and allowed by this browser: a browser that blocks them can't show one, whatever is saved
			const on = data.notify === true && data.permission === "granted"
			return [
				...header(
					"Notifications",
					"How Kira tells you something needs you while you're elsewhere.",
				),
				h.div.attrs(sx(styles.card)).children(
					row(
						h,
						"Browser notices",
						h.span
							.attrs(sx(styles.hint, styles.hintWrap))
							.children(permissionHint(data.permission)),
						Switch(h, {
							key: "notify-browser",
							checked: on,
							disabled: data.notify === undefined || data.permission === "unsupported",
							ariaLabel: "Browser notices",
							onToggle: (to) => SettingsMessage.ToggledBrowserNotify({ on: to }),
						}),
					),
				),
				data.error === null
					? null
					: h.p.attrs({ role: "alert", ...sx(styles.empty) }).children(data.error),
			]
		}
		case "workspace":
			return [
				...header(
					"Workspace",
					"The workspace everyone here works in. Its prefix is chosen when it is claimed.",
				),
				h.div
					.attrs(sx(styles.card))
					.children(
						row(
							h,
							"Name",
							null,
							h.div
								.attrs(sx(styles.named))
								.children(
									Avatar(h, { id: "workspace", name: WORKSPACE_NAME, app: true }, 20),
									h.span.attrs(sx(styles.value)).children(WORKSPACE_NAME),
								),
						),
						row(
							h,
							"Task prefix",
							h.span
								.attrs(sx(styles.hint))
								.children(
									`Before each task's number, as in ${taskKey(data.prefix, { number: 12 })}`,
								),
							h.span.attrs(sx(styles.value)).children(data.prefix),
						),
					),
			]
		case "import":
			return [
				...header("Import", "Bring in your work from another tracker, or another Kira's export."),
				h.div
					.attrs(sx(styles.sections))
					.children(ImportTracker(h, { key: "import-tracker" }), ImportData(h, { key: "import" })),
			]
		case "backup":
			return [
				...header(
					"Backup",
					"Everything the workspace holds, as one file: tasks, projects, people, history and code sessions. Keep it somewhere safe; a new, empty workspace can be restored from it before anyone joins.",
				),
				h.div
					.attrs(sx(styles.card))
					.children(
						row(
							h,
							"Download a backup",
							null,
							Button(h, { size: "sm", emphasis: "outline" })
								.on("click", SettingsMessage.ClickedBackup())
								.children("Download"),
						),
					),
			]
		case "members": {
			const everyone = peopleOf(data.directory)
			const members = everyone.filter((person) => person.state === "active")
			const invited = everyone.filter((person) => person.state === "invited")
			const nameOf = (email: string | null) =>
				email === null ? "someone" : (everyone.find((p) => p.email === email)?.name ?? email)
			const removing = everyone.find((person) => person.email === data.removing)
			const personRow = (
				person: (typeof everyone)[number],
				end: ReturnType<typeof Button<SettingsMessage>> | null,
				hint: string,
			) =>
				h.div
					.key(person.email)
					.attrs(sx(styles.row))
					.children(
						Avatar(h, { id: person.email, name: person.name }, 24),
						h.div
							.attrs(sx(styles.rowText))
							.children(
								h.span.attrs(sx(styles.label)).children(person.name),
								h.span.attrs(sx(styles.hint)).children(hint),
							),
						person.state === "active" &&
							ButtonLink(h, changesSinceHref(person.email, Date.now() - DAY), {
								size: "sm",
								emphasis: "ghost",
							})
								.attrs({
									title: `What ${person.name} changed in the last day, to look over or put back`,
								})
								// the page opens behind: Settings steps aside for it
								.on("click", SettingsMessage.ChangedOpen({ open: false }))
								.children("Changes"),
						end,
					)
			return [
				...header(
					"Members",
					"Everyone in this workspace. Only an invited address can join, within 7 days of its invitation.",
				),
				h.form
					.attrs(sx(styles.inviteForm))
					.on("submit", SettingsMessage.SubmittedInvite(), { preventDefault: true })
					.children(
						Input(h, { size: "sm" })
							.attrs({
								type: "email",
								"aria-label": "Email to invite",
								placeholder: "name@example.com",
								autocomplete: "off",
							})
							.value(data.invite)
							.on("input", ({ value }) => SettingsMessage.TypedInvite({ email: value })),
						Button(h, { size: "sm", tone: "accent", type: "submit" })
							.disabled(data.invite.trim() === "")
							.children("Invite"),
					),
				data.error === null
					? null
					: h.p.attrs({ role: "alert", ...sx(styles.empty) }).children(data.error),
				invited.length === 0 ? null : h.h3.attrs(sx(styles.heading)).children("Invited"),
				invited.length === 0
					? null
					: h.div.attrs(sx(styles.card, styles.cardAfterHeading)).children(
							invited.map((person) =>
								personRow(
									person,
									Button(h, { size: "sm", emphasis: "outline" })
										.on("click", SettingsMessage.ClickedWithdraw({ email: person.email }))
										.children("Withdraw"),
									`${person.email} · invited by ${nameOf(person.invitedBy ?? null)}${person.invitedAt === null || person.invitedAt === undefined ? "" : ` ${ago(person.invitedAt)}`}`,
								),
							),
						),
				h.h3.attrs(sx(styles.heading)).children("Members"),
				h.div.attrs(sx(styles.card, styles.cardAfterHeading)).children(
					members.length === 0
						? h.p.attrs(sx(styles.empty)).children("No one has joined yet.")
						: members.map((person) =>
								personRow(
									person,
									person.email === data.me?.email
										? null
										: Button(h, { size: "sm", emphasis: "outline" })
												.on("click", SettingsMessage.ClickedRemove({ email: person.email }))
												.children("Remove"),
									person.email === data.me?.email ? `${person.email} · you` : person.email,
								),
							),
				),
				ConfirmDialog(h, {
					key: "remove-member",
					open: removing !== undefined,
					title: `Remove ${removing?.name ?? "this member"}?`,
					description:
						"Their agents are disconnected, their tasks are unassigned, their projects are left without a lead and the invitations they sent are withdrawn. Each change can be put back from history.",
					confirmLabel: "Remove",
					onCancel: SettingsMessage.CanceledRemove(),
					onConfirm: SettingsMessage.ConfirmedRemove(),
				}),
			]
		}
		case "mcp": {
			const people = peopleOf(data.directory)
			const nameOf = (email: string) => people.find((p) => p.email === email)?.name ?? email
			const agents = agentsOf(data.agents).filter(([, agent]) => agent.connected)
			const command = data.mcp === null ? null : `claude mcp add --transport http kira ${data.mcp}`
			return [
				...header(
					"MCP server",
					"Let agents like Claude Code read and change tasks. An agent signs in as you through Cloudflare Access, and everything it does is recorded as that agent.",
				),
				h.div
					.attrs(sx(styles.card))
					.children(
						data.mcp === null
							? h.p
									.attrs(sx(styles.empty))
									.children(
										"The server URL is the door URL that bun run dev prints, followed by /mcp.",
									)
							: [
									row(
										h,
										"Server URL",
										h.span.attrs(sx(styles.code)).children(data.mcp),
										copyButton(h, data.mcp, "Server URL copied"),
									),
									command === null
										? null
										: row(
												h,
												"Claude Code",
												h.span.attrs(sx(styles.code)).children(command),
												copyButton(h, command, "Command copied"),
											),
								],
					),
				h.h3.attrs(sx(styles.heading)).children("Connected agents"),
				h.div.attrs(sx(styles.card, styles.cardAfterHeading)).children(
					agents.length === 0
						? h.p
								.attrs(sx(styles.empty))
								.children(
									"No agents yet. Add the server to your agent; its first call opens a page to sign in and allow it.",
								)
						: agents.map(([id, agent]) => {
								const client = agent.client
								return h.div
									.key(id)
									.attrs({ role: "group", "aria-label": client, ...sx(styles.agent) })
									.children(
										h.div.attrs(sx(styles.agentHead)).children(
											Avatar(h, { id, name: client, agent: true }, 24),
											h.div
												.attrs(sx(styles.rowText))
												.children(
													h.span.attrs(sx(styles.label)).children(client),
													h.span
														.attrs(sx(styles.hint))
														.children(
															agent.paused
																? `Acts for ${nameOf(agent.owner)} · paused: its calls are refused`
																: `Acts for ${nameOf(agent.owner)}`,
														),
												),
											Button(h, { size: "sm", emphasis: "outline" })
												.on("click", SettingsMessage.ClickedDisconnect({ agentId: id }))
												.children("Disconnect"),
										),
										h.div
											.attrs(sx(styles.switches))
											.children(
												choiceSwitch(h, id, "paused", agent.paused, "Pause"),
												choiceSwitch(h, id, "mayWrite", agent.mayWrite, "Let it change things"),
												choiceSwitch(h, id, "trusted", agent.trusted, "Trust"),
											),
									)
							}),
				),
				ConfirmDialog(h, {
					key: "disconnect-agent",
					open: data.disconnecting !== null,
					title: `Disconnect ${agents.find(([id]) => id === data.disconnecting)?.[1].client ?? "this agent"}?`,
					description:
						"It can't call Kira again until it is connected anew, and the tasks delegated to it are left without a delegate. Each change can be put back from history.",
					confirmLabel: "Disconnect",
					onCancel: SettingsMessage.CanceledDisconnect(),
					onConfirm: SettingsMessage.ConfirmedDisconnect(),
				}),
			]
		}
	}
}
