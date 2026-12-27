import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import { Api } from "@kira/board/Api"
import { person } from "@kira/board/Values"
import type { PushListed } from "@kira/wire/PushApi"
import { Effect, Layer, Schema } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PushOf, ReadDevice, TurnOffDevice, TurnOnDevice } from "../src/DeviceNotices.ts"
import type { DeviceStands } from "../src/DeviceNotices.ts"
import { nameOfDevice } from "../src/DeviceSubscription.ts"
import { approvalHref, channelHref, codeSessionHref } from "../src/routes.ts"
import { Notifications } from "../src/settings/Notifications.ts"
import { BEA, world } from "./world.ts"

// Notices on a person's devices while kira is closed: how Settings turns them on, and what the file
// the browser runs then (public/push.js) does with what the server sends.

const MAC =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 Safari/537.36"
const PHONE =
	"Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1"

/** Settings over a browser and a server of the test's own, and what was asked of them. */
const settings = (stands: DeviceStands, listed: PushListed, permitted?: () => void) => {
	const { board, layer: workspace } = world()
	const asked: Array<string> = []
	let device = stands
	let there = listed
	const layer = Layer.mergeAll(
		PushOf.toLayer(Effect.succeed(() => Effect.sync(() => there))),
		ReadDevice.toLayer(Effect.succeed(() => Effect.sync(() => device))),
		TurnOnDevice.toLayer(
			Effect.succeed(({ details }) =>
				Effect.sync(() => {
					permitted?.()
					asked.push(details ? "on, with words" : "on")
					device = { ...device, id: "here" }
					there = {
						...there,
						devices: [
							...there.devices.filter(({ id }) => id !== "here"),
							{ id: "here", label: "Chrome on Mac", details, madeAt: 1 },
						],
					}
					return device
				}),
			),
		),
		TurnOffDevice.toLayer(
			Effect.succeed(({ id }) =>
				Effect.sync(() => {
					asked.push(`off ${id}`)
					device = device.id === id ? { ...device, id: null } : device
					there = { ...there, devices: there.devices.filter((each) => each.id !== id) }
					return device
				}),
			),
		),
	).pipe(Layer.provideMerge(workspace))
	return { asked, board, layer }
}
const OPEN: DeviceStands = { id: null, inTheWay: null }
const browser = HtmlLocator.role("switch", { name: "Browser notices" })
const closed = HtmlLocator.role("switch", { name: "When kira is closed" })
const words = HtmlLocator.role("switch", { name: "Say what it is about" })

