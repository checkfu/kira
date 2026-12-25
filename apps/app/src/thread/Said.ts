import * as stylex from "@stylexjs/stylex"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { withCodeChips } from "../CodeChips.ts"
import { linkTo, messageLink, withLinks } from "../KeyLinks.ts"
import { isBot, mentionRuns } from "../Mentions.ts"
import type {
	BotChatsMine,
	HostedBots,
	HostedBotsShared,
	Machines,
	TeamCodeSessions,
} from "../Kira.ts"
import { NamedBotFace } from "../bots/NamedFace.ts"
import { Prose, proseViews, withPicture } from "../ui/uicontext/components/Prose.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

// A message as its thread shows it: its Markdown drawn as elements (lists, bold, code, links,
// quotes), each line break kept as typed, a mention as the person's name, an issue's key and a
// Code session's address as links. A mention is stored as an address, which Markdown would read as
// a mail link: each is set aside as a mark the parser leaves alone, and drawn back in its place.
//
// What anyone writes here, an outside agent too, never becomes markup or a fetch: raw HTML reads
// as text, a link goes only to a page here or on the web (what KeyLinks allows any message), and
// an image never loads from elsewhere: it is a link to the picture, in its words.

/** A set-aside mention: its place among the message's mentions, between two private-use letters. */
const MARK = /\uE000(\d+)\uE001/u
const MARKS = /\uE000(\d+)\uE001/gu

const styles = stylex.create({
	// a message reads at the conversation's size and rhythm, not prose's
	said: { fontSize: "inherit", lineHeight: "inherit" },
	// a line break is kept as typed, and a line runs the message's whole width
	line: { margin: 0, whiteSpace: "pre-wrap" },
	mention: {
		paddingInline: 3,
		borderRadius: 4,
		color: color.accent,
		backgroundColor: `color-mix(in srgb, ${color.accent} 12%, transparent)`,
		fontWeight: 500,
	},
})

/** What a message reads as it is drawn: the sessions, machines and bots it names. */
type SaidReads = Machines | TeamCodeSessions | HostedBots | HostedBotsShared | BotChatsMine

interface Speaker {
	readonly email: string
	readonly name: string
}

/** The stored message with each mention of a known person set aside, and those mentions in order. */
export const setAside = (body: string, people: ReadonlyArray<Speaker>, broadcasts = false) => {
	const runs = mentionRuns(body, people, broadcasts)
	const mentions = runs.flatMap((run) => (run._tag === "Mention" ? [run] : []))
	let at = -1
	const text = runs
		.map((run) => {
			if (run._tag !== "Mention") {
				return run.text
			}
			at += 1
			return `\uE000${at}\uE001`
		})
		.join("")
	return { text, mentions }
}

export const Said = <M>(
	h: Html.H<M>,
	body: string,
	options: {
		readonly people: ReadonlyArray<Speaker>
		/** names the chips the message draws, unique on the page */
		readonly key: string
		/** the workspace's issue prefixes, now and before, for its keys as links (`keyPrefixes`) */
		readonly prefixes: ReadonlyArray<string>
		/** in a channel, "@channel" and "@here" are drawn as mentions */
		readonly broadcasts?: boolean
	},
) => {
	const { text, mentions } = setAside(body, options.people, options.broadcasts === true)
	let piece = 0
	let faces = 0
	const words = (value: string) =>
		value.split(MARK).flatMap((part, at): ReadonlyArray<View.Content<M, SaidReads>> => {
			if (at % 2 === 1) {
				const mention = mentions[Number(part)]
				return mention === undefined
					? []
					: [
							h.span.attrs({ title: mention.email, ...sx(styles.mention) }).children(
								isBot(mention.email) &&
									NamedBotFace(h, {
										key: `${options.key}:face:${(faces += 1)}`,
										props: { bot: mention.email },
									}),
								`@${mention.name}`,
							),
						]
			}
			if (part === "") {
				return []
			}
			piece += 1
			// a Code session's or machine's address draws as a chip with its state
			return [
				h.span.children(
					...withCodeChips(h, part, `${options.key}:${piece}`, (each) =>
						withLinks(h, each, options.prefixes),
					),
				),
			]
		})
	// inside code a mention reads as its name, in the code's own letters
	const named = (value: string): string =>
		value.replaceAll(MARKS, (_, at: string) => {
			const mention = mentions[Number(at)]
			return mention === undefined ? "" : `@${mention.name}`
		})
	const pictureShown = (image: { readonly alt: string; readonly url: string }) =>
		named(image.alt) || image.url
	const own = proseViews<M, SaidReads>()
	return Prose<M, SaidReads>(h, text, {
		style: styles.said,
		views: {
			Paragraph: (_h, _paragraph, content) =>
				h.p.attrs({ dir: "auto", ...sx(styles.line) }).children(...content),
			Text: (_h, node) => h.span.children(...words(node.value)),
			InlineCode: (_h, code) =>
				own.InlineCode?.(h, { ...code, value: named(code.value) }) ??
				h.code.children(named(code.value)),
			CodeBlock: (_h, block, at) =>
				own.CodeBlock?.(h, { ...block, value: named(block.value) }, at) ??
				h.pre.children(named(block.value)),
			// a link goes where a message's links may, and no further: anything else stays its words
			Link: (_h, link, content) => {
				const [only] = link.content
				// an address on its own is drawn as a link by the words it is (`withLinks`), or as a chip
				if (link.content.length === 1 && only?._tag === "Text" && only.value === link.url) {
					return h.span.children(...content)
				}
				const to = linkTo(link.url)
				// a key or an address in a link's own words is no link of its own: one inside the other
				// is heard twice, and a press on it goes to either
				return to === undefined
					? h.span.children(...content)
					: messageLink(
							h,
							to,
							...link.content.map((each, at) =>
								each._tag === "Text"
									? named(each.value)
									: // a picture in a link is its words: neither a link nor a button in a link
										each._tag === "Image"
										? pictureShown(each)
										: (content[at] ?? ""),
							),
						)
			},
			// a picture never loads from elsewhere by itself: it is a link to it, and a button that shows it
			Image: (_h, image) => {
				const to = linkTo(image.url)
				const shown = pictureShown(image)
				return to === undefined
					? h.span.children(shown)
					: withPicture(h, messageLink(h, to, shown), { alt: named(image.alt), url: image.url })
			},
		},
	})
}
