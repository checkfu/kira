import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { SKILL_IMPORT_PATH, SkillsImported } from "@kira/board/SkillImport"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { makeSkillImportRoutes } from "../src/SkillImportRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"
import { zipOf } from "./zipOf.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// Skills brought in from a public repository's archive, or a zip: each folder with a SKILL.md is a
// draft of the member who asked, nothing off the public web is read, and nothing too big is held.

const ADA = "ada@example.com"
const COMMIT = "c".repeat(40)
const text = (words: string) => new TextEncoder().encode(words)
const skill = (name: string) => text(`---\nname: ${name}\ndescription: Does ${name}\n---\nDo it.\n`)

const archive = async (files: Record<string, Uint8Array<ArrayBuffer>>) => {
	const zip = await zipOf(Object.entries(files).map(([path, bytes]) => ({ path, bytes })))
	return new Uint8Array([...zip, ...text(COMMIT)])
}
const THREE = {
	"skills-1/README.md": text("hi"),
	"skills-1/pdf/SKILL.md": skill("pdf"),
	"skills-1/pdf/scripts/run.sh": text("ls\n"),
	"skills-1/pdf/logo.png": new Uint8Array([0x89, 0x50, 0, 0xff]),
	"skills-1/mail/SKILL.md": skill("mail"),
	"skills-1/notes/SKILL.md": skill("notes"),
}

const setUp = (web: Record<string, () => Response>) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	const read: Array<string> = []
	const routes = builtOf(
		makeSkillImportRoutes(board).pipe(Effect.provide(SecureRandom.layerWebCrypto)),
	)
	const ask = (body: BodyInit, type = "application/json", who: string | null = ADA) =>
		Effect.gen(function* () {
			const answer = yield* Effect.map(
				answeredBy(
					routes,
					new Request(`http://kira${SKILL_IMPORT_PATH}`, {
						method: "POST",
						body,
						headers: {
							"content-type": type,
							...(who === null ? {} : { [ACTOR_HEADER]: who }),
						},
					}),
				),
				Option.getOrThrow,
			)
			const response = HttpServerResponse.toWeb(answer)
			return { status: response.status, said: yield* Effect.promise(() => response.text()) }
		}).pipe(
			Effect.provideService(FetchHttpClient.Fetch, (async (
				input: URL | string | Request,
				init?: RequestInit,
			) => {
				const asked = new Request(input, init)
				read.push(asked.url)
				return web[asked.url]?.() ?? new Response("", { status: 404 })
			}) satisfies typeof fetch),
		)
	const from = (address: string, folder?: string) => ask(JSON.stringify({ address, folder }))
	return { ask, board, from, read }
}
const found = Schema.decodeUnknownSync(Schema.fromJsonString(SkillsImported))

