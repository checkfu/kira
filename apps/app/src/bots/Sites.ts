import { SITES_MOST, SiteSays, Sites, siteNamed } from "@kira/board/BotSites"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { EditHostedBot, settledAs } from "../Kira.ts"
import { part as settings } from "../settings/parts.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { font } from "../ui/uicontext/components/tokens.stylex.ts"
import { part } from "./parts.ts"

// The websites a bot may read, asks about or never reads, for its person to set: a row for each, and a
// field to add one.

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: 8, marginBlockStart: 16 },
	title: { margin: 0, fontSize: font.base, fontWeight: 500 },
	add: { display: "flex", alignItems: "flex-end", gap: 8 },
	field: { flexGrow: 1, minWidth: 0 },
	host: { overflowWrap: "anywhere" },
	says: { inlineSize: "min(160px, 38vw)", flexShrink: 0 },
})

const SAYS: Readonly<Record<SiteSays, string>> = {
	allow: "May read",
	ask: "Asks you first",
	block: "Never reads",
}
const NONE = "It may read any website. Add one here to block it, or to have the bot ask you first."
/** What the list holds the bot to, and what it doesn't: said once there is a list. */
const MEANS =
	"Each counts with everything under it, for the pages the bot reads and those it asks to watch. For searching, its browser and commands on its computer the bot is only told of the list: turn those off above to be sure. A page may also send it on to another site. While anything is on the list, an automation's Bot step reads no page at all. A conversation begun before the list had anything on it isn't held to it: start a new one."

const SitesMessage = UiSchema.TaggedEnum({
	Typed: { value: Schema.String },
	Added: {},
	Picked: { host: Schema.String, value: Schema.String },
	Settled: { added: Schema.Boolean, reason: Schema.NullOr(Schema.String) },
})

export const BotSites = Html.component({
	name: "BotSites",
	props: Schema.Struct({ bot: Schema.String, sites: Sites }),
	model: Schema.Struct({
		typed: Schema.String,
		saving: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: SitesMessage,
	// a change on its way is not asked again by Back: the list is read as the board has it
	restore: (model) => ({ ...model, saving: false }),
}).make({
	init: () => ({ typed: "", saving: false, error: null }),
	update: ($, message) => {
		const change = (host: string, says: SiteSays | null, added: boolean) =>
			$.evolve({ saving: true, error: null }).run(
				EditHostedBot.make({ id: $.props.bot, edit: { sites: [{ host, says }] } }).pipe(
					settledAs((reason) => SitesMessage.Settled({ added, reason })),
				),
			)
		return SitesMessage.match(message, {
			Typed: ({ value }) => $.evolve({ typed: value, error: null }),
			Added: () => {
				const host = siteNamed($.model.typed)
				if ($.model.saving) {
					return $.model
				}
				if (host === undefined) {
					return $.evolve({ error: "Name a website, as example.com." })
				}
				return $.props.sites.some((site) => site.host === host)
					? $.evolve({ error: `${host} is on the list already.` })
					: change(host, "block", true)
			},
			Picked: ({ host, value }) =>
				$.model.saving ? $.model : change(host, Schema.is(SiteSays)(value) ? value : null, false),
			Settled: ({ added, reason }) =>
				$.evolve({
					saving: false,
					error: reason,
					...(added && reason === null ? { typed: "" } : {}),
				}),
		})
	},
	view: (h, model) => {
		const { sites } = h.props
		const busy = model.saving ? "" : undefined
		return h.section.attrs({ "aria-label": "Websites", ...sx(styles.box) }).children(
			h.h3.attrs(sx(styles.title)).children("Websites"),
			h.p.attrs(sx(part.hint)).children(sites.length === 0 ? NONE : MEANS),
			sites.length > 0 &&
				h.div.attrs(sx(settings.card, settings.afterHeading)).children(
					sites.map(({ host, says }) =>
						h.div
							.key(host)
							.attrs(sx(settings.row))
							.children(
								h.div
									.attrs(sx(settings.rowText))
									.children(h.span.attrs(sx(settings.label, styles.host)).children(host)),
								Select(h, { size: "sm", style: styles.says })
									.attrs({ "aria-label": `What it does with ${host}`, disabled: busy })
									.value(says)
									.on("change", ({ value }) => SitesMessage.Picked({ host, value }))
									.children(
										SiteSays.literals.map((each) =>
											h.option
												.key(each)
												.attrs({ value: each, selected: each === says ? "" : undefined })
												.children(SAYS[each]),
										),
										h.option.key("off").attrs({ value: "" }).children("Take off the list"),
									),
							),
					),
				),
			sites.length < SITES_MOST &&
				h.form
					.attrs({ "aria-label": "Block a website", ...sx(styles.add) })
					.on("submit", SitesMessage.Added())
					.children(
						h.div.attrs(sx(styles.field)).children(
							FormField(h, { id: `bot-site-${h.props.bot}`, label: "Website" }, (attrs) =>
								Input(h, { size: "sm" })
									.attrs({ ...attrs, placeholder: "example.com", autocomplete: "off" })
									.value(model.typed)
									.on("input", ({ value }) => SitesMessage.Typed({ value })),
							),
						),
						Button(h, { size: "sm" }).attrs({ type: "submit", disabled: busy }).children("Block"),
					),
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
		)
	},
})
