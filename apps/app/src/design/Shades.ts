import { shaderIn } from "@kira/board/Shader"
import type { Shader, ShaderEffect } from "@kira/board/Shader"
import { Effect, Schema, Stream } from "effect"
import { Component, Mount } from "effect/ui"
import { withShots } from "./Export.ts"

// What a shader layer is filled with, drawn. Each effect is a function from a point of the layer
// to a color, run on the graphics card for every pixel. One WebGL canvas, never shown, paints
// every shader of a document, and each layer's own canvas is given a copy: a browser keeps only
// a few WebGL canvases alive, and a design may hold many shaders. Where there is no WebGL nothing
// is painted, and the layer shows the gradient of its colors it has as a style.

/** What every effect is written with: the layer's size, its settings, noise, and its colors. */
const HEAD = `
precision highp float;
uniform vec2 size;      // the layer, in its own pixels
uniform float density;  // pixels drawn for each of those
uniform float time;
uniform float scale;
uniform float strength;
uniform vec3 colors[6];
uniform int count;

float hash(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}
float noise(vec2 p) {
	vec2 cell = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(hash(cell), hash(cell + vec2(1.0, 0.0)), u.x),
		mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), u.x),
		u.y);
}
float clouds(vec2 p) {
	float sum = 0.0;
	float part = 0.5;
	for (int i = 0; i < 4; i++) {
		sum += part * noise(p);
		p = p * 2.03 + 17.0;
		part *= 0.5;
	}
	return sum / 0.9375;
}
// the colors as one gradient, 0 the first and 1 the last
vec3 along(float t) {
	float at = clamp(t, 0.0, 1.0) * float(count - 1);
	vec3 color = colors[0];
	for (int i = 1; i < 6; i++) {
		if (i >= count) break;
		color = mix(color, colors[i], clamp(at - float(i - 1), 0.0, 1.0));
	}
	return color;
}
// one of the colors, by its place
vec3 nth(float n) {
	vec3 color = colors[0];
	for (int i = 1; i < 6; i++) {
		if (i >= count) break;
		if (float(i) <= n + 0.5) color = colors[i];
	}
	return color;
}
`

/** Each effect: `px` is the point in the layer's pixels, `p` from its middle in its shorter side. */
const PAINTS: Readonly<Record<ShaderEffect, string>> = {
	// each color a soft spot that wanders, the space between them swirled
	mesh: `
vec3 paint(vec2 px, vec2 p) {
	float t = time * 0.35;
	p += strength * 0.35 * vec2(sin(p.y * 4.0 + t * 1.3), cos(p.x * 4.0 - t));
	vec3 sum = vec3(0.0);
	float all = 0.0;
	for (int i = 0; i < 6; i++) {
		if (i >= count) break;
		float n = float(i);
		vec2 spot = 0.45 * vec2(sin(t * (0.6 + 0.13 * n) + n * 2.4), cos(t * (0.5 + 0.17 * n) + n * 1.7));
		float near = 1.0 / (0.02 + pow(length(p - spot), 3.0));
		sum += colors[i] * near;
		all += near;
	}
	return sum / all;
}`,
	// the colors in soft bands, with grit where one turns into the next
	grain: `
vec3 paint(vec2 px, vec2 p) {
	float t = clouds(p * 1.6 + vec2(time * 0.08, time * 0.05)) * 1.6 - 0.3;
	float grit = hash(floor(px) + floor(time * 8.0)) - 0.5;
	return along(t + grit * strength * 0.7);
}`,
	// two neighbouring colors only, mixed by a pattern of square dots
	dither: `
float order(vec2 at) {
	vec2 a = mod(at, 2.0);
	vec2 b = mod(floor(at / 2.0), 2.0);
	float fine = mod(2.0 * a.x + 3.0 * a.y, 4.0);
	float coarse = mod(2.0 * b.x + 3.0 * b.y, 4.0);
	return (4.0 * fine + coarse + 0.5) / 16.0;
}
vec3 paint(vec2 px, vec2 p) {
	float dot_ = 2.0 + floor(strength * 8.0);
	vec2 cell = floor(px / dot_);
	vec2 q = p - (px - (cell + 0.5) * dot_) / (min(size.x, size.y) * scale);
	float t = clouds(q * 2.0 + vec2(time * 0.1, -time * 0.07)) * 1.6 - 0.3;
	float at = clamp(t, 0.0, 1.0) * float(count - 1);
	return nth(floor(at + order(cell)));
}`,
	// a grid of dots over the first color, growing and shrinking as a wave goes through them
	dots: `
vec3 paint(vec2 px, vec2 p) {
	float gap = 16.0 * scale;
	vec2 cell = floor(px / gap);
	vec2 in_ = (fract(px / gap) - 0.5) * gap;
	float wave = 0.5 + 0.5 * sin(dot(cell, vec2(0.35, 0.22)) - time * 1.6);
	float radius = gap * (0.08 + 0.4 * strength * (0.35 + 0.65 * wave));
	float soft = 0.75 / density;
	float inside = 1.0 - smoothstep(radius - soft, radius + soft, length(in_));
	float n = 1.0 + floor(hash(cell) * float(count - 1));
	return mix(colors[0], nth(n), inside);
}`,
	// stripes of the colors, bent
	waves: `
vec3 paint(vec2 px, vec2 p) {
	float bend = strength * 0.3 * (sin(p.x * 5.0 + time) + 0.5 * sin(p.x * 9.0 - time * 0.7));
	float at = fract((p.y + bend) * 1.2) * float(count);
	float n = floor(at);
	float after = n + 1.0 >= float(count) ? 0.0 : n + 1.0;
	float soft = 1.5 * float(count) / (density * min(size.x, size.y) * scale);
	return mix(nth(n), nth(after), smoothstep(1.0 - soft, 1.0, fract(at)));
}`,
	// smoke: noise bent by noise, its contrast the strength
	noise: `
vec3 paint(vec2 px, vec2 p) {
	vec2 q = p * 2.5;
	vec2 bent = vec2(clouds(q + time * 0.1), clouds(q + 5.2 - time * 0.08));
	float t = clouds(q + 2.0 * bent);
	return along(0.5 + (t - 0.5) * (1.0 + 4.0 * strength));
}`,
}

