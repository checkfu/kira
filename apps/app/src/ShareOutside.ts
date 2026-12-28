import { keysShown } from "@kira/board/DocGuest"
import { LinkItem } from "@kira/board/PublicLinks"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { HookAddress } from "./HookAddress.ts"
import { People, peopleOf } from "./Kira.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { nowOf, nowSource } from "./Now.ts"
import {
	KIND_WORDS,
	LinkHidesOf,
	linkRow,
	MakePublicLink,
	PublicLinksOf,
	RefreshPublicLink,
	TurnOffPublicLink,
} from "./PublicLinks.ts"
import { AppRoute } from "./routes.ts"
import { failed, part } from "./settings/parts.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Checkbox } from "./ui/uicontext/components/Checkbox.ts"
import { Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { Select } from "./ui/uicontext/components/FormControls.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"
import { siteOrigin } from "./SiteOrigin.ts"
import { stillOpen } from "./StillOpen.ts"

// "Anyone with the link can view", opened from Share: makes a link to what is open here for someone
// who isn't a member, shows it the once, and turns off those made before.

const ENDS = [
	{ value: "never", label: "Never", days: null },
	{ value: "week", label: "In a week", days: 7 },
	{ value: "month", label: "In a month", days: 30 },
] as const
const Ends = Schema.Literals(["never", "week", "month"])
const readEnds = Schema.decodeUnknownOption(Ends)

const Message = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	PickedEnd: { value: Schema.String },
	PickedVersion: { value: Schema.String },
	PressedMake: {},
	Made: { address: Schema.String },
	ToldDoubt: { shown: Schema.Boolean },
	/** the digest of what may be seen with what looks like a key in it; null once it is taken back */
	ToldKeys: { digest: Schema.NullOr(Schema.String) },
	PressedRefresh: { id: Schema.String },
	PressedTurnOff: { id: Schema.String },
	/** a link was turned off, or brought up to date */
	Settled: {},
	Failed: { reason: Schema.String },
})
const ShareOutsideEvents = UiSchema.TaggedEnum({ Closed: {} })

