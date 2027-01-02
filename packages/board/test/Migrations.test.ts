import { createHash } from "node:crypto"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { migrate, NEWER_DATABASE, rows, stepsDone } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"
import { RunFrom, RunYes } from "../src/AutomationRunTypes.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { unmigrated } from "./sqlite.ts"

/** A definition as a row's JSON holds it, read as what a spread may take. */
const stored = (definition: string): Record<string, Schema.Json> =>
	Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Json))(JSON.parse(definition))

// Migrations run by position: a stage records how many it has run and runs only those after.
// An entry already merged has run on some stage, so changing its text changes nothing there, and
// that stage and a new one silently differ. Every merged entry's digest is kept here, in order;
// a change to the schema is a new entry at the end, and its digest added at the end of this list.

/** The first 16 hex digits of each entry's SHA-256, in order. Append only. */
const MERGED: ReadonlyArray<string> = [
	"4d8f1755f32d3f12",
	"b3c762fe62f16e37",
	"03d71d56d8233021",
	"31e56fbc200a9704",
	"d15b4eda1913b58c",
	"7a83ca9fb492e1e3",
	"da2592361e025a2c",
	"f2c2f4f2dca1b7c6",
	"1aa9752fb41368fa",
	"3304f99a067f05a8",
	"f9df48c0eed2508f",
	"d09746ae2f595a50",
	"2fd9026cb759ec05",
	"1a280b771ccc3bad",
	"6bdcf223aebebbc5",
	"7c4af35ed1bc80b3",
	"35c88c448b8a7034",
	"ca019239b82b6544",
	"ef21e6050beb5f70",
	"b904142ac60fc1d9",
	"434e0b2c616afc2c",
	"5d8163340c71c07c",
	"78cd5eabdee6e9fa",
	"59df2424bad4726e",
	"b21cff392db94b27",
	"1c480f771f21cb16",
	"f6f6431579b4133e",
	"75e325994cd1bd3b",
	"b3219468da2a11dd",
	"d251f3305f50c42a",
	"75be9ad22badf4c7",
	"871c803b29cd1dc4",
	"23d809c825196fa0",
	"819f77c8637d2184",
	"641269fed8047606",
	"a2fa9cfac2fab6d3",
	"74c3de26f8149f3a",
	"eced7f634bd49303",
	"11da9e4b60b7eac3",
	"6f97c6508b0605de",
	"f3f54a39150b2416",
	"43990749ef3ed5c1",
	"4dada008104bb5f5",
	"bdabee52be98bff2",
	"cf1e975c20a2eec2",
	"9becab2490db625c",
	"3dab7febf92bd9a7",
	"24db5ab334bb56df",
	"932355f4aa59aa66",
	"90f6e52c58f08613",
	"506d644bcb56bdc1",
	"25da7366329cf852",
	"aada9b663408aee9",
	"6dfe5003fa2191e2",
	"e6ee5a54066bc24c",
	"057ff6c24a5db16e",
	"cfa71d0b2adfb749",
	"a9e2c68142d8502e",
	"9b6c2bb93ce9ddc3",
	"63c9434346aa79f9",
	"2c0b39e814c1eaab",
	"13a4944acfc7a275",
	"40f8fd6d4753dacd",
	"d8f3ce56691baf7c",
	"c4435aaba4ec5714",
	"60761ae0f9c28211",
	"ee68c60a85601c54",
	"23c0233e0024b1a4",
	"cecd2ba02deec841",
	"f820c610b56615e1",
	"d0ee60780e46aef2",
	"9738e619998a71f3",
	"35bb270bd9af06ba",
	"6c354db30b1f43b2",
	"fd4a69a421d7e909",
	"9fbac174e799d870",
	"f81c13b2db538357",
	"715a828c123516a3",
	"85cb2c7e5bb99f28",
	"f88b5632501e3415",
	"8256236ec913aacc",
	"7ae16af24d47e20d",
	"91b35a0077b9b51e",
	"fd846b81b9f737b5",
	"453ca0caaf7892be",
	"0008dbb7500c6362",
	"747fa2f9fc1775c7",
	"80f3cbea576495d0",
	"a8b48dc1691a537f",
	"79a9d8277b3b5711",
	"dac3b32aff000d3a",
	"67ee27bef005b3be",
	"cf61c919f2f79b2d",
	"a43bfb09963aa3eb",
	"92008815da3f0898",
	"c06ffcce379bbaeb",
	"01a62ae1c70fc4ab",
	"5b50d42cbe2d485e",
	"227d3747339d1389",
	"91f8e2cdf7c0695b",
	"fa4b911920c1a2ab",
	"b5efb9e2167e6eab",
	"8148915e4a105f89",
	"1be099e4c0982104",
	"33cd7f4fbc288cfd",
	"50dd37bedd295dec",
	"0e2eb199b06fe22c",
	"be0e550f1257e96b",
	"3f855cf61be2ff02",
	"05b6f17884680e1c",
	"9fba01ea954fcf38",
	"f185f9dcc1891384",
	"30042735c122929f",
	"53e39bca0c2be927",
	"6e6d5c1014df9421",
	"f8f6f6173e18bb1c",
	"9b9dff5947c74a5d",
	"72ce071e89e60b0a",
	"c444967aa529bada",
	"15c057a14cadd2af",
	"d73f65c84a0f96ae",
	"c68712a6fdfd7cd1",
	"77116b31d7508ee1",
	"3134d0432ff30937",
	"46f3d39df8d56222",
	"1d60eca5a226d12d",
	"2632afe4c03ee2bf",
	"de42b9ce078b0131",
	"ecb79fc6a268dbf1",
	"c3c183bb20655c2d",
	"abc09ed5c8eb5a1e",
	"eedde6b7034d3012",
	"0c2257e30d1a9562",
	"495e45ef6e182bac",
	"de44067c6edfff84",
	"7a9ce4de9da0eb98",
	"8f98f6b1d048f560",
	"508561aed22f4729",
	"a503825a77eaf5c7",
	"5b9a52932cd8ff1c",
	"2e788cbc9bdf3dc2",
	"59c9eb06b28be68c",
	"47cbfabf6419375f",
	"90fd356a19119892",
	"4bc8e224a985e674",
	"de4b0f625886cbb4",
	"ca90991ab5067017",
	"8e94072c884892b6",
	"e556db3e39d005d5",
	"3680811d2d2c3b80",
	"833b5dc2d3aa575c",
	"376dab13970149b4",
	"4ee6eb59235c4abf",
	"098368faa08ea3e9",
	"dc091085790cc98c",
	"d77325fdd4d19751",
	"b1767bff46ff9c7a",
	"ad3bcb04d89b9126",
	"86776ff299a6b01a",
	"59b48b98cfec76d4",
	"9c28ad9a334d36ee",
	"b7ebad4cf1d30538",
	"3823e219c53326e9",
	"ddedf8edb53ba110",
	"b3191c4b23a11170",
	"d557a3aa89c6d39e",
	"e2ca3aa8656ee49f",
	"e47a7a4695e9abc3",
	"93f7bd37ad59737a",
	"7914743c27e84ca1",
	"969ef80f73f8c089",
	"7f9a3c24f77ada23",
	"282e62c7574b1f21",
	"fcb239f2591350b1",
	"a9f49eec0f393f96",
	"f17bd342ff551cb3",
	"ac0253c056090969",
	"f6cd34a9f812a0a9",
	"1cdb5c2144a20812",
	"2962a4e43703b96f",
	"d8aef60427b92ac2",
	"2e2f11bc25d225cf",
	"5b6db382a19dac50",
	"3ae1613cda8b4190",
	"5cbd856d9a3d2798",
	"23d14da119d902f6",
	"66990334be0cc964",
	"9c4ba2f7b9f31207",
	"8de3edd53fe36509",
	"0770efda78d54cad",
	"25311c2f0506a456",
	"7c2f04935c2a5ec7",
	"d3555491c4c58cde",
	"784975aebd7e51e3",
	"f66a118c087f762f",
	"431cb8cfed78fcc3",
	"056a8eb2025180d5",
	"d94addd631a5dc68",
	"35d43f055d30d48d",
	"dacbb8e3175d38bc",
	"881e7d8db7e0273e",
	"d3bbdeb95aa10dd9",
	"023c11dda76efd28",
	"995f2a723bf1ccfd",
	"ae5608b9ee90ca71",
	"90255db1c1e11a85",
	"f49bea39f796c79d",
	"b5ead735ab5db8b1",
	"9db0bd1c42c06245",
	"d730a14613e72d31",
	"934eadf64eb62737",
	"9fe731392c5023bd",
	"ecda15b243d70252",
	"f4c6383ba3e7cb44",
	"5e9fa77cf13ddba0",
	"7ed9af41bc3bac0c",
	"4bbbc317efe48398",
	"dc4347707741ed3f",
	"d711582bd5063a41",
	"f4d456a33e8e092c",
	"4843a800dd1aa43d",
	"accd57109cbc9cab",
	"9293f272730d9508",
	"3c7110852ec27565",
	"0f39a6599c173762",
	"2e1155f46633701d",
	"80c08a9888549951",
	"f748746ab3a01bf5",
	"deb4128b4738025c",
	"030632983153528c",
	"cce80a5d8f465bd4",
	"3f749905e6777604",
	"c751b90b6681b5a5",
	"f65261ba3cd774aa",
	"fc18acbbc1f48c48",
	"b53732193019d416",
	"0310f080452163c8",
	"8aebab34c5539129",
	"dd99a544e4512538",
	"5adc5974fe20bdf5",
	"57e3d2eb4e45151b",
	"4e789c94c20c5d5f",
	"ef4ea1b629e9159f",
	"2e8b2c926f165fec",
	"b1ed082ed5160622",
	"bf51e8f0430b703b",
	"12100bce61d5eb3b",
	"394237869ef0e3d1",
	"47cb77524c50bf1f",
	"648cd0a8c837bf94",
	"427982ebe4e069da",
	"c88dfd4bc7d13dde",
	"efee5af874266167",
	"e1dfd06b701a38ca",
	"9d545958421e8a08",
	"13233092dfe5d601",
	"ee96b41ffa628dbd",
	"45870c49e04e2abf",
	"062372e54ecaf71d",
	"ba1a2799cafe6cc0",
	"0a8b45f0f724dd05",
	"005530875b9e2802",
	"99e3350ae4b3d3d1",
	"6e029272c5fee39b",
	"67d216f3c8a142a8",
	"2db3383e446b0d51",
	"13cb5e9d208bebbb",
	"3e593804e6b6a92e",
	"ac5d5b0b2b428478",
	"f5586ec93fab0086",
	"7cc89db5706c36cb",
	"558ed64e1701e30a",
	"3bd1a1984a5fbb29",
	"3dcc8c9d1398474b",
	"2033befea90f7056",
	"b747ca7aefd75dd4",
	"0265b7a7984c7158",
	"4bfeff4fac29634b",
	"9ed9bdab7a6cab8e",
	"47a79525f40eb823",
	"c1ce118105c71c64",
	"2bc2fe85420d3dde",
	"21c915366af2bc7a",
	"127d46d797ee6340",
	"8ae6d8d623138265",
	"f5a59926362cb85d",
	"a25cadbb8766840f",
	"7c187eacb768087c",
	"be5efdcb63bee4a2",
	"d4461e84b634fb08",
	"1a67debdf8db8a81",
	"8358bdafa78e9317",
	"4ee09320a41b31d1",
	"20b71abc94a366c0",
	"ea657017399f9946",
	"9debaf748039cfaf",
	"2ebdceb55a203d60",
	"1ebeed889fc8d9b1",
	"a96ff10f78923ea6",
	"aa491ba3a565b324",
	"a40df92585f31827",
	"bf3e82cfe81c1ba4",
	"d5f115d0d968220e",
	"dbfb794e31b32d07",
	"24b40a2da149f85d",
	"fd8b88d601c43b28",
	"5c9415afb3f624a7",
	"cd47e4c5ee7448f3",
	"9d0fbdf6ced4047e",
	"28b87e8d1ea5f152",
	"42a03897e3674aff",
	"1d78866303e9ce88",
	"acb652e6b748de50",
	"71f88515e398c1a1",
	"f0083a1bd4187dfa",
	"e2c7c32d3f3e820d",
	"cf6ce9bb05e3ba9c",
	"23212675eceb4b55",
	"d6400205dfbf8ab3",
	"d8ac1579ddbb9acd",
	"65ba7ce4609978a1",
	"6a0fa73aa9eba6ed",
	"341ca93983bb68a8",
	"158dfbf8e6a8a690",
	"5247bde9a4b982c7",
	"87e32f24bef2d88f",
	"e6de714195949c12",
]

