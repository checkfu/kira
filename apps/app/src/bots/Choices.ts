import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import type { AsksMore } from "@kira/board/AsksMore"
import { BotChoice, BotId } from "@kira/board/Bots"
import { BotTool } from "@kira/board/BotTools"
import { BotMode } from "@kira/board/Outward"
import { PICTURE_SERVICE, PICTURES_A_DAY } from "@kira/board/Pictures"
import { Asked, askedAtRest, ended, failureOf, IDLE } from "../Asked.ts"
import { clockTime, sameDay } from "../Dates.ts"
import { Bots, EditHostedBot, HostedBots, SetHostedBot, settledAs } from "../Kira.ts"
import { nowOf, nowSource } from "../Now.ts"
import { part as settings, row } from "../settings/parts.ts"
import { BRINGS_OUTSIDE } from "./ConnectionsParts.ts"
import { CHOICE_HINTS } from "./parts.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Select } from "../ui/uicontext/components/FormControls.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "../StillOpen.ts"

// What a person chooses about a bot they made here, on that bot's own page: pause it, let it
// change things, and how much it does without asking.

const ChoicesMessage = UiSchema.TaggedEnum({
	Toggled: { choice: BotChoice, to: Schema.Boolean },
	PickedMode: { mode: BotMode },
	SwitchedTool: { tool: BotTool, to: Schema.Boolean },
	SwitchedPictures: { to: Schema.Boolean },
	SwitchedManage: { to: Schema.Boolean },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 8 },
	mode: { inlineSize: "min(210px, 42vw)", flexShrink: 0 },
	// what holds today stands out from what always does
	now: { color: color.fg },
})

/** Each way a bot may ask, by name, and what it comes to. */
const MODES: Readonly<Record<BotMode, { readonly name: string; readonly means: string }>> = {
	careful: {
		name: "Ask before each step",
		means:
			"Every call to a connected app, every command on its computer and every step in its browser waits for your yes. Reading, searching the web and tools you set to Always allow don't wait. What it writes is marked as from outside.",
	},
	usual: {
		name: "Ask before what matters",
		means:
			"Changing something in a connected app, handing work to another bot, changing its own instructions and starting code wait for your yes. What it writes is marked as from outside.",
	},
	reviewed: {
		name: "Let a second model check first",
		means:
			"A second model reads each call to a connected app that would wait for you, and your last words. The call runs only if that finds it safe and what you asked for. All else that matters waits for your yes, and so does every call while the bot has an app that may carry words from outside, or on a day it read some. Each check costs a little and is a line in its activity. What it writes is marked as from outside.",
	},
	free: {
		name: "Trust it",
		means:
			"What it writes counts as yours. Changing something in a connected app still waits for your yes, unless you set that tool to Always allow.",
	},
}

/**
 * What a bot that mostly goes ahead asks for, or can't do, while words from outside may have reached
 * it. `marked`: what it writes counts as from outside too, which an app of the workspace's alone
 * doesn't make it: it then keeps its notes and makes pictures as ever.
 */
const asksThen = (mode: BotMode, marked: boolean): string =>
	mode === "reviewed"
		? "every call that would wait for you does, with no second model"
		: `it also asks before it starts code or speaks in a coding session, hands work on, ${marked ? "makes a picture, " : ""}changes its own instructions or settings, or sets itself a schedule or a watch. It ${marked ? "keeps no notes, and " : ""}can't use your computer or set up your other bots`

/**
 * Why a bot that mostly goes ahead asks while it has apps that may bring it words from outside, and
 * what ends it: under the apps it uses (BotConnections.ts). Null where none may, and for a bot set
 * to ask on any day. `own`: one of them is the bot's own. `admins`: turning it off is an admin's.
 */
export const holdsNote = (
	mode: BotMode,
	apps: ReadonlyArray<string>,
	{ own, admins }: { readonly own: boolean; readonly admins: boolean },
): string | null => {
	if (apps.length === 0 || (mode !== "free" && mode !== "reviewed")) {
		return null
	}
	const each = apps.length > 1 ? "each of them" : "it"
	return `${apps.join(", ")} may bring it words from outside, so ${asksThen(mode, own)}. This ends when ${admins ? "an admin turns" : "you turn"} off “${BRINGS_OUTSIDE}” for ${each}, under Connections, or the bot no longer uses ${each}.`
}

