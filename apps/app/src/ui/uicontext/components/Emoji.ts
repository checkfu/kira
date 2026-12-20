import { Component, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema, Stream } from "effect"
import { sx } from "./Sx.ts"
import { color, font, motion, space, corner } from "./tokens.stylex.ts"
import type { ButtonBuilder } from "./Reactions.ts"
import { isTag } from "./Nodes.ts"

// Emoji: the set a team picks from, by name, and a picker with a search field and categories. The
// same names drive the composer's ":emoji" suggestions, so ":tada" finds 🎉 in both.
//
// `EmojiPicker` is a component that keeps its own search and category and reports `Picked`.
// `EmojiPanel` is the same picker as a view function, for a component that keeps the search in its
// own Model and binds each part itself (Channel's reaction popover does):
//
//   EmojiPicker(h, { props: { mine: ["🎉"] }, onEmit: { Picked: ({ emoji, on }) => Msg.Reacted({ emoji, on }) } })

export interface EmojiEntry {
	readonly emoji: string
	/** the name people type after a colon: "tada" */
	readonly name: string
	readonly category: EmojiCategory
	/** other words that find it */
	readonly keywords: ReadonlyArray<string>
}

export const EmojiCategory = Schema.Literals([
	"frequent",
	"people",
	"nature",
	"food",
	"activity",
	"travel",
	"objects",
	"symbols",
])
export type EmojiCategory = typeof EmojiCategory.Type

export const EMOJI_CATEGORIES: ReadonlyArray<{
	readonly id: EmojiCategory
	readonly label: string
	readonly icon: string
}> = [
	{ id: "frequent", label: "Frequently used", icon: "🕘" },
	{ id: "people", label: "Smileys and people", icon: "😀" },
	{ id: "nature", label: "Animals and nature", icon: "🌿" },
	{ id: "food", label: "Food and drink", icon: "🍕" },
	{ id: "activity", label: "Activities", icon: "⚽" },
	{ id: "travel", label: "Travel and places", icon: "✈️" },
	{ id: "objects", label: "Objects", icon: "💡" },
	{ id: "symbols", label: "Symbols", icon: "✅" },
]

// emoji, name, keywords; grouped by category
const table: Readonly<
	Record<Exclude<EmojiCategory, "frequent">, ReadonlyArray<readonly [string, string, string?]>>