describe("importing skills", () => {
	it.effect("imports only the chosen folder even when its path contains tree", () =>
		Effect.gen(function* () {
			const zip = yield* Effect.promise(() =>
				archive({
					"repo/docs/daily/SKILL.md": skill("daily"),
					"repo/docs/tree/weekly/SKILL.md": skill("weekly"),
				}),
			)
			const { board, from } = setUp({
				"https://git.example.com/team/skills/archive/main.zip": () => new Response(zip),
			})
			const { status } = yield* from(
				"https://git.example.com/team/skills/tree/main/docs/tree/weekly",
			)
			assert.strictEqual(status, 200)
			assert.deepStrictEqual(
				board.skills.list(false, ADA).map(({ name }) => name),
				["weekly"],
			)
		}),
	)

	it.effect("makes a draft of each folder with a SKILL.md, with its files and its commit", () =>
		Effect.gen(function* () {
			const zip = yield* Effect.promise(() => archive(THREE))
			const { board, from, read } = setUp({
				"https://git.example.com/team/skills/archive/HEAD.zip": () =>
					new Response(null, {
						status: 302,
						headers: { location: "https://files.example.com/x.zip" },
					}),
				"https://files.example.com/x.zip": () => new Response(zip),
			})
			const { status, said } = yield* from("https://git.example.com/team/skills")
			assert.strictEqual(status, 200)
			assert.deepStrictEqual(
				found(said).skills.map((each) => (each._tag === "Drafted" ? each.name : each.why)),
				["mail", "notes", "pdf"],
			)
			assert.deepStrictEqual(read, [
				"https://git.example.com/team/skills/archive/HEAD.zip",
				"https://files.example.com/x.zip",
			])
			const pdf = board.skills.list(false, ADA).find(({ name }) => name === "pdf")
			const draft = board.skills.get(pdf?.id ?? "")
			assert.isNull(draft?.saved ?? null)
			assert.deepStrictEqual(draft?.origin, {
				address: "https://git.example.com/team/skills",
				commit: COMMIT,
				folder: "pdf",
			})
			assert.deepStrictEqual(board.skills.filesOf(draft?.files ?? []), [
				{ path: "logo.png", encoding: "base64", content: "iVAA/w==" },
				{ path: "scripts/run.sh", encoding: "utf8", content: "ls\n" },
			])
			// asked again for one of them, before it is read: its draft still waits
			const again = found((yield* from("https://git.example.com/team/skills", "pdf")).said)
			assert.deepStrictEqual(
				again.skills.map(({ _tag, folder }) => [_tag, folder]),
				[["Refused", "pdf"]],
			)
		}),
	)

	it.effect("reads only the public web, wherever an address sends it on to", () =>
		Effect.gen(function* () {
			const { board, from, read } = setUp({
				"https://git.example.com/a/inside/archive/HEAD.zip": () =>
					new Response(null, { status: 302, headers: { location: "https://10.0.0.1/x.zip" } }),
			})
			for (const address of [
				"http://git.example.com/a/b",
				"https://localhost/a/b",
				"https://10.0.0.1/a/b",
				"https://git.example.com/a/inside",
				"https://git.example.com/a/private",
			]) {
				assert.strictEqual((yield* from(address)).status, 400, address)
			}
			assert.deepStrictEqual(read, [
				"https://git.example.com/a/inside/archive/HEAD.zip",
				"https://git.example.com/a/private/archive/HEAD.zip",
			])
			assert.deepStrictEqual(board.skills.list(false, ADA), [])
		}),
	)

	it.effect("refuses a manual-only folder without dropping the other drafts in a zip", () =>
		Effect.gen(function* () {
			const { ask, board } = setUp({})
			const zip = yield* Effect.promise(() =>
				archive({
					"skills/manual/SKILL.md": text(
						"---\nname: manual\ndescription: Run only by hand\ndisable-model-invocation: true # manual only\n---\nRead the notes.\n",
					),
					"skills/manual/notes.md": text("Notes"),
					"skills/report/SKILL.md": text(
						"---\nname: report\ndescription: Make a report\ndisable-model-invocation: false\n---\nCount the rows.\n",
					),
					"skills/report/scripts/count.sh": text("wc -l"),
				}),
			)
			const { status, said } = yield* ask(zip, "application/zip")
			assert.strictEqual(status, 200)
			const [manual, report] = found(said).skills
			assert.match(
				manual?._tag === "Refused" ? manual.why : "",
				/disable-model-invocation.*model can invoke/u,
			)
			assert.strictEqual(report?._tag, "Drafted")
			const drafts = board.skills.list(false, ADA)
			assert.deepStrictEqual(
				drafts.map((skill) => [skill.name, skill.saved]),
				[["report", null]],
			)
			assert.deepStrictEqual(
				board.skills.filesOf(board.skills.get(drafts[0]?.id ?? "")?.files ?? []),
				[{ path: "scripts/count.sh", encoding: "utf8", content: "wc -l" }],
			)
		}),
	)

	it.effect("takes a zip, says why a folder can't be a skill, and holds no more than 20 MB", () =>
		Effect.gen(function* () {
			const { ask, from } = setUp({
				"https://git.example.com/a/big/archive/HEAD.zip": () =>
					new Response(new Uint8Array(20 * 1024 * 1024 + 1)),
			})
			const zip = yield* Effect.promise(() =>
				archive({
					"a/SKILL.md": skill("alpha"),
					"b/SKILL.md": text("no top"),
					"c/SKILL.md": skill("charlie"),
					"c/big.txt": text("x".repeat(1024 * 1024 + 1)),
					...Object.fromEntries(
						Array.from({ length: 51 }, (_, at) => [`d/${at}.txt`, text("x")] as const),
					),
					"d/SKILL.md": skill("delta"),
				}),
			)
			const { said } = yield* ask(zip, "application/zip")
			const why = found(said).skills.map((each) => (each._tag === "Drafted" ? each.name : each.why))
			assert.strictEqual(why[0], "alpha")
			assert.match(why[1] ?? "", /no name and description/u)
			assert.match(why[2] ?? "", /more than 1 MB/u)
			assert.match(why[3] ?? "", /51 files/u)
			assert.match((yield* from("https://git.example.com/a/big")).said, /more than 20 MB/u)
			assert.strictEqual((yield* ask("not a zip", "application/zip")).status, 400)
			// a stranger's zip is not read
			assert.strictEqual((yield* ask(zip, "application/zip", null)).status, 401)
		}),
	)
})
