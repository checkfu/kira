import { unseenWritten } from "@kira/board/Approvals"
import { BotEngine } from "@kira/board/BotEngine"
import type { BotHeld } from "@kira/board/BotHeld"
import { Sites } from "@kira/board/BotSites"
import type { SiteSays } from "@kira/board/BotSites"
import type { BotVersion } from "@kira/board/HostedBots"
import { ToolsOff } from "@kira/board/BotTools"
import { noBotOn } from "@kira/board/MachineArranging"
import type { MachineListed } from "@kira/board/Machines"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { fullMoment } from "../Dates.ts"
import {
	EditHostedBot,
	ForgetBotKeys,
	GetMe,
	HostedBotVersions,
	Machines,
	nameOf,
	People,
	peopleOf,
	settledAs,
} from "../Kira.ts"
import { MachineSetupOf, planWords } from "../MachineSetup.ts"
import { codeMachinesHref } from "../routes.ts"
import { part as settings } from "../settings/parts.ts"
import { namedApart } from "../MachineNames.ts"
import { stillOpen } from "../StillOpen.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { part } from "./parts.ts"

// What runs a bot's conversations with its person: the agent service, or a coding tool on a machine of
// theirs, on the plan they pay for there. A machine is picked, then its tool, and nothing changes until
// the person has read what that means and says so.

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: 8, marginBlockEnd: 16 },
	picks: { display: "flex", flexWrap: "wrap", gap: 8 },
	means: { margin: 0, paddingInlineStart: 18, display: "flex", flexDirection: "column", gap: 4 },
	acts: { display: "flex", flexWrap: "wrap", gap: 8 },
	told: {
		maxHeight: 320,
		overflowY: "auto",
		paddingBlock: space.sm,
		paddingInline: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.control,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		fontSize: font.sm,
	},
})

/** The agent service, among the machines to pick from. */
const SERVICE = ""

/** What it means for a bot to run there, for its person to read before they say so. */
const meansOf = (machine: string, tool: string): ReadonlyArray<string> => [
	`What you say to it, its check-ins and the schedules you or it wrote run on ${machine}, on ${tool}'s own sign-in and plan. kira's monthly limit doesn't count them.`,
	"A conversation it already has on the agent service goes on there, with its check-ins, until you choose Reset conversation.",
	"What anything else starts (a watch, a mention, another bot, a webhook) runs on the agent service, not there.",
	`It asks you before each command and each change to a file, also where you let ${tool} do so without asking for yourself.`,
	`It has none of what you set up for ${tool} on ${machine}: your rules, hooks, skills, notes and tool servers stay yours. A key or a proxy that is only in those settings doesn't reach it either: it needs ${tool} signed in there.`,
	`Its key to kira is kept on ${machine} while a conversation is open there.`,
	"It goes without what the agent service gives it: connected apps, skills, the browser, files you attach and side questions. Once it runs there, you can give it programs of that machine to use.",
	"A time that comes while the machine is away waits an hour, and is then skipped.",
	"It follows the workspace's rules there too, which its admins write.",
]

/** Who else wrote what it is told, since it was last its person's alone; null when nobody did. */
const othersOf = (
	versions: ReadonlyArray<BotVersion>,
	called: (by: string) => string,
): string | null => {
	const [last, ...before] = versions
	const earlier = before.filter((version) => version.byAnother === true)
	const names = new Intl.ListFormat("en").format(new Set(earlier.map(({ by }) => called(by))))
	const words = [
		...(last?.byAnother === true
			? [`${called(last.by)} wrote the last change to it, ${fullMoment(last.at)}.`]
			: []),
		...(earlier[0] === undefined
			? []
			: [
					`${names} changed it earlier, since it was last yours alone: the last time ${fullMoment(earlier[0].at)}.`,
				]),
	]
	return words.length === 0 ? null : `${words.join(" ")} Read it before you go on.`
}

/** How many websites are named before the rest are counted. */
const NAMED_MOST = 5

/**
 * What its person turned off for it or said of a website, each with how far it holds there: the
 * connector refuses what the tool asks before it does (BotHeld.ts), and hears of nothing else.
 */