> = {
	people: [
		["😀", "grinning", "smile happy"],
		["😃", "smiley", "happy"],
		["😄", "smile", "happy laugh"],
		["😁", "grin", "teeth"],
		["😆", "laughing", "lol"],
		["😅", "sweat_smile", "relief phew"],
		["😂", "joy", "lol tears laugh"],
		["🙂", "slightly_smiling", "ok fine"],
		["😉", "wink", ""],
		["😊", "blush", "happy shy"],
		["😍", "heart_eyes", "love"],
		["🥰", "smiling_hearts", "love"],
		["😘", "kissing_heart", "love"],
		["😎", "sunglasses", "cool"],
		["🤓", "nerd", "geek"],
		["🤔", "thinking", "hmm question"],
		["🤨", "raised_eyebrow", "skeptical"],
		["😐", "neutral", "meh"],
		["😑", "expressionless", ""],
		["🙄", "eye_roll", "whatever"],
		["😬", "grimacing", "awkward yikes"],
		["😮", "open_mouth", "wow surprised"],
		["😲", "astonished", "shock"],
		["🥱", "yawning", "tired"],
		["😴", "sleeping", "zzz"],
		["😌", "relieved", ""],
		["😛", "tongue", "silly"],
		["🤤", "drooling", ""],
		["😢", "cry", "sad tear"],
		["😭", "sob", "sad crying"],
		["😤", "triumph", "huff"],
		["😡", "rage", "angry mad"],
		["🤯", "mind_blown", "exploding head"],
		["😳", "flushed", "embarrassed"],
		["🥺", "pleading", "please"],
		["😱", "scream", "fear"],
		["🤗", "hugging", "hug"],
		["🤫", "shushing", "quiet secret"],
		["🤭", "hand_over_mouth", "oops"],
		["🫡", "salute", "yes sir"],
		["🫠", "melting", "hot embarrassed"],
		["🙃", "upside_down", "sarcasm"],
		["😇", "innocent", "angel halo"],
		["🤠", "cowboy", ""],
		["🥳", "partying", "party celebrate birthday"],
		["🤒", "sick", "ill thermometer"],
		["🤧", "sneezing", "sick"],
		["😷", "mask", "sick"],
		["👍", "+1", "thumbsup yes agree like"],
		["👎", "-1", "thumbsdown no"],
		["👏", "clap", "applause bravo"],
		["🙌", "raised_hands", "hooray yay"],
		["🙏", "pray", "please thanks thank you"],
		["🤝", "handshake", "deal agree"],
		["👋", "wave", "hello hi bye"],
		["✌️", "v", "peace victory"],
		["🤞", "crossed_fingers", "luck hope"],
		["👌", "ok_hand", "ok perfect"],
		["👀", "eyes", "look watching"],
		["🧠", "brain", "smart"],
		["💪", "muscle", "strong flex"],
		["🫶", "heart_hands", "love"],
		["🤙", "call_me", "shaka"],
		["✋", "raised_hand", "stop high five"],
	],
	nature: [
		["🐶", "dog", "puppy"],
		["🐱", "cat", "kitten"],
		["🦊", "fox", ""],
		["🐻", "bear", ""],
		["🐼", "panda", ""],
		["🐨", "koala", ""],
		["🦁", "lion", ""],
		["🐸", "frog", ""],
		["🐙", "octopus", ""],
		["🦄", "unicorn", "magic"],
		["🐝", "bee", "busy"],
		["🐢", "turtle", "slow"],
		["🐌", "snail", "slow"],
		["🦋", "butterfly", ""],
		["🐛", "bug", "insect"],
		["🌱", "seedling", "grow plant"],
		["🌲", "evergreen", "tree"],
		["🌵", "cactus", ""],
		["🌸", "cherry_blossom", "flower spring"],
		["🌻", "sunflower", ""],
		["🍀", "four_leaf_clover", "luck"],
		["🍁", "maple_leaf", "fall autumn"],
		["☀️", "sunny", "sun weather"],
		["🌧️", "rain", "weather"],
		["⛈️", "storm", "thunder weather"],
		["❄️", "snowflake", "cold winter"],
		["🌈", "rainbow", ""],
		["🌊", "wave", "ocean sea"],
		["🔥", "fire", "lit hot"],
		["⭐", "star", ""],
		["🌙", "moon", "night"],
		["⚡", "zap", "lightning fast"],
	],
	food: [
		["☕", "coffee", "cafe espresso"],
		["🍵", "tea", ""],
		["🧋", "bubble_tea", "boba"],
		["🍺", "beer", "cheers"],
		["🍷", "wine", ""],
		["🥂", "clinking_glasses", "cheers celebrate"],
		["🍕", "pizza", "lunch"],
		["🍔", "hamburger", "burger lunch"],
		["🌮", "taco", "lunch"],
		["🍣", "sushi", "lunch"],
		["🍜", "ramen", "noodles lunch"],
		["🥗", "salad", "lunch"],
		["🥐", "croissant", "breakfast"],
		["🥯", "bagel", "breakfast"],
		["🍩", "doughnut", "donut"],
		["🍪", "cookie", ""],
		["🎂", "birthday", "cake"],
		["🍰", "cake", ""],
		["🍎", "apple", "fruit"],
		["🍋", "lemon", "fruit"],
		["🥑", "avocado", ""],
		["🌶️", "hot_pepper", "spicy"],
		["🍿", "popcorn", "watching drama"],
		["🧁", "cupcake", ""],
	],
	activity: [
		["🎉", "tada", "party celebrate hooray congrats"],
		["🎊", "confetti", "party celebrate"],
		["🎈", "balloon", "party"],
		["🎁", "gift", "present"],
		["🏆", "trophy", "win award"],
		["🥇", "first_place", "gold medal win"],
		["🎯", "dart", "bullseye goal target"],
		["⚽", "soccer", "football"],
		["🏀", "basketball", ""],
		["🎾", "tennis", ""],
		["🏃", "running", "run"],
		["🚴", "bike", "cycling"],
		["🧘", "yoga", "calm"],
		["🎮", "video_game", "gaming"],
		["🎲", "game_die", "dice"],
		["🎧", "headphones", "music focus heads down"],
		["🎵", "musical_note", "music"],
		["🎨", "art", "design paint"],
		["🎬", "clapper", "movie action"],
		["📸", "camera_flash", "photo"],
	],
	travel: [
		["✈️", "airplane", "flight travel"],
		["🚀", "rocket", "launch ship"],
		["🚗", "car", ""],
		["🚲", "bicycle", "bike"],
		["🚆", "train", ""],
		["🚢", "ship", "boat"],
		["🗺️", "map", ""],
		["📍", "round_pushpin", "location pin"],
		["🏠", "house", "home wfh"],
		["🏢", "office", "building work"],
		["🏝️", "island", "vacation holiday ooo"],
		["🌴", "palm_tree", "vacation ooo holiday"],
		["⛰️", "mountain", ""],
		["🏖️", "beach", "vacation"],
		["🌍", "earth", "globe world"],
		["🗽", "statue_of_liberty", ""],
		["🎡", "ferris_wheel", ""],
		["⛺", "tent", "camping"],
	],
	objects: [
		["💡", "bulb", "idea"],
		["📌", "pushpin", "pin"],
		["📎", "paperclip", "attachment"],
		["📝", "memo", "note write"],
		["📅", "calendar", "date"],
		["📆", "spiral_calendar", "schedule"],
		["⏰", "alarm_clock", "time"],
		["⏳", "hourglass", "waiting"],
		["💻", "computer", "laptop"],
		["🖥️", "desktop", "monitor"],
		["📱", "iphone", "phone mobile"],
		["⌨️", "keyboard", ""],
		["🔒", "lock", "private secure"],
		["🔑", "key", ""],
		["🔧", "wrench", "fix tool"],
		["🔨", "hammer", "build"],
		["🛠️", "tools", "fix build"],
		["🧪", "test_tube", "test experiment"],
		["📦", "package", "ship release box"],
		["📈", "chart_up", "growth metrics"],
		["📉", "chart_down", "decline"],
		["📊", "bar_chart", "stats"],
		["🔔", "bell", "notification"],
		["🔕", "no_bell", "mute"],
		["📣", "mega", "announcement"],
		["💬", "speech_balloon", "comment chat"],
		["📞", "phone", "call"],
		["🎙️", "microphone", "podcast"],
		["📚", "books", "docs read"],
		["💰", "moneybag", "money"],
	],
	symbols: [
		["✅", "white_check_mark", "done yes ok check"],
		["☑️", "ballot_box_with_check", "done"],
		["✔️", "heavy_check_mark", "done"],
		["❌", "x", "no wrong cancel"],
		["⚠️", "warning", "careful"],
		["🚫", "no_entry", "blocked forbidden"],
		["❓", "question", "?"],
		["❗", "exclamation", "!"],
		["💯", "100", "perfect"],
		["❤️", "heart", "love like"],
		["🧡", "orange_heart", ""],
		["💛", "yellow_heart", ""],
		["💚", "green_heart", ""],
		["💙", "blue_heart", ""],
		["💜", "purple_heart", ""],
		["🖤", "black_heart", ""],
		["💔", "broken_heart", "sad"],
		["✨", "sparkles", "new shiny"],
		["🔴", "red_circle", "live recording"],
		["🟢", "green_circle", "online go"],
		["🟡", "yellow_circle", "away"],
		["➕", "heavy_plus", "add"],
		["🔁", "repeat", "again"],
		["🆕", "new", ""],
		["🆗", "ok", ""],
		["🔜", "soon", ""],
		["♻️", "recycle", ""],
		["🏁", "checkered_flag", "finish done"],
	],
}

