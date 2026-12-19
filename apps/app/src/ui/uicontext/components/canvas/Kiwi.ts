import { Predicate } from "effect"

// A compact binary format some design apps write their clipboard in: a schema (the types of one build of
// the app) and a message of that schema. A paste carries its own schema, so reading it needs no
// knowledge of the build that wrote it. A reader, and a writer for the tests.

export type Value =
	| null
	| boolean
	| number
	| bigint
	| string
	| Uint8Array
	| ReadonlyArray<Value>
	| { readonly [key: string]: Value }

const builtin = ["bool", "byte", "int", "uint", "float", "string", "int64", "uint64"] as const

export interface Field {
	readonly name: string
	/** a builtin's name, or a definition's */
	readonly type: string
	readonly array: boolean
	/** a message's field id, an enum's number */
	readonly value: number
}
export interface Definition {
	readonly name: string
	readonly kind: "enum" | "struct" | "message"
	readonly fields: ReadonlyArray<Field>
}
export type Schema = ReadonlyArray<Definition>

const kinds = ["enum", "struct", "message"] as const

const reader = (data: Uint8Array) => {
	let at = 0
	const byte = () => {
		if (at >= data.length) {
			throw new Error("it ends early")
		}
		return data[at++] ?? 0
	}
	const uint = () => {
		let n = 0
		for (let shift = 0; ; shift += 7) {
			if (shift > 49) {
				throw new Error("a number is too long")
			}
			const b = byte()
			n += (b & 127) * 2 ** shift
			if ((b & 128) === 0) {
				return n
			}
		}
	}
	const uint64 = () => {
		let n = 0n
		for (let shift = 0n; ; shift += 7n) {
			if (shift > 70n) {
				throw new Error("a number is too long")
			}
			const b = byte()
			n |= BigInt(b & 127) << shift
			if ((b & 128) === 0) {
				return n
			}
		}
	}
	const int = () => {
		const n = uint()
		// zigzag: even is positive, odd negative
		return n % 2 === 0 ? n / 2 : -(n + 1) / 2
	}
	const float = () => {
		const first = byte()
		if (first === 0) {
			return 0
		}
		if (at + 3 > data.length) {
			throw new Error("it ends early")
		}
		let bits =
			first | ((data[at] ?? 0) << 8) | ((data[at + 1] ?? 0) << 16) | ((data[at + 2] ?? 0) << 24)
		at += 3
		// the exponent is stored first, so small numbers take one byte
		bits = (bits << 23) | (bits >>> 9)
		const view = new DataView(new ArrayBuffer(4))
		view.setInt32(0, bits)
		return view.getFloat32(0)
	}
	const string = () => {
		const start = at
		while (byte() !== 0) {
			continue
		}
		return new TextDecoder().decode(data.subarray(start, at - 1))
	}
	const bytes = (n: number) => {
		if (at + n > data.length) {
			throw new Error("it ends early")
		}
		at += n
		return data.slice(at - n, at)
	}
	return {
		byte,
		uint,
		uint64,
		int,
		int64: () => {
			const n = uint64()
			return (n & 1n) === 0n ? n >> 1n : ~(n >> 1n)
		},
		float,
		string,
		bytes,
	}
}

/** The schema a paste carries. */
export const readSchema = (data: Uint8Array): Schema => {
	const r = reader(data)
	const raw = Array.from({ length: r.uint() }, () => ({
		name: r.string(),
		kind: r.byte(),
		fields: Array.from({ length: r.uint() }, () => ({
			name: r.string(),
			type: r.int(),
			array: r.byte() !== 0,
			value: r.uint(),
		})),
	}))
	return raw.map((d) => {
		const kind = kinds[d.kind]
		if (kind === undefined) {
			throw new Error("it has a kind of type this reader doesn't know")
		}
		return {
			name: d.name,
			kind,
			fields: d.fields.map((f) => {
				const type = f.type < 0 ? builtin[~f.type] : raw[f.type]?.name
				if (type === undefined) {
					throw new Error("it names a type it doesn't define")
				}
				return { name: f.name, type, array: f.array, value: f.value }
			}),
		}
	})
}

/** A message of the definition `root`. A field the schema doesn't name is an error: its size can't be known. */
export const readMessage = (schema: Schema, root: string, data: Uint8Array): Value => {
	const defs = new Map(schema.map((d) => [d.name, d]))
	const r = reader(data)
	const one = (type: string, depth: number): Value => {
		if (depth > 64) {
			throw new Error("it nests too deeply")
		}
		switch (type) {
			case "bool":
				return r.byte() !== 0
			case "byte":
				return r.byte()
			case "int":
				return r.int()
			case "uint":
				return r.uint()
			case "float":
				return r.float()
			case "string":
				return r.string()
			case "int64":
				return r.int64()
			case "uint64":
				return r.uint64()
		}
		const def = defs.get(type)
		if (def === undefined) {
			throw new Error(`it names a type it doesn't define: ${type}`)
		}
		if (def.kind === "enum") {
			const n = r.uint()
			return def.fields.find((f) => f.value === n)?.name ?? n
		}
		const out: Record<string, Value> = {}
		if (def.kind === "struct") {
			for (const f of def.fields) {
				out[f.name] = field(f, depth)
			}
			return out
		}
		for (;;) {
			const id = r.uint()
			if (id === 0) {
				return out
			}
			const f = def.fields.find((x) => x.value === id)
			if (f === undefined) {
				throw new Error(`it has a field its schema doesn't name: ${def.name} ${id}`)
			}
			out[f.name] = field(f, depth)
		}
	}
	const field = (f: Field, depth: number): Value => {
		if (!f.array) {
			return one(f.type, depth + 1)
		}
		const n = r.uint()
		if (f.type === "byte") {
			return r.bytes(n)
		}
		if (n > data.length) {
			throw new Error("a list is longer than the paste")
		}
		return Array.from({ length: n }, () => one(f.type, depth + 1))
	}
	return one(root, 0)
}

