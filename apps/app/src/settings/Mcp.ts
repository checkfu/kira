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
			// the door's MCP endpoint, or null where the app can't tell (local dev)
			const read = AsyncResult.value(h.queries.door)
			const mcp = Option.match(read, {
				onNone: () => null,
				onSome: ({ url }) => (url === null ? null : `${url}/mcp`),
			})
			// not read is not "local development": say which it is
			const unknown = AsyncResult.isFailure(h.queries.door)
				? DOOR_UNREAD
				: Option.isNone(read)
					? "Reading this workspace's address…"
					: "The server URL is the door URL that bun run dev prints, followed by /mcp."
			const command = mcp === null ? null : `claude mcp add --transport http kira ${mcp}`
			const copyButton = (value: string, title: string) =>
				Button(h, { size: "sm", emphasis: "outline" })
					.on("click", McpMessage.ClickedCopy({ text: value, title }))
					.children("Copy")
			return h.div.attrs(sx(part.section)).children(
				...header(
					h,
					"MCP server",
					"Let bots like Claude Code read and change issues. A bot signs in as you through Cloudflare Access, and everything it does is recorded as that bot.",
				),
				h.div
					.attrs(sx(part.card))
					.children(
						mcp === null
							? h.p.attrs({ role: "status", ...sx(part.empty) }).children(unknown)
							: [
									row(
										h,
										"Server URL",
										h.span.attrs(sx(part.code)).children(mcp),
										copyButton(mcp, "Server URL copied"),
									),
									command === null
										? null
										: row(
												h,
												"Claude Code",
												h.span.attrs(sx(part.code)).children(command),
												copyButton(command, "Command copied"),
											),
								],
					),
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
