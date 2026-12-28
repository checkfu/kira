import type { LinksListed } from "@kira/wire/LinksApi"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, expect, it } from "vitest"
import { LookingProvider } from "../src/Looking.ts"
import {
	AllowPublicLinks,
	LinkHidesOf,
	MakePublicLink,
	PublicLinksOf,
	RefreshPublicLink,
	TurnOffPublicLink,
} from "../src/PublicLinks.ts"
import { ShareMenu } from "../src/ShareMenu.ts"
import { PublicLinks } from "../src/settings/PublicLinks.ts"
import { BEA, beaIsMember, world } from "./world.ts"

const CY = "cy@example.com"
const ADDRESS = `https://door.example/s/${"a".repeat(64)}`
const link = (id: string, item = "d1", title: string | null = "Landing") => ({
	id,
	item: { kind: "design" as const, id: item },
	title,
	version: null,
	madeBy: BEA,
	madeAt: 1,
	expiresAt: null,
	openedAt: null,
	keptAt: null,
})
const kira = (
	listed: LinksListed,
	seed: Parameters<typeof world>[0] = () => undefined,
	hides: ReadonlyArray<string> = [],
) => {
	const asked: Array<string> = []
	let there = listed
	const layer = Layer.mergeAll(
		PublicLinksOf.toLayer(Effect.succeed(() => Effect.sync(() => there))),
		LinkHidesOf.toLayer(
			Effect.succeed(({ version }) =>
				Effect.succeed({ lines: hides, digest: `h${version ?? "now"}` }),
			),
		),
		MakePublicLink.toLayer(
			Effect.succeed(({ item, days, version, confirmed, keys }) =>
				Effect.sync(() => {
					asked.push(
						`make ${item.id} ${days}${version === null ? "" : ` at ${version}`}${confirmed === null ? "" : ` with ${confirmed}`}${keys === null ? "" : ` keys ${keys}`}`,
					)
					there = { ...there, links: [{ ...link("new", item.id), version }, ...there.links] }
					return ADDRESS
				}),
			),
		),
		RefreshPublicLink.toLayer(
			Effect.succeed(({ id, confirmed, keys }) =>
				Effect.sync(() => {
					asked.push(
						`refresh ${id}${confirmed === null ? "" : ` with ${confirmed}`}${keys === null ? "" : ` keys ${keys}`}`,
					)
				}),
			),
		),
		TurnOffPublicLink.toLayer(
			Effect.succeed(({ id }) =>
				Effect.sync(() => {
					asked.push(`off ${id}`)
					there = { ...there, links: there.links.filter((each) => each.id !== id) }
				}),
			),
		),
		AllowPublicLinks.toLayer(
			Effect.succeed(({ on }) =>
				Effect.sync(() => {
					asked.push(`allow ${on}`)
					there = { ...there, on }
				}),
			),
		),
	).pipe(Layer.provideMerge(world(seed).layer))
	return { asked, layer }
}
const share = {
	rows: [{ value: "file", label: "Copy link to file", disabled: false }],
	outside: { kind: "design" as const, id: "d1" },
}
const button = (name: string) => HtmlLocator.role("button", { name })
const OUTSIDE = HtmlLocator.role("menuitem", { name: "Anyone with the link can view…" })