const isTabled = (category: string): category is Exclude<EmojiCategory, "frequent"> =>
	category in table

/** Every emoji the picker offers, in category order. */
export const EMOJI: ReadonlyArray<EmojiEntry> = Object.entries(table).flatMap(([category, rows]) =>
	!isTabled(category)
		? []
		: rows.map(([emoji, name, words]) => ({
				emoji,
				name,
				category,
				keywords: (words ?? "").split(" ").filter((w) => w !== ""),
			})),
)

/** What a team reaches for most: the picker's first tab and a message's quick reactions. */
export const FREQUENT_EMOJI: ReadonlyArray<string> = [
	"👍",
	"❤️",
	"😂",
	"🎉",
	"👀",
	"🙏",
	"✅",
	"🔥",
	"🚀",
	"💯",
	"🤔",
	"😅",
]

const byEmoji = new Map(EMOJI.map((e) => [e.emoji, e]))
const byName = new Map(EMOJI.map((e) => [e.name, e]))

/** The emoji a ":name:" stands for, or undefined. */
export const emojiOf = (name: string) => byName.get(name.toLowerCase())?.emoji

/**
 * The emoji whose name or a keyword starts with `query`, best first: names that start with it, then
 * names that contain it, then keywords. An empty query finds nothing.
 */