const FOOT = `
void main() {
	vec2 px = gl_FragCoord.xy / density;
	px.y = size.y - px.y;
	gl_FragColor = vec4(paint(px, (px - 0.5 * size) / (min(size.x, size.y) * scale)), 1.0);
}
`

/** An effect's whole program, as the graphics card is given it. */
export const sourceOf = (effect: ShaderEffect): string => HEAD + PAINTS[effect] + FOOT

const CORNERS = `
attribute vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }
`

/** A solid color as the graphics card takes it: its three parts, each 0 to 1. */
export const partsOf = (color: string): ReadonlyArray<number> =>
	[1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16) / 255)

/** What is painted: the layer's size in its own pixels, how finely, and how far it has moved. */
export interface Shot {
	readonly width: number
	readonly height: number
	readonly density: number
	readonly time: number
}

type Painter = (shader: Shader, shot: Shot) => HTMLCanvasElement | undefined

/** The document's one painter: paints a shader on its canvas and answers it, to be copied at once. */
const painterIn = (document: Document): Painter | undefined => {
	const canvas = document.createElement("canvas")
	const gl = canvas.getContext("webgl", { antialias: false, alpha: false })
	if (gl === null) {
		return undefined
	}
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
	gl.enableVertexAttribArray(0)
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
	const compiled = (type: number, source: string) => {
		const shader = gl.createShader(type)
		if (shader !== null) {
			gl.shaderSource(shader, source)
			gl.compileShader(shader)
		}
		return shader
	}
	const programs = new Map<ShaderEffect, WebGLProgram | undefined>()
	const programOf = (effect: ShaderEffect) => {
		if (!programs.has(effect)) {
			const program = gl.createProgram()
			const corners = compiled(gl.VERTEX_SHADER, CORNERS)
			const paint = compiled(gl.FRAGMENT_SHADER, sourceOf(effect))
			if (program !== null && corners !== null && paint !== null) {
				gl.attachShader(program, corners)
				gl.attachShader(program, paint)
				gl.bindAttribLocation(program, 0, "corner")
				gl.linkProgram(program)
			}
			programs.set(
				effect,
				program !== null && gl.getProgramParameter(program, gl.LINK_STATUS) === true
					? program
					: undefined,
			)
		}
		return programs.get(effect)
	}
	return (shader, shot) => {
		const program = gl.isContextLost() ? undefined : programOf(shader.effect)
		if (program === undefined) {
			return undefined
		}
		canvas.width = Math.max(1, Math.round(shot.width * shot.density))
		canvas.height = Math.max(1, Math.round(shot.height * shot.density))
		gl.viewport(0, 0, canvas.width, canvas.height)
		gl.useProgram(program)
		const at = (name: string) => gl.getUniformLocation(program, name)
		gl.uniform2f(at("size"), shot.width, shot.height)
		gl.uniform1f(at("density"), shot.density)
		gl.uniform1f(at("time"), shot.time)
		gl.uniform1f(at("scale"), shader.scale)
		gl.uniform1f(at("strength"), shader.strength)
		gl.uniform3fv(at("colors"), shader.colors.flatMap(partsOf))
		gl.uniform1i(at("count"), shader.colors.length)
		gl.drawArrays(gl.TRIANGLES, 0, 3)
		return canvas
	}
}