describe("sharing with people who aren't members", () => {
	it("is offered only where the kind can be shared so", async () => {
		const { layer } = kira({ on: true, offers: [], links: [] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ShareMenu, share)
			yield* page.click(button("Share"))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Copy link to file" })).toExist()
			yield* page.expect(OUTSIDE).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("makes a link that ends when it was told to, shows it once, and turns it off", async () => {
		const { asked, layer } = kira({ on: true, offers: ["design"], links: [link("other", "d2")] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ShareMenu, share)
			yield* page.click(button("Share"))
			yield* page.click(OUTSIDE)
			// a link to another design is not said here
			yield* page.expect(button("Turn off Public link")).toBeAbsent()
			yield* page.click(HtmlLocator.role("radio", { name: "In a week" }))
			yield* page.click(button("Make a link"))
			const address = HtmlLocator.role("textbox", { name: "Public link" })
			yield* page.expect(address).toHaveValue(ADDRESS)
			yield* page.expect(Locator.text("Copy it now", { exact: false })).toExist()
			yield* page.click(button("Done"))
			yield* page.click(button("Share"))
			yield* page.click(OUTSIDE)
			yield* page.expect(address).toBeAbsent()
			yield* page.click(button("Turn off Public link"))
			yield* page.expect(button("Turn off Public link")).toBeAbsent()
			expect(asked).toEqual(["make d1 7", "off new"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("can stay at a labelled version, and is marked on the page while it opens", async () => {
		const { asked, layer } = kira({ on: true, offers: ["design"], links: [link("other", "d2")] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ShareMenu, {
				...share,
				versions: [{ value: "7", label: "Shown on Tuesday" }],
			})
			yield* page.expect(button("Public")).toBeAbsent()
			yield* page.click(button("Share"))
			yield* page.click(OUTSIDE)
			yield* page.change(HtmlLocator.role("combobox", { name: "Shows" }), "7")
			yield* page.click(button("Make a link"))
			yield* page.click(button("Done"))
			yield* page.click(button("Public"))
			yield* page.click(button("Turn off Public link, Shown on Tuesday"))
			yield* page.expect(button("Public")).toBeAbsent()
			expect(asked).toEqual(["make d1 null at 7", "off new"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is a button by itself where there is nothing else to copy, once the kinds are known", async () => {
		const { layer } = kira({ on: true, offers: ["doc"], links: [] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ShareMenu, {
				rows: [],
				outside: { kind: "doc" as const, id: "doc_a" },
			})
			yield* page.click(button("Share"))
			yield* page.expect(button("Make a link")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("sends the reader’s calendar when making and updating a doc link", async () => {
		const item = { kind: "doc" as const, id: "doc_a" }
		const copied = { ...link("copy"), item, keptAt: 1 }
		const { layer } = kira({ on: true, offers: ["doc"], links: [copied] })
		const sent: Array<unknown> = []
		const http = HttpClient.make((request) =>
			Effect.sync(() => {
				if (request.body._tag === "Uint8Array") {
					sent.push(JSON.parse(new TextDecoder().decode(request.body.body)))
				}
				return HttpClientResponse.fromWeb(request, Response.json({ address: ADDRESS }))
			}),
		).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
		const sharing = Layer.fresh(Layer.merge(MakePublicLink.layer, RefreshPublicLink.layer)).pipe(
			Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ShareMenu, { rows: [], outside: item })
			yield* page.click(button("Public"))
			yield* page.click(button("Update Public link"))
			yield* page.click(button("Make another link"))
			const chartTime = {
				offset: -new Date().getTimezoneOffset() || 0,
				zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			}
			expect(sent).toMatchObject([{ chartTime }, { item, chartTime }])
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, sharing)), Effect.runPromise)
	})

	it("shows a doc as it was until it is updated, and its doubtful charts only when told to", async () => {
		const copied = {
			...link("copy", "doc_a", "Status"),
			item: { kind: "doc" as const, id: "doc_a" },
			keptAt: 1,
		}
		const { asked, layer } = kira({ on: true, offers: ["design", "doc"], links: [copied] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ShareMenu, {
				rows: [],
				outside: copied.item,
				doubt: { confirms: "d9", words: "Show its charts too." },
			})
			yield* page.click(button("Public"))
			yield* page.click(button("Update Public link"))
			yield* page.click(HtmlLocator.role("checkbox", { name: "Show its charts too." }))
			yield* page.click(button("Update Public link"))
			yield* page.click(button("Make another link"))
			expect(asked).toEqual(["refresh copy", "refresh copy with d9", "make doc_a null with d9"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("asks before it shares a doc with what looks like a key, and doesn't repeat the key", async () => {
		const { asked, layer } = kira({ on: true, offers: ["doc"], links: [] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ShareMenu, {
				rows: [],
				outside: { kind: "doc" as const, id: "doc_a" },
				words: { title: "Status", text: "Payments: sk_test_madeup0123456789", digest: "d9" },
			})
			yield* page.click(button("Share"))
			yield* page.click(
				HtmlLocator.role("checkbox", {
					name: "Share it with what looks like a key or a password in it: “Payments: …”.",
				}),
			)
			yield* page.click(button("Make a link"))
			expect(asked).toEqual(["make doc_a null keys d9"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says which line of a design guests see without its key, and shows it once told to", async () => {
		const { asked, layer } = kira(
			{ on: true, offers: ["design"], links: [link("one")] },
			() => undefined,
			["Payments: …", "Mail: …"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ShareMenu, {
				...share,
				versions: [{ value: "7", label: "Shown on Tuesday" }],
			})
			yield* page.click(button("Public"))
			const show = HtmlLocator.role("checkbox", {
				name: "Show what looks like a key or a password in it: “Payments: …” and 1 more. Guests see “…” there unless this is ticked when you make or update a link.",
			})
			yield* page.click(show)
			yield* page.click(button("Update Public link"))
			// a yes to the design as it is now is none to a version of it, nor is this link at that version
			yield* page.change(HtmlLocator.role("combobox", { name: "Shows" }), "7")
			yield* page.expect(button("Update Public link")).toBeAbsent()
			yield* page.click(button("Make another link"))
			expect(asked).toEqual(["refresh one keys hnow", "make d1 null at 7"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows a design's hidden lines as they are now when it changed under the box, and asks again", async () => {
		const LOOK = "This changed since you looked at the key in it. Look again."
		const { layer } = kira({ on: true, offers: ["design"], links: [link("one")] })
		let drawn = 1
		const asked: Array<string> = []
		const answer = (keys: string | null) =>
			Effect.suspend(() => {
				asked.push(keys ?? "none")
				return keys === null || keys === `h${drawn}` ? Effect.succeed(ADDRESS) : Effect.fail(LOOK)
			})
		const changing = Layer.mergeAll(
			layer,
			LinkHidesOf.toLayer(
				Effect.succeed(() =>
					Effect.sync(() => ({ lines: [`Key ${drawn}: …`], digest: `h${drawn}` })),
				),
			),
			MakePublicLink.toLayer(Effect.succeed(({ keys }) => answer(keys))),
			RefreshPublicLink.toLayer(Effect.succeed(({ keys }) => answer(keys))),
		)
		const box = (line: number) =>
			HtmlLocator.role("checkbox", {
				name: `Show what looks like a key or a password in it: “Key ${line}: …”. Guests see “…” there unless this is ticked when you make or update a link.`,
			})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ShareMenu, share)
			yield* page.click(button("Public"))
			for (const press of ["Update Public link", "Make another link"]) {
				yield* page.click(box(drawn))
				drawn += 1
				yield* page.click(button(press))
				yield* page.expect(Locator.text(LOOK)).toExist()
				yield* page.expect(box(drawn)).toBeChecked(false)
			}
			yield* page.click(box(drawn))
			yield* page.click(button("Make another link"))
			yield* page.expect(HtmlLocator.role("textbox", { name: "Public link" })).toHaveValue(ADDRESS)
			expect(asked).toEqual(["h1", "h2", "h3"])
		}).pipe(Effect.scoped, Effect.provide(changing), Effect.runPromise)
	})

	it("offers no update of a design's link where nothing is hidden: it shows the design as it is", async () => {
		const { layer } = kira({ on: true, offers: ["design"], links: [link("one")] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ShareMenu, share)
			yield* page.click(button("Public"))
			yield* page.expect(button("Turn off Public link")).toExist()
			yield* page.expect(button("Update Public link")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("checkbox")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("asks nothing of a doc with no key in it", async () => {
		const { layer } = kira({ on: true, offers: ["doc"], links: [] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ShareMenu, {
				rows: [],
				outside: { kind: "doc" as const, id: "doc_a" },
				words: { title: "Status", text: "Shipped 3 of 4 on 2026-12-25.", digest: "d9" },
			})
			yield* page.click(button("Share"))
			yield* page.expect(button("Make a link")).toExist()
			yield* page.expect(HtmlLocator.role("checkbox")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("can't be done where the workspace turned it off, which it says", async () => {
		const { layer } = kira({ on: false, offers: ["design"], links: [] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ShareMenu, share)
			yield* page.click(button("Share"))
			yield* page.click(OUTSIDE)
			yield* page.expect(Locator.text("turned off for this workspace", { exact: false })).toExist()
			yield* page.expect(button("Make a link")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

/** Share, where the page knows whether its reader may only look. */
const Shared = Html.component({
	name: "Shared",
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ None: {} }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LookingProvider(h, {
			key: "looking",
			view: () =>
				ShareMenu(h, {
					key: "share",
					props: { ...share, doubt: { confirms: "d9", words: "Show its charts too." } },
				}),
		}),
})

describe("a viewer", () => {
	it("sees that a design is public, and is offered nothing they would be refused", async () => {
		const { layer } = kira({ on: true, offers: ["design"], links: [link("one")] }, (board) => {
			board.people.join(CY, "Cy", person(CY, 2), true)
			board.people.setRole(CY, "owner", person(BEA, 3))
			board.people.setRole(BEA, "viewer", person(CY, 4))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shared, {})
			yield* page.click(button("Share"))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Copy link to file" })).toExist()
			yield* page.expect(OUTSIDE).toBeAbsent()
			yield* page.click(button("Public"))
			yield* page.expect(Locator.text("Made by", { exact: false })).toExist()
			yield* page.expect(button("Turn off Public link")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("checkbox")).toBeAbsent()
			yield* page.expect(button("Make another link")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("public links in Settings", () => {
	it("are all listed, each turned off from here, and all stopped by one switch", async () => {
		const { asked, layer } = kira({
			on: true,
			offers: ["design"],
			links: [link("one"), link("two", "d2", null)],
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PublicLinks, {})
			yield* page.click(button("Turn off Landing"))
			yield* page.expect(button("Turn off Landing")).toBeAbsent()
			yield* page.expect(button("Turn off A design that is gone")).toExist()
			const allow = HtmlLocator.role("switch", { name: "Allow public links" })
			yield* page.click(allow)
			yield* page.expect(allow).toHaveAttribute("aria-checked", "false")
			expect(asked).toEqual(["off one", "allow false"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("say who can stop them all, to a member who can't", async () => {
		const { layer } = kira({ on: true, offers: ["design"], links: [link("one")] }, beaIsMember)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PublicLinks, {})
			yield* page
				.expect(HtmlLocator.role("switch", { name: "Allow public links" }))
				.toHaveAttribute("disabled")
			yield* page
				.expect(Locator.text("Only an admin can do that. Ask Ada.", { exact: false }))
				.toExist()
			yield* page.expect(button("Turn off Landing")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("are not mentioned where nothing can be shared", async () => {
		const { layer } = kira({ on: true, offers: [], links: [] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(PublicLinks, {})
			yield* page.expect(Locator.text("Public links")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