export const emojiMatches = (query: string, limit = 48): ReadonlyArray<EmojiEntry> => {
	const q = query.trim().toLowerCase().replace(/^:/u, "").replaceAll(" ", "_")
	if (q === "") {
		return []
	}
	const starts = EMOJI.filter((e) => e.name.startsWith(q))
	const contains = EMOJI.filter((e) => !e.name.startsWith(q) && e.name.includes(q))
	const words = EMOJI.filter(
		(e) => !e.name.includes(q) && e.keywords.some((k) => k.startsWith(q.replaceAll("_", " "))),
	)
	return [...starts, ...contains, ...words].slice(0, limit)
}

/** The ":query" just before the caret, two letters or more, as people type ":ta" for 🎉; or null. */
export const emojiQuery = (draft: string, caret?: number | null): string | null =>
	/(?:^|\s):([a-z0-9_+-]{2,})$/u.exec(draft.slice(0, caret ?? draft.length))?.[1] ?? null

/**
 * The draft with a known ":name:" just closed before the caret made its emoji, and the caret after
 * it; null when what is before the caret is no known name closed by its colon.
 */
export const closedEmoji = (draft: string, caret?: number | null) => {
	const at = Math.min(caret ?? draft.length, draft.length)
	const closed = /(^|\s):([a-z0-9_+-]+):$/u.exec(draft.slice(0, at))
	const emoji = closed === null ? undefined : emojiOf(closed[2] ?? "")
	if (closed === null || emoji === undefined) {
		return null
	}
	const before = `${draft.slice(0, closed.index)}${closed[1] ?? ""}${emoji}`
	return { text: before + draft.slice(at), caret: before.length }
}

/** The draft with the ":query" before the caret replaced by the emoji, and the caret after it. */
export const insertEmoji = (draft: string, caret: number | null | undefined, emoji: string) => {
	const at = Math.min(caret ?? draft.length, draft.length)
	const before = draft.slice(0, at).replace(/:([a-z0-9_+-]*)$/u, `${emoji} `)
	const after = draft.slice(at)
	return { text: before + (after.startsWith(" ") ? after.slice(1) : after), caret: before.length }
}

