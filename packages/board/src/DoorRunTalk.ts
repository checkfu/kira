import { plainBlocks } from "./Body.ts"
import { handoffChatId } from "./BotHandoffs.ts"
import { machineAsked } from "./DoorMachine.ts"
import { pictureAskOf, pictureSaid } from "./BotPictures.ts"
import { shortOf } from "./BotTasks.ts"
import { Acts, decode } from "./DoorSchemas.ts"
import { mentionsByEmail } from "./Notices.ts"
import type { Command, Done, DoorCall } from "./DoorSchemas.ts"
import type { Board } from "./Board.ts"
import type { RunAsked } from "./CodeScriptRuns.ts"
import { refusal } from "./Refused.ts"
import { digestOf } from "./TextDigest.ts"
import { personFor } from "./Values.ts"
import { startsWith, titleOfPrompt } from "./CodeSessionTypes.ts"
import { offeredOf } from "./ConnectionOffers.ts"
import { botCalled } from "./HostedBotTypes.ts"
import { shapeSaid } from "./DoorRunCore.ts"
import type { DoorCore } from "./DoorRunCore.ts"

type TalkCommand = Extract<
	Command,
	| "MessagePost"
	| "CodeSay"
	| "CodeRun"
	| "CodeStop"
	| "CodeStart"
	| "MessageEdit"
	| "MessagePin"
	| "Propose"
	| "Handoff"
	| "HelpersStart"
	| "BotAsk"
	| "BotSay"
	| "PictureMake"
	| "MachineRead"
	| "MachineWrite"
	| "MachineRun"
	| "SecretAsk"
	| "ConnectionOffer"
>

/** What a CodeRun asks of its session's run. A machine nobody looked at is taken to be able. */
export const runAskedOf = (
	given: typeof Acts.CodeRun.input.Type,
	call: Pick<DoorCall, "newId" | "runsOn">,
	board: Pick<Board, "code">,
): RunAsked => {
	if (given.do === "stop") {
		return { do: "stop" }
	}
	const machine = board.code.get(given.code)?.machine ?? null
	return {
		do: "start",
		id: call.newId("run"),
		can: call.runsOn === undefined || (machine !== null && call.runsOn.has(machine)),
	}
}

