import { Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import * as stylex from "@stylexjs/stylex"
import { CopyText } from "../Clipboard.ts"
import { Bots, botsOf, HostedBots } from "../Kira.ts"
import type { BotChoice, Loaded } from "../kira/Selectors.ts"
import { AppRoute } from "../routes.ts"
import { GetDoor, sayDoor } from "../settings/Door.ts"
import { addressOf, connectCommand, DOOR_LOCAL_COMMAND } from "../settings/McpClients.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { styles } from "./InspectorStyles.ts"
import { stillOpen } from "../StillOpen.ts"

// How an agent of one's own comes to draw on this design, where a person would look for it: in the
// inspector, while nothing is picked. Settings has the same address with more about it. A person
// whose own app is connected already is not shown the steps again, only where they are.

/** Whether the signed-in person has an app of their own connected, as far as is read yet. */
type OwnApp = "Reading" | "Connected" | "None"

/** Connected when one of the person's bots is connected and is no bot made in kira. */
const ownApp = (
	bots: Loaded<ReadonlyArray<BotChoice>>,
	hosted: Loaded<ReadonlyArray<{ readonly id: string; readonly emoji: string }>>,
): OwnApp =>
	AsyncResult.isFailure(bots)
		? "None"
		: Option.isNone(stillOpen(bots))
			? "Reading"
			: botsOf(bots, hosted).some((bot) => bot.connected && bot.emoji === undefined)
				? "Connected"
				: "None"

const ConnectAgentMessage = UiSchema.TaggedEnum({
	ClickedCopy: { text: Schema.String, title: Schema.String },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
})

const own = stylex.create({
	/** an address is read whole and copied: it takes the lines it needs */
	address: { overflowWrap: "anywhere", userSelect: "all" },
})

export const ConnectAgent = Html.component({
	name: "DesignConnectAgent",
	reads: { locale: localeSource },
	model: Schema.Struct({}),
	message: ConnectAgentMessage,
	queries: {
		door: { query: GetDoor, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		hosted: { query: HostedBots, args: () => ({}) },
	},
})
	.make({
		init: () => ({}),
		update: ($, message) =>
			ConnectAgentMessage.match(message, {
				ClickedCopy: ({ text, title }) => $.run(CopyText.make({ text, title })),
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
			}),
		view: (h) => {
			const mine = ownApp(h.queries.bots, h.queries.hosted)
			if (mine !== "None") {
				// SEEN (KIR-1398): the steps took a third of the inspector on every design, for a
				// person whose agent had just drawn on it
				return h.p
					.attrs({ "aria-label": "Connect your agent", ...sx(styles.none) })
					.children(
						mine === "Connected"
							? [
									"Your agent is connected. ",
									h.a
										.attrs({ href: AppRoute.SettingsSection.href({ params: { section: "mcp" } }) })
										.children("Connect another"),
								]
							: [],
					)
			}
			const address = addressOf(h.queries.door)
			const copied = (label: string, text: string, title: string) =>
				Button(h, { size: "sm", emphasis: "outline" })
					.on("click", ConnectAgentMessage.ClickedCopy({ text, title }))
					.children(label)
			return h.section.attrs({ "aria-label": "Connect your agent", ...sx(styles.group) }).children(
				h.h3.attrs(sx(styles.heading)).children("Connect your agent"),
				h.p
					.attrs(sx(styles.none))
					.children("It can read this design and draw on it, and you see it work here."),
				address._tag === "Known"
					? [
							h.p.attrs(sx(styles.none, own.address)).children(address.mcp),
							h.div
								.attrs(sx(styles.actions))
								.children(
									copied("Copy address", address.mcp, "Server URL copied"),
									copied("Copy for Claude Code", connectCommand(address.mcp), "Command copied"),
								),
							h.p.attrs(sx(styles.none)).children(
								"Give it the ",
								h.a
									.attrs({
										href: AppRoute.SettingsSection.href({ params: { section: "mcp" } }),
									})
									.children("design skill"),
								", and it works by the design guide without being told to.",
							),
						]
					: address._tag === "Local"
						? [
								h.p
									.attrs({ role: "status", ...sx(styles.none) })
									.children(sayDoor(h, "settings.door.localPrinted")),
								h.p.attrs(sx(styles.none, own.address)).children(DOOR_LOCAL_COMMAND),
								h.p.attrs(sx(styles.none)).children(sayDoor(h, "settings.door.localSets")),
							]
						: h.p
								.attrs({ role: "status", ...sx(styles.none) })
								.children(
									address._tag === "Reading"
										? sayDoor(h, "settings.door.reading")
										: address._tag === "Unread"
											? sayDoor(h, "settings.door.unread")
											: sayDoor(h, "settings.door.unknown"),
								),
			)
		},
	})
	.pipe(Component.provide(CopyText.layer))