/** What the panel lists for a query and a category: the matches, one category, or frequent ones. */
export const emojiShown = (query: string, category: EmojiCategory): ReadonlyArray<EmojiEntry> =>
	query.trim() !== ""
		? emojiMatches(query, 60)
		: category === "frequent"
			? FREQUENT_EMOJI.flatMap((e) => byEmoji.get(e) ?? [])
			: EMOJI.filter((e) => e.category === category)

// --- styles ----------------------------------------------------------------------------------------

const styles = stylex.create({
	panel: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		inlineSize: "min(19.5rem, calc(100vw - 32px))",
		padding: space.xs,
	},
	search: {
		boxSizing: "border-box",
		inlineSize: "100%",
		blockSize: { default: 32, "@media (pointer: coarse)": 40 },
		paddingInline: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: { default: color.line, ":focus": color.controlLine },
		borderRadius: corner.control,
		backgroundColor: color.panel,
		color: color.fg,
		fontFamily: "inherit",
		fontSize: { default: font.sm, "@media (pointer: coarse)": "1rem" },
		outline: "none",
		"::placeholder": { color: color.faint },
	},
	tabs: { display: "flex", gap: space.xxs, overflowX: "auto", scrollbarWidth: "none" },
	tab: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		inlineSize: { default: 30, "@media (pointer: coarse)": 40 },
		blockSize: { default: 30, "@media (pointer: coarse)": 40 },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		fontSize: 16,
		lineHeight: 1,
		cursor: "pointer",
		filter: { default: "grayscale(1)", ":hover": "none" },
		opacity: { default: 0.7, ":hover": 1 },
		transitionProperty: "background-color, opacity",
		transitionDuration: motion.fast,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	tabOn: { backgroundColor: color.selected, filter: "none", opacity: 1 },
	heading: {
		margin: 0,
		paddingInline: space.xs,
		paddingBlockStart: space.xs,
		fontSize: font.xs,
		fontWeight: 500,
		color: color.faint,
	},
	grid: {
		display: "grid",
		gridTemplateColumns: {
			default: "repeat(8, 1fr)",
			"@media (pointer: coarse)": "repeat(6, 1fr)",
		},
		gap: 2,
		maxBlockSize: 220,
		overflowY: "auto",
		overscrollBehavior: "contain",
	},
	choice: {
		display: "grid",
		placeItems: "center",
		aspectRatio: "1",
		minInlineSize: 0,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": color.hover,
			":focus-visible": color.hover,
		},
		fontSize: 22,
		lineHeight: 1,
		cursor: "pointer",
		transitionProperty: "transform, background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		transform: { default: "none", ":active": "scale(0.92)" },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	chosen: { backgroundColor: color.selected },
	empty: {
		margin: 0,
		paddingBlock: space.xl,
		textAlign: "center",
		fontSize: font.sm,
		color: color.faint,
	},
})

/**
 * The grid's keyboard: one Tab stop, arrows move by the columns the layout draws, Home and End go
 * to the ends. Down from the search field enters the grid, and Up from its first row goes back.
 * Focus is DOM state, so it lives in a mount.
 */
