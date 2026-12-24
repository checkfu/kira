import type { BotAtWork } from "@kira/board/AtWork"
import { Effect, Schema } from "effect"
import { AppCommand } from "../AppCommand.ts"
import { personaColor } from "../ui/uicontext/components/persona.stylex.ts"
import { faceOf } from "../bots/Face.ts"
import type { Layer } from "./StageTypes.ts"

// Bots at work on the design that is open: each stands beside the people here and on the label of
// the frame it is in, and what it just changed is ringed for a moment. A bot is at work from a
// change of its own until it says it is done, or until it has changed nothing for a while.

/** A bot at work, by its last change. */
export const AtWork = Schema.Struct({
	bot: Schema.String,
	name: Schema.String,
	mark: Schema.String,
	/** the layers it changed last that were named: where it is */
	layers: Schema.Array(Schema.String),
	/** whether they are ringed still */
	fresh: Schema.Boolean,
	/** counts its changes, so a wait begun for one does not end a later one */
	count: Schema.Int,
})
export type AtWork = typeof AtWork.Type

/** How long what a bot changed stays ringed: long enough to be read and drawn, then gone. */
export const RINGED_MS = 2500

/** The bots at work once one has changed something, or said it is done. */
export const heard = (
	working: ReadonlyArray<AtWork>,
	said: Pick<BotAtWork, "bot" | "name" | "mark" | "layers" | "done">,
): ReadonlyArray<AtWork> => {
	const others = working.filter((each) => each.bot !== said.bot)
	if (said.done) {
		return others
	}
	const before = working.find((each) => each.bot === said.bot)
	const { bot, name, mark } = said
	return [
		...others,
		{
			bot,
			name,
			mark,
			// a change of a token or a page names no layer: the bot is still where it was
			layers: said.layers.length === 0 ? (before?.layers ?? []) : said.layers,
			fresh: said.layers.length > 0,
			count: (before?.count ?? 0) + 1,
		},
	]
}

/** The bots at work once a wait is over: one that changed nothing since is ringed or here no more. */
export const waited = (
	working: ReadonlyArray<AtWork>,
	over: { readonly bot: string; readonly count: number; readonly quiet: boolean },
): ReadonlyArray<AtWork> =>
	working.flatMap((each) =>
		each.bot !== over.bot || each.count !== over.count
			? [each]
			: over.quiet
				? []
				: [{ ...each, fresh: false }],
	)

/** A bot's face, in the shape `BotFace` takes. */
export const facing = ({ bot, mark }: Pick<AtWork, "bot" | "mark">) => ({ id: bot, emoji: mark })

/** The color of a bot's face, for the ring around what it changed. */
export const colorOf = (bot: Pick<AtWork, "bot" | "mark">): string =>
	String(personaColor[faceOf(facing(bot)).color])

/** The bots at work in each top frame, by the frame's id. */
export const inFrames = (
	working: ReadonlyArray<AtWork>,
	layers: ReadonlyArray<Layer>,
): ReadonlyMap<string, ReadonlyArray<AtWork>> => {
	const found = new Map<string, ReadonlyArray<AtWork>>()
	for (const each of working) {
		for (const top of new Set(each.layers.flatMap((layer) => topOf(layers, layer) ?? []))) {
			found.set(top, [...(found.get(top) ?? []), each])
		}
	}
	return found
}

/** The top frame a bot is in: that of the layer it changed last, of those read here. */
export const workingIn = (bot: AtWork, layers: ReadonlyArray<Layer>): Layer | undefined => {
	const top = bot.layers.flatMap((layer) => topOf(layers, layer) ?? []).at(-1)
	return layers.find((layer) => layer.id === top)
}

/** The top frame a layer is in, or itself when it is one; none for a layer not read yet. */
const topOf = (layers: ReadonlyArray<Layer>, id: string): string | undefined => {
	const byId = new Map(layers.map((layer) => [layer.id, layer]))
	let at = byId.get(id)
	for (let step = 0; at !== undefined && step < layers.length; step++) {
		if (at.parent === null) {
			return at.id
		}
		at = byId.get(at.parent)
	}
	return undefined
}

/** The layers ringed now, each with its bot's color; none for who asked for less motion. */
export const ringed = (
	working: ReadonlyArray<AtWork>,
	calm: boolean,
): ReadonlyMap<string, string> =>
	new Map(
		calm
			? []
			: working.flatMap((each) =>
					each.fresh ? each.layers.map((layer) => [layer, colorOf(each)] as const) : [],
				),
	)

// ---- Less of it, for who wants that -----------------------------------------------------------

const KEY = "design-calm-bots"

/** Reads whether this person wants bots at work shown without motion. A browser that refuses storage: no. */
export const readCalmBots = Effect.sync(() => {
	try {
		return localStorage.getItem(KEY) === "on"
	} catch {
		return false
	}
})

/** Keeps the choice for every design opened in this browser. */
export const KeepCalmBots = AppCommand.make(
	"design/KeepCalmBots",
	{ args: { on: Schema.Boolean } },
	({ on }) =>
		Effect.sync(() => {
			try {
				if (on) {
					localStorage.setItem(KEY, "on")
				} else {
					localStorage.removeItem(KEY)
				}
			} catch {
				// private browsing: the choice holds on this page
			}
		}),
)