/** The door's talk commands. */
export const makeTalkActs = (core: DoorCore) => {
	const {
		board,
		findChannel,
		findDoc,
		findIssue,
		findProject,
		issue,
		labelOf,
		machineFor,
		onHost,
	} = core
	const addressed = (body: string, channel: boolean) =>
		mentionsByEmail(
			body.trim(),
			board.people.list().filter((each) => each.state === "active"),
			channel,
		)
	return (command: TalkCommand, input: unknown, call: DoorCall, key: string): Done => {
		switch (command) {
			case "MessagePost": {
				const given = decode(Acts.MessagePost.input, input)
				const places = [given.issue, given.project, given.channel, given.doc].filter(
					(place) => place !== undefined,
				)
				if (places.length > 1) {
					throw refusal(
						"BadInput",
						"Give one place to post in: the issue's key, the project's name, the channel's name or the doc's id, not several.",
					)
				}
				const home =
					given.issue !== undefined
						? { homeType: "issue" as const, issue: findIssue(given.issue) }
						: given.project !== undefined
							? { homeType: "project" as const, project: findProject(given.project) }
							: given.channel !== undefined
								? { homeType: "channel" as const, channel: findChannel(given.channel, call) }
								: given.doc !== undefined
									? { homeType: "doc" as const, doc: findDoc(given.doc) }
									: undefined
				if (home === undefined) {
					throw refusal(
						"BadInput",
						"Give the issue's key, the project's name, the channel's name or the doc's id to post in.",
					)
				}
				if (given.quote !== undefined && (home.homeType !== "doc" || given.replyTo !== undefined)) {
					throw refusal("BadInput", "quote is for a new comment on a doc.")
				}
				if (
					given.quote !== undefined &&
					given.layer === undefined &&
					home.homeType === "doc" &&
					home.doc.kind !== "doc"
				) {
					throw refusal(
						"BadInput",
						"quote is for a comment on a doc. On a whiteboard or a design, name the shape or layer with layer.",
					)
				}
				// a comment on a design is about a layer, and one on a whiteboard about a shape: what
				// that is called, or says, is what the comment quotes
				if (
					given.layer !== undefined &&
					(home.homeType !== "doc" || home.doc.kind === "doc" || given.replyTo !== undefined)
				) {
					throw refusal("BadInput", "layer is for a new comment on a design or a whiteboard.")
				}
				const said =
					home.homeType !== "doc" || given.layer === undefined
						? undefined
						: home.doc.kind === "whiteboard"
							? shapeSaid(
									board.whiteboards.shape(home.doc.id, given.layer),
									labelOf(home.doc.id, given.layer),
								)
							: board.designs.layerSaid(home.doc.id, given.layer)
				if (given.layer !== undefined && said === undefined) {
					throw refusal(
						"NotFound",
						home.homeType === "doc" && home.doc.kind === "whiteboard"
							? "There is no shape like that on this whiteboard. Read it with get: each shape has an id."
							: "There is no layer like that in this design. Read it with get: data-layer is a layer's id.",
					)
				}
				// where the quoted words are in the doc: the block that says them as a reader sees them
				const quoted = given.quote
				const found =
					home.homeType === "doc" && quoted !== undefined && given.layer === undefined
						? plainBlocks(home.doc.text).findIndex((words) => words.includes(quoted))
						: undefined
				if (found !== undefined && found < 0) {
					throw refusal(
						"BadInput",
						"Those words are not in the doc. Copy quote exactly from its text, within one paragraph.",
					)
				}
				// the block's item, as a page records it: the comment stays on that block when its words leave
				const block =
					home.homeType !== "doc" || found === undefined
						? undefined
						: board.docs.blocks(home.doc.id)[found]
				const item =
					block !== undefined &&
					quoted !== undefined &&
					plainBlocks(block.content).some((words) => words.includes(quoted))
						? block.id
						: undefined
				const posted = board.messages.post(
					{
						id: call.newId("message"),
						homeType: home.homeType,
						home:
							home.homeType === "issue"
								? home.issue.id
								: home.homeType === "project"
									? home.project.id
									: home.homeType === "doc"
										? home.doc.id
										: home.channel.id,
						body: addressed(given.body, home.homeType === "channel"),
						...(given.layer === undefined || said === undefined
							? {}
							: { spot: { quote: (given.quote ?? said).slice(0, 500), at: 0, item: given.layer } }),
						...(home.homeType !== "doc" || given.quote === undefined || found === undefined
							? {}
							: {
									spot: {
										quote: given.quote,
										at: found,
										...(item === undefined ? {} : { item }),
									},
								}),
						...(given.replyTo === undefined ? {} : { parent: given.replyTo }),
					},
					call.actor,
					key,
				)
				// its id, which MessageEdit and a reply's replyTo take
				const message = posted.id
				if (home.homeType === "channel") {
					return { done: `Posted in # ${home.channel.title}`, message }
				}
				if (home.homeType === "doc") {
					return { done: `Commented on ${home.doc.title}`, doc: home.doc.id, message }
				}
				return home.homeType === "issue"
					? { ...issue(home.issue.number, "Posted on"), message }
					: { done: `Posted on ${home.project.title}`, project: home.project.id, message }
			}
			case "CodeSay": {
				// from the agent, or from what its person said yes to; checked again, as things may have moved since
				const given = decode(Acts.CodeSay.input, input)
				if (call.code !== undefined) {
					board.code.helpers.helper(given.code, call.code, call.actor)
				}
				const session = board.code.say(
					given.code,
					{ id: call.newId("say"), text: given.text },
					call.actor,
					key,
				)
				return {
					done:
						session.machine === null
							? `Said it to "${session.title}" on kira's host: ${call.link(`/code/${session.id}`)}`
							: `Kept for "${session.title}", which reads it once its agent rests: ${call.link(`/code/${session.id}`)}`,
					code: session.id,
				}
			}
			case "CodeRun": {
				// checked again, as CodeSay is: a yes may come long after it was asked
				const given = decode(Acts.CodeRun.input, input)
				board.codeScriptRuns.asked(given.code, runAskedOf(given, call, board), call.actor, key)
				const title = board.code.get(given.code)?.title ?? "that session"
				const at = call.link(`/code/${given.code}`)
				return {
					done:
						given.do === "start"
							? `Asked its machine to run the project's script in "${title}": ${at}. Read it with get and code in a few seconds.`
							: `Asked its machine to stop the run in "${title}": ${at}`,
				}
			}
			case "CodeStop": {
				const given = decode(Acts.CodeStop.input, input)
				const { title } = board.code.stoppable(given.code, call.actor)
				// whoever holds the board asked its machine or its host first, and this is what came of it
				const why = call.stopped?.get(given.code)
				if (why === undefined) {
					throw refusal("NotAllowedHere", "A session can't be stopped from here.")
				}
				if (why !== null) {
					throw refusal("Unavailable", why)
				}
				board.code.stopped(given.code, call.actor, key)
				return {
					done: `Stopped the agent in "${title}". It rests: ${call.link(`/code/${given.code}`)}`,
					code: given.code,
				}
			}
			case "CodeStart": {
				// from the agent, or from what a person said yes to (there the machine is named by its id)
				const given = decode(Acts.CodeStart.input, input)
				const issue = given.issue === undefined ? undefined : findIssue(given.issue)
				// the project named, or the one its issue is in: as the person's card says it
				const project =
					given.project === undefined ? (issue?.project ?? null) : findProject(given.project).id
				const worksOn = issue === undefined ? {} : { issue: issue.id }
				if (call.code !== undefined) {
					const helper = board.code.startHelper(
						call.code,
						{
							id: call.newId("code"),
							title: given.title ?? titleOfPrompt(given.prompt),
							prompt: given.prompt,
							...(given.base === undefined ? {} : { base: given.base }),
							...worksOn,
						},
						call.actor,
						key,
					)
					return {
						done: `Started "${helper.title}": ${call.link(`/code/${helper.id}`)}`,
						code: helper.id,
					}
				}
				// checked when it was asked (Door.ts); a message retracted since still asked it, a purged one did not
				const askedIn =
					given.askedIn !== undefined && board.messages.get(given.askedIn) !== undefined
						? given.askedIn
						: null
				// asked again in the thread of a session it started for this person: that one is still at it
				const sitting = board.code.seated(call.actor, askedIn)
				if (sitting !== undefined) {
					return {
						done: `Already working on this thread's ask in "${sitting.title}": ${call.link(`/code/${sitting.id}`)}. Say more to it with CodeSay; once it ends, asking here starts another.`,
						code: sitting.id,
					}
				}
				// asked of the finders, which refuse what does not go together: the host, or a machine's tool
				const tool = onHost(given)
				if (tool === null) {
					// whoever holds the board asks the host for its run, as for one started on a screen
					const hostedSession = board.code.host(
						{
							id: call.newId("code"),
							title: given.title ?? titleOfPrompt(given.prompt),
							...(given.title === undefined ? {} : { titleChosen: true as const }),
							project,
							prompt: given.prompt,
							...(given.base === undefined ? {} : { base: given.base }),
							...(given.model === undefined ? {} : { model: given.model }),
							...(given.withoutRepos === undefined ? {} : { withoutRepos: given.withoutRepos }),
							...startsWith(given.leeway ?? "works"),
							...worksOn,
						},
						call.actor,
						key,
						askedIn,
					)
					// a bot that lives in kira hears in its chat when the session stops, and tells its person
					if (call.actor.for !== null && board.hosted.get(call.actor.by) !== undefined) {
						board.tasks.followCode(hostedSession.id, call.actor.by, call.actor.for, call.actor.at)
					}
					return {
						done: `Started "${hostedSession.title}" on kira's host: ${call.link(`/code/${hostedSession.id}`)}`,
						code: hostedSession.id,
					}
				}
				const machine = machineFor(personFor(call.actor), given.machine)
				const session = board.code.start(
					{
						id: call.newId("code"),
						title: given.title ?? titleOfPrompt(given.prompt),
						project,
						machine: machine.id,
						harness: "acp",
						agent: tool,
						agentName: tool,
						prompt: given.prompt,
						...(given.base === undefined ? {} : { base: given.base }),
						...(given.withoutRepos === undefined ? {} : { withoutRepos: given.withoutRepos }),
						...worksOn,
					},
					call.actor,
					key,
					askedIn,
				)
				return {
					done: `Started "${session.title}" on ${machine.name}: ${call.link(`/code/${session.id}`)}`,
					code: session.id,
				}
			}
			case "MessagePin": {
				const { message, pinned } = decode(Acts.MessagePin.input, input)
				board.pins.set(message.trim(), pinned, call.actor, key)
				return { done: pinned ? "Pinned the message" : "Took the pin off", message: message.trim() }
			}
			case "MessageEdit": {
				const given = decode(Acts.MessageEdit.input, input)
				const message = board.messages.get(given.message)
				if (message === undefined) {
					throw refusal(
						"NotFound",
						"There is no message with that id. get shows a thread's messages.",
					)
				}
				board.messages.edit(
					message.id,
					"body",
					given.was ?? message.body,
					addressed(given.body, message.homeType === "channel"),
					call.actor,
					key,
				)
				const home = message.homeType === "issue" ? board.issues.get(message.home) : undefined
				return home === undefined
					? { done: "Edited the message" }
					: issue(home.number, "Edited a message on")
			}
			case "Propose": {
				const given = decode(Acts.Propose.input, input)
				if (call.actor.for === null) {
					throw refusal("NotYours", "A bot proposes a note from a teammate's conversation.")
				}
				board.noteProposals.propose(
					{ id: `prop_${shortOf(key)}`, bot: call.actor.by, path: given.path, text: given.text },
					call.actor.for,
					call.actor.at,
				)
				return {
					done: "Proposed: it waits for the bot's person to read and add, and is not kept until then.",
				}
			}
			case "Handoff": {
				const given = decode(Acts.Handoff.input, input)
				if (call.actor.for === null) {
					throw refusal("NotYours", "A bot hands work on for its person.")
				}
				// in a group a hand-off is only a suggestion: the person's yes sends it, whatever the trust
				if (given.group !== undefined) {
					board.botGroups.offer(given.group, call.actor.by, given.bot, given.what, call.actor)
					return {
						done: "Suggested it. Nothing is sent to that bot until your person says yes in the group.",
					}
				}
				// the chat is named by the key: the same key again is the hand-off there is
				const handed = board.handoffs.start(
					handoffChatId(key),
					call.actor.by,
					call.actor.for,
					given.bot,
					given.what,
					call.actor.at,
				)
				return {
					done: `Handed the work to ${handed.name}. It does it in a chat of its own. ${botCalled(board.hosted, call.actor.by)} is told in the conversation when it stops, and then says what came of it.`,
				}
			}
			case "HelpersStart": {
				const { helpers } = decode(Acts.HelpersStart.input, input)
				if (call.actor.for === null) {
					throw refusal("NotYours", "A bot starts helpers for its person.")
				}
				board.helpers.start(key, call.actor.by, call.actor.for, helpers, call.actor.at)
				return {
					done: `Started ${helpers.length} helpers, each in a chat of its own. ${botCalled(board.hosted, call.actor.by)} is told in the conversation, once, what they all said when the last has stopped, or after thirty minutes. It leaves their parts to them, and ends its turn if it has nothing else to do.`,
				}
			}
			case "BotAsk": {
				const given = decode(Acts.BotAsk.input, input)
				const { chat, name } = board.botAsks.ask(key, given.bot, given.message, call.actor)
				return {
					done: `Asked ${name}. Read its answer with get: chat "${chat}", wait 50. Your person sees the conversation: ${call.link(`/bots/chats/${chat}`)}`,
					chat,
				}
			}
			case "BotSay": {
				const given = decode(Acts.BotSay.input, input)
				const { chat, name } = board.botAsks.say(key, given.chat, given.message, call.actor)
				return {
					done: `Said it to ${name}: it is read once ${name} is done with what it is doing. Read the answer with get: chat "${chat}", wait 50.`,
					chat,
				}
			}
			case "PictureMake": {
				const asked = pictureAskOf(decode(Acts.PictureMake.input, input))
				const picture = board.pictures.ask(key, asked, call.actor)
				return { done: pictureSaid(picture), picture: picture.id }
			}
			case "MachineRead":
			case "MachineWrite":
			case "MachineRun": {
				const act = board.machineActs.ask(key, machineAsked(command, input), call.actor)
				return { done: board.machineActs.said(act) ?? "Asked for.", machineAct: act }
			}
			case "ConnectionOffer": {
				const given = decode(Acts.ConnectionOffer.input, input)
				const offered = offeredOf(given, call.apps)
				const card = board.connectionOffers.offer(
					{ id: call.newId("offer"), why: given.why, ...offered },
					call.actor,
				)
				return {
					done:
						card === "held"
							? `You have ${offered.name} already. If you see none of its tools, your person has yet to finish connecting it: tell them so.`
							: `Offered ${offered.name}: a card in this chat. Nothing is connected until they say yes. You are told here when they answer, and its tools are yours from your next turn.`,
				}
			}
			case "SecretAsk": {
				const given = decode(Acts.SecretAsk.input, input)
				const asked = board.secretAsks.ask(
					{
						// named by the bot and its key: the same key again is the ask there is, or its answer
						id: `ask_${call.actor.by.replace("agent_", "")}_${digestOf(key).replace("-", "_")}`,
						secret: {
							name: given.name,
							site: given.site ?? "",
							header: given.header,
							before: given.before ?? "",
						},
						why: given.why,
						...(given.connection === undefined ? {} : { connection: given.connection }),
						...(given.own === undefined ? {} : { own: given.own }),
					},
					call.actor.by,
					call.actor,
				)
				if ("answered" in asked) {
					return {
						done:
							asked.answered === "declined"
								? `Your person said no to giving ${given.name}: go on without it, and tell them what you can't do. Ask again only if they bring it up.`
								: `Your person saved ${given.name} when you asked for it here.`,
					}
				}
				return {
					done:
						"saved" in asked
							? `${given.name} is already saved: use it as {{secrets.${given.name}}} in an automation's web step.`
							: `Asked your person for ${asked.ask.name}: they see a card in this chat saying it goes to ${asked.ask.site} in the ${asked.ask.header} header. You are told here when they save or decline. Wait for that; you never see the value.${asked.ask.own ? " Your commands have it in conversations begun after it is saved, not in this one." : ""}`,
				}
			}
		}
	}
}
