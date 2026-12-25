import { Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { BotSpend, ConnectionsOf, Machines } from "../Kira.ts"
import { AppRoute, botSettingsHref } from "../routes.ts"
import { stillOpen } from "../StillOpen.ts"
import { ButtonLink } from "../ui/uicontext/components/Button.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { withAccount } from "./AccountNames.ts"
import { pillOf } from "./ConnectionsParts.ts"
import { CHOICE_HINTS } from "./parts.ts"
import { standingWords } from "./Spend.ts"

// What a bot's settings hold that waits for its person or stops the bot, said on its page with a way
// to the setting itself (BotSettings.ts): nobody has to open the tab to learn of it.

const styles = stylex.create({
	list: { display: "flex", flexDirection: "column", gap: 8, marginBlock: "8px 16px" },
})

/** One thing that waits: what it is, and where it is settled. */
interface Wait {
	readonly key: string
	readonly text: string
	readonly act: string
	readonly href: string
}

export const BotWaits = Html.component({
	name: "BotWaits",
	props: Schema.Struct({
		bot: Schema.String,
		name: Schema.String,
		/** whether the reader is its person, who alone settles these */
		mine: Schema.Boolean,
		/** whose it is, for everyone else */
		person: Schema.String,
		paused: Schema.Boolean,
		/** the machine it runs on; null on the agent service */
		machine: Schema.NullOr(Schema.String),
		/** a program of theirs has no tool until they confirm them */
		programsWait: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		spend: { query: BotSpend, args: ({ props }) => ({ bot: props.bot }) },
		connections: { query: ConnectionsOf, args: ({ props }) => (props.mine ? {} : undefined) },
		machines: {
			query: Machines,
			args: ({ props }) => (props.mine && props.machine !== null ? {} : undefined),
		},
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const { bot, name, mine, person, paused, machine, programsWait } = h.props
		const standing = Option.getOrUndefined(stillOpen(h.queries.spend))?.standing
		// on its person's own computer the limit stops nothing they say to it
		const limit =
			standing === undefined || machine !== null
				? null
				: standing._tag === "Reached" || (standing._tag === "Near" && mine)
					? standing
					: null
		const machines = Option.getOrUndefined(stillOpen(h.queries.machines))
		const on = machines?.find((each) => each.id === machine && each.revokedAt === null)
		const taken = Option.getOrElse(stillOpen(h.queries.connections), () => []).filter(
			(each) =>
				(each.owner === bot || each.attached.includes(bot)) && pillOf(each).tone === "warning",
		)
		const waits: ReadonlyArray<Wait> = [
			...(limit === null
				? []
				: [
						{
							key: "limit",
							text: `${standingWords(limit) ?? ""}${mine ? "" : ` Only ${person} can raise the limit.`}`,
							act: limit._tag === "Reached" ? "Raise the limit" : "Change the limit",
							href: botSettingsHref(bot, "costs"),
						},
					]),
			...(mine && paused
				? [
						{
							key: "paused",
							text: CHOICE_HINTS.pausedHere,
							act: "Resume it",
							href: botSettingsHref(bot, "may-do"),
						},
					]
				: []),
			...(machines !== undefined && machine !== null && (on === undefined || on.runsBots === 0)
				? [
						{
							key: "machine",
							text:
								on === undefined
									? "Its machine is no longer connected, so it can't start there."
									: `The connector on ${on.name} can't run a bot: update it there.`,
							act: "See where it runs",
							href: botSettingsHref(bot, "runs-on"),
						},
					]
				: []),
			...(mine && machine !== null && programsWait
				? [
						{
							key: "programs",
							text: `A program on your computer has no tool ${name} may use until you confirm them.`,
							act: "See its programs",
							href: botSettingsHref(bot, "may-use"),
						},
					]
				: []),
			...taken.map((each) => ({
				key: each.id,
				text: `${withAccount(each.server, each.label)}, an app it uses: ${pillOf(each).words.toLowerCase()}.`,
				act: "Open Connections",
				href: AppRoute.BotsConnections.href(),
			})),
		]
		return waits.length === 0
			? h.div.attrs({ hidden: "" })
			: h.section.attrs({ "aria-label": "What to see to", ...sx(styles.list) }).children(
					waits.map(({ key, text, act, href }) =>
						h.div.key(key).children(
							InlineNotice(h, {
								tone: "warning",
								text,
								...(mine
									? {
											action: ButtonLink(h, href, { size: "sm", emphasis: "outline" }).children(
												act,
											),
										}
									: {}),
							}),
						),
					),
				)
	},
})
