import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { TestClock } from "effect/testing"
import { afterEach, vi } from "vitest"
import { trackerApi } from "../src/TrackerApi.ts"

const KEY = "fake-tracker-key-7Q2"
const ENDPOINT = new URL("https://tracker.example.com/graphql")

afterEach(() => {
	vi.unstubAllGlobals()
})

const askedFor = (body: string | undefined, fields: string) =>
	assert.include((body ?? "").replaceAll(/\\[nrt]|\s/gu, ""), fields.replaceAll(/\s/gu, ""))

describe("the tracker's API", () => {
	it("is https only", () => {
		assert.strictEqual(trackerApi(new URL("http://tracker.example.com/graphql"))(KEY), undefined)
	})

	it.effect("sends the key to its own address alone, following no redirect, and reads a page", () =>
		Effect.gen(function* () {
			const sent: Array<{ url: string; redirect: string | undefined; key: string | null }> = []
			vi.stubGlobal("fetch", (input: Request | string | URL, init?: RequestInit) => {
				// as the Workers runtime does: "follow" and "manual" only, and a throw on any other
				if (
					init?.redirect !== undefined &&
					init.redirect !== "follow" &&
					init.redirect !== "manual"
				) {
					return Promise.reject(new TypeError(`Invalid redirect value: ${init.redirect}`))
				}
				const request = new Request(input, init)
				sent.push({
					url: request.url,
					redirect: init?.redirect,
					key: request.headers.get("authorization"),
				})
				return Promise.resolve(
					Response.json({
						data: {
							users: {
								nodes: [{ id: "u1", name: "Ada", email: "ada@example.com" }],
								pageInfo: { hasNextPage: false, endCursor: null },
							},
						},
					}),
				)
			})
			const source = trackerApi(ENDPOINT)(KEY)
			assert.isDefined(source)
			const people = yield* source?.people ?? Effect.succeed([])
			assert.deepStrictEqual(people, [{ id: "u1", name: "Ada", email: "ada@example.com" }])
			assert.deepStrictEqual(sent, [{ url: ENDPOINT.href, redirect: "manual", key: KEY }])
		}),
	)

	it.effect("offers every team through page 40, but never a partial list", () =>
		Effect.gen(function* () {
			const asked: Array<string> = []
			let last = 40
			vi.stubGlobal("fetch", async (input: Request | string | URL, init?: RequestInit) => {
				asked.push(await new Request(input, init).text())
				const id = String(asked.length)
				const nodes = [{ id, name: id, private: true, members: { nodes: [{ name: "Ada" }] } }]
				const pageInfo = { hasNextPage: asked.length < last, endCursor: id }
				return Response.json({ data: { teams: { nodes, pageInfo } } })
			})
			const source = trackerApi(ENDPOINT)(KEY) ?? (yield* Effect.die("no source"))
			const teams = yield* source.teams
			assert.lengthOf(teams, 40)
			assert.deepStrictEqual(teams.at(-1), {
				id: "40",
				name: "40",
				private: true,
				members: ["Ada"],
			})
			askedFor(asked[0], '"after":null')
			for (let index = 1; index < asked.length; index += 1) {
				askedFor(asked[index], `"after":"${index}"`)
			}
			asked.length = 0
			last = 41
			const failed = yield* Effect.flip(source.teams)
			assert.strictEqual(failed.unusable, true)
			assert.include(failed.why, "40 pages of teams")
			assert.lengthOf(asked, 40)
		}),
	)

	it.effect("rejects incomplete and looping people lists as soon as progress stops", () =>
		Effect.gen(function* () {
			const source = trackerApi(ENDPOINT)(KEY) ?? (yield* Effect.die("no source"))
			for (const stop of [
				{},
				{ hasNextPage: true },
				{ hasNextPage: true, endCursor: null },
				{ hasNextPage: true, endCursor: "" },
				{ hasNextPage: true, endCursor: "1" },
			]) {
				let count = 0
				vi.stubGlobal("fetch", () => {
					const id = String(++count)
					const nodes = [{ id, name: "Ada", email: null }]
					const pageInfo = count < 3 ? { hasNextPage: true, endCursor: id } : stop
					return Promise.resolve(Response.json({ data: { users: { nodes, pageInfo } } }))
				})
				const failed = yield* Effect.flip(source.people)
				assert.strictEqual(failed.unusable, true)
				assert.include(failed.why, "people")
				assert.strictEqual(count, 3)
			}
		}),
	)

	it.effect("reads team membership for projects, comments and both ends of each relation", () =>
		Effect.gen(function* () {
			const asked: Array<string> = []
			const createdAt = "2026-01-02T00:00:00.000Z"
			const issue = { id: "i1", team: { id: "t1" } }
			const relatedIssue = { id: "i2", team: { id: "t2" } }
			const pageInfo = { hasNextPage: false, endCursor: null }
			vi.stubGlobal("fetch", async (input: Request | string | URL, init?: RequestInit) => {
				asked.push(JSON.stringify(await new Request(input, init).json()))
				return Response.json({
					data: {
						projects: {
							nodes: [
								{
									id: "p",
									name: "Launch",
									description: null,
									creator: null,
									lead: null,
									createdAt,
									teams: { nodes: [issue.team, relatedIssue.team], pageInfo },
								},
							],
							pageInfo,
						},
						comments: {
							nodes: [{ id: "c1", body: "Hi", createdAt, user: null, parent: null, issue }],
							pageInfo,
						},
						issueRelations: {
							nodes: [{ id: "r1", type: "blocks", issue, relatedIssue }],
							pageInfo,
						},
						issues: {
							nodes: [
								{
									...issue,
									identifier: "T-1",
									title: "Task",
									description: null,
									createdAt,
									creator: null,
									state: { type: "started" },
									priority: 1,
									assignee: null,
									parent: relatedIssue,
									project: { id: "p", teams: { nodes: [relatedIssue.team], pageInfo } },
								},
							],
							pageInfo,
						},
					},
				})
			})
			const source = trackerApi(ENDPOINT)(KEY) ?? (yield* Effect.die("no source"))
			assert.deepInclude((yield* source.page("projects", null)).items[0], { teamIds: ["t1", "t2"] })
			assert.deepInclude((yield* source.page("comments", null)).items[0], {
				issueId: "i1",
				teamId: "t1",
			})
			assert.deepStrictEqual((yield* source.page("relations", null)).items, [
				{ id: "r1", kind: "blocks", from: "i1", fromTeamId: "t1", to: "i2", toTeamId: "t2" },
			])
			assert.deepInclude((yield* source.page("issues", null)).items[0], {
				teamId: "t1",
				parentTeamId: "t2",
				projectTeamIds: ["t2"],
			})
			assert.lengthOf(asked, 4)
			askedFor(asked[0], "nodes { id } pageInfo { hasNextPage endCursor }")
			askedFor(asked[1], "issue { id team { id } }")
			askedFor(asked[2], "issue { id team { id } } relatedIssue { id team { id } }")
			askedFor(asked[3], "parent { id team { id } }")
		}),
	)

	it.effect("looks up a shared project's remaining teams once for a full page of documents", () =>
		Effect.gen(function* () {
			const asked: Array<string> = []
			const pageInfo = { hasNextPage: false, endCursor: null }
			const teams = {
				nodes: [{ id: "private" }],
				pageInfo: { hasNextPage: true, endCursor: "more" },
			}
			const nodes = Array.from({ length: 50 }, (_, index) => ({
				id: String(index),
				title: "Plan",
				content: null,
				createdAt: "2026-01-01T00:00:00Z",
				creator: null,
				project: { id: "p", teams },
				issue: null,
				team: null,
			}))
			vi.stubGlobal("fetch", async (input: Request | string | URL, init?: RequestInit) => {
				asked.push(JSON.stringify(await new Request(input, init).json()))
				return Response.json({
					data:
						asked.length === 1
							? { documents: { nodes, pageInfo } }
							: { project: { teams: { nodes: [{ id: "public" }], pageInfo } } },
				})
			})
			const source = trackerApi(ENDPOINT)(KEY) ?? (yield* Effect.die("no source"))
			const page = yield* source.page("documents", null)
			assert.lengthOf(page.items, 50)
			for (const doc of page.items) {
				assert.deepInclude(doc, { projectTeamIds: ["private", "public"] })
			}
			assert.lengthOf(asked, 2)
			askedFor(asked[1], '"id":"p"')
			askedFor(asked[1], '"after":"more"')
			vi.stubGlobal("fetch", () =>
				Promise.resolve(
					Response.json({ data: { documents: { nodes, pageInfo }, project: { teams } } }),
				),
			)
			const stalled = yield* Effect.flip(source.page("documents", null))
			assert.include(stalled.why, "did not list all")
		}),
	)

	it.effect("reads a page of documents, asking for no more than it brings in", () =>
		Effect.gen(function* () {
			const asked: Array<string> = []
			vi.stubGlobal("fetch", async (input: Request | string | URL, init?: RequestInit) => {
				const body: unknown = await new Request(input, init).json()
				asked.push(JSON.stringify(body))
				return Response.json({
					data: {
						documents: {
							nodes: [
								{
									id: "d1",
									title: "Plan",
									content: null,
									createdAt: "2026-01-02T00:00:00.000Z",
									creator: { id: "u1" },
									project: {
										id: "p",
										teams: {
											nodes: [{ id: "t2" }],
											pageInfo: { hasNextPage: false, endCursor: null },
										},
									},
									issue: { id: "i1", team: { id: "t1" } },
									team: null,
								},
							],
							pageInfo: { hasNextPage: true, endCursor: "c2" },
						},
					},
				})
			})
			const source = trackerApi(ENDPOINT)(KEY)
			const page = yield* source?.page("documents", "c1") ?? Effect.never
			assert.deepStrictEqual(page, {
				items: [
					{
						id: "d1",
						title: "Plan",
						content: "",
						createdAt: Date.parse("2026-01-02T00:00:00.000Z"),
						creatorId: "u1",
						projectId: "p",
						projectTeamIds: ["t2"],
						issueId: "i1",
						issueTeamId: "t1",
						teamId: null,
					},
				],
				next: "c2",
			})
			assert.strictEqual(asked.length, 1)
			askedFor(asked[0], "nodes { id title content createdAt creator { id } project { id teams")
			askedFor(asked[0], "issue { id team { id } } team { id }")
			assert.isTrue(asked[0]?.includes('"after":"c1"') === true)
		}),
	)

	it.effect("says what failed in its own words, never the answer's", () =>
		Effect.gen(function* () {
			vi.stubGlobal("fetch", () => Promise.resolve(new Response(`bad key ${KEY}`, { status: 401 })))
			const failed = yield* Effect.flip(trackerApi(ENDPOINT)(KEY)?.teams ?? Effect.never)
			assert.strictEqual(failed.why, "The source answered 401.")
		}),
	)

	it.effect("fails a read the source never answers once its time is up, as one to try again", () =>
		Effect.gen(function* () {
			vi.stubGlobal("fetch", () => new Promise<Response>(() => {}))
			const source = trackerApi(ENDPOINT)(KEY)
			const reading = yield* Effect.forkChild(Effect.flip(source?.teams ?? Effect.die("no source")))
			yield* TestClock.adjust("46 seconds")
			const failed = yield* Fiber.join(reading)
			assert.deepStrictEqual(
				[failed.why, failed.refused === true],
				["The source didn't answer in time.", false],
			)
		}),
	)
})
