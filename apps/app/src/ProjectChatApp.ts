import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ChatApp } from "./bots/ChatApp.ts"
import { pickerEmpty, pickerIcon, pickerTrigger } from "./PropertyPickers.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Sheet } from "./ui/uicontext/components/Sheet.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A project's team chat app: each member links their own private conversation with an app, and what they
// write there starts a coding session in the project, under their own sign-ins. The session shows in the
// list as "From the chat app". The app itself is made in the chat app's own settings, which is their step.

const styles = stylex.create({
	words: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	box: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, lineHeight: 1.5 },
})

const CHAT_APP_STEPS =
	"Make an app in your team's chat app, in its own settings: that step is yours, not kira's. An app reports to one address, so each link needs an app of its own. It gives an app ID, a workspace ID, a bot token and a signing secret, which you give here with your own user ID. Once it is linked, the address to give the app is shown here. kira keeps the token in your own vault and the signing secret on the agent service, and never shows either again."

const ChatAppMessage = UiSchema.TaggedEnum({ ChangedOpen: { open: Schema.Boolean } })

/** The project's "Team chat app" setting: a button on its page, and the sheet it opens. */
export const ProjectChatApp = Html.component({
	name: "ProjectChatApp",
	props: Schema.Struct({ id: Schema.String, title: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: ChatAppMessage,
	// a form that was open starts again closed
	restore: false,
}).make({
	init: () => ({ open: false }),
	update: ($, message) =>
		ChatAppMessage.match(message, { ChangedOpen: ({ open }) => $.evolve({ open }) }),
	view: (h, model) =>
		h.div.children(
			h.button
				.attrs({
					type: "button",
					"aria-label": "Team chat app",
					title: "Start coding sessions from your team's chat app",
					...(h.props.archived ? { disabled: "" } : {}),
					...pickerTrigger("rows"),
				})
				.on("click", ChatAppMessage.ChangedOpen({ open: true }))
				.children(
					h.span.attrs(pickerIcon(true)).children(FrameIcon(h, "chat", 14)),
					h.span
						.attrs(sx(styles.words))
						.children(h.span.attrs(pickerEmpty(true)).children("Team chat app")),
				),
			Sheet(h, {
				key: "chat-app",
				open: model.open,
				side: "end",
				size: "md",
				title: "Team chat app",
				description: CHAT_APP_STEPS,
				onOpenChange: (open) => ChatAppMessage.ChangedOpen({ open }),
				children: [
					h.div.attrs(sx(styles.box)).children(
						ChatApp(h, {
							key: `chat-app:${h.props.id}`,
							props: {
								where: `/api/projects/${encodeURIComponent(h.props.id)}`,
								name: h.props.title,
								kind: "project",
							},
						}),
					),
				],
			}),
		),
})