const heldOf = ({ toolsOff, sites }: BotHeld): ReadonlyArray<string> => {
	const named = (says: SiteSays): string => {
		const hosts = sites.flatMap((site) => (site.says === says ? [site.host] : []))
		const more = hosts.length - NAMED_MOST
		return `${hosts.slice(0, NAMED_MOST).join(", ")}${more > 0 ? ` and ${more} more` : ""}`
	}
	const [blocked, asked] = [named("block"), named("ask")]
	/** what is not refused all the same: a command can do most things, once its person says yes to it */
	const past = toolsOff.includes("computer") ? [] : ["a command you say yes to"]
	const but = (...first: ReadonlyArray<string>): string => {
		const all = [...first, ...past]
		return all.length === 0 ? "" : `, but not ${all.join(", or ")}`
	}
	return [
		...(toolsOff.includes("computer")
			? [
					"You turned off running commands and writing files. There, each one it asks for is refused.",
				]
			: []),
		...(toolsOff.includes("web")
			? [
					`You turned off searching the web. There, each page and search it asks for is refused${but()}.`,
				]
			: []),
		...(toolsOff.includes("browser")
			? ["You turned off its browser. kira gives it none there, but a program you give it may."]
			: []),
		...(blocked === ""
			? []
			: [
					`You blocked ${blocked}. There, a page it asks for by its address is refused${but("a search")}.`,
				]),
		...(asked === ""
			? []
			: [
					`You are asked before it reads ${asked}. There, you may not be for ${["a search", ...past].join(", or ")}.`,
				]),
	]
}

const optionWords = ({ label, online, runsBots }: MachineListed & { readonly label: string }) =>
	`${label}${runsBots === 0 ? " (its connector is too old)" : online ? "" : " (offline)"}`

/** Whether a machine is picked for it, or another tool on the one it has: what its person is to say yes to. */
const isMoving = (
	{ engine }: { readonly engine: BotEngine | null },
	{ machine, tool }: { readonly machine: Option.Option<string>; readonly tool: string | null },
): boolean =>
	(Option.isSome(machine) || tool !== null) &&
	Option.getOrElse(machine, () => engine?.machine ?? SERVICE) !== SERVICE

const EngineMessage = UiSchema.TaggedEnum({
	PickedMachine: { machine: Schema.String },
	PickedTool: { tool: Schema.String },
	Canceled: {},
	Confirmed: { engine: Schema.NullOr(BotEngine) },
	ClickedForget: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
	Forgot: { reason: Schema.NullOr(Schema.String) },
})