// --- writing, for the tests -----------------------------------------------------------------------

const writer = () => {
	const out: Array<number> = []
	const uint = (n: number) => {
		do {
			const b = n % 128
			n = Math.floor(n / 128)
			out.push(n > 0 ? b | 128 : b)
		} while (n > 0)
	}
	const int = (n: number) => uint(n < 0 ? -2 * n - 1 : 2 * n)
	const float = (x: number) => {
		const view = new DataView(new ArrayBuffer(4))
		view.setFloat32(0, x)
		let bits = view.getInt32(0)
		if ((bits & 0x7f_80_00_00) === 0 && Number.isNaN(x)) {
			bits = 0
		}
		bits = (bits >>> 23) | (bits << 9)
		if ((bits & 255) === 0) {
			out.push(0)
			return
		}
		out.push(bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, (bits >>> 24) & 255)
	}
	const string = (s: string) => {
		out.push(...new TextEncoder().encode(s), 0)
	}
	return { out, uint, int, float, string, byte: (b: number) => out.push(b) }
}

/** A type, or an enum's value, the schema doesn't have: there is no way to write it. */
class NotInSchema extends Error {
	constructor(what: string) {
		super(`kiwi: ${what} isn't in the schema`)
	}
}
const notInSchema = (what: string): never => {
	throw new NotInSchema(what)
}

/** The schema as bytes. */
export const writeSchema = (schema: Schema): Uint8Array => {
	const w = writer()
	const index = new Map(schema.map((d, i) => [d.name, i]))
	w.uint(schema.length)
	for (const d of schema) {
		w.string(d.name)
		w.byte(kinds.indexOf(d.kind))
		w.uint(d.fields.length)
		for (const f of d.fields) {
			w.string(f.name)
			const b = (builtin as ReadonlyArray<string>).indexOf(f.type)
			w.int(b >= 0 ? ~b : (index.get(f.type) ?? notInSchema(f.type)))
			w.byte(f.array ? 1 : 0)
			w.uint(f.value)
		}
	}
	return new Uint8Array(w.out)
}

/** A value the writer was handed for a field of another type: the message would not read back. */
class Mistyped extends Error {
	constructor(type: string, v: Value) {
		super(`kiwi: a ${type} cannot be written from ${typeof v}`)
	}
}
const isList = (v: Value): v is ReadonlyArray<Value> => Array.isArray(v)
const numberOf = (type: string, v: Value): number => {
	if (typeof v !== "number") {
		throw new Mistyped(type, v)
	}
	return v
}
const stringOf = (v: Value): string => {
	if (typeof v !== "string") {
		throw new Mistyped("string", v)
	}
	return v
}
const recordOf = (type: string, v: Value): { readonly [key: string]: Value } => {
	if (v === null || typeof v !== "object" || isList(v) || Predicate.isUint8Array(v)) {
		throw new Mistyped(type, v)
	}
	return v
}
const listOf = (type: string, v: Value): ReadonlyArray<Value> | Uint8Array => {
	if (!isList(v) && !Predicate.isUint8Array(v)) {
		throw new Mistyped(type, v)
	}
	return v
}

/** A message of `root` as bytes; fields it leaves out are not written. */
export const writeMessage = (schema: Schema, root: string, value: Value): Uint8Array => {
	const defs = new Map(schema.map((d) => [d.name, d]))
	const w = writer()
	const one = (type: string, v: Value): void => {
		switch (type) {
			case "bool":
				w.byte(v === true ? 1 : 0)
				return
			case "byte":
				w.byte(numberOf(type, v))
				return
			case "int":
				w.int(numberOf(type, v))
				return
			case "uint":
				w.uint(numberOf(type, v))
				return
			case "float":
				w.float(numberOf(type, v))
				return
			case "string":
				w.string(stringOf(v))
				return
		}
		const def = defs.get(type) ?? notInSchema(type)
		if (def.kind === "enum") {
			w.uint((def.fields.find((f) => f.name === v) ?? notInSchema(`that ${type}`)).value)
			return
		}
		const rec = recordOf(type, v)
		if (def.kind === "struct") {
			for (const f of def.fields) {
				field(f, rec[f.name] ?? null)
			}
			return
		}
		for (const f of def.fields) {
			const value = rec[f.name]
			if (value === undefined) {
				continue
			}
			w.uint(f.value)
			field(f, value)
		}
		w.uint(0)
	}
	const field = (f: Field, v: Value) => {
		if (!f.array) {
			return one(f.type, v)
		}
		const items = listOf(f.type, v)
		w.uint(items.length)
		if (Predicate.isUint8Array(items)) {
			w.out.push(...items)
		} else {
			for (const item of items) {
				one(f.type, item)
			}
		}
	}
	one(root, value)
	return new Uint8Array(w.out)
}