/**
 * How many entries main's list has. Its last is the workspace's prefix entry: what this branch
 * adds comes after it, so a stage that ran main's list as it was takes the new entries alone.
 */
const MAIN = 191
/** Where the bots' connection rows stand (after the automations' three), and the agent sessions' four after them. */
const BOTS = MAIN + 3
const SESSIONS = BOTS + 1
/** The around column stands after the agent sessions' four; the entries after it are newer. */
const AROUND = SESSIONS + 4

const digest = (entry: string) => createHash("sha256").update(entry).digest("hex").slice(0, 16)

/** Every table and index a database holds, by name. */
const schemaOf = (sql: Sql) =>
	rows(
		sql,
		Schema.Struct({ type: Schema.String, name: Schema.String }),
		"SELECT type, name FROM sqlite_master WHERE type IN ('table', 'index', 'view', 'trigger') ORDER BY type, name",
	).map((row) => `${row.type} ${row.name}`)

describe("migrations", () => {
	it("never change once merged: a change is a new entry at the end", () => {
		const now = MIGRATIONS.map(digest)
		MERGED.forEach((kept, step) => {
			assert.strictEqual(
				now[step],
				kept,
				`entry ${step + 1} changed after it was merged: put the change in a new entry at the end`,
			)
		})
		assert.strictEqual(
			now.length,
			MERGED.length,
			"a new entry: add its digest at the end of MERGED",
		)
	})

	// SEEN: this branch's entries sat before main's last, the workspace's prefix entry. A stage that
	// had run main's list then ran that entry again (its table already stood), made none of the
	// new tables, and never started.
	it("come after the list as it stood, so a stage that ran that list takes them and nothing else", () => {
		const added = ["CREATE TABLE webhook_samples", "made_by_bot", "input_schema"]
		// the list as it stood before these three: the first MAIN entries, in their order; its last
		// is the workspace's prefix entry. Later entries may stand after the three.
		const ofMain = MIGRATIONS.slice(0, MAIN)
		assert.isTrue(ofMain.every((entry) => !added.some((word) => entry.includes(word))))
		assert.isTrue(ofMain[MAIN - 1]?.includes("CREATE TABLE workspace"))
		// the three stand right after all of it, in this order
		assert.deepStrictEqual(
			MIGRATIONS.slice(MAIN, MAIN + added.length).map((entry) =>
				added.filter((word) => entry.includes(word)),
			),
			[["CREATE TABLE webhook_samples"], ["made_by_bot"], ["input_schema"]],
		)
		// a stage that ran that list as it stood, then this one: nothing of it runs again
		const sql = unmigrated()
		migrate(sql, ofMain)
		assert.strictEqual(stepsDone(sql), MAIN)
		migrate(sql, MIGRATIONS)
		assert.strictEqual(stepsDone(sql), MIGRATIONS.length)
		const fresh = unmigrated()
		migrate(fresh, MIGRATIONS)
		assert.deepStrictEqual(schemaOf(sql), schemaOf(fresh))
	})

	// the agent sessions' four stand after all of it, the bots' connection rows included, in this order
	it("the agent sessions' entries come after the bots' rows, so a stage that ran that list takes them and nothing else", () => {
		const added = ["CREATE TABLE session_events", "can_acp", "ADD COLUMN agent ", "agent_name"]
		const ofMain = MIGRATIONS.slice(0, SESSIONS)
		assert.isTrue(ofMain.every((entry) => !added.some((word) => entry.includes(word))))
		assert.isTrue(ofMain[BOTS]?.includes("CREATE TABLE connection_bots"))
		assert.deepStrictEqual(
			MIGRATIONS.slice(SESSIONS, SESSIONS + added.length).map((entry) =>
				added.filter((word) => entry.includes(word)),
			),
			[["CREATE TABLE session_events"], ["can_acp"], ["ADD COLUMN agent "], ["agent_name"]],
		)
		const sql = unmigrated()
		migrate(sql, ofMain)
		assert.strictEqual(stepsDone(sql), SESSIONS)
		migrate(sql, MIGRATIONS)
		assert.strictEqual(stepsDone(sql), MIGRATIONS.length)
		const fresh = unmigrated()
		migrate(fresh, MIGRATIONS)
		assert.deepStrictEqual(schemaOf(sql), schemaOf(fresh))
	})

	// an older release deployed over it would read tables its later steps renamed
	it("refuse a database that a newer version ran on, and leave it as it is", () => {
		const sql = unmigrated()
		migrate(sql, MIGRATIONS)
		sql.run("INSERT INTO migrations (step) VALUES (?)", MIGRATIONS.length)
		assert.throws(() => makeBoard(sql), NEWER_DATABASE)
		assert.strictEqual(stepsDone(sql), MIGRATIONS.length + 1)
	})

	// and the around column after them, so every stage takes each in turn
	it("the around column comes after the agent sessions' entries", () => {
		assert.isTrue(MIGRATIONS[AROUND]?.includes("ADD COLUMN around"))
		const sql = unmigrated()
		migrate(sql, MIGRATIONS.slice(0, AROUND))
		assert.strictEqual(stepsDone(sql), AROUND)
		migrate(sql, MIGRATIONS)
		assert.strictEqual(stepsDone(sql), MIGRATIONS.length)
	})

	// a frame a design made of its own about a layer put on empty canvas was named when it was made
	it("mark the frames a design made about its layers before they were marked, by the name they were made with", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) => entry.includes("ADD COLUMN around"))
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		for (const [layer, kind] of [
			["around-k1", "frame"],
			["card", "frame"],
			["around-k1-box", "box"],
		] as const) {
			sql.run(
				"INSERT INTO design_layers (file, layer, kind, place, seq) VALUES ('f', ?, ?, '{}', 1)",
				layer,
				kind,
			)
		}
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({ layer: Schema.String, around: Schema.Int }),
				"SELECT layer, around FROM design_layers ORDER BY layer",
			),
			[
				{ layer: "around-k1", around: 1 },
				{ layer: "around-k1-box", around: 0 },
				{ layer: "card", around: 0 },
			],
		)
	})

	// KIR-1090: a run a filter stopped said so as "filtered:<step>" in its why; the step moves to its
	// own column, and why says nothing of it
	it("move the step a filter stopped a run at out of its why, and leave other runs as they were", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) => entry.includes("ADD COLUMN filtered_at"))
		migrate(sql, MIGRATIONS.slice(0, step))
		for (const [number, id, how, why] of [
			[1, "r1", "done", "filtered:only_big"],
			[2, "r2", "failed", "It broke."],
			[3, "r3", "done", null],
		] as const) {
			sql.run(
				`INSERT INTO automation_runs (id, automation, number, version, cause, trigger_key, for_person, budget, depth, state, ended_how, why, created_at)
				VALUES (?, 'a1', ?, 1, '{}', ?, 'ada@example.com', 100, 0, 'ended', ?, ?, 1)`,
				id,
				number,
				id,
				how,
				why,
			)
		}
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					why: Schema.NullOr(Schema.String),
					filteredAt: Schema.NullOr(Schema.String),
				}),
				"SELECT id, why, filtered_at AS filteredAt FROM automation_runs ORDER BY id",
			),
			[
				{ id: "r1", why: null, filteredAt: "only_big" },
				{ id: "r2", why: "It broke.", filteredAt: null },
				{ id: "r3", why: null, filteredAt: null },
			],
		)
	})

	// KIR-1089: the yes a run waits for was two columns and a ":sent" suffix; it is one value now
	it("carry a run's yes over: one asked, with its approval and input, and one sent", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) => entry.includes("ADD COLUMN yes"))
		migrate(sql, MIGRATIONS.slice(0, step))
		for (const [number, approval, approvalFor] of [
			[1, "approval_r1_post_2_abc", "post:2:abc"],
			[2, null, "post_it:3:sent"],
			[3, null, null],
		] as const) {
			sql.run(
				`INSERT INTO automation_runs (id, automation, number, version, cause, trigger_key, for_person, budget, depth, state, approval, approval_for, created_at)
				VALUES (?, 'a1', ?, 1, '{}', ?, 'ada@example.com', 100, 0, 'waiting', ?, ?, 1)`,
				`r${number}`,
				number,
				`r${number}`,
				approval,
				approvalFor,
			)
		}
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({ yes: Schema.NullOr(Schema.String) }),
				"SELECT yes FROM automation_runs ORDER BY number",
			).map((row) =>
				row.yes === null ? null : Schema.decodeSync(Schema.fromJsonString(RunYes))(row.yes),
			),
			[
				{ _tag: "Asked", approval: "approval_r1_post_2_abc", step: "post", visit: 2, input: "abc" },
				{ _tag: "Sent", step: "post_it", visit: 3 },
				null,
			],
		)
	})

	// KIR-1092: the run a run was had from was read out of its trigger key; it is one value now
	it("carry the run a run was had from out of its key: a retry, a run again, and one of its own", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) => entry.includes("ADD COLUMN had_from"))
		migrate(sql, MIGRATIONS.slice(0, step))
		for (const [number, key] of [
			[1, "manual:1"],
			[2, "retry:a1.1"],
			[3, "again:a1.2:g1:x"],
		] as const) {
			sql.run(
				`INSERT INTO automation_runs (id, automation, number, version, cause, trigger_key, for_person, budget, depth, state, created_at)
				VALUES (?, 'a1', ?, 1, '{}', ?, 'ada@example.com', 100, 0, 'ended', 1)`,
				`a1.${number}`,
				number,
				key,
			)
		}
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({ from: Schema.NullOr(Schema.fromJsonString(RunFrom)) }),
				`SELECT had_from AS "from" FROM automation_runs ORDER BY number`,
			).map((row) => row.from),
			[null, { _tag: "Retry", of: "a1.1" }, { _tag: "Again", of: "a1.2" }],
		)
	})

	// #504 first put the hosted bots' tables inside the entry before the queue's, which stages
	// had already run: those never made them, and their inbox could not be read.
	it("give hosted bots their tables on a stage that ran the dry runs' entry before they were added", () => {
		const sql = unmigrated()
		const queue = MIGRATIONS.findIndex((entry) => entry.includes("ADD COLUMN queue_due"))
		migrate(sql, MIGRATIONS.slice(0, queue))
		migrate(sql, MIGRATIONS)
		const fresh = unmigrated()
		migrate(fresh, MIGRATIONS)
		assert.deepStrictEqual(schemaOf(sql), schemaOf(fresh))
	})

	it("and on one that ran that entry with them in it", () => {
		const sql = unmigrated()
		const queue = MIGRATIONS.findIndex((entry) => entry.includes("ADD COLUMN queue_due"))
		const last =
			MIGRATIONS.find((entry) => entry.includes("CREATE TABLE IF NOT EXISTS hosted_bots")) ?? ""
		assert.isNotEmpty(last)
		// the entry as #504 left it: the dry runs' statements, then the bots' tables
		const withBots = MIGRATIONS.slice(0, queue).map((entry, step) =>
			step === queue - 1 ? entry + last : entry,
		)
		migrate(sql, [...withBots, MIGRATIONS[queue] ?? ""])
		migrate(sql, MIGRATIONS)
		const fresh = unmigrated()
		migrate(fresh, MIGRATIONS)
		assert.deepStrictEqual(schemaOf(sql), schemaOf(fresh))
	})

	// One table holds every session: a member's chats with their bot moved into code_sessions.
	it("carry a chat with a bot over into the sessions, as a session with that bot", () => {
		const sql = unmigrated()
		const fold = MIGRATIONS.findIndex((entry) => entry.includes("DROP TABLE IF EXISTS bot_chats"))
		assert.isAbove(fold, 0)
		migrate(sql, MIGRATIONS.slice(0, fold))
		sql.run(
			`INSERT INTO bot_chats (id, bot, person, title, first, run, standing, task, told, woken_at, created_at, updated_at)
			VALUES ('chat_one', 'agent_b', 'ada@example.com', 'Plan', 'Plan the week', 'run_1', 'waiting', 'task_1', 1, 5, 1, 2)`,
		)
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					bot: Schema.String,
					owner: Schema.String,
					prompt: Schema.String,
					harness: Schema.String,
					checkfu: Schema.String,
					standing: Schema.String,
					task: Schema.String,
					told: Schema.Int,
					wokenAt: Schema.Int,
				}),
				`SELECT id, bot, owner, prompt, harness, checkfu, standing, task, told, woken_at AS wokenAt
				FROM code_sessions`,
			),
			[
				{
					id: "chat_one",
					bot: "agent_b",
					owner: "ada@example.com",
					prompt: "Plan the week",
					harness: "pi",
					checkfu: "run_1",
					standing: "waiting",
					task: "task_1",
					told: 1,
					wokenAt: 5,
				},
			],
		)
		const fresh = unmigrated()
		migrate(fresh, MIGRATIONS)
		assert.deepStrictEqual(schemaOf(sql), schemaOf(fresh))
	})

	// a session that ended before it could be looked over counts as looked over
	it("count sessions that had ended as looked over, and those still going as not", () => {
		const sql = unmigrated()
		const entry = MIGRATIONS.findIndex((each) => each.includes("ADD COLUMN reviewed"))
		assert.isAbove(entry, 0)
		migrate(sql, MIGRATIONS.slice(0, entry))
		for (const [id, state] of [
			["code_over", "ended"],
			["code_going", "working"],
		] as const) {
			sql.run(
				`INSERT INTO code_sessions (id, owner, title, prompt, harness, checkfu, state, created_at, updated_at)
				VALUES (?, 'ada@example.com', 'Go', 'Go', 'pi', ?, ?, 1, 1)`,
				id,
				`run_${id}`,
				state,
			)
		}
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({ id: Schema.String, reviewed: Schema.Int }),
				"SELECT id, reviewed FROM code_sessions ORDER BY id",
			),
			[
				{ id: "code_going", reviewed: 0 },
				{ id: "code_over", reviewed: 1 },
			],
		)
	})

	// docs gained the words a search finds beyond title and text, and the index holds all three
	it("find a whiteboard drawn before by the words on its shapes, and docs and designs as before", () => {
		const sql = unmigrated()
		const entry = MIGRATIONS.findIndex((each) => each.includes("ADD COLUMN words"))
		assert.isAbove(entry, 0)
		migrate(sql, MIGRATIONS.slice(0, entry))
		for (const [id, kind, title, text] of [
			["d", "doc", "Launch plan", "Ship the pricing page in March"],
			["f", "design", "Checkout screens", ""],
			["w", "whiteboard", "Sketches", ""],
		] as const) {
			sql.run(
				`INSERT INTO docs (id, kind, title, body, text, created_by, created_at, updated_at)
				VALUES (?, ?, ?, 'digest', ?, 'ada@example.com', 1, 1)`,
				id,
				kind,
				title,
				text,
			)
		}
		const shapes = [
			{ id: "a", kind: "sticky", parent: null, text: " Ask Bea about refunds " },
			{ id: "b", kind: "rect", parent: null, text: "" },
			{ id: "c", kind: "draw", parent: null, points: "onboarding", text: 7 },
			{ id: "e", kind: "text", parent: null, text: "Roadmap" },
		]
		shapes.forEach((shape, place) => {
			sql.run(
				"INSERT INTO whiteboard_shapes (doc, id, parent, place, shape) VALUES ('w', ?, NULL, ?, ?)",
				shape.id,
				place,
				JSON.stringify(shape),
			)
		})
		const found = (word: string) =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM docs WHERE rowid IN (SELECT rowid FROM doc_words WHERE doc_words MATCH ?) ORDER BY id",
				`"${word}"`,
			).map((row) => row.id)
		const asked = ["Launch", "pricing", "Checkout", "Sketches", "refunds", "Roadmap", "onboarding"]
		const before = asked.map(found)
		assert.deepStrictEqual(before, [["d"], ["d"], ["f"], ["w"], [], [], []])
		migrate(sql, MIGRATIONS)
		// what was found is found; the whiteboard is found by its words too, and only by words
		assert.deepStrictEqual(asked.map(found), [["d"], ["d"], ["f"], ["w"], ["w"], ["w"], []])
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({ id: Schema.String, words: Schema.String }),
				"SELECT id, words FROM docs ORDER BY id",
			),
			[
				{ id: "d", words: "" },
				{ id: "f", words: "" },
				{ id: "w", words: "Ask Bea about refunds Roadmap" },
			],
		)
		// a doc still follows its title and its text
		sql.run("UPDATE docs SET title = 'Kickoff plan', text = 'Ship the billing page' WHERE id = 'd'")
		assert.deepStrictEqual(["Launch", "Kickoff", "pricing", "billing"].map(found), [
			[],
			["d"],
			[],
			["d"],
		])
	})

	// A bot's memory was a doc everyone read; it is notes now, private to its person (BotNotes.ts).
	it("move each bot's memory doc into a note of its owner, copying it and leaving the doc as it was", () => {
		const sql = unmigrated()
		const move = MIGRATIONS.findIndex((entry) => entry.includes("CREATE TABLE bot_notes"))
		assert.isAbove(move, 0)
		migrate(sql, MIGRATIONS.slice(0, move))
		for (const email of ["ada@example.com", "ben@example.com"]) {
			sql.run("INSERT INTO people (email, name, joined_at) VALUES (?, ?, 1)", email, email)
		}
		const bot = (id: string, owner: string) =>
			sql.run(
				"INSERT INTO bots (id, client, owner, connected, connected_at, may_write, trusted) VALUES (?, 'Claude', ?, 1, 1, 1, 1)",
				id,
				owner,
			)
		const doc = (id: string, of: string, text: string) =>
			sql.run(
				`INSERT INTO docs (id, title, body, text, created_by, created_at, updated_at, memory_of)
				VALUES (?, 'memory', 'digest', ?, 'memory', 1, 7, ?)`,
				id,
				text,
				of,
			)
		bot("agent_a", "ada@example.com")
		bot("agent_b", "ben@example.com")
		bot("agent_c", "ada@example.com")
		bot("agent_d", "ada@example.com")
		doc("memory_a", "agent_a", "Ada likes short PRs.")
		doc("memory_b", "agent_b", "Ben deploys on Fridays.")
		// nothing written, and too much (it was never allowed, but nothing here cuts a text short)
		doc("memory_c", "agent_c", "")
		doc("memory_d", "agent_d", "x".repeat(100_001))
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({
					bot: Schema.String,
					person: Schema.String,
					path: Schema.String,
					text: Schema.String,
				}),
				"SELECT bot, person, path, text FROM bot_notes ORDER BY bot",
			),
			[
				{
					bot: "agent_a",
					person: "ada@example.com",
					path: "memory.md",
					text: "Ada likes short PRs.",
				},
				{
					bot: "agent_b",
					person: "ben@example.com",
					path: "memory.md",
					text: "Ben deploys on Fridays.",
				},
			],
		)
		// each move is a line of its own history: the first, with nothing before
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({
					bot: Schema.String,
					kind: Schema.String,
					was: Schema.NullOr(Schema.String),
				}),
				"SELECT bot, kind, was FROM bot_note_history ORDER BY seq",
			),
			[
				{ bot: "agent_a", kind: "moved", was: null },
				{ bot: "agent_b", kind: "moved", was: null },
			],
		)
		// the docs are as they were: a copy, not a cut; the one too big is left where it is
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({ id: Schema.String, text: Schema.String, memory: Schema.String }),
				"SELECT id, text, memory_of AS memory FROM docs ORDER BY id",
			).map((row) => [row.id, row.text.length, row.memory]),
			[
				["memory_a", 20, "agent_a"],
				["memory_b", 23, "agent_b"],
				["memory_c", 0, "agent_c"],
				["memory_d", 100_001, "agent_d"],
			],
		)
	})

	// A task or a watch runs where it ran until now: in a chat of its own. New ones run in the conversation.
	it("keep every task and watch that was set running in a chat of its own", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) =>
			entry.includes("CREATE TABLE bot_conversation_runs"),
		)
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		sql.run("INSERT INTO people (email, name, joined_at) VALUES ('ada@example.com', 'Ada', 1)")
		sql.run(
			"INSERT INTO bots (id, client, owner, connected, connected_at, may_write, trusted) VALUES ('agent_a', 'Max', 'ada@example.com', 1, 1, 1, 1)",
		)
		sql.run(
			`INSERT INTO bot_tasks (id, bot, person, prompt, cron, timezone, paused, next_at, created_at, updated_at)
			VALUES ('task_1', 'agent_a', 'ada@example.com', 'p', '0 9 * * *', 'UTC', 0, 5, 1, 1)`,
		)
		sql.run(
			`INSERT INTO bot_watches (id, bot, person, prompt, phrase, seen_at, created_at, updated_at)
			VALUES ('watch_1', 'agent_a', 'ada@example.com', 'p', 'outage', 1, 1, 1)`,
		)
		migrate(sql, MIGRATIONS)
		const kept = (table: string) =>
			rows(
				sql,
				Schema.Struct({ runsIn: Schema.String }),
				`SELECT runs_in AS runsIn FROM ${table}`,
			).map((row) => row.runsIn)
		assert.deepStrictEqual([kept("bot_tasks"), kept("bot_watches")], [[], ["chat"]])
		assert.deepStrictEqual(
			rows(sql, Schema.Struct({ kind: Schema.String }), "SELECT kind FROM bot_watches").map(
				(row) => row.kind,
			),
			["phrase"],
		)
	})

	// A task set before becomes an automation with a schedule and one chat step saying its words;
	// a run in the conversation from before is a run that came at its time, and stays.
	it("move a task that is no check-in into an automation, and keep its run", () => {
		const sql = unmigrated()
		// after every entry the move needs is in: the task's once and catch_up columns exist
		const step = MIGRATIONS.findIndex((entry) => entry.includes("ADD COLUMN credential_id"))
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		sql.run("INSERT INTO people (email, name, joined_at) VALUES ('ada@example.com', 'Ada', 1)")
		sql.run(
			"INSERT INTO bots (id, client, owner, connected, connected_at, may_write, trusted) VALUES ('agent_a', 'Max', 'ada@example.com', 1, 1, 1, 1)",
		)
		sql.run(
			`INSERT INTO bot_tasks (id, bot, person, prompt, cron, timezone, paused, runs_in, once, catch_up, next_at, runs, created_at, updated_at)
			VALUES ('task_1', 'agent_a', 'ada@example.com', 'Read the queue
and say what waits', '0 9 * * 1-5', 'UTC', 0, 'conversation', 0, 1, 1800000, 4, 1, 2)`,
		)
		sql.run(
			`INSERT INTO bot_conversation_runs (id, source, source_id, bot, person, slot, patience, title, text, state, created_at, outside)
			VALUES ('run_1', 'task', 'task_1', 'agent_a', 'ada@example.com', 5, 60000, 't', 'x', 'sent', 6, 0)`,
		)
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			rows(sql, Schema.Struct({ id: Schema.String }), "SELECT id FROM bot_tasks"),
			[],
		)
		const moved = rows(
			sql,
			Schema.Struct({
				id: Schema.String,
				title: Schema.String,
				on: Schema.Int,
				turnedOnBy: Schema.NullOr(Schema.String),
				madeByBot: Schema.NullOr(Schema.String),
				createdBy: Schema.String,
				runs: Schema.Int,
				lastSlot: Schema.NullOr(Schema.Int),
				latestDigest: Schema.NullOr(Schema.String),
				liveDigest: Schema.NullOr(Schema.String),
				definition: Schema.String,
			}),
			`SELECT a.id, a.title, a.turned_on AS "on", a.turned_on_by AS turnedOnBy,
				a.made_by_bot AS madeByBot, a.created_by AS createdBy, a.runs,
				a.last_slot AS lastSlot, a.latest_digest AS latestDigest, a.live_digest AS liveDigest,
				v.definition
			FROM automations AS a JOIN automation_versions AS v ON v.automation = a.id AND v.number = a.live`,
		)
		assert.deepStrictEqual(
			moved.map(({ definition, ...rest }): typeof rest & Record<string, Schema.Json> => ({
				...rest,
				...stored(definition),
			})),
			[
				{
					id: "auto_task_1",
					title: "Read the queue and say what waits",
					on: 1,
					turnedOnBy: "ada@example.com",
					madeByBot: "agent_a",
					createdBy: "ada@example.com",
					latestDigest: "moved:task_1",
					liveDigest: "moved:task_1",
					runs: 4,
					lastSlot: 1_799_999,
					trigger: {
						kind: "schedule",
						cron: "0 9 * * 1-5",
						timezone: "UTC",
						once: null,
						catchUp: true,
					},
					start: "chat",
					steps: {
						chat: {
							kind: "chat",
							prompt: "Read the queue\nand say what waits",
							bot: "agent_a",
							runsIn: "chat",
							next: null,
						},
					},
					bot: "",
					budget: 0,
				},
			],
		)
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({ field: Schema.String, now: Schema.String, by: Schema.String }),
				"SELECT field, now, by FROM changes WHERE type = 'automation'",
			),
			[
				{
					field: "created",
					by: "agent_a",
					now: JSON.stringify({
						title: "Read the queue and say what waits",
						description: "",
						movedFrom: "task_1",
					}),
				},
			],
		)
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({ kind: Schema.String }),
				"SELECT kind FROM bot_conversation_runs",
			).map((row) => row.kind),
			["due"],
		)
	})

	// A one-time task moves as one that runs at its moment, once, and turns itself off after; the
	// moment it was due is not marked taken, so it still runs.
	it("move a one-time task into an automation that runs at its moment once", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) => entry.includes("ADD COLUMN credential_id"))
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		sql.run("INSERT INTO people (email, name, joined_at) VALUES ('ada@example.com', 'Ada', 1)")
		sql.run(
			"INSERT INTO bots (id, client, owner, connected, connected_at, may_write, trusted) VALUES ('agent_a', 'Max', 'ada@example.com', 1, 1, 1, 1)",
		)
		sql.run(
			`INSERT INTO bot_tasks (id, bot, person, prompt, cron, timezone, paused, runs_in, once, catch_up, next_at, runs, created_at, updated_at)
			VALUES ('task_2', 'agent_a', 'ada@example.com', 'p', '30 14 20 12 *', 'UTC', 0, 'chat', 1, 0, 1800000, 0, 1, 2)`,
		)
		migrate(sql, MIGRATIONS)
		const moved = rows(
			sql,
			Schema.Struct({
				on: Schema.Int,
				createdBy: Schema.String,
				lastSlot: Schema.NullOr(Schema.Int),
				definition: Schema.String,
			}),
			`SELECT a.turned_on AS "on", a.created_by AS createdBy, a.last_slot AS lastSlot,
				v.definition
			FROM automations AS a JOIN automation_versions AS v ON v.automation = a.id AND v.number = a.live`,
		)
		assert.deepStrictEqual(
			moved.map(({ definition, ...rest }) => ({ ...rest, trigger: stored(definition).trigger })),
			[
				{
					on: 1,
					createdBy: "ada@example.com",
					lastSlot: 1_799_999,
					trigger: {
						kind: "schedule",
						cron: "30 14 20 12 *",
						timezone: "UTC",
						once: 1_800_000,
						catchUp: false,
					},
				},
			],
		)
	})

	// A main bot's check-in stays a task: only the tasks nobody checks in with move over.
	it("say the sessions of a machine disconnected before are over", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) =>
			entry.includes("SELECT id FROM machines WHERE revoked_at IS NOT NULL"),
		)
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		sql.run("INSERT INTO people (email, name, joined_at) VALUES ('ada@example.com', 'Ada', 1)")
		for (const [id, revoked] of [
			["gone", 5],
			["here", null],
		] as const) {
			sql.run(
				`INSERT INTO machines (id, owner, name, connected_at, revoked_at) VALUES (?, 'ada@example.com', ?, 1, ?)`,
				id,
				id,
				revoked,
			)
		}
		for (const [id, machine, terminal, state, asked] of [
			["ready", "gone", "ready", "idle", null],
			["asked_to_end", "gone", "asked_to_end", "working", 4],
			["not_begun", "gone", null, null, null],
			["elsewhere", "here", "elsewhere", "idle", null],
		] as const) {
			sql.run(
				`INSERT INTO code_sessions (id, owner, title, harness, machine, terminal, state, end_asked_at, created_at, updated_at)
				VALUES (?, 'ada@example.com', 'Fix', 'acp', ?, ?, ?, ?, 1, 2)`,
				id,
				machine,
				terminal,
				state,
				asked,
			)
			sql.run(
				"INSERT INTO notices (person, subject_type, subject, state) VALUES ('ada@example.com', 'code_session', ?, 'unread')",
				id,
			)
		}
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					state: Schema.NullOr(Schema.String),
					failed: Schema.NullOr(Schema.String),
					why: Schema.NullOr(Schema.String),
					notice: Schema.String,
				}),
				`SELECT s.id, s.state, s.start_failed AS failed, s.ended_why AS why, n.state AS notice
				FROM code_sessions AS s JOIN notices AS n ON n.subject = s.id ORDER BY s.id`,
			),
			[
				{ id: "asked_to_end", state: "ended", failed: null, why: "stopped", notice: "read" },
				{ id: "elsewhere", state: "idle", failed: null, why: null, notice: "unread" },
				{ id: "not_begun", state: "ended", failed: "other", why: null, notice: "read" },
				{ id: "ready", state: "ended", failed: null, why: null, notice: "read" },
			],
		)
	})

	it("write down who still reads their chats with a bot that went before", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) => entry.includes("CREATE TABLE hosted_bot_readers"))
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		for (const [email, state] of [
			["ada@example.com", "active"],
			["cy@example.com", "removed"],
		] as const) {
			sql.run(
				"INSERT INTO people (email, name, joined_at, state) VALUES (?, 'Name', 1, ?)",
				email,
				state,
			)
		}
		// a bot, whose, whether it is live, when it was retired, and whether it was shared then
		for (const [bot, owner, connected, retired, shared] of [
			["live", "ada@example.com", 1, null, 1],
			["retired_shared", "ada@example.com", 0, 5, 1],
			["retired_mine", "ada@example.com", 0, 5, 0],
			["deleted", "ada@example.com", 0, null, 0],
			["person_gone", "cy@example.com", 0, 5, 0],
		] as const) {
			sql.run(
				"INSERT INTO bots (id, owner, client, connected, connected_at) VALUES (?, ?, 'kira', ?, 1)",
				bot,
				owner,
				connected,
			)
			sql.run(
				`INSERT INTO hosted_bots (bot, name, emoji, instructions, created_at, updated_at, retired_at, shared)
				VALUES (?, 'Max', '', '', 1, 1, ?, ?)`,
				bot,
				retired,
				shared,
			)
			for (const person of [owner, "ben@example.com"]) {
				sql.run(
					`INSERT INTO code_sessions (id, bot, owner, title, prompt, harness, created_at, updated_at)
					VALUES (?, ?, ?, 'Hi', 'Hi', 'pi', 1, 1)`,
					`${bot}:${person}`,
					bot,
					person,
				)
			}
		}
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(sql.all("SELECT bot, person FROM hosted_bot_readers ORDER BY bot"), [
			{ bot: "deleted", person: "ben@example.com" },
			{ bot: "person_gone", person: "ben@example.com" },
			{ bot: "retired_shared", person: "ben@example.com" },
		])
	})

	it("keep every file as it was when one's bytes may be another's too", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) => entry.includes("CREATE TABLE files_new"))
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		sql.run(
			`INSERT INTO files (id, blob, name, kind, size, digest, uploader, uploaded_at, home_type, home, archived, created_at, updated_at, uploaded_for)
			VALUES ('on', 'b1', 'a.png', 'image/png', 9, 'd', 'ada@example.com', 1, 'issue', 'i', 1, 2, 3, NULL),
				('loose', 'b2', 'b.png', 'image/png', 8, 'e', 'agent_a', 4, NULL, NULL, 0, 5, 6, 'ada@example.com')`,
		)
		const all = () => ["files", "blob_copies"].map((table) => sql.all(`SELECT * FROM ${table}`))
		const before = all()
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(all(), before)
		assert.deepStrictEqual(sql.all("SELECT * FROM blobs_gone"), [])
	})

	it("keep a pending attachment available to backups taken before the upgrade", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) =>
			entry.includes("CREATE TABLE backup_files_waiting"),
		)
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		sql.run(
			`INSERT INTO files (id, blob, name, kind, size, digest, uploader, uploaded_at, home_type, home, created_at, updated_at)
			VALUES ('f', 'bytes', 'a.png', 'image/png', 9, 'digest', 'ada@example.com', 1, 'issue', 'i', 1, 2)`,
		)
		migrate(sql, MIGRATIONS)
		sql.run("DELETE FROM files WHERE id = 'f'")
		const board = makeBoard(sql)
		assert.deepStrictEqual(board.files.sweep(10), [])
		assert.deepStrictEqual(board.copies.due(10, 1), [
			{ blob: "bytes", kind: "image/png", size: 9, digest: "digest" },
		])
		board.copies.found("bytes", "kept", 10)
		assert.deepStrictEqual(board.files.sweep(11), ["bytes"])
	})

	it("keep a main bot's check-in a task", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) => entry.includes("ADD COLUMN credential_id"))
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		sql.run(
			`INSERT INTO bot_tasks (id, bot, person, prompt, cron, timezone, paused, runs_in, next_at, created_at, updated_at)
			VALUES ('task_check', 'agent_a', 'ada@example.com', 'Good morning', '0 9 * * 1-5', 'UTC', 0, 'conversation', 1800000, 1, 1)`,
		)
		sql.run(
			`INSERT INTO bot_tasks (id, bot, person, prompt, cron, timezone, paused, runs_in, next_at, created_at, updated_at)
			VALUES ('task_move', 'agent_a', 'ada@example.com', 'Water the plants', '0 9 * * *', 'UTC', 1, 'chat', NULL, 1, 1)`,
		)
		sql.run(
			"INSERT INTO main_bots (person, bot, task, at) VALUES ('ada@example.com', 'agent_a', 'task_check', 1)",
		)
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			rows(sql, Schema.Struct({ id: Schema.String }), "SELECT id FROM bot_tasks ORDER BY id"),
			[{ id: "task_check" }],
		)
		const moved = rows(
			sql,
			Schema.Struct({ id: Schema.String, on: Schema.Int, definition: Schema.String }),
			`SELECT a.id, a.turned_on AS "on", v.definition FROM automations AS a
			JOIN automation_versions AS v ON v.automation = a.id AND v.number = a.live`,
		)
		assert.deepStrictEqual(
			moved.map(({ definition, ...rest }): typeof rest & Record<string, Schema.Json> => ({
				...rest,
				...stored(definition),
			})),
			[
				{
					id: "auto_task_move",
					on: 0,
					start: "chat",
					bot: "",
					budget: 0,
					trigger: {
						kind: "schedule",
						cron: "0 9 * * *",
						timezone: "UTC",
						once: null,
						catchUp: false,
					},
					steps: {
						chat: {
							kind: "chat",
							prompt: "Water the plants",
							bot: "agent_a",
							runsIn: "local",
							next: null,
						},
					},
				},
			],
		)
	})

	it("let go of a script's run that went in a terminal, and of no other", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) => entry.includes("DELETE FROM code_script_runs"))
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		const states = {
			in_terminal: '{"_tag":"Going","terminal":"t9","port":55000,"address":null}',
			going: '{"_tag":"Going","port":55010}',
			over: '{"_tag":"Over","why":"exited","code":1,"output":"terminal: none"}',
			unread: "not JSON",
		}
		for (const [id, state] of Object.entries(states)) {
			sql.run(
				"INSERT INTO code_script_runs (session, id, state, created_at) VALUES (?, ?, ?, 1)",
				`s_${id}`,
				id,
				state,
			)
		}
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM code_script_runs ORDER BY id",
			),
			[{ id: "going" }, { id: "over" }, { id: "unread" }],
		)
	})

	it("have a bot shared already ask again before it writes a file or uses a program, and no other", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) => entry.includes('\'"writes":"always"\''))
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		const folders = (writes: string) =>
			JSON.stringify([{ machine: "m1", project: "p1", name: 'The "writes":"always" one', writes }])
		sql.run("INSERT INTO people (email, name, joined_at) VALUES ('ada@example.com', 'Ada', 1)")
		for (const [bot, shared] of [
			["everyone", 1],
			["ben", 0],
			["alone", 0],
		] as const) {
			sql.run(
				"INSERT INTO bots (id, owner, client, connected, connected_at) VALUES (?, 'ada@example.com', 'kira', 1, 1)",
				bot,
			)
			sql.run(
				`INSERT INTO hosted_bots (bot, name, emoji, instructions, created_at, updated_at, shared, behind, machine_folders)
				VALUES (?, 'Max', '', '', 1, 1, ?, 0, ?)`,
				bot,
				shared,
				folders("always"),
			)
			sql.run(
				"INSERT INTO bot_programs (id, bot, machine, program, tools, created_at) VALUES (?, ?, 'm1', '{}', '[{}]', 1)",
				`program_${bot}`,
				bot,
			)
		}
		sql.run(
			"INSERT INTO hosted_bot_people (bot, person, added_at) VALUES ('ben', 'ben@example.com', 1)",
		)
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({
					bot: Schema.String,
					behind: Schema.Int,
					folders: Schema.String,
					tools: Schema.String,
				}),
				`SELECT h.bot, h.behind, h.machine_folders AS folders, p.tools
				FROM hosted_bots h JOIN bot_programs p ON p.bot = h.bot ORDER BY h.bot`,
			),
			[
				{ bot: "alone", behind: 0, folders: folders("always"), tools: "[{}]" },
				{ bot: "ben", behind: 1, folders: folders("each"), tools: "[]" },
				{ bot: "everyone", behind: 1, folders: folders("each"), tools: "[]" },
			],
		)
	})

	// SEEN: undoing "Granted an approval ahead" said it was undone, and its bot went on using it
	it("revoke the approvals given ahead that somebody undid, and no other", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) => entry.includes("|| ':undone'"))
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		const lined = (id: string, now: boolean, undoes: number) => {
			sql.run(
				`INSERT INTO changes (key, type, record, field, was, now, by, kind, door, at, undoes, outside)
				VALUES (?, 'standing', ?, 'archived', ?, ?, 'ada@example.com', 'person', 'screen', 2, ?, 0)`,
				`${id}:${undoes}`,
				id,
				JSON.stringify(!now),
				JSON.stringify(now),
				undoes,
			)
		}
		for (const [id, state, archived] of [
			["kept", "active", 0],
			["undone", "active", 1],
			["undone_and_back", "active", 0],
			["undone_once_spent", "spent", 1],
		] as const) {
			sql.run(
				`INSERT INTO standing_approvals (id, bot, connection, tool, fixed, uses, remaining, expires_at, state, granted_by, archived, created_at, updated_at)
				VALUES (?, 'bot', 'link', 'post', '{}', 5, 3, 9000000000000, ?, 'ada@example.com', ?, 1, 1)`,
				id,
				state,
				archived,
			)
		}
		lined("undone", true, 1)
		lined("undone_and_back", true, 2)
		lined("undone_and_back", false, 3)
		lined("undone_once_spent", true, 4)
		const before = Date.now()
		migrate(sql, MIGRATIONS)
		const Kept = Schema.Struct({ id: Schema.String, state: Schema.String, updated: Schema.Int })
		const read = () =>
			rows(sql, Kept, "SELECT id, state, updated_at AS updated FROM standing_approvals ORDER BY id")
		const after = read()
		assert.deepStrictEqual(
			after.map(({ id, state, updated }) => [id, state, updated === 1]),
			[
				["kept", "active", true],
				["undone", "revoked", false],
				["undone_and_back", "active", true],
				["undone_once_spent", "spent", true],
			],
		)
		assert.isAtLeast(after[1]?.updated ?? 0, before - 1000)
		// as the board's own revoke of one writes it
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({
					record: Schema.String,
					was: Schema.String,
					now: Schema.String,
					by: Schema.String,
					kind: Schema.String,
					door: Schema.String,
					at: Schema.Int,
				}),
				`SELECT record, was, now, by, kind, door, at FROM changes
				WHERE type = 'standing' AND field = 'state'`,
			),
			[
				{
					record: "undone",
					was: '"active"',
					now: '"revoked"',
					by: "standing",
					kind: "system",
					door: "system",
					at: after[1]?.updated ?? 0,
				},
			],
		)
		// its bot can no longer use it, and can use the ones nobody took back
		sql.run(
			`INSERT INTO connection_tools (id, connection, name, description, read_only, policy, created_at, updated_at)
			VALUES ('link/post', 'link', 'post', '', 0, 'ask', 1, 1)`,
		)
		const { standing } = makeBoard(sql)
		const call = { bot: "bot", connection: "link", tool: "post", input: {}, marked: false }
		const used = new Set(Array.from({ length: 6 }, () => standing.use(call, 5)?.id))
		assert.sameMembers([...used], ["kept", "undone_and_back"])
	})
})
