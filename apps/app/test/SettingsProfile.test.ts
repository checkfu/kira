import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { refusal } from "@kira/board/Refused"
import { describe, it } from "vitest"
import { RenameMe } from "../src/Kira.ts"
import { Profile } from "../src/settings/Profile.ts"

// The Profile section of Settings, driven as a person drives it. SEEN in a bug bash: the welcome
// fills a name from the address, most press Join, and Profile showed the name as plain words: it
// was theirs for good. Here the name is a field, saved on Enter and on leaving it.

const ADA = "ada@example.com"
const ada = (name: string) => ({
	email: ADA,
	name,
	joinedAt: 1,
	state: "active" as const,
	invitedBy: null,
	invitedAt: null,
	role: "member" as const,
	owner: false,
})

// what the board answers is not this test's: only what was asked
const asked = Command.match({ onSuccess: () => null, onFailure: () => null })
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))
const start = () =>
	Effect.map(HtmlScene.make(Profile, {}), (s) =>
		s.loaded("me", { email: ADA, name: "ada", prefix: "KIR" }).loaded("directory", [ada("ada")]),
	)
const name = HtmlLocator.label("Name")

describe("settings: profile", () => {
	it("shows the name in a field, and Enter saves what was typed", () => {
		scene((s) => {
			s.expect(name)
				.toHaveValue("ada")
				.type(name, " Ada Lovelace ")
				.submit(name)
				.expectExact(RenameMe.make({ name: "Ada Lovelace" }).pipe(asked))
				.resolve(RenameMe, ada("Ada Lovelace"))
				// who they are and the people with them are read again: the field shows the new name
				.loaded("me", { email: ADA, name: "Ada Lovelace", prefix: "KIR" })
				.loaded("directory", [ada("Ada Lovelace")])
				.expect(name)
				.toHaveValue("Ada Lovelace")
		})
	})

	it("leaving the field saves too, once: leaving then Enter sends one rename", () => {
		scene((s) => {
			s.type(name, "Ada L")
				.blur(name)
				.expectExact(RenameMe.make({ name: "Ada L" }).pipe(asked))
				.resolve(RenameMe, ada("Ada L"))
				.loaded("me", { email: ADA, name: "Ada L", prefix: "KIR" })
				.loaded("directory", [ada("Ada L")])
				.submit(name)
				.expectNone()
				.expect(name)
				.toHaveValue("Ada L")
		})
	})

	it("an empty or an unchanged name sends nothing, and the field shows the name again", () => {
		scene((s) => {
			s.type(name, "   ")
				.submit(name)
				.expectNone()
				.expect(name)
				.toHaveValue("ada")
				.type(name, "ada")
				.blur(name)
				.expectNone()
		})
	})

	it("saves a later submitted name once the previous save finishes", () => {
		scene((s) => {
			s.type(name, "Ada L")
				.submit(name)
				.expectExact(RenameMe.make({ name: "Ada L" }).pipe(asked))
				.keepPending(RenameMe)
				.type(name, "Ada Lovelace")
				.blur(name)
				.expect(name)
				.toHaveValue("Ada Lovelace")
				.resolve(RenameMe, ada("Ada L"))
				.loaded("me", { email: ADA, name: "Ada L", prefix: "KIR" })
				.loaded("directory", [ada("Ada L")])
				.expectExact(RenameMe.make({ name: "Ada Lovelace" }).pipe(asked))
				.resolve(RenameMe, ada("Ada Lovelace"))
				.loaded("me", { email: ADA, name: "Ada Lovelace", prefix: "KIR" })
				.loaded("directory", [ada("Ada Lovelace")])
				.expect(name)
				.toHaveValue("Ada Lovelace")
		})
	})

	it("keeps typing local across an earlier failure until Enter", () => {
		scene((s) => {
			s.type(name, "Ada L")
				.submit(name)
				.expectExact(RenameMe.make({ name: "Ada L" }).pipe(asked))
				.keepPending(RenameMe)
				.type(name, "Ada Lovelace")
				.fail(RenameMe, refusal("Unavailable", "Try again"))
				.expectNone()
				.expect(name)
				.toHaveValue("Ada Lovelace")
				.submit(name)
				.expectExact(RenameMe.make({ name: "Ada Lovelace" }).pipe(asked))
				.resolve(RenameMe, ada("Ada Lovelace"))
				.loaded("me", { email: ADA, name: "Ada Lovelace", prefix: "KIR" })
				.loaded("directory", [ada("Ada Lovelace")])
				.expect(name)
				.toHaveValue("Ada Lovelace")
		})
	})

	it("says the board's refusal under the field, and keeps what was typed", () => {
		scene((s) => {
			s.type(name, "Someone")
				.submit(name)
				.expectExact(RenameMe.make({ name: "Someone" }).pipe(asked))
				.fail(
					RenameMe,
					refusal("NotAMember", "Only a member of this workspace can change their name."),
				)
				.expect(Locator.text("Only a member of this workspace can change their name."))
				.toExist()
				.expect(name)
				.toHaveValue("Someone")
				.submit(name)
				.expectExact(RenameMe.make({ name: "Someone" }).pipe(asked))
				.resolve(RenameMe, ada("Someone"))
				.loaded("me", { email: ADA, name: "Someone", prefix: "KIR" })
				.loaded("directory", [ada("Someone")])
				.expect(name)
				.toHaveValue("Someone")
		})
	})
})
