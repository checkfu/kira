import { Effect, Schema } from "effect"
import { AppCommand } from "../AppCommand.ts"
import { PageRead } from "./StyledPage.ts"

// A React component's source, pasted: read here as the layers it draws (board/CanvasJsx.ts), and
// never run. What reads it is loaded the first time there is some.

const STARTS =
	/^\s*(?:(?:\/\*(?:[^*]|\*(?!\/))*\*\/|\/\/[^\n]*|["']use client["'];?)\s*)*(?:import\s|export\s|return\s|function\s+[A-Z]|(?:const|let)\s+[A-Z]|interface\s|type\s+[A-Z]|<[A-Za-z>])/u
const ELEMENT = /<(?:[A-Za-z][\w.]*[\s/>]|>)/u
/** What only JSX has: a class by that name, an attribute in braces, or a function that returns tags. */
const ONLY_JSX =
	/\sclassName=|\s[A-Za-z]+=\{|(?:return|=>)\s*\(?\s*<[A-Za-z>]|<[A-Z][\w.]*[\s/>]|>\s*\{[^{}]+\}\s*</u

/** Whether words are a component's source, or some JSX, and not HTML or prose about it. */
export const isCode = (text: string): boolean =>
	STARTS.test(text) &&
	ELEMENT.test(text) &&
	ONLY_JSX.test(text) &&
	!/<(?:html|body)[\s>]|\s(?:class|data-layer)=["']/iu.test(text)

/** Reads a component's source, or says which line of it could not be. */
export const ReadCode = AppCommand.make(
	"design/ReadCode",
	{ args: { code: Schema.String, tokens: Schema.Array(Schema.String) } },
	({ code, tokens }) =>
		Effect.tryPromise({
			try: () => import("@kira/board/CanvasJsx"),
			catch: () => "unloaded" as const,
		}).pipe(
			Effect.map(({ readJsx }) => {
				const read = readJsx(code, { tokens, origin: location.origin })
				return "line" in read
					? PageRead.Unread({ reason: `That code couldn't be read: see its line ${read.line}.` })
					: read.html === ""
						? PageRead.Unread({ reason: "Nothing in that code is drawn." })
						: PageRead.Resolved({ html: read.html, left: [...read.left], whole: read.whole })
			}),
			Effect.orElseSucceed(() =>
				PageRead.Unread({ reason: "What reads code couldn't be loaded. Try again." }),
			),
		),
)