export const BotRunsOn = Html.component({
	name: "BotRunsOn",
	props: Schema.Struct({
		bot: Schema.String,
		name: Schema.String,
		shared: Schema.Boolean,
		engine: Schema.NullOr(BotEngine),
		toolsOff: ToolsOff,
		sites: Sites,
	}),
	model: Schema.Struct({
		/** the machine picked and not said yes to yet, or the service; none while nothing is being changed */
		machine: Schema.Option(Schema.String),
		tool: Schema.NullOr(Schema.String),
		busy: Schema.Boolean,
		forgot: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: EngineMessage,
	// a pick is only a pick until it is confirmed: after Back it is read as the board has it
	restore: false,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
		// the tools on the machine it runs on, or the one picked: the machine itself is asked
		setup: {
			query: MachineSetupOf,
			args: ({ props, model }) => {
				const id = Option.getOrElse(model.machine, () => props.engine?.machine ?? SERVICE)
				return id === SERVICE ? undefined : { id }
			},
		},
		people: { query: People, args: () => ({}) },
		// what it is told, read before it is put on a machine
		told: {
			query: HostedBotVersions,
			args: ({ props, model }) => (isMoving(props, model) ? { id: props.bot } : undefined),
		},
	},
}).make({
	init: () => ({ machine: Option.none(), tool: null, busy: false, forgot: false, error: null }),
	update: ($, message) =>
		EngineMessage.match(message, {
			PickedMachine: ({ machine }) =>
				$.model.busy
					? $.model
					: $.evolve({
							machine:
								machine === ($.props.engine?.machine ?? SERVICE)
									? Option.none()
									: Option.some(machine),
							tool: null,
							forgot: false,
							error: null,
						}),
			PickedTool: ({ tool }) =>
				$.model.busy
					? $.model
					: $.evolve({
							// the one it runs with is no change
							tool: Option.isNone($.model.machine) && tool === $.props.engine?.tool ? null : tool,
							forgot: false,
							error: null,
						}),
			Canceled: () =>
				$.model.busy ? $.model : $.evolve({ machine: Option.none(), tool: null, error: null }),
			Confirmed: ({ engine }) =>
				$.model.busy
					? $.model
					: $.evolve({ busy: true, error: null }).run(
							EditHostedBot.make({ id: $.props.bot, edit: { engine } }).pipe(
								settledAs((reason) => EngineMessage.Settled({ reason })),
							),
						),
			ClickedForget: () =>
				$.model.busy
					? $.model
					: $.evolve({ busy: true, forgot: false, error: null }).run(
							ForgetBotKeys.make({ bot: $.props.bot }).pipe(
								settledAs((reason) => EngineMessage.Forgot({ reason })),
							),
						),
			// refused, what was picked stays, to pick another
			Settled: ({ reason }) =>
				reason === null
					? $.evolve({ machine: Option.none(), tool: null, busy: false })
					: $.evolve({ busy: false, error: reason }),
			Forgot: ({ reason }) => $.evolve({ busy: false, forgot: reason === null, error: reason }),
		}),
	view: (h, model) => {
		const { engine, name, shared } = h.props
		const me = Option.getOrUndefined(stillOpen(h.queries.me))?.email
		const listed = Option.getOrUndefined(stillOpen(h.queries.machines))
		if (listed === undefined || me === undefined) {
			return h.div.attrs({ hidden: "" })
		}
		const mine = listed.filter((each) => each.owner === me && each.revokedAt === null)
		if (mine.length === 0 && engine === null) {
			return h.section
				.attrs({ "aria-label": "Where it runs", ...sx(styles.box) })
				.children(
					h.p
						.attrs(sx(part.hint))
						.children(
							"To run it on your own computer, on the model plan you pay for there, ",
							h.a
								.attrs({ href: codeMachinesHref(), ...sx(settings.inlineLink) })
								.children("connect a machine"),
							".",
						),
				)
		}
		const kept = engine?.machine ?? SERVICE
		const picked = Option.getOrElse(model.machine, () => kept)
		const machine = mine.find((each) => each.id === picked)
		const changing = Option.isSome(model.machine) || model.tool !== null
		const setup = Option.getOrUndefined(stillOpen(h.queries.setup))
		const stands = setup?._tag === "Stands" ? setup.arrangement : undefined
		// only those its connector knows to ask first: another would turn the bot away at its first word
		const agents = (stands?.agents ?? []).filter(({ id }) => stands?.forBots?.includes(id) === true)
		// the others, said by name and with why: all of them as one is picked, else the one it runs with
		const cannot =
			stands?.forBots === undefined
				? []
				: stands.agents.filter(
						({ id }) => !agents.some((each) => each.id === id) && (changing || id === engine?.tool),
					)
		// the one picked, else the one it runs with there, else the machine's first
		const wanted = model.tool ?? (Option.isNone(model.machine) ? engine?.tool : undefined)
		const agent = agents.find(({ id }) => id === wanted) ?? agents[0]
		const limits = engine === null || changing ? [] : (stands?.plans[engine.tool] ?? [])
		const disabled = model.busy ? "" : undefined
		// one that could not be read again is not shown as it was before: it may have changed since
		const unread = AsyncResult.isFailure(h.queries.told)
		const told = unread ? undefined : Option.getOrUndefined(stillOpen(h.queries.told))
		const text = told?.[0]?.text ?? ""
		const people = peopleOf(h.queries.people)
		const others = told === undefined ? null : othersOf(told, (by) => nameOf(people, by))
		const held = engine === null || machine === undefined ? [] : heldOf(h.props)
		return h.section.attrs({ "aria-label": "Where it runs", ...sx(styles.box) }).children(
			h.div.attrs(sx(styles.picks)).children(
				FormField(h, { id: "bot-runs-on", label: "Runs on" }, (attrs) =>
					Select(h, { size: "sm" })
						.attrs({ ...attrs, disabled: model.busy || shared ? "" : undefined })
						.value(picked)
						.on("change", ({ value }) => EngineMessage.PickedMachine({ machine: value }))
						.children(
							h.option
								.key("service")
								.attrs({ value: SERVICE, selected: picked === SERVICE ? "" : undefined })
								.children("The agent service"),
							namedApart(mine).map((each) =>
								h.option
									.key(each.id)
									.attrs({
										value: each.id,
										selected: each.id === picked ? "" : undefined,
										disabled: each.runsBots === 0 && each.id !== kept ? "" : undefined,
									})
									.children(optionWords(each)),
							),
							picked !== SERVICE &&
								machine === undefined &&
								h.option
									.key("gone")
									.attrs({ value: picked, selected: "" })
									.children("A machine no longer connected"),
						),
				),
				machine !== undefined &&
					// the one it runs with is gone from there: the first is no answer to which it is
					(changing || agents.some(({ id }) => id === engine?.tool)) &&
					agents.length > 0 &&
					FormField(h, { id: "bot-runs-with", label: "With" }, (attrs) =>
						Select(h, { size: "sm" })
							.attrs({ ...attrs, disabled })
							.value(agent?.id ?? "")
							.on("change", ({ value }) => EngineMessage.PickedTool({ tool: value }))
							.children(
								agents.map((each) =>
									h.option
										.key(each.id)
										.attrs({ value: each.id, selected: each.id === agent?.id ? "" : undefined })
										.children(each.name),
								),
							),
					),
			),
			shared &&
				h.p
					.attrs(sx(part.hint))
					.children(
						"A shared bot runs on the agent service: no teammate's words go to your computer. Stop sharing it to run it on a machine of yours.",
					),
			changing &&
				machine !== undefined &&
				(AsyncResult.isFailure(h.queries.setup)
					? h.p
							.attrs(sx(part.hint))
							.children(
								`${machine.name} could not be asked which tools it has. It has to be online to be picked.`,
							)
					: setup === undefined
						? h.p.attrs(sx(part.hint)).children(`Asking ${machine.name} which tools it has…`)
						: agent === undefined
							? h.p
									.attrs(sx(part.hint))
									.children(
										`${machine.name} has no coding tool set up that can run a bot. It has to ask you before each command, and only Claude Code is known to: add it there first.`,
									)
							: h.ul
									.attrs(sx(part.hint, styles.means))
									.children(
										[...heldOf(h.props), ...meansOf(machine.name, agent.name)].map((words) =>
											h.li.key(words).children(words),
										),
									)),
			cannot.length > 0 &&
				// with none that can, that is said instead
				(agent !== undefined || !changing) &&
				h.p
					.attrs(sx(part.hint))
					.children(
						noBotOn(new Intl.ListFormat("en").format(cannot.map(({ name: called }) => called))),
					),
			isMoving(h.props, model) &&
				agent !== undefined && [
					h.p.key("told").attrs(sx(part.hint)).children(`What ${name} is told, whole:`),
					told === undefined
						? h.p
								.key("told-unread")
								.attrs(sx(part.hint))
								.children(
									unread
										? "This couldn't be read, so it can't go there yet. Reload to try again."
										: "Reading…",
								)
						: h.div
								.key("told-text")
								.attrs({
									role: "region",
									"aria-label": `What ${name} is told`,
									tabindex: "0",
									...sx(styles.told),
								})
								.children(text === "" ? "Nothing written" : unseenWritten(text)),
					others !== null &&
						h.div.key("told-others").children(InlineNotice(h, { tone: "warning", text: others })),
				],
			changing &&
				picked === SERVICE &&
				h.p
					.attrs(sx(part.hint))
					.children(
						`${name}'s conversations on your machine end now, and its key there stops working. New ones run on the agent service, within its monthly limit. What it made stays in its folder on that machine until you delete it: the Machines page says where it is.`,
					),
			changing &&
				h.div.attrs(sx(styles.acts)).children(
					// not before what it is told is there to read
					(picked === SERVICE ||
						(machine !== undefined && agent !== undefined && told !== undefined)) &&
						Button(h, { size: "sm", tone: "primary" })
							.attrs({ disabled })
							.on(
								"click",
								EngineMessage.Confirmed({
									engine:
										machine === undefined || agent === undefined
											? null
											: { machine: machine.id, tool: agent.id, name: agent.name },
								}),
							)
							.children(
								machine === undefined ? "Run it on the agent service" : `Run it on ${machine.name}`,
							),
					Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({ disabled })
						.on("click", EngineMessage.Canceled())
						.children("Cancel"),
				),
			!changing &&
				engine !== null && [
					h.p
						.key("now")
						.attrs(sx(part.hint))
						.children(
							machine === undefined
								? "Its machine is no longer connected, so it can't start there. Pick where it runs."
								: `With ${engine.name}, on its own plan. ${
										machine.runsBots === 0
											? `The connector on ${machine.name} can't run a bot: update it there.`
											: machine.online
												? "The machine is online."
												: "The machine is offline: what you say waits for it."
									} The model, how hard it thinks and the backup models picked here are only for what runs on the agent service.`,
						),
					machine !== undefined &&
						held.length > 0 &&
						h.ul
							.key("held")
							.attrs({
								"aria-label": `What you turned off, on ${machine.name}`,
								...sx(part.hint, styles.means),
							})
							.children(held.map((words) => h.li.key(words).children(words))),
					...limits.map((limit) =>
						h.p.key(`limit:${limit.name}`).attrs(sx(part.hint)).children(planWords(limit)),
					),
					h.div
						.key("forget")
						.attrs(sx(styles.acts))
						.children(
							Button(h, { size: "sm" })
								.attrs({ disabled })
								.on("click", EngineMessage.ClickedForget())
								.children("Forget its key"),
						),
					h.p
						.key("forget-means")
						.attrs(sx(part.hint))
						.children(
							"Its key to kira on that machine stops working at once, and its conversations there end. The next one gets a new key.",
						),
				],
			model.forgot &&
				InlineNotice(h, { tone: "info", text: "Its key on that machine is forgotten." }),
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
		)
	},
})