const painters = new WeakMap<Document, { readonly paint: Painter | undefined }>()
const painterFor = (document: Document): Painter | undefined => {
	const held = painters.get(document) ?? { paint: painterIn(document) }
	painters.set(document, held)
	return held.paint
}

/** The most pixels a layer is painted with, however large it is or near it is looked at. */
const PIXELS_MOST = 1_500_000

/** How finely a layer is painted: as it is shown, kept to what is painted in time. */
export const densityOf = (width: number, height: number, shown: number): number =>
	Math.min(shown, Math.sqrt(PIXELS_MOST / Math.max(1, width * height)))

/** Where a shader that does not move stands: a moment in, when its colors are well apart. */
const STILL_AT = 12
/** Painted this often at most while it moves, in milliseconds. */
const EVERY = 33

/** A shader as a picture's address, for where a layer is saved; none where it cannot be painted. */
export const shotOf = (
	document: Document,
	content: string,
	size: { readonly width: number; readonly height: number },
	scale: number,
): string | undefined => {
	const shader = shaderIn(content)
	const density = densityOf(size.width, size.height, scale)
	return shader === undefined
		? undefined
		: painterFor(document)?.(shader, { ...size, density, time: STILL_AT })?.toDataURL("image/png")
}

/** How finely a shader is painted for a file: twice its size, as a picture is on most screens. */
const SAVED_AT = 2

/** A layer's HTML as it is saved or sent: each shader in it as a picture of it, still. */
export const shadersShot = (html: string): string =>
	withShots(html, (content, size) => shotOf(document, content, size, SAVED_AT))

/**
 * On a shader layer's canvas: paints it as it is set, again when it is set another way, and over
 * and over while it moves and can be seen. It is still for a person who asks for less motion.
 */
export const Shade = Mount.make(
	"DesignStage.Shade",
	{ args: { content: Schema.String } },
	(node: HTMLCanvasElement, _args, changes) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const window = node.ownerDocument.defaultView
				const still = window?.matchMedia?.("(prefers-reduced-motion: reduce)")
				let shader: Shader | undefined
				let time = STILL_AT
				let last = 0
				let frame = 0
				/** what is on the canvas now, so the same is not painted twice */
				let painted = ""
				const paint = (now: number) => {
					frame = window?.requestAnimationFrame(paint) ?? 0
					if (shader === undefined || now - last < EVERY) {
						return
					}
					// a tab left and come back to goes on from where it was
					const passed = Math.min(now - last, 100) / 1000
					last = now
					time = still?.matches === true || shader.speed === 0 ? time : time + passed * shader.speed
					const width = node.offsetWidth
					const height = node.offsetHeight
					if (width === 0 || height === 0) {
						return
					}
					const zoom = node.getBoundingClientRect().width / width
					const density = densityOf(width, height, zoom * (window?.devicePixelRatio ?? 1))
					const next = JSON.stringify([shader, width, height, density, time])
					if (next === painted) {
						return
					}
					const painter = painterFor(node.ownerDocument)
					if (painter === undefined) {
						// no WebGL here: the layer stays its gradient
						window?.cancelAnimationFrame(frame)
						return
					}
					const from = painter(shader, { width, height, density, time })
					if (from === undefined) {
						// the graphics card let go of it: a new painter is made for the next frame
						painters.delete(node.ownerDocument)
						last = now + 1000
						return
					}
					painted = next
					node.width = from.width
					node.height = from.height
					node.getContext("2d")?.drawImage(from, 0, 0)
				}
				const seen =
					window === null || typeof window.IntersectionObserver !== "function"
						? undefined
						: new window.IntersectionObserver((entries) => {
								window.cancelAnimationFrame(frame)
								if (entries.at(-1)?.isIntersecting === true) {
									frame = window.requestAnimationFrame(paint)
								}
							})
				seen?.observe(node)
				return {
					set: (content: string) => {
						shader = shaderIn(content)
					},
					stop: () => {
						seen?.disconnect()
						window?.cancelAnimationFrame(frame)
					},
				}
			}),
			({ stop }) => Effect.sync(stop),
		).pipe(
			Effect.flatMap(({ set }) =>
				Stream.runForEach(changes, ({ content }) => Effect.sync(() => set(content))),
			),
			Effect.as(Component.noop),
			Effect.scoped,
		),
)

/** What each effect is called, and what its strength does to it. */
export const EFFECT_WORDS: Readonly<
	Record<ShaderEffect, { readonly name: string; readonly strength: string }>
> = {
	mesh: { name: "Mesh gradient", strength: "Swirl" },
	grain: { name: "Grain gradient", strength: "Grain" },
	dither: { name: "Dithering", strength: "Dot size" },
	dots: { name: "Dot grid", strength: "Dot size" },
	waves: { name: "Waves", strength: "Bend" },
	noise: { name: "Noise", strength: "Contrast" },
}
