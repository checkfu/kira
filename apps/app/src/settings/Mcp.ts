import { Component, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ConnectedBots } from "../ConnectedBots.ts"
import { CopyText } from "../Clipboard.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { DOOR_UNREAD, GetDoor } from "./Door.ts"
import { ConnectClients, connectCommand, MCP_GAP } from "./McpClients.ts"
import { header, part, row } from "./parts.ts"

/** What the page says where this workspace has not said where AI apps connect: nothing to run or read. */
export const DOOR_UNKNOWN =
	"This workspace hasn't said where AI apps connect. Ask whoever set it up for the address."

/**
 * Where an AI app connects, as far as the page knows: still reading; the read failed; the door's
 * MCP address; or this Kira does not say (the door answered no address).
 */
export type Address =
	| { readonly _tag: "Reading" }
	| { readonly _tag: "Unread" }
	| { readonly _tag: "Known"; readonly mcp: string }
	| { readonly _tag: "Unknown" }
	/** a run on this machine that was not told its door: its person is whoever started it */
	| { readonly _tag: "Local" }

export const addressOf = (
	door: AsyncResult.AsyncResult<
		{ readonly url: string | null; readonly local?: boolean | undefined },
		unknown
	>,
): Address =>
	AsyncResult.isFailure(door)
		? { _tag: "Unread" }
		: Option.match(AsyncResult.value(door), {
				onNone: () => ({ _tag: "Reading" }),
				onSome: ({ url, local }) =>
					url !== null
						? { _tag: "Known", mcp: `${url}/mcp` }
						: local === true
							? { _tag: "Local" }
							: { _tag: "Unknown" },
			})

/**
 * What a run on this machine says where it was not told its door: the address is in what it printed
 * as it started, and a setting makes this page say it from then on. The command has a gap where the
 * address goes, which is the person's to fill.
 */
export const DOOR_LOCAL_PRINTED =
	'This kira runs on this machine. "bun run dev" printed a line with app and door: the door address in it is where AI apps connect.'
export const DOOR_LOCAL_COMMAND = connectCommand(MCP_GAP)
export const DOOR_LOCAL_SETS =
	'Set KIRA_DOOR_URL to that address and start "bun run dev" again, and this page shows it from then on.'

/** Said once above the blocks: the sign-in is the same for every app. */
export const SIGN_IN_ONCE =
	"Each app signs in as you, in your browser, the first time it connects. Pick yours and paste the address in."

const McpMessage = UiSchema.TaggedEnum({
	ClickedCopy: { text: Schema.String, title: Schema.String },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
})
type McpMessage = typeof McpMessage.Type

/** Where a bot connects to this workspace, and the command that connects one. */
export const Mcp = Html.component({
	name: "SettingsMcp",
	model: Schema.Struct({}),
	message: McpMessage,
	queries: { door: { query: GetDoor, args: () => ({}) } },
})
	.make({
		init: () => ({}),
		update: ($, message) =>
			McpMessage.match(message, {
				ClickedCopy: ({ text, title }) => $.run(CopyText.make({ text, title })),
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
			}),
		view: (h) => {
			const address = addressOf(h.queries.door)
			const copyButton = (value: string, title: string) =>
				Button(h, { size: "sm", emphasis: "outline" })
					.on("click", McpMessage.ClickedCopy({ text: value, title }))
					.children("Copy")
			const said = (words: string) =>
				h.p.attrs({ role: "status", ...sx(part.empty) }).children(words)
			const card = (...children: Array<View.Input<McpMessage>>) =>
				h.div.attrs(sx(part.card)).children(...children)
			const addressView = (at: Address) => {
				switch (at._tag) {
					case "Reading": {
						return card(said("Reading this workspace's address…"))
					}
					case "Unread": {
						return card(said(DOOR_UNREAD))
					}
					case "Unknown": {
						return card(said(DOOR_UNKNOWN))
					}
					case "Local": {
						return [
							card(said(DOOR_LOCAL_PRINTED)),
							// a text with a gap in it is not one to copy: the blocks show it and offer no Copy
							ConnectClients(h, { key: "clients", props: { mcp: null } }),
							said(DOOR_LOCAL_SETS),
						]
					}
					case "Known": {
						return [
							card(
								row(
									h,
									"Server URL",
									h.span.attrs(sx(part.code)).children(at.mcp),
									copyButton(at.mcp, "Server URL copied"),
								),
							),
							h.p.attrs(sx(part.formHint)).children(SIGN_IN_ONCE),
							ConnectClients(h, { key: "clients", props: { mcp: at.mcp } }),
						]
					}
				}
			}
			return h.div
				.attrs(sx(part.section))
				.children(
					...header(
						h,
						"Connect an AI app",
						"Let an AI app read and change this workspace as you. It signs in as you and everything it does is recorded and can be undone.",
					),
					addressView(address),
					...header(
						h,
						"Connected apps",
						"The apps connected as bots. Pause one and its calls are refused while it stays signed in; disconnect ends its access. What a bot you don't trust writes is marked as from outside.",
					),
					ConnectedBots(h, { key: "connected" }),
				)
		},
	})
	.pipe(Component.provide(CopyText.layer))