const RoveEmoji = Mount.makeStream("Emoji.Rove", { args: {} }, (node: HTMLElement) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const grid = () => node.querySelector<HTMLElement>("[data-emoji-grid]")
				const buttons = () => [...(grid()?.querySelectorAll<HTMLButtonElement>("button") ?? [])]
				const columns = () => {
					const g = grid()
					return g === null
						? 1
						: getComputedStyle(g)
								.gridTemplateColumns.split(" ")
								.filter((c) => c !== "").length || 1
				}
				const settle = (current: HTMLButtonElement | undefined) => {
					for (const b of buttons()) {
						b.tabIndex = b === current ? 0 : -1
					}
				}
				const keydown = (event: KeyboardEvent) => {
					const all = buttons()
					const target = event.target
					if (isTag(target, "input")) {
						if (event.key !== "ArrowDown" || all.length === 0) {
							return
						}
						event.preventDefault()
						settle(all[0])
						all[0]?.focus()
						return
					}
					const at = isTag(target, "button") ? all.indexOf(target) : -1
					if (at < 0) {
						return
					}
					/** How far a key moves through the grid, by the key. */
					interface GridSteps {
						readonly [key: string]: number
					}

					const step: GridSteps = {
						ArrowRight: 1,
						ArrowLeft: -1,
						ArrowDown: columns(),
						ArrowUp: -columns(),
					}
					if (event.key === "ArrowUp" && at < columns()) {
						event.preventDefault()
						node.querySelector<HTMLInputElement>("input")?.focus()
						return
					}
					const by = step[event.key]
					const next =
						event.key === "Home"
							? 0
							: event.key === "End"
								? all.length - 1
								: by === undefined
									? -1
									: at + by
					if (next === -1 && event.key !== "Home") {
						return
					}
					event.preventDefault()
					const to = all[Math.min(Math.max(next, 0), all.length - 1)]
					settle(to)
					to?.focus()
				}
				const focusin = (event: FocusEvent) => {
					if (isTag(event.target, "button") && grid()?.contains(event.target) === true) {
						settle(event.target)
					}
				}
				settle(buttons()[0])
				node.addEventListener("keydown", keydown)
				node.addEventListener("focusin", focusin)
				return { keydown, focusin }
			}),
			({ keydown, focusin }) =>
				Effect.sync(() => {
					node.removeEventListener("keydown", keydown)
					node.removeEventListener("focusin", focusin)
				}),
		),
	),
)

type InputBuilder<M> = Html.H<M>["input"]

/** The search field takes focus as the picker opens, so typing finds an emoji at once. */
const FocusSearch = Mount.make("Emoji.FocusSearch", { args: {} }, (node: HTMLInputElement) =>
	Effect.sync(() => {
		node.focus({ preventScroll: true })
		return Component.noop
	}),
)

export interface EmojiPanelOptions<M> {
	/** what's typed in the search field */
	readonly query: string
	/** the category tab that's open while nothing is typed */
	readonly category: EmojiCategory
	/** emoji the reader already used here (their reactions), shown chosen */
	readonly mine?: ReadonlyArray<string>
	/** binds the search field: its input, and Enter to pick the first match */
	readonly search: (input: InputBuilder<M>, first: string | undefined) => InputBuilder<M>
	/** binds a category tab's press */
	readonly tab: (button: ButtonBuilder<M>, category: EmojiCategory) => ButtonBuilder<M>
	/** binds an emoji's press: the emoji, and whether it adds the reader's (false takes it back) */
	readonly choice: (button: ButtonBuilder<M>, emoji: string, on: boolean) => ButtonBuilder<M>
}

