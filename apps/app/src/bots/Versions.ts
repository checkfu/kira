import type { BotVersion } from "@kira/board/HostedBots"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { ago } from "../Dates.ts"
import {
	EditHostedBot,
	GetMe,
	HostedBotVersions,
	nameOf,
	People,
	peopleOf,
	settledAs,
} from "../Kira.ts"
import { lookingOf, lookingSource } from "../Looking.ts"
import { nowOf, nowSource } from "../Now.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InlineDiff } from "../ui/uicontext/components/Diff.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { notRead, part } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

// Each text a bot was told to do before the one it has: whose it was, when, and what is different
// now. Using one again is a change like any other, so it can be put back; on a shared bot it waits
// as a draft, as every edit there does.

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: space.sm, alignItems: "stretch" },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	version: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		paddingBlock: space.sm,
		paddingInline: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.control,
	},
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	who: { flexGrow: 1, flexBasis: 220, minWidth: 0, fontSize: font.sm, color: color.fg },
	text: {
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	diff: { maxHeight: 320, overflowY: "auto", overflowWrap: "anywhere", fontSize: font.sm },
	open: { alignSelf: "flex-start" },
})

const props = Schema.Struct({
	bot: Schema.String,
	name: Schema.String,
	/** what it is told now */
	instructions: Schema.String,
	shared: Schema.Boolean,
})

const ListMessage = UiSchema.TaggedEnum({
	ClickedCompare: { number: Schema.Int },
	ClickedUse: { text: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const List = Html.component({
	name: "BotVersionsList",
	props,
	model: Schema.Struct({
		/** the version read beside what it is told now */
		compared: Schema.NullOr(Schema.Int),
		asked: Asked,
	}),
	message: ListMessage,
	reads: { locale: localeSource, looking: lookingSource, now: nowSource },
	queries: {
		versions: { query: HostedBotVersions, args: ({ props: { bot } }) => ({ id: bot }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ compared: null, asked: IDLE }),
	update: ($, message) =>
		ListMessage.match(message, {
			ClickedCompare: ({ number }) =>
				$.evolve({ compared: $.model.compared === number ? null : number }),
			ClickedUse: ({ text }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							EditHostedBot.make({ id: $.props.bot, edit: { instructions: text } }).pipe(
								settledAs((reason) => ListMessage.Settled({ reason })),
							),
						),
			Settled: ({ reason }) =>
				$.evolve(reason === null ? { asked: IDLE, compared: null } : { asked: ended(reason) }),
		}),
	view: (h, model) => {
		const { bot, name, instructions, shared } = h.props
		const unread = notRead(h, h.queries.versions)
		if (unread !== null) {
			return unread
		}
		const me = stillOpen(h.queries.me)
		const people = peopleOf(h.queries.people)
		const who = ({ by }: BotVersion) =>
			by === bot ? name : me._tag === "Some" && me.value.email === by ? "You" : nameOf(people, by)
		const [, ...earlier] = Option.getOrElse(stillOpen(h.queries.versions), () => [])
		const failed = failureOf(model.asked)
		return h.div.attrs(sx(styles.box)).children(
			earlier.length === 0
				? h.p.attrs(sx(part.hint)).children("There are no earlier versions.")
				: h.ul.attrs({ "aria-label": "Earlier versions", ...sx(styles.list) }).children(
						earlier.map((version) => {
							const when = ago(version.at, nowOf(h))
							const compared = model.compared === version.number
							return h.li
								.key(`version:${version.number}`)
								.attrs(sx(styles.version))
								.children(
									h.div.attrs(sx(styles.row)).children(
										h.div
											.attrs(sx(styles.who))
											.children(
												h.div.children(`Version ${version.number}: ${who(version)}, ${when}`),
												h.div
													.attrs(sx(styles.text))
													.children(version.text === "" ? "Nothing written" : version.text),
											),
										Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({
												"aria-expanded": compared ? "true" : "false",
												"aria-label": `What changed since version ${version.number}`,
											})
											.on("click", ListMessage.ClickedCompare({ number: version.number }))
											.children("What changed since"),
										!lookingOf(h) &&
											Button(h, { size: "sm", emphasis: "outline" })
												.attrs({
													"aria-label": `Use version ${version.number}${shared ? " as a draft" : ""}`,
													disabled: isBusy(model.asked) ? "" : undefined,
												})
												.on("click", ListMessage.ClickedUse({ text: version.text }))
												.children(shared ? "Use as a draft" : "Use this version"),
									),
									compared &&
										(version.text === instructions
											? h.p
													.attrs(sx(part.hint))
													.children("It is the same as what the bot is told now.")
											: h.div.attrs(sx(styles.diff)).children(
													InlineDiff(h, {
														before: version.text,
														after: instructions,
														label: `Changes since version ${version.number}`,
													}),
												)),
								)
						}),
					),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
		)
	},
})

const VersionsMessage = UiSchema.TaggedEnum({ ClickedOpen: {} })

/** The earlier versions of what a bot should do, read once they are opened. */
export const Versions = Html.component({
	name: "BotVersions",
	props,
	model: Schema.Struct({ open: Schema.Boolean }),
	message: VersionsMessage,
}).make({
	init: () => ({ open: false }),
	update: ($) => $.evolve({ open: !$.model.open }),
	view: (h, { open }) =>
		h.div.attrs(sx(styles.box)).children(
			Button(h, { size: "sm", emphasis: "ghost", style: styles.open })
				.attrs({ "aria-expanded": open ? "true" : "false" })
				.on("click", VersionsMessage.ClickedOpen())
				.children(open ? "Hide earlier versions" : "Earlier versions"),
			open && List(h, { key: "versions", props: h.props }),
		),
})