const styles = stylex.create({
	parts: { display: "flex", flexDirection: "column", gap: space.md },
	words: { margin: 0, lineHeight: 1.5 },
	ends: { display: "flex", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
	card: { marginBlockStart: 0 },
})

/** A version of an item that is kept, which a link can show in place of what the item is now. */
export const ShareVersion = Schema.Struct({ value: Schema.String, label: Schema.String })

/**
 * What of an item a guest isn't shown unless the member looked and says so: `confirms` is the digest
 * of the text they looked at, and `words` what they are asked.
 */
export const ShareDoubt = Schema.Struct({ confirms: Schema.String, words: Schema.String })

/** The words a guest would be given of a doc, and the digest of its text. */
export const ShareWords = Schema.Struct({
	title: Schema.String,
	text: Schema.String,
	digest: Schema.String,
})

const LINE_MOST = 60

/** Where what looks like a key is, and never the key: the first line, and how many more. */
const linesNamed = ([first, ...more]: ReadonlyArray<string>): string | null => {
	if (first === undefined) {
		return null
	}
	const line = first.length > LINE_MOST ? `${first.slice(0, LINE_MOST)}…` : first
	return `“${line}”${more.length === 0 ? "" : ` and ${more.length} more`}`
}

/** What a member is asked of a doc that holds what looks like a key: it is not shared until they say so. */
const docAsked = ({ title, text }: typeof ShareWords.Type): string | null => {
	const named = linesNamed(keysShown({ title, text }, siteOrigin() || null))
	return named === null
		? null
		: `Share it with what looks like a key or a password in it: ${named}.`
}

/** The same of a design, which is shared without it. */
const designAsked = (lines: ReadonlyArray<string>): string | null => {
	const named = linesNamed(lines)
	return named === null
		? null
		: `Show what looks like a key or a password in it: ${named}. Guests see “…” there unless this is ticked when you make or update a link.`
}

export const ShareOutside = Html.component({
	name: "ShareOutside",
	reads: { looking: lookingSource, now: nowSource },
	props: Schema.Struct({
		item: LinkItem,
		open: Schema.Boolean,
		/** what someone sharing this should know of what a guest sees, if anything */
		warning: Schema.NullOr(Schema.String),
		/** the versions of it that a link may stay at, by what they are labelled */
		versions: Schema.Array(ShareVersion),
		doubt: Schema.NullOr(ShareDoubt),
		words: Schema.NullOr(ShareWords),
	}),
	events: ShareOutsideEvents,
	model: Schema.Struct({
		ends: Ends,
		/** the version to show; empty for the item as it changes */
		version: Schema.String,
		/** the digest of the text the member said may be shown whole */
		confirmed: Schema.NullOr(Schema.String),
		/** the digest of the text the member said may be shown with what looks like a key in it */
		keys: Schema.NullOr(Schema.String),
		/** the address just made: kira keeps none, so it is gone once this closes */
		address: Schema.NullOr(Schema.String),
		making: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: Message,
	queries: {
		links: { query: PublicLinksOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		hides: {
			query: LinkHidesOf,
			args: ({ props, model }) =>
				props.open && props.item.kind === "design"
					? { design: props.item.id, version: model.version === "" ? null : model.version }
					: undefined,
		},
	},
	// an address is never kept in the browser's history
	restore: (model) => ({ ...model, address: null, making: false }),
}).make({
	init: () => ({
		ends: "never" as const,
		version: "",
		confirmed: null,
		keys: null,
		address: null,
		making: false,
		error: null,
	}),
	update: ($, message) =>
		Message.match(message, {
			ChangedOpen: ({ open }) =>
				open
					? $.model
					: $.set({
							ends: "never",
							version: "",
							confirmed: null,
							keys: null,
							address: null,
							making: false,
							error: null,
						}).emit(ShareOutsideEvents.Closed()),
			PickedEnd: ({ value }) =>
				Option.match(readEnds(value), {
					onNone: () => $.model,
					onSome: (ends) => $.evolve({ ends }),
				}),
			PickedVersion: ({ value }) => $.evolve({ version: value, keys: null }),
			PressedMake: () =>
				$.evolve({ making: true, error: null }).run(
					MakePublicLink.make({
						item: $.props.item,
						days: ENDS.find(({ value }) => value === $.model.ends)?.days ?? null,
						version: $.model.version === "" ? null : $.model.version,
						confirmed: $.model.confirmed,
						keys: $.model.keys,
					}).pipe(
						Command.match({
							onSuccess: (address) => Message.Made({ address }),
							onFailure: (reason) => Message.Failed({ reason }),
						}),
					),
				),
			Made: ({ address }) => $.evolve({ address, making: false }),
			ToldDoubt: ({ shown }) =>
				$.evolve({ confirmed: shown ? ($.props.doubt?.confirms ?? null) : null }),
			ToldKeys: ({ digest }) => $.evolve({ keys: digest }),
			PressedRefresh: ({ id }) =>
				$.evolve({ error: null }).run(
					RefreshPublicLink.make({
						id,
						kind: $.props.item.kind,
						confirmed: $.model.confirmed,
						keys: $.model.keys,
					}).pipe(
						Command.match({
							onSuccess: () => Message.Settled(),
							onFailure: (reason) => Message.Failed({ reason }),
						}),
					),
				),
			PressedTurnOff: ({ id }) =>
				$.evolve({ error: null }).run(
					TurnOffPublicLink.make({ id }).pipe(
						Command.match({
							onSuccess: () => Message.Settled(),
							onFailure: (reason) => Message.Failed({ reason }),
						}),
					),
				),
			Settled: () => $.model,
			// a yes was to what they saw, which may have changed: it is asked anew
			Failed: ({ reason }) => $.evolve({ error: reason, making: false, keys: null }),
		}),
	view: (h, model) => {
		const { item, open, warning, versions, doubt, words } = h.props
		const labelled = new Map(versions.map(({ value, label }) => [value, label]))
		const listed = Option.getOrUndefined(stillOpen(h.queries.links))
		const links =
			listed?.links.filter((each) => each.item.kind === item.kind && each.item.id === item.id) ?? []
		const people = peopleOf(h.queries.people)
		const allowed = listed?.on !== false
		const looking = lookingOf(h)
		const kind = KIND_WORDS[item.kind]
		const hides = Option.getOrUndefined(stillOpen(h.queries.hides))
		const keys =
			words !== null
				? { asked: open && allowed && !looking ? docAsked(words) : null, digest: words.digest }
				: {
						asked: allowed && !looking ? designAsked(hides?.lines ?? []) : null,
						digest: hides?.digest,
					}
		return Dialog(h, {
			key: "share-outside",
			size: "sm",
			open,
			onOpenChange: (to) => Message.ChangedOpen({ open: to }),
			title: "Anyone with the link can view",
			children:
				open &&
				DialogBody(
					h,
					h.div.attrs(sx(styles.parts)).children(
						h.p
							.attrs(sx(styles.words))
							.children(
								item.kind === "doc"
									? "Whoever has the link sees this doc as it is now, and nothing else here, without signing in. What changes later is shown once you press Update."
									: `Whoever has the link sees this ${kind} and nothing else here, without signing in. They can’t change it.`,
							),
						warning !== null && h.p.attrs(sx(styles.words)).children(warning),
						allowed &&
							!looking &&
							doubt !== null &&
							Checkbox(h, {
								key: "doubt",
								checked: model.confirmed === doubt.confirms,
								label: doubt.words,
								onToggle: (shown) => Message.ToldDoubt({ shown }),
							}),
						keys.asked !== null &&
							keys.digest !== undefined &&
							Checkbox(h, {
								key: "keys",
								checked: model.keys === keys.digest,
								label: keys.asked,
								onToggle: (shown) =>
									Message.ToldKeys({ digest: shown ? (keys.digest ?? null) : null }),
							}),
						!allowed &&
							h.p.attrs(sx(styles.words)).children(
								"Public links are turned off for this workspace, in ",
								h.a
									.attrs({
										href: AppRoute.SettingsSection.href({ params: { section: "workspace" } }),
										...sx(part.inlineLink),
									})
									.children("Settings → General"),
								".",
							),
						links.length > 0 &&
							h.div.attrs(sx(part.card, styles.card)).children(
								links.map((link, at) =>
									linkRow(h, link, {
										label: [
											links.length === 1 ? "Public link" : `Public link ${links.length - at}`,
											...(link.version === null
												? []
												: [labelled.get(link.version) ?? "one version"]),
										].join(", "),
										people,
										now: nowOf(h),
										turnOff: looking ? null : Message.PressedTurnOff({ id: link.id }),
										// a design's guests see it as it is: what waits is which of its hidden lines they are shown
										refresh:
											looking ||
											(link.keptAt === null &&
												(keys.asked === null || (link.version ?? "") !== model.version))
												? null
												: Message.PressedRefresh({ id: link.id }),
									}),
								),
							),
						model.address !== null
							? h.div
									.attrs(sx(styles.parts))
									.children(
										HookAddress(h, "Public link", model.address),
										h.p
											.attrs(sx(styles.words))
											.children("Copy it now: kira doesn’t keep it, so it can’t be shown again."),
									)
							: allowed &&
									!looking && [
										versions.length > 0 &&
											h.label.attrs(sx(styles.ends)).children(
												h.span.children("Shows"),
												Select(h)
													.on("change", ({ value }) => Message.PickedVersion({ value }))
													.children(
														[{ value: "", label: `The ${kind} as it changes` }, ...versions].map(
															(each) =>
																h.option
																	.key(each.value)
																	.attrs({
																		value: each.value,
																		selected: each.value === model.version ? "" : undefined,
																	})
																	.children(
																		each.value === ""
																			? each.label
																			: `Only the version “${each.label}”`,
																	),
														),
													),
											),
										h.div.attrs(sx(styles.ends)).children(
											h.span.children("Stops working"),
											SegmentedControl(h, {
												key: "ends",
												label: "Stops working",
												value: model.ends,
												options: ENDS.map(({ value, label }) => ({ value, label })),
												onChange: (value) => Message.PickedEnd({ value }),
											}),
										),
									],
						failed(h, model.error),
					),
				),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", Message.ChangedOpen({ open: false }))
					.children(model.address === null && !looking ? "Cancel" : "Done"),
				model.address === null &&
					allowed &&
					!looking &&
					Button(h, { size: "sm", tone: "primary" })
						.disabled(model.making || listed === undefined)
						.on("click", Message.PressedMake())
						.children(links.length === 0 ? "Make a link" : "Make another link"),
			],
		})
	},
})