/** The picker as a view function: a search field, category tabs, and the grid. */
export const EmojiPanel = <M>(h: Html.H<M>, options: EmojiPanelOptions<M>) => {
	const mine = new Set(options.mine ?? [])
	const shown = emojiShown(options.query, options.category)
	const searching = options.query.trim() !== ""
	const heading = searching
		? "Results"
		: (EMOJI_CATEGORIES.find((c) => c.id === options.category)?.label ?? "")
	return h.div
		.attrs(sx(styles.panel))
		.onMount(RoveEmoji({}))
		.children(
			options.search(
				h.input
					.attrs({
						type: "search",
						"aria-label": "Search emoji",
						placeholder: "Search emoji",
						autocomplete: "off",
						spellcheck: "false",
						...sx(styles.search),
					})
					.value(options.query)
					.onMount(FocusSearch({})),
				shown[0]?.emoji,
			),
			!searching &&
				h.div.attrs({ role: "group", "aria-label": "Categories", ...sx(styles.tabs) }).children(
					...EMOJI_CATEGORIES.map((c) =>
						options
							.tab(
								h.button.key(c.id).attrs({
									type: "button",
									"aria-label": c.label,
									"aria-pressed": `${c.id === options.category}`,
									title: c.label,
									...sx(styles.tab, c.id === options.category && styles.tabOn),
								}),
								c.id,
							)
							.children(c.icon),
					),
				),
			h.p.attrs({ "aria-hidden": "true", ...sx(styles.heading) }).children(heading),
			shown.length === 0
				? h.p
						.attrs({ role: "status", ...sx(styles.empty) })
						.children(`No emoji match “${options.query.trim()}”`)
				: h.div
						.attrs({
							role: "group",
							"aria-label": heading,
							"data-emoji-grid": "",
							...sx(styles.grid),
						})
						.children(
							...shown.map((e) =>
								options
									.choice(
										h.button.key(e.emoji).attrs({
											type: "button",
											tabindex: "-1",
											"aria-label": `${e.name.replaceAll("_", " ")}${mine.has(e.emoji) ? ", yours" : ""}`,
											"aria-pressed": `${mine.has(e.emoji)}`,
											title: `:${e.name}:`,
											...sx(styles.choice, mine.has(e.emoji) && styles.chosen),
										}),
										e.emoji,
										!mine.has(e.emoji),
									)
									.children(e.emoji),
							),
						),
		)
}

// --- the component ---------------------------------------------------------------------------------

export const EmojiPickerProps = Schema.Struct({
	/** emoji the reader already used here, shown chosen; picking one again takes it back */
	mine: Schema.optional(Schema.Array(Schema.String)),
})
export type EmojiPickerProps = typeof EmojiPickerProps.Type

const EmojiPickerModel = Schema.Struct({ query: Schema.String, category: EmojiCategory })

const EmojiPickerMessage = UiSchema.TaggedEnum({
	ChangedQuery: { query: Schema.String },
	ClickedCategory: { category: EmojiCategory },
	ClickedEmoji: { emoji: Schema.String, on: Schema.Boolean },
})

export const EmojiPickerEvents = UiSchema.TaggedEnum({
	/** the reader picked an emoji: add it (`on`), or take back one they'd used */
	Picked: { emoji: Schema.String, on: Schema.Boolean },
})
export type EmojiPickerEvents = typeof EmojiPickerEvents.Type

/** A picker with its own search and category: place it in a Popover or a sheet. */
export const EmojiPicker = Html.component({
	name: "EmojiPicker",
	props: EmojiPickerProps,
	model: EmojiPickerModel,
	message: EmojiPickerMessage,
	events: EmojiPickerEvents,
	restore: false,
}).make({
	init: () => ({ query: "", category: "frequent" as const }),
	update: {
		ChangedQuery: ($, { query }) => $.evolve({ query }),
		ClickedCategory: ($, { category }) => $.evolve({ category }),
		// a pick clears the search, so the picker opens fresh next time
		ClickedEmoji: ($, { emoji, on }) =>
			$.evolve({ query: "" }).emit(EmojiPickerEvents.Picked({ emoji, on })),
	},
	view: (h, model) => {
		const mine = h.props.mine ?? []
		return EmojiPanel(h, {
			query: model.query,
			category: model.category,
			mine,
			search: (input, first) =>
				input
					.on("input", ({ value }) => EmojiPickerMessage.ChangedQuery({ query: value }))
					.on("keydown", ({ key }) =>
						key === "Enter" && first !== undefined
							? EmojiPickerMessage.ClickedEmoji({ emoji: first, on: !mine.includes(first) })
							: undefined,
					),
			tab: (button, category) =>
				button.on("click", EmojiPickerMessage.ClickedCategory({ category })),
			choice: (button, emoji, on) =>
				button.on("click", EmojiPickerMessage.ClickedEmoji({ emoji, on })),
		})
	},
})
