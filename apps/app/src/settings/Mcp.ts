import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CopyText } from "../Clipboard.ts"
import { AppRoute } from "../routes.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { DOOR_UNREAD, GetDoor } from "./Door.ts"
import { header, part, row } from "./parts.ts"

/** What the page says where this workspace has not said where AI apps connect: nothing to run or read. */
export const DOOR_UNKNOWN =
	"This workspace hasn't said where AI apps connect. Ask whoever set it up for the address."

/**
 * Where an AI app connects, as far as the page knows: still reading; the read failed; the door's
 * MCP address; or this Kira does not say (the door answered no address).
 */
type Address =
	| { readonly _tag: "Reading" }
	| { readonly _tag: "Unread" }
	| { readonly _tag: "Known"; readonly mcp: string }
	| { readonly _tag: "Unknown" }

export const addressOf = (
	door: AsyncResult.AsyncResult<{ readonly url: string | null }, unknown>,
): Address =>
	AsyncResult.isFailure(door)
		? { _tag: "Unread" }
		: Option.match(AsyncResult.value(door), {
				onNone: () => ({ _tag: "Reading" }),
				onSome: ({ url }) =>
					url === null ? { _tag: "Unknown" } : { _tag: "Known", mcp: `${url}/mcp` },
			})

/** The command that adds the door to Claude Code. */
export const connectCommand = (mcp: string): string => `claude mcp add --transport http kira ${mcp}`

const McpMessage = UiSchema.TaggedEnum({
	ClickedCopy: { text: Schema.String, title: Schema.String },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	ClickedConnected: {},
})

/** The reader followed a link out of Settings: it steps aside for the page behind. */
export const McpEvents = UiSchema.TaggedEnum({ Left: {} })

/** Where a bot connects to this workspace, and the command that connects one. */
export const Mcp = Html.component({
	name: "SettingsMcp",
	model: Schema.Struct({}),
	message: McpMessage,
	events: McpEvents,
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
				ClickedConnected: () => $.emit(McpEvents.Left()),
			}),
		view: (h) => {
			const address = addressOf(h.queries.door)
			const copyButton = (value: string, title: string) =>
				Button(h, { size: "sm", emphasis: "outline" })
					.on("click", McpMessage.ClickedCopy({ text: value, title }))
					.children("Copy")
			const said = (words: string) =>
				h.p.attrs({ role: "status", ...sx(part.empty) }).children(words)
			const addressView = (at: Address) => {
				switch (at._tag) {
					case "Reading": {
						return said("Reading this workspace's address…")
					}
					case "Unread": {
						return said(DOOR_UNREAD)
					}
					case "Unknown": {
						return said(DOOR_UNKNOWN)
					}
					case "Known": {
						const command = connectCommand(at.mcp)
						return [
							row(
								h,
								"Server URL",
								h.span.attrs(sx(part.code)).children(at.mcp),
								copyButton(at.mcp, "Server URL copied"),
							),
							row(
								h,
								"Claude Code",
								h.span.attrs(sx(part.code)).children(command),
								copyButton(command, "Command copied"),
							),
							// the command above is one client's own: every other app needs only the address
							h.p
								.attrs(sx(part.empty))
								.children("Any other app that connects by MCP: give it the server address above."),
						]
					}
				}
			}
			return h.div.attrs(sx(part.section)).children(
				...header(
					h,
					"Connect an AI app",
					"Let an AI app read and change this workspace as you. It signs in as you and everything it does is recorded and can be undone.",
				),
				h.div.attrs(sx(part.card)).children(addressView(address)),
				h.p.attrs(sx(part.lede)).children(
					"The bots you've connected, with pause, trust and disconnect for each, are under ",
					h.a
						.attrs({ href: AppRoute.print(AppRoute.BotsConnected()), ...sx(part.inlineLink) })
						.on("click", McpMessage.ClickedConnected())
						.children("Bots → Connected apps"),
					".",
				),
			)
		},
	})
	.pipe(Component.provide(CopyText.layer))