/**
 * Why a bot that mostly goes ahead asks on a day it read words from outside, and when that is over:
 * under how it asks. Null once that day is past, on a page left open, and where its apps are why.
 */
export const asksMoreNote = (mode: BotMode, more: AsksMore, now: number): string | null => {
	if (more._tag === "Holds" || more.until <= now) {
		return null
	}
	const ends = `${sameDay(more.until, now) ? "today" : "tomorrow"} at ${clockTime(more.until)}`
	return `Today, ${asksThen(mode, true)}. It read words from outside, ${more.what}. This ends ${ends}.`
}

/** What a bot has beside kira and its apps, by name, and what it can do with each. */
const TOOLS: Readonly<Record<BotTool, { readonly name: string; readonly means: string }>> = {
	web: {
		name: "Search the web",
		means: "It looks things up and reads the pages it finds.",
	},
	browser: {
		name: "Use a browser",
		means: "It clicks and types on pages while you watch, or take over, in the conversation.",
	},
	computer: {
		name: "Run commands and write files",
		means:
			"It works on a computer of its own, and a command there can reach the web too. Without it, it still reads its skills and the files you give it, but can't make a file for you.",
	},
}

/** The same for a bot that runs on its person's own computer, where these are that computer's, not kira's. */
const TOOLS_THERE: Readonly<Record<BotTool, string>> = {
	web: "It looks things up with what its coding tool on your computer has for that.",
	browser:
		"It has none on your computer. What runs on the agent service, such as a watch or a mention, still has one.",
	computer:
		"In a conversation with you it works on your own computer, and asks you before each command and each change to a file.",
}

/** What letting it make pictures comes to. */
const PICTURES = `An image model makes them, ${PICTURES_A_DAY} a day at most, with the workspace's ${PICTURE_SERVICE} key, which an admin gives in Settings → AI models. Each counts against this bot's monthly limit. What it asks for is sent to ${PICTURE_SERVICE}: that waits for a yes where kira knows its words may be from outside, which it can't tell of what the bot read with its own web search or browser.`
/** What letting it set up its person's other bots comes to, and when it can't, whatever the switch says. */
const MANAGES = `In a conversation with you, it can ask to make, change or retire a bot. You see the whole of it, and nothing happens until you say yes. It can ask only while How it asks is "${MODES.free.name}", and not on a day kira handed it words from outside or while it has an app that may carry them. kira can't tell what it read on the web by itself, so read what it asks for.`

/**
 * One bot's switches and its mode, for its person: rows as Settings draws them, what each is at
 * the left with what it means under it, its control at the end.
 */