describe("notices while kira is closed, in Settings", () => {
	afterEach(() => vi.unstubAllGlobals())

	it.each([true, false])(
		"shows the saved browser choice (%s) once this device grants permission",
		async (enabled) => {
			const notices = { permission: "default" }
			vi.stubGlobal("Notification", notices)
			const { board, layer } = settings(OPEN, { publicKey: "key", devices: [] }, () => {
				notices.permission = "granted"
			})
			board.notices.setSettings({ browser: enabled }, person(BEA, 2))
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Notifications, {})
				yield* page.expect(browser).toHaveAttribute("aria-checked", "false")
				yield* page.click(closed)
				yield* page.expect(closed).toHaveAttribute("aria-checked", "true")
				yield* page.expect(browser).toHaveAttribute("aria-checked", String(enabled))
				expect(board.notices.settings(BEA).browser).toBe(enabled)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		},
	)

	const prompting = (answer: NotificationPermission) => {
		const notices = {
			permission: "default",
			requestPermission: async () => {
				notices.permission = answer
				return answer
			},
		}
		vi.stubGlobal("Notification", notices)
		vi.stubGlobal("window", { Notification: notices, PushManager: {} })
		vi.stubGlobal("navigator", {
			serviceWorker: {
				getRegistration: async () => undefined,
				register: async () => {
					throw new Error("Offline")
				},
			},
		})
		return PushOf.toLayer(
			Effect.succeed(() => Effect.succeed({ publicKey: "key", devices: [] })),
		).pipe(Layer.provideMerge(world().layer))
	}

	it("reflects a grant even if registering this device then fails", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Notifications, {})
			yield* page.click(closed)
			yield* page
				.expect(Locator.text("This browser wouldn't turn notices on.", { exact: false }))
				.toExist()
			yield* page.expect(closed).toHaveAttribute("aria-checked", "false")
			yield* page.expect(browser).toHaveAttribute("aria-checked", "true")
		}).pipe(Effect.scoped, Effect.provide(prompting("granted")), Effect.runPromise)
	})

	it("disables device notices when the browser prompt blocks them", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Notifications, {})
			yield* page.click(browser)
			yield* page.expect(browser).toHaveAttribute("aria-checked", "false")
			yield* page.expect(closed).toHaveAttribute("disabled", "")
		}).pipe(Effect.scoped, Effect.provide(prompting("denied")), Effect.runPromise)
	})

	it("are off until turned on, then say no words until that is turned on too", async () => {
		const { asked, layer } = settings(OPEN, { publicKey: "key", devices: [] })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Notifications, {})
			yield* page.expect(closed).toHaveAttribute("aria-checked", "false")
			yield* page.expect(words).toBeAbsent()
			yield* page.click(closed)
			yield* page.expect(closed).toHaveAttribute("aria-checked", "true")
			yield* page.expect(words).toHaveAttribute("aria-checked", "false")
			yield* page.click(words)
			yield* page.expect(words).toHaveAttribute("aria-checked", "true")
			yield* page.click(closed)
			yield* page.expect(words).toBeAbsent()
			expect(asked).toEqual(["on", "on, with words", "off here"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("list the person's other devices, each turned off from here", async () => {
		const { asked, layer } = settings(OPEN, {
			publicKey: "key",
			devices: [{ id: "phone", label: "Safari on iPhone", details: false, madeAt: 1 }],
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Notifications, {})
			yield* page.click(HtmlLocator.role("button", { name: "Turn off Safari on iPhone" }))
			yield* page.expect(Locator.text("Your other devices")).toBeAbsent()
			expect(asked).toEqual(["off phone"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("say what is in the way: the Home Screen, a browser that blocks them, a deployment with no key", async () => {
		const says = (stands: DeviceStands, publicKey: string | null, text: string) => {
			const { layer } = settings(stands, { publicKey, devices: [] })
			return Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Notifications, {})
				yield* page.expect(Locator.text(text, { exact: false })).toExist()
				yield* page.expect(closed).toHaveAttribute("disabled", "")
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
		await says({ id: null, inTheWay: "home_screen" }, "key", "Add to Home Screen")
		await says({ id: null, inTheWay: "blocked" }, "key", "This browser blocks notices")
		await says(OPEN, null, "Deploy it again")
	})

	it("name a device as its person knows it", () => {
		expect(nameOfDevice(MAC)).toBe("Chrome on Mac")
		expect(nameOfDevice(PHONE)).toBe("Safari on iPhone")
		expect(nameOfDevice("something else")).toBe("A browser on a device")
	})
})

describe("where a device's notice opens", () => {
	it("is where the app has it", () => {
		const { board } = world(() => undefined)
		const ADA = "ada@example.com"
		board.people.invite(ADA, person(BEA, 1))
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.push.turnOn(
			{ id: "d", endpoint: "e", p256dh: "p", auth: "a", label: "l", details: false },
			person(BEA, 1),
		)
		board.approvals.ask(
			{
				id: "appr_1",
				bot: "agent_1",
				for: BEA,
				day: "2026-12-24",
				why: "Held.",
				held: { command: "IssueArchive", input: "{}", key: "k" },
				shown: "IssueArchive",
			},
			2,
		)
		board.channels.start({ id: "channel_ab", with: [BEA] }, person(ADA, 2), "start")
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "channel_ab", body: "Hello" },
			person(ADA, 3),
			"post",
		)
		const by = person(BEA, 2)
		board.code.host({ id: "h1", title: "h1", project: null, prompt: "h1" }, by, "h", null)
		board.code.attach("h1", "run_h1", by, "a")
		board.code.stood("h1", "working", 3)
		board.code.stood("h1", "waiting", 4)
		const paths = board.push.due(5, () => [])[0]?.show.map(({ path }) => path) ?? []
		expect(paths.toSorted()).toEqual(
			[approvalHref("appr_1"), channelHref("channel_ab", "m1"), codeSessionHref("h1")].toSorted(),
		)
	})
})

/** The file as a browser runs it, over a device of the test's own. */
const device = (answer: () => Response, openPage = false) => {
	const heard = new Map<string, (event: unknown) => void>()
	const shown = new Map<string, { readonly tag: string; readonly title: string }>()
	const log: Array<string> = []
	const sent: Array<{ readonly path: string; readonly body: string }> = []
	const page = {
		focus: () => Promise.resolve(),
		postMessage: ({ open }: { readonly open: string }) => log.push(`page opens ${open}`),
	}
	const self = {
		addEventListener: (name: string, run: (event: unknown) => void) => heard.set(name, run),
		skipWaiting: () => undefined,
		navigator: {
			setAppBadge: (count: number) => log.push(`badge ${count}`),
			clearAppBadge: () => log.push("badge cleared"),
		},
		clients: {
			matchAll: () => Promise.resolve(openPage ? [page] : []),
			openWindow: (path: string) => log.push(`window ${path}`),
		},
		registration: {
			getNotifications: () =>
				Promise.resolve([...shown.keys()].map((tag) => ({ tag, close: () => shown.delete(tag) }))),
			showNotification: (title: string, options: { readonly tag: string }) => {
				shown.set(options.tag, { ...options, title })
				return Promise.resolve()
			},
		},
	}
	runInNewContext(readFileSync(new URL("../public/push.js", import.meta.url), "utf8"), {
		self,
		fetch: (path: string, { body }: { readonly body: string }) => {
			sent.push({ path, body })
			return Promise.resolve(answer())
		},
	})
	const fire = async (
		name: string,
		event: { readonly data: unknown } | { readonly action: string; readonly notification: unknown },
	) => {
		let work: unknown
		heard.get(name)?.({ ...event, waitUntil: (made: unknown) => (work = made) })
		await work
	}
	return {
		shown,
		log,
		sent,
		handles: () => [...heard.keys()],
		push: (said: unknown) => fire("push", { data: { json: () => said } }),
		press: (tag: string, action: string) =>
			fire("notificationclick", {
				action,
				notification: { ...shown.get(tag), close: () => shown.delete(tag) },
			}),
	}
}
const notice = (answers: string | null) => ({
	tag: "approval:appr_1",
	title: "Claude needs your answer",
	body: "",
	path: "/inbox/approval/appr_1",
	answers,
})
const exit = (tag: string) =>
	new Response(`${JSON.stringify({ _tag: "Exit", exit: { _tag: tag } })}\n`)

describe("the file a device runs while kira is closed", () => {
	it("only shows notices and opens pages: it answers no request, so nothing it kept is ever served", () => {
		expect(
			device(() => exit("Success"))
				.handles()
				.toSorted(),
		).toEqual(["activate", "install", "notificationclick", "push"])
	})

	it("shows a notice, counts what waits, and takes down what is over", async () => {
		const phone = device(() => exit("Success"))
		await phone.push({ badge: 2, close: [], notice: notice(null) })
		expect(phone.shown.get("approval:appr_1")).toMatchObject({ actions: [] })
		await phone.push({ badge: 0, close: ["approval:appr_1"] })
		expect(phone.shown.size).toBe(0)
		expect(phone.log).toEqual(["badge 2", "badge cleared"])
	})

	it("opens what it is about, in the page that is open or in a new one", async () => {
		const shut = device(() => exit("Success"))
		await shut.push({ badge: 1, close: [], notice: notice(null) })
		await shut.press("approval:appr_1", "")
		expect(shut.log).toContain("window /inbox/approval/appr_1")
		const open = device(() => exit("Success"), true)
		await open.push({ badge: 1, close: [], notice: notice(null) })
		await open.press("approval:appr_1", "")
		expect(open.log).toContain("page opens /inbox/approval/appr_1")
	})

	it("answers once and never for always, by the call the app itself makes", async () => {
		const phone = device(() => exit("Success"))
		await phone.push({ badge: 1, close: [], notice: notice("appr_1") })
		expect(phone.shown.get("approval:appr_1")).toMatchObject({
			actions: [{ title: "Allow once" }, { title: "Deny" }],
		})
		await phone.press("approval:appr_1", "deny")
		expect(phone.shown.size).toBe(0)
		const [asked] = phone.sent
		const { tag, payload } = Schema.decodeSync(
			Schema.fromJsonString(Schema.Struct({ tag: Schema.String, payload: Schema.Unknown })),
		)(asked?.body.trim() ?? "")
		expect(asked?.path).toBe("/api/rpc")
		expect(Api.requests.has(tag)).toBe(true)
		expect([tag, payload]).toEqual(["ApprovalAnswer", { id: "appr_1", yes: false }])
	})

	it("says so when the answer was not taken: refused, or the sign-in has run out", async () => {
		for (const answer of [() => exit("Failure"), () => new Response("<html>", { status: 403 })]) {
			const phone = device(answer)
			await phone.push({ badge: 1, close: [], notice: notice("appr_1") })
			await phone.press("approval:appr_1", "allow")
			expect(phone.shown.get("approval:appr_1")).toMatchObject({
				body: "That wasn't answered. Open kira to answer it.",
				actions: [],
			})
		}
	})
})
