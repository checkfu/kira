import { Api } from "@kira/board/Api"
import { Skill, SkillChange, SkillWords } from "@kira/board/Skills"
import { SKILL_IMPORT_PATH, SkillImportAsked, SkillsImported } from "@kira/board/SkillImport"
import { Id } from "@kira/board/Values"
import { HostedBot } from "@kira/board/HostedBots"
import { Effect, Schema } from "effect"
import { HttpBody, HttpClient, HttpClientResponse } from "effect/http"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { Failure, held, KiraClient, refreshed, together, withClient } from "./Client.ts"
import { bytesOf } from "./Messages.ts"
import { HostedBots } from "./HostedBots.ts"

const Refusal = Schema.Struct({ error: Schema.String })

// The workspace's skills, as the screens read and change them, and which of them a bot has.

/** The skills, drafts first: those in use, or those put away. */
export class SkillsOf extends UiRpc.QueryService<SkillsOf>()("kira/Skills", {
	group: Api,
	client: KiraClient,
	tag: "SkillList",
	staleTime: "15 seconds",
}) {}

/** One skill whole, with its history. */
export class SkillOf extends UiRpc.QueryService<SkillOf>()("kira/Skill", {
	group: Api,
	client: KiraClient,
	tag: "SkillGet",
	staleTime: "15 seconds",
}) {}

/** What a file of a skill holds: its text, or null when it is none. Named by its digest, it never changes. */
export class SkillFileOf extends UiRpc.QueryService<SkillFileOf>()("kira/SkillFile", {
	group: Api,
	client: KiraClient,
	tag: "SkillFileGet",
	staleTime: "1 hour",
}) {}

/**
 * Brings skills in as drafts: from a public repository's address, or only one folder of it, or from
 * a zip. Answers with what came of each, or why none was read.
 */
export class ImportSkills extends AppCommand.Service<ImportSkills>()("kira/ImportSkills", {
	args: {
		from: Schema.Union([
			Schema.TaggedStruct("Repository", { asked: SkillImportAsked }),
			Schema.TaggedStruct("Zip", { file: Schema.instanceOf(File) }),
		]),
	},
	success: Schema.Struct({
		found: Schema.NullOr(SkillsImported),
		error: Schema.NullOr(Schema.String),
	}),
	invalidates: () => [SkillsOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			return ({ from }) =>
				Effect.gen(function* () {
					const answer = yield* http.post(SKILL_IMPORT_PATH, {
						body:
							from._tag === "Zip"
								? HttpBody.uint8Array(new Uint8Array(yield* bytesOf(from.file)), "application/zip")
								: HttpBody.jsonUnsafe(from.asked),
					})
					return answer.status < 300
						? {
								found: yield* HttpClientResponse.schemaBodyJson(SkillsImported)(answer),
								error: null,
							}
						: {
								found: null,
								error: (yield* HttpClientResponse.schemaBodyJson(Refusal)(answer)).error,
							}
				}).pipe(
					Effect.orElseSucceed(() => ({
						found: null,
						error: "Couldn't reach the workspace. Try again.",
					})),
				)
		}),
	)
}

/** Writes a skill, saved as it is made. */
export class MakeSkill extends AppCommand.Service<MakeSkill>()("kira/MakeSkill", {
	args: { words: SkillWords },
	success: Skill,
	error: Failure,
	invalidates: () => [SkillsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ words }) =>
					Effect.flatMap(newId("skill"), (id) =>
						UiRpc.wrap(keyed((key) => client.SkillMake({ skill: { id, ...words }, key }))),
					),
		),
	)
}

/** Saves what a person made of a skill: a draft becomes one bots can be given. */
export class SaveSkill extends AppCommand.Service<SaveSkill>()("kira/SaveSkill", {
	args: { change: SkillChange },
	success: Skill,
	error: Failure,
	invalidates: () => [SkillsOf, SkillOf, HostedBots],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ change }) =>
					UiRpc.wrap(keyed((key) => client.SkillEdit({ change, key }))),
		),
	)
}

/** Puts a skill away, or back. */
export class ArchiveSkill extends AppCommand.Service<ArchiveSkill>()("kira/ArchiveSkill", {
	args: { id: Id, archived: Schema.Boolean },
	success: Skill,
	error: Failure,
	invalidates: () => [SkillsOf, SkillOf, HostedBots],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, archived }) =>
					UiRpc.wrap(keyed((key) => client.SkillArchive({ id, archived, key }))),
		),
	)
}

/** Sets which skills a bot has: told to it before its next chat. */
export class GiveSkills extends AppCommand.Service<GiveSkills>()("kira/GiveSkills", {
	args: { id: Schema.String, was: Schema.Array(Id), to: Schema.Array(Id) },
	success: HostedBot,
	error: Failure,
	invalidates: () => [HostedBots],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, was, to }) =>
					UiRpc.wrap(keyed((key) => client.HostedBotSkills({ id, was, to, key }))),
		),
	)
}

/** This file's services. */
export const SkillsData = together(
	refreshed(SkillsOf, "SkillList"),
	refreshed(SkillOf, "SkillGet"),
	refreshed(SkillFileOf, "SkillFileGet"),
	held(ImportSkills),
	held(MakeSkill),
	held(SaveSkill),
	held(ArchiveSkill),
	held(GiveSkills),
)