export const BotChoices = Html.component({
	name: "BotChoices",
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({ bot: Schema.String, name: Schema.String }),
	model: Schema.Struct({
		/** the last choice asked here that did not happen */
		asked: Asked,
	}),
	message: ChoicesMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		bots: { query: Bots, args: () => ({}) },
		hosted: { query: HostedBots, args: () => ({}) },
	},
}).make({
	init: () => ({ asked: IDLE }),
	update: ($, message) =>
		ChoicesMessage.match(message, {
			Toggled: ({ choice, to }) =>
				$.evolve({ asked: IDLE }).run(
					SetHostedBot.make({ id: BotId.make($.props.bot), choice, to }).pipe(
						settledAs((reason) => ChoicesMessage.Settled({ reason })),
					),
				),
			PickedMode: ({ mode }) =>
				$.evolve({ asked: IDLE }).run(
					EditHostedBot.make({ id: BotId.make($.props.bot), edit: { mode } }).pipe(
						settledAs((reason) => ChoicesMessage.Settled({ reason })),
					),
				),
			SwitchedTool: ({ tool, to }) =>
				$.evolve({ asked: IDLE }).run(
					EditHostedBot.make({
						id: BotId.make($.props.bot),
						edit: { tools: [{ tool, on: to }] },
					}).pipe(settledAs((reason) => ChoicesMessage.Settled({ reason }))),
				),
			SwitchedPictures: ({ to }) =>
				$.evolve({ asked: IDLE }).run(
					EditHostedBot.make({
						id: BotId.make($.props.bot),
						edit: { pictures: to },
					}).pipe(settledAs((reason) => ChoicesMessage.Settled({ reason }))),
				),
			SwitchedManage: ({ to }) =>
				$.evolve({ asked: IDLE }).run(
					EditHostedBot.make({ id: BotId.make($.props.bot), edit: { mayManage: to } }).pipe(
						settledAs((reason) => ChoicesMessage.Settled({ reason })),
					),
				),
			Settled: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	view: (h, model) => {
		const bot = Option.getOrElse(stillOpen(h.queries.bots), () => []).find(
			(each) => each.id === h.props.bot,
		)
		// not read yet, or not this reader's: nothing to choose
		if (bot === undefined) {
			return h.div.attrs(sx(styles.root))
		}
		const hosted = Option.getOrElse(stillOpen(h.queries.hosted), () => []).find(
			(each) => each.id === h.props.bot,
		)
		const mode = hosted?.mode
		const now = nowOf(h)
		const note =
			mode === undefined || hosted?.asksMore === undefined || now === null
				? null
				: asksMoreNote(mode, hosted.asksMore, now)
		const choice = (
			key: string,
			label: string,
			says: string,
			checked: boolean,
			onToggle: (to: boolean) => typeof ChoicesMessage.Type,
		) =>
			row(
				h,
				label,
				h.span.attrs(sx(settings.hint, settings.hintWrap)).children(says),
				Switch(h, { key, checked, ariaLabel: label, onToggle }),
			)
		const failure = failureOf(model.asked)
		return h.div.attrs(sx(styles.root)).children(
			failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
			h.div.attrs(sx(settings.card, settings.afterHeading)).children(
				choice("paused", "Pause", CHOICE_HINTS.pausedHere, bot.paused, (to) =>
					ChoicesMessage.Toggled({ choice: "paused", to }),
				),
				choice("mayWrite", "Let it change things", CHOICE_HINTS.mayWrite, bot.mayWrite, (to) =>
					ChoicesMessage.Toggled({ choice: "mayWrite", to }),
				),
				mode !== undefined &&
					// its pick is as wide as its longest name: on a phone it goes under the words
					h.div.attrs(sx(settings.row, settings.person)).children(
						h.div
							.attrs(sx(settings.rowText, settings.personText))
							.children(
								h.span.attrs(sx(settings.label)).children("How it asks"),
								h.span.attrs(sx(settings.hint, settings.hintWrap)).children(MODES[mode].means),
								note !== null &&
									h.span.attrs(sx(settings.hint, settings.hintWrap, styles.now)).children(note),
							),
						Select(h, { size: "sm", style: styles.mode })
							.attrs({ "aria-label": "How it asks" })
							.value(mode)
							.on("change", ({ value }) =>
								Schema.is(BotMode)(value) ? ChoicesMessage.PickedMode({ mode: value }) : undefined,
							)
							.children(
								BotMode.literals.map((each) =>
									h.option
										.key(each)
										.attrs({ value: each, selected: each === mode ? "" : undefined })
										.children(MODES[each].name),
								),
							),
					),
				hosted !== undefined &&
					BotTool.literals.map((tool) =>
						choice(
							tool,
							TOOLS[tool].name,
							hosted.engine === null ? TOOLS[tool].means : TOOLS_THERE[tool],
							!hosted.toolsOff.includes(tool),
							(to) => ChoicesMessage.SwitchedTool({ tool, to }),
						),
					),
				hosted !== undefined &&
					choice("pictures", "Make pictures", PICTURES, hosted.pictures, (to) =>
						ChoicesMessage.SwitchedPictures({ to }),
					),
				hosted !== undefined &&
					choice(
						"mayManage",
						"Let it set up your other bots",
						mode === undefined || mode === "free"
							? MANAGES
							: `It can't now: How it asks is "${MODES[mode].name}". ${MANAGES}`,
						hosted.mayManage,
						(to) => ChoicesMessage.SwitchedManage({ to }),
					),
			),
		)
	},
})
