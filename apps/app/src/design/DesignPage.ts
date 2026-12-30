import { searchFold } from "@kira/board/SearchTerms"
import { ownKeysOf } from "../OwnKeysHere.ts"
import { ImportWeb } from "./ImportWeb.ts"
import { LabelVersion } from "./LabelVersion.ts"
import { Compare } from "./Compare.ts"
import { keptDrawn, placeKept } from "../Drawn.ts"
import { mixedAcross } from "./MixedAcross.ts"
import { shownAs, typedIn } from "./TextParts.ts"
import { whenHidden } from "../WhenHidden.ts"
import {
	anchors,
	alsoOf,
	textsPicked,
	PHONE_LOOKS,
	EMPTY_PASTE,
	centredOn,
	designTrail,
	linkTarget,
	stillThere,
	linkTargets,
	nudged,
	readCanvas,
	isLocked,
	readFile,
	motionsOf,
	textStylesOf,
	themeModeOf,
	tokensOf,
	SAVES,
	TOOL_KEYS,
	earlierShown,
	onAPhone,
	withComing,
	labelledVersions,
} from "./DesignPageRead.ts"
import { DesignPageMessage } from "./DesignPageMessages.ts"
import { PanelsAway } from "./Panels.ts"
import { followedNow, isBehind } from "./Follow.ts"
import { WORDS_STAY, WordsSaying } from "./CursorChat.ts"
import { styles } from "./DesignPageStyles.ts"
import { copiedHtml } from "@kira/board/CopiedWords"
import { componentsOf, drawn, textsOf } from "./Components.ts"
import { atWidths, seenAt, triedOn, tryingOf, widthChanges, widthsOffered } from "./LayerWidths.ts"
import { Present } from "./Present.ts"
import { heardOnRow, keysOf } from "./Keys.ts"
import type { CanvasVersion } from "@kira/board/Designs"
import { Component, Head, Mount, Subscription } from "effect/ui"
import type { View } from "effect/ui"
import { ExportSection } from "./ExportSection.ts"
import { settingsFor, formatsFor } from "./ExportSettings.ts"
import { CopyText } from "../Clipboard.ts"
import { ShareMenu } from "../ShareMenu.ts"
import { designLinks } from "./LinkTo.ts"
import { CopyHtml } from "./CopyHtml.ts"
import { HtmlSubscription } from "effect/ui/html"
import type { Html } from "effect/ui/html"
import { Effect, Option, Stream } from "effect"
import { meOf, peopleOf, prefixShown, projectsOf } from "../Kira.ts"
import { NO_STEPS } from "./Steps.ts"
import { AgentEdits } from "./AgentEdits.ts"
import { colorOf, facing, inFrames, workingIn, RINGED_MS, ringed } from "./AtWork.ts"
import { ConnectAgent } from "./ConnectAgent.ts"
import { QUIET_AFTER_MS } from "@kira/board/AtWork"
import { BotFace } from "../bots/Face.ts"
import { pickedWithin, recoloredBy, usedColors } from "./SelectionColors.ts"
import { copiesIn, Drag, shownBy } from "./Drag.ts"
import { modesShown } from "./TokensFor.ts"
import { inMode, tryChoices } from "./PresentChoices.ts"
import {
	Mode,
	armedOf,
	inHand,
	penOf,
	playingOf,
	pointsOf,
	presentingOf,
	typingOf,
} from "./Mode.ts"
import { PlayBar, PlayedFrame, PlayLeft } from "./Play.ts"
import { Side } from "./Side.ts"
import { FileMenu } from "./FileMenu.ts"
import { ContextMenu, contextMenuClosed } from "../ui/uicontext/components/ContextMenu.ts"
import type { ContextMenuArea } from "../ui/uicontext/components/ContextMenu.ts"
import { AppShell } from "../ui/uicontext/components/AppShell.ts"
import type { AppShellSlots } from "../ui/uicontext/components/AppShell.ts"
import { SHELL_FRAME } from "../ShellFrame.ts"
import { sidebar } from "../Sidebar.ts"
import { HearOpenRow, INSIDE, insideHeader } from "./SideLevel.ts"
import { choices, chosen } from "./LayerChoice.ts"
import { layerEntries, layerPicked } from "./LayerMenu.ts"
import { OpenTab } from "../OpenTab.ts"
import { boxAround, sizedBy, sizeSaid } from "./Resize.ts"
import { ACCEPTED_PICTURES, heldPictures } from "./Pictures.ts"
import { PAGE_FILES } from "./StyledPage.ts"
import { FileTitle, NAME_SHOWN, NameStep } from "./FileTitle.ts"
import { KeepPlace, ReadPlaces } from "./ViewKept.ts"
import { ComponentList } from "./ComponentList.ts"
import { PageList } from "./PageList.ts"
import { pageAsked, pageEntries, pageOfMenu } from "./Pages.ts"
import { SidePanel } from "./SidePanel.ts"
import { Theme } from "./Theme.ts"
import { personColor } from "../PersonColor.ts"
import { fontFaces } from "@kira/board/CanvasHtml"
import { fontsUsed } from "@kira/board/FontsUsed"
import { Presence } from "../PulseLine.ts"
import { Page } from "../ui/uicontext/components/AppFrame.ts"
import { Icon } from "../ui/uicontext/components/whiteboard/icons.ts"
import { chrome } from "../ui/uicontext/components/whiteboard/chrome.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Kbd } from "../ui/uicontext/components/Kbd.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { ZoomControl } from "../ui/uicontext/components/canvas/Zoom.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { lockedWords } from "../ArchivedBanner.ts"
import { NoSuchPage } from "../NoSuchPage.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { designPlayHref } from "../routes.ts"
import { unread } from "./FileUnread.ts"
import { sx, visuallyHidden } from "../ui/uicontext/components/Sx.ts"
import { onCommentLink, ThreadPanel } from "../ThreadPanel.ts"
import { fontsOf } from "./Fonts.ts"
import { IconPicker, iconHtml } from "./IconPicker.ts"
import { MissingFonts } from "./MissingFonts.ts"
import { Inspector, shared } from "./Inspector.ts"
import { PanelTop } from "./PanelTop.ts"
import { guidesOnScreen, Rulers } from "./Rulers.ts"
import { rulerGuidesIn } from "@kira/board/RulerGuides"
import { only } from "../ui/uicontext/components/Emit.ts"
import { pageKeys } from "../ui/uicontext/components/PageKeys.ts"
import { penShown } from "./Pen.ts"
import { ToolStrip } from "./ToolStrip.ts"
import { CommentBox } from "./CommentBox.ts"
import { boxPlace, commentingAt, spotAt } from "./CommentTool.ts"
import { FramePresets, presetNamed, sizeWords } from "./FramePresets.ts"
import { FAR_NUDGE, NudgeSettings } from "./Nudge.ts"
import { guidedFrame, GuideOverlay } from "./GuideOverlay.ts"
import { PixelGrid } from "./Pixels.ts"
import { pointsShown } from "./PathEdit.ts"
import { GradientHandles } from "./GradientHandles.ts"
import { zonesOf } from "./Spacing.ts"
import { SpacingHandles } from "./SpacingHandles.ts"
import { PickScreenColor } from "./ScreenColor.ts"
import { framed } from "./Turn.ts"
import { buttonOf } from "@kira/board/States"
import { drawnIn, keyedIn, stateOf } from "./LayerStates.ts"
import { arranged, loneFrame, FIRST_VIEW, Stage } from "./Stage.ts"
import { pickedOf } from "./Picked.ts"
import { ownerOf } from "@kira/board/Instances"
import type { PropDef } from "@kira/board/Canvas"
import { DRAWN_APART } from "@kira/board/Canvas"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { propsUpdates } from "./DesignPageProps.ts"
import type { Layer } from "./StageTypes.ts"
import {
	byPlace,
	pageShown,
	colorsIn,
	engineCanvas,
	framesFor,
	partLabel,
	aloneHtml,
	topOf,
	pickedHtml,
	writtenBy,
	gesturedBy,
} from "./Layers.ts"
import { DesignPageSpec } from "./DesignPageSpec.ts"
import { labelOf } from "./LayerLabels.ts"
import {
	HINT_STAYS,
	PageInput,
	PictureInput,
	PickMint,
	ReadDeep,
	ReadCalm,
	ReadFolded,
	ReadPreset,
	ReadDigits,
	ReadPixels,
	ReadNudge,
	ReadFormats,
	DEEP_PICK,
	CALM_BOTS,
	NUMBER_ZOOM,
	PIXEL_GRID,
	PIXEL_SNAP,
	NUDGE,
	SAVE_VERSION,
	IMPORT_PAGE,
	IMPORT_WEB,
	LAYOUT_GUIDES,
	RULERS,
	POINTERS,
	PINS,
	PHONE_FILE_ROWS,
	exportOf,
	typingPaused,
} from "./DesignPageParts.ts"
import { exportUpdates } from "./DesignPageExport.ts"
import { presenceUpdates } from "./DesignPagePresence.ts"
import { guidesUpdates } from "./DesignPageGuides.ts"
import { layersUpdates } from "./DesignPageLayers.ts"
import { namingUpdates } from "./DesignPageNaming.ts"
import { picturesUpdates } from "./DesignPagePictures.ts"
import { pagesUpdates } from "./DesignPagePages.ts"
import { settingsUpdates } from "./DesignPageSettings.ts"
import { propertiesUpdates } from "./DesignPageProperties.ts"
import { themeUpdates } from "./DesignPageTheme.ts"
import { cameraUpdates } from "./DesignPageCamera.ts"
import { penUpdates } from "./DesignPagePen.ts"
import { textUpdates } from "./DesignPageText.ts"
import { presentUpdates } from "./DesignPagePresent.ts"
import { commentsWord, openIn, threadOf } from "../thread/ChannelRead.ts"
import { stillOpen } from "../StillOpen.ts"

/** One control of the instance's props, as the inspector draws it. */
type PropRow =
	| {
			readonly kind: "text" | "picture"
			readonly prop: string
			readonly name: string
			readonly said: string
	  }
	| {
			readonly kind: "toggle"
			readonly prop: string
			readonly name: string
			readonly said: boolean
	  }
	| {
			readonly kind: "choice"
			readonly prop: string
			readonly name: string
			readonly said: string
			readonly options: ReadonlyArray<{ readonly id: string; readonly name: string }>
	  }
	| {
			readonly kind: "swap"
			readonly prop: string
			readonly name: string
			readonly said: string
			readonly among: ReadonlyArray<{ readonly id: string; readonly name: string }>
	  }

const DesignPageMade = DesignPageSpec.make({
	// this page is on the design for as long as it shows it, and hears who else is
	subscriptions: ($) => [
		onCommentLink($.props.id, (id) => DesignPageMessage.LinkedComment({ id })),
		// the tools by their letters, as the page's keys: a field typed in keeps them
		pageKeys([
			...TOOL_KEYS.map(({ key, kind }) => ({
				key,
				message: DesignPageMessage.PressedTool({ kind }),
			})),
			// the other letter people know a frame by
			{ key: "a", message: DesignPageMessage.PressedTool({ kind: "frame" }) },
			{ key: "p", message: DesignPageMessage.ToggledPen() },
			{ key: "i", message: DesignPageMessage.PressedEyedropper() },
			{ key: "v", message: DesignPageMessage.PickedSelect() },
			{ key: "h", message: DesignPageMessage.ToggledPan() },
			{ key: "c", shift: false, message: DesignPageMessage.ToggledComment() },
			{ key: "/", message: DesignPageMessage.PressedSay() },
			// from the button pressed to follow them too, where the canvas does not hear it
			...($.model.following === undefined || $.model.following === null
				? []
				: [{ key: "Escape", message: DesignPageMessage.StoppedFollowing() }]),
			// the canvas answers it itself while the focus is there, and cancels it
			...(inHand($.model.mode)
				? [{ key: "Escape", message: DesignPageMessage.PutToolAway() }]
				: []),
			// the page's own undo and redo, in place of the workspace's undo key: a field keeps them
			// rows match in order and a row without shift takes it too: redo's goes first
			{ key: "z", mod: true, shift: true, message: DesignPageMessage.PressedRedo() },
			{ key: "z", mod: true, message: DesignPageMessage.PressedUndo() },
		]),
		// keys the frame around the page has too, taken before it hears them: ⇧⌘K, which Search
		// would open on, and with a text picked ⌘B; with none picked ⌘B is the sidebar's
		HtmlSubscription.shortcuts(
			[
				...["k", "K"].map((key) => ({
					key,
					mod: true,
					shift: true,
					message: DesignPageMessage.PressedPlacePicture(),
				})),
				// the frame's side panel is none of a design's: here its key is for these
				{
					key: ".",
					mod: true,
					shift: false,
					whileTyping: true,
					message: DesignPageMessage.AskedPanels({ panels: "hidden" }),
				},
				// Shift makes it | on most layouts
				...["\\", "|"].map((key) => ({
					key,
					mod: true,
					shift: true,
					whileTyping: true,
					message: DesignPageMessage.AskedPanels({ panels: "minimal" }),
				})),
				// the side's two tabs, from anywhere but the canvas, which hears them by where the
				// keys are: Option makes other characters of 1 and 2 on a Mac
				...(
					[
						["1", "design"],
						["¡", "design"],
						["2", "theme"],
						["™", "theme"],
						["3", "icons"],
						["£", "icons"],
					] as const
				).map(([key, tab]) => ({
					key,
					alt: true,
					shift: false,
					message: DesignPageMessage.PickedSideTab({ tab }),
				})),
				// in place of the browser's own search, which would find the page's words
				...($.model.sideTab === "theme"
					? [
							{
								key: "f",
								mod: true,
								shift: false,
								whileTyping: true,
								message: DesignPageMessage.PressedFindTheme(),
							},
						]
					: []),
				...(textsPicked($.model, readCanvas($.queries)?.layers ?? []).length > 0
					? ["b", "B"].map((key) => ({
							key,
							mod: true,
							shift: false,
							message: DesignPageMessage.PressedBold(),
						}))
					: []),
			],
			{ capture: true },
		),
		$.model.mode._tag === "Typing" &&
			$.model.mode.words !== undefined &&
			typingPaused($.model.mode.layer, $.model.mode.words, $.model.mode.runs),
		// SEEN: the stacking hint stayed for good, over the foot of a low frame. Said, it goes
		$.model.stacking === "saying" &&
			Subscription.make("stacking-said", $.model.selected ?? "", () =>
				Stream.fromEffect(Effect.sleep(HINT_STAYS)).pipe(
					Stream.map(() => DesignPageMessage.HintSaid()),
				),
			),
		// and at once when the page hides, which may be the last the page knows of: as a pause keeps them
		$.model.mode._tag === "Typing" &&
			$.model.mode.words !== undefined &&
			whenHidden(
				DesignPageMessage.TypingPaused({
					layer: $.model.mode.layer,
					words: $.model.mode.words,
					runs: $.model.mode.runs,
				}),
			),
		// what this page shows is told as it moves, for whoever follows; alone, there is no one to tell
		$.model.here.length > 1 &&
			$.model.view !== null &&
			Subscription.make(
				"view-said",
				[
					// the page shown, not the one asked for: one just added is shown once it is read
					pageShown(readCanvas($.queries)?.pages ?? [], $.model.page)?.id,
					$.model.camera.x,
					$.model.camera.y,
					$.model.camera.zoom,
					$.model.view.width,
					$.model.view.height,
					JSON.stringify($.model.following ?? null),
					...$.model.here,
				].join(" "),
				() => Stream.succeed(DesignPageMessage.ViewMoved()),
			),
		isBehind($.model, readCanvas($.queries)?.pages ?? [], readCanvas($.queries)?.layers ?? []) &&
			Subscription.make("leader-page", $.props.id, () =>
				Stream.succeed(DesignPageMessage.LeaderPageRead()),
			),
		// words said at the pointer go once their typing has stopped for so long
		$.model.mode._tag === "Saying" &&
			Subscription.make("words-fade", $.model.mode.words, () =>
				Stream.fromEffect(Effect.sleep(WORDS_STAY)).pipe(
					Stream.map(() => DesignPageMessage.EndedWords({ by: "time" })),
				),
			),
		Subscription.make("points", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.points($.props.id)),
			).pipe(Stream.map((point) => DesignPageMessage.PointedBy(point))),
		),
		Subscription.make("here", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.on($.props.id)),
			).pipe(Stream.map((people) => DesignPageMessage.Here({ people }))),
		),
		// read the canvas again at once when someone else changes it, not at the pulse's pace
		Subscription.make("nudged", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.nudges($.props.id)),
			).pipe(Stream.map(() => DesignPageMessage.Nudged())),
		),
		Subscription.make("works", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.works($.props.id)),
			).pipe(
				Stream.map(({ bot, name, mark, layers, done }) =>
					DesignPageMessage.BotWorked({ bot, name, mark, layers, done }),
				),
			),
		),
		// each change begins its two waits anew: what it ringed, and how long the bot counts as here
		...($.model.atWork ?? []).map(({ bot, count }) =>
			Subscription.make("bot-waits", `${bot}:${count}`, () =>
				Stream.concat(
					Stream.fromEffect(Effect.sleep(RINGED_MS)).pipe(
						Stream.map(() => DesignPageMessage.BotWaited({ bot, count, quiet: false })),
					),
					Stream.fromEffect(Effect.sleep(QUIET_AFTER_MS - RINGED_MS)).pipe(
						Stream.map(() => DesignPageMessage.BotWaited({ bot, count, quiet: true })),
					),
				),
			),
		),
		Subscription.make("looks", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.looks($.props.id)),
			).pipe(Stream.map((look) => DesignPageMessage.AskedLook({ look }))),
		),
	],
	init: ($) =>
		$.set({
			said: { words: "", count: 0 },
			held: "",
			page: $.props.page ?? null,
			selected: $.props.layer ?? null,
			// a link's layer is brought into view once it is measured
			seeking: $.props.layer ?? null,
			also: { with: null, layers: [] },
			mode: Mode.Idle(),
			picking: null,
			tint: null,
			recolor: null,
			box: null,
			lie: null,
			computed: {},
			alsoBoxes: [],
			spots: [],
			resizing: null,
			here: [],
			pins: [],
			renaming: null,
			copiedStyles: null,
			side: Side.Inspector(),
			view: null,
			drop: null,
			points: [],
			aim: null,
			drag: Drag.None(),
			marquee: null,
			guides: [],
			measures: [],
			camera: FIRST_VIEW,
			framing: "waiting",
			error: null,
			steps: NO_STEPS,
		}).run(
			PickMint.make(),
			ReadDeep.make(),
			ReadCalm.make(),
			ReadPreset.make(),
			ReadPixels.make(),
			ReadNudge.make(),
			ReadDigits.make(),
			ReadFolded.make({ design: $.props.id }),
			ReadFormats.make(),
		),
	update: {
		...exportUpdates,
		...presenceUpdates,
		...guidesUpdates,
		...layersUpdates,
		...namingUpdates,
		...propsUpdates,
		...picturesUpdates,
		...pagesUpdates,
		...settingsUpdates,
		...propertiesUpdates,
		...themeUpdates,
		...cameraUpdates,
		...penUpdates,
		...textUpdates,
		...presentUpdates,
	},
	head: ({ queries }) => [
		Head.title(
			Option.match(stillOpen(queries.file), {
				onNone: () => "Design",
				onSome: ({ doc }) => doc.title.trim() || "Untitled",
			}),
		),
	],
	view: keptDrawn((h, model) => {
		const file = readFile(h.queries)
		const canvas = readCanvas(h.queries)
		const missing = unread(h.queries.file, h.queries.canvas)
		const gone = canvas === undefined && missing === "none"
		const none = NoSuchPage(h, { key: "no-such-design", props: { what: "design" } })
		if (gone && h.props.framed !== true) {
			return none
		}
		const pages = [...(canvas?.pages ?? [])].sort(byPlace)
		const tint = model.tint
		// the color being dragged is drawn as if the layer held it
		// what the others are dragging is drawn as they drag it, and this page's own drag over that
		const theirs = model.points.flatMap((point) =>
			point.gesture === undefined || point.gesture === null ? [] : [point.gesture],
		)
		// SEEN by a new person: a shape drawn showed up seconds later, once the board had answered,
		// and the drag looked as if it had done nothing. What this page asked for is drawn at once
		const stored = canvas?.layers ?? []
		const trying = tryingOf(model.widths, model.selected, stored)
		const before = withComing(triedOn(stored, trying), [
			...(model.coming ?? []),
			...copiesIn(model.drag),
		])
			.map(gesturedBy([...theirs, ...shownBy(model.drag)]))
			.map(sizedBy(model.resizing?.sized ?? []))
			.map(writtenBy(model.written ?? null))
			.map((layer) =>
				tint !== null && layer.id === tint.layer && shared(layer, tint.props) === tint.was
					? {
							...layer,
							styles: {
								...layer.styles,
								...Object.fromEntries(tint.props.map((prop) => [prop, tint.value])),
							},
						}
					: layer,
			)
		// the colors used in what is picked, and one of them shown everywhere as what it is becoming
		const within =
			model.selected === null ? [] : pickedWithin(before, [model.selected, ...alsoOf(model)])
		const recolor = model.recolor ?? null
		const recoloring = new Set(recolor === null ? [] : within.map((layer) => layer.id))
		const recolored =
			recolor === null
				? before
				: before.map((layer) =>
						recoloring.has(layer.id) ? recoloredBy(recolor, tokensOf(canvas))(layer) : layer,
					)
		// each as it is at the width of its top frame, shown at its own or another
		const layers = seenAt(recolored, tokensOf(canvas))
		const page = pages.find((each) => each.id === model.page) ?? pages[0]
		const { tops } = arranged(layers, page?.id)
		// what the canvas draws: each instance filled with its component's layers
		const drawnAll = atWidths(drawn(recolored), tokensOf(canvas))
		// and the picked layer in the state it is shown in
		const looking = drawnIn(drawnAll, model.showing)
		const stage = arranged(looking, page?.id)
		const labelOnStage = (layer: Layer) =>
			labelOf(layer, layer.parent === null ? stage.tops : stage.inside(layer.parent))
		const state = stateOf(model.showing, model.selected)
		// what the list shows dimmed: a part of an instance, where the frame it is drawn at is
		// no slot of its component
		const dimmed = new Set(
			drawnAll
				.filter((each) => {
					if (each.id === ownerOf(each.id)) {
						return false
					}
					const frame = each.id.includes(DRAWN_APART) ? each.id.split(DRAWN_APART).at(-1) : ""
					return layers.find((kept) => kept.id === frame)?.opening !== true
				})
				.map((each) => each.id),
		)
		const showing = presentingOf(model.mode)
		const playing = playingOf(model.mode)
		const played = tops.find((each) => each.id === playing?.frame)
		const pen = penOf(model.mode)
		const typing = typingOf(model.mode)
		// where the last link followed went, while it is still a frame on a page; else the page's own
		const followed =
			showing === null || showing.trail.length === 0
				? undefined
				: linkTarget(layers, showing.trail.at(-1) ?? "")
		const presentingFrame = showing === null ? undefined : (followed ?? tops[showing.at])
		const preview =
			presentingFrame === undefined
				? undefined
				: tryChoices(
						inMode(engineCanvas(canvas), presentingFrame.id, showing?.mode),
						presentingFrame.id,
						showing?.trial,
					)
		const archived = file?.archived === true
		// a viewer still picks a layer, to read what it is drawn with and to take it out as a file
		const locked = isLocked(h)
		const phone = onAPhone(model.view)
		const sideLocked = locked || phone
		// SEEN on the live board: an archived design kept its layer picked, the inspector open and
		// its fields looking as if they could be changed. An archived file is looked at: nothing
		// in it is picked
		const selected = archived
			? undefined
			: (layers.find((layer) => layer.id === model.selected) ??
				drawnAll.find((layer) => layer.id === model.selected))
		// a part picked: the instance that draws it, whose component offers its props and texts
		const drawnOwner =
			selected?.id !== undefined && ownerOf(selected.id) !== selected.id
				? layers.find((each) => each.id === ownerOf(selected.id))
				: undefined
		const playable = selected === undefined ? undefined : topOf(layers, selected)
		const componentQuery = searchFold(model.componentFind ?? "")
		const componentPicked = selected !== undefined && selected.component ? selected : undefined
		const pickedComponent = componentPicked ?? { id: "" }
		const variantChoices =
			componentPicked === undefined
				? []
				: (componentPicked.props ?? []).flatMap((prop) =>
						prop._tag === "Choice"
							? [
									{
										prop: prop.id,
										name: prop.name,
										options: prop.options.map((option) => ({ id: option.id, name: option.name })),
									},
								]
							: [],
					)
		const propsEditor = (
			componentPicked === undefined
				? []
				: (componentPicked.props ?? []).map((prop) => {
						const bound =
							prop._tag === "Toggle" ? prop.layers : prop._tag === "Choice" ? [] : [prop.layer]
						return {
							prop,
							drives: bound.map((id) => ({ id, name: partLabel(layers, id) })),
						}
					})
		) satisfies ReadonlyArray<{
			prop: PropDef
			drives: ReadonlyArray<{ id: string; name: string }>
		}>
		const instanceProps: ReadonlyArray<PropRow> = (() => {
			const instance = selected !== undefined && selected.master !== null ? selected : undefined
			const component =
				instance === undefined ? undefined : layers.find((each) => each.id === instance.master)
			if (instance === undefined || component === undefined) {
				return []
			}
			const said = (id: string): string | null => instance.given?.[id] ?? null
			const named = (id: string) => layers.find((each) => each.id === id)?.name || id
			const defs = component.props ?? []
			const rows: Array<PropRow> = []
			for (const prop of defs) {
				const held = said(prop.id)
				switch (prop._tag) {
					case "Text":
						rows.push({ kind: "text", prop: prop.id, name: prop.name, said: held ?? "" })
						break
					case "Picture":
						rows.push({ kind: "picture", prop: prop.id, name: prop.name, said: held ?? "" })
						break
					case "Toggle":
						rows.push({
							kind: "toggle",
							prop: prop.id,
							name: prop.name,
							said: (held ?? (prop.shown ? "1" : "")) === "1",
						})
						break
					case "Choice": {
						const heldId = held ?? prop.default
						rows.push({
							kind: "choice",
							prop: prop.id,
							name: prop.name,
							said: heldId,
							options: prop.options.map((option) => ({ id: option.id, name: option.name })),
						})
						break
					}
					case "Swap":
						rows.push({
							kind: "swap",
							prop: prop.id,
							name: prop.name,
							said: held ?? "",
							among: prop.among.map((one) => ({ id: one, name: named(one) })),
						})
						break
				}
			}
			return rows
		})()
		// what the inspector shows: an instance with the styles it is drawn with, its component's under
		// its own, and a text with how the words picked in it are drawn, or all of them
		const inState = looking.find((each) => each.id === selected?.id)
		// styled as it is shown, and holding what it holds: a control shown checked may not be
		const onShow =
			inState === undefined
				? selected
				: {
						...inState,
						content: drawnAll.find((each) => each.id === inState.id)?.content ?? inState.content,
					}
		const also = new Set(archived ? [] : alsoOf(model))
		// with several picked, what they hold alike is shown and what differs is "Mixed"
		const inspected =
			onShow === undefined
				? undefined
				: mixedAcross(
						shownAs(onShow, typedIn(model.mode, drawnAll)),
						drawnAll.filter((each) => also.has(each.id) && each.id !== onShow.id),
					)
		const pickedId = archived ? null : model.selected
		// the frame whose layout guides are drawn: the one picked, or the nearest around what is
		const guided = archived
			? undefined
			: guidedFrame(layers, model.selected, model.guidesHidden === true)
		// where the selected layer's handles go, while it may be changed and is not being typed in
		const handled =
			selected === undefined ||
			selected.locked ||
			locked ||
			typing !== null ||
			model.box === null ||
			// a tool's press is its own, at the edge of what is picked too
			inHand(model.mode) ||
			// a phone cannot change a layer: handles there invite a drag that would
			phone
				? null
				: framed(model.box, model.lie)
		// where each layer picked is drawn, the selected one first
		const pickedBoxes =
			selected === undefined || model.box === null
				? []
				: [
						model.box,
						...model.alsoBoxes.flatMap((each) => (also.has(each.layer) ? [each.box] : [])),
					]
		// what a right click is about: every layer under the pointer, or what is picked
		const under = model.choice?.under ?? []
		const menuPage = pageOfMenu(model.choice?.menu.target ?? null)
		const menuOn = {
			selected,
			layers,
			count: 1 + also.size,
			look: model.copiedStyles !== null,
			drawn: model.box !== null,
			// two plain frames picked or more can be combined as variants
			combine:
				also.size >= 1 &&
				[selected, ...[...also].map((id) => layers.find((each) => each.id === id))].every(
					(one) => one !== undefined && one.kind === "frame" && one.master === null,
				),
			// two shapes or drawings picked or more can be combined into one drawing
			shapes:
				also.size >= 1 &&
				[selected, ...[...also].map((id) => layers.find((each) => each.id === id))].every(
					(one) =>
						one !== undefined &&
						(one.kind === "frame" || one.kind === "vector") &&
						one.master === null,
				),
		}
		// the others who have this design open, by name; this person's own tabs are not others
		const mine = meOf(h.queries.me)?.email
		const nameOf = (email: string) =>
			peopleOf(h.queries.people).find((person) => person.email === email)?.name ?? email
		// who made a version: a person by name, a bot by its app's name
		const bots = Option.getOrElse(stillOpen(h.queries.bots), () => [])
		const byOf = (by: string) => bots.find((bot) => bot.id === by)?.client ?? nameOf(by)
		const working = model.atWork ?? []
		const others = model.here
			.filter((email) => email !== mine)
			.map((email) => ({ id: email, name: nameOf(email) }))
		const leader = followedNow(model.following, {
			page: (pages.find((each) => each.id === model.page) ?? pages[0])?.id ?? null,
			camera: model.camera,
		})
		const isLeader = (id: string) =>
			leader !== null && (leader._tag === "Bot" ? leader.bot : leader.person) === id
		const leadingBot =
			leader?._tag === "Bot" ? working.find((each) => each.bot === leader.bot) : undefined
		const versions = Option.getOrElse(
			stillOpen(h.queries.versions),
			(): ReadonlyArray<CanvasVersion> => [],
		)

		// the open comments on layers, with the layer each is about while it is still there
		const thread = threadOf(h.queries.thread)
		const commented = thread.flatMap((message) => {
			if (
				message.parent !== null ||
				message.archived ||
				message.resolved ||
				message.spot === null
			) {
				return []
			}
			const layer = layers.find((each) => each.id === message.spot?.item && !each.deleted)
			return [
				{
					id: message.id,
					layer,
					// about a layer once, and that layer is no more: not so a comment on a point
					gone:
						layer === undefined &&
						(message.spot.item !== undefined || message.spot.place === undefined),
					place: layer === undefined ? Infinity : layers.indexOf(layer),
					quote: message.spot.quote,
					pinned: message.spot.place,
				},
			]
		})
		// the comments on a point, and those whose layer is gone, each where it was put on the page shown
		const strays = (model.pinsHidden === true ? [] : commented).flatMap((each) =>
			each.layer !== undefined || each.pinned === undefined || each.pinned.page !== page?.id
				? []
				: [
						{
							comment: each.id,
							label: each.quote,
							gone: each.gone,
							x: (each.pinned.x - model.camera.x) * model.camera.zoom,
							y: (each.pinned.y - model.camera.y) * model.camera.zoom,
						},
					],
		)
		// the frame a layer links to, while it is one on a page
		const linkedTo = (layer: Layer) =>
			layer.link === null ? undefined : linkTarget(layers, layer.link)
		const talkedOf = (layer: Layer) => commented.filter((each) => each.layer === layer).length
		// the layers talked about, each with its first open comment: their pins on the canvas
		const talked = layers.flatMap((layer) => {
			const said = commented.filter((each) => each.layer === layer)
			return said[0] === undefined
				? []
				: [
						{
							layer: layer.id,
							comment: said[0].id,
							count: said.length,
							label: labelOnStage(layer),
						},
					]
		})
		// the place picked with the comment tool, with the box to write in beside it
		const picked = commentingAt(model.mode)
		const boxAt = picked === null ? null : boxPlace(picked, model.camera, model.view)
		const commentBox =
			picked === null || boxAt === null || picked.page !== page?.id
				? []
				: [
						h.span
							.key("comment-dot")
							.attrs({ "aria-hidden": "true", ...sx(styles.commentDot) })
							.style({ left: `${boxAt.pin.x}px`, top: `${boxAt.pin.y}px` }),
						h.div
							.key("comment-box")
							.attrs(sx(styles.commentBox))
							.style({ left: `${boxAt.left}px`, top: `${boxAt.top}px` })
							.children(
								CommentBox(h, {
									key: `comment-box:${h.props.id}`,
									props: { home: h.props.id, spot: spotAt(picked, layers) },
									onEmit: () => DesignPageMessage.LeftPlace(),
								}),
							),
					]
		// the tools, beside the canvas: the one in hand is the mode's
		const strip =
			!locked &&
			page !== undefined &&
			ToolStrip(h, {
				inHand:
					model.mode._tag === "Panning"
						? "pan"
						: model.mode._tag === "Commenting"
							? "comment"
							: pen === null
								? (armedOf(model.mode) ?? "move")
								: "pen",
				// a picture goes in the frame picked, or on empty canvas in a frame of its own
				picture: h.label
					.key("image")
					.attrs({
						title: "Add a picture — ⇧⌘K",
						...sx(chrome.icon, styles.picker),
					})
					.children(
						h.input
							.key("image")
							.attrs({
								type: "file",
								accept: ACCEPTED_PICTURES,
								multiple: "",
								"aria-label": "Add a picture",
								...sx(visuallyHidden),
							})
							.value("")
							.ref(PictureInput)
							.on("change", ({ files }) =>
								files.length === 0
									? undefined
									: DesignPageMessage.PickedPictures({ pictures: heldPictures(files) }),
							),
						Icon(h, "image"),
					),
				to: {
					move: () => DesignPageMessage.PickedSelect(),
					pan: () => DesignPageMessage.ToggledPan(),
					comment: () => DesignPageMessage.ToggledComment(),
					pen: () => DesignPageMessage.ToggledPen(),
					shape: (kind) => DesignPageMessage.ClickedAdd({ kind }),
				},
			})

		const panels = model.panels ?? "shown"
		// the name is renamed where it stands: in the header, or over the canvas when that is away
		const title =
			file === undefined
				? undefined
				: FileTitle(h, {
						title: file.title,
						archived: locked,
						naming: model.naming ?? NAME_SHOWN,
						wrap: (step) => DesignPageMessage.Naming({ step }),
					})
		// who else is here: the bots at work, then the people, each pressed to follow. They are drawn
		// once: in the right panel's top row while the panel is there, else in the header
		const faces = () =>
			h.div
				.attrs({
					role: "group",
					"aria-label": "Also here",
					...sx(styles.here),
				})
				.children(
					// a bot is here while it works: its face beside the people's
					working.map((each) =>
						h.button
							.key(`bot:${each.bot}`)
							.attrs({
								type: "button",
								"aria-pressed": isLeader(each.bot) ? "true" : "false",
								"aria-label": `Follow ${each.name}, working`,
								title: isLeader(each.bot)
									? `Following ${each.name}: move the view or press Escape to stop`
									: `${each.name}, working: press to go where it works`,
								...sx(styles.person),
							})
							.style(isLeader(each.bot) ? { boxShadow: `0 0 0 2px ${colorOf(each)}` } : {})
							.on("click", DesignPageMessage.PressedBot({ bot: each.bot }))
							.children(
								BotFace(h, {
									bot: facing(each),
									size: "sm",
									state: model.calm === true ? "idle" : "working",
								}),
							),
					),
					others.map((who) =>
						h.button
							.key(who.id)
							.attrs({
								type: "button",
								"aria-pressed": isLeader(who.id) ? "true" : "false",
								"aria-label": `Follow ${who.name}`,
								title: isLeader(who.id)
									? `Following ${who.name}: move the view or press Escape to stop`
									: `${who.name}: press to see what they see`,
								...sx(styles.person),
							})
							.style(isLeader(who.id) ? { boxShadow: `0 0 0 2px ${personColor(who.id)}` } : {})
							.on("click", DesignPageMessage.PressedPerson({ person: who.id }))
							.children(Avatar(h, who, 20)),
					),
				)
		// the zoom is in the right panel's top row while the panel shows: the inspector, with no
		// frame tool in hand; the corner has it where the panel is put away, or holds comments
		const zoomInPanel =
			panels === "shown" && model.side._tag !== "Comments" && armedOf(model.mode) !== "frame"
		// what this page says, for the parts below that are written once for both ways of drawing it
		type Msg = typeof h extends Html.H<infer M> ? M : never
		const bar = {
			// with no canvas there is nothing to give the room to
			barless: panels === "minimal" && canvas !== undefined,
			trail: designTrail({
				title: file?.title ?? "Design",
				project: projectsOf(h.queries.projects).find((each) => each.id === file?.project),
				under: Option.getOrUndefined(stillOpen(h.queries.file))?.under ?? null,
				prefix: prefixShown(h.queries.me),
				phone,
			}),
			current: title,
			actions: [
				(others.length > 0 || working.length > 0) && !zoomInPanel && faces(),
				file !== undefined &&
					!archived &&
					ShareMenu(h, {
						key: `share:${file.id}`,
						props: {
							rows: designLinks(selected !== undefined),
							outside: { kind: "design", id: file.id },
							versions: labelledVersions(versions),
						},
						onEmit: (event) => DesignPageMessage.ClickedShareLink({ value: event.value }),
					}),
				file !== undefined &&
					!archived &&
					FileMenu(h, {
						key: `file:${file.id}`,
						props: {
							id: file.id,
							title: file.title,
							archived,
							list: "designs",
							// a picture or the HTML of the layer picked, where a file is saved from
							// the same four rows whatever is picked, so Archive stays under the pointer
							// (SEEN, KIR-247: with nothing picked they collapsed to one line); with nothing
							// picked they are off, and say why
							exports: [
								...(locked
									? []
									: [
											{ value: SAVE_VERSION, label: "Save a version", disabled: false },
											{ value: IMPORT_PAGE, label: "Import HTML", disabled: false },
											{ value: IMPORT_WEB, label: "Import from the web", disabled: false },
										]),
								...SAVES.map(({ value, label }) => {
									const none =
										selected === undefined
											? loneFrame(layers, page?.id) === undefined ||
												model.loneBox === undefined ||
												model.loneBox === null
											: model.box === null
									return {
										value,
										label: none ? `${label} · pick a frame first` : label,
										disabled: none,
									}
								}),
								{
									value: "hidden",
									label: "Hide panels",
									disabled: false,
									checked: panels === "hidden",
								},
								{
									value: "minimal",
									label: "Only the name and the tools",
									disabled: false,
									checked: panels === "minimal",
								},
								{
									value: DEEP_PICK,
									label: "Click picks the deepest layer",
									disabled: false,
									checked: model.deep === true,
								},
								{
									value: NUMBER_ZOOM,
									label: "Zoom using number keys",
									disabled: false,
									checked: model.digits === true,
								},
								{
									value: PIXEL_GRID,
									label: "Pixel grid, from 600%",
									disabled: false,
									checked: model.pixelsOff?.includes("grid") !== true,
								},
								{
									value: PIXEL_SNAP,
									label: "Snap to whole pixels",
									disabled: false,
									checked: model.pixelsOff?.includes("snap") !== true,
								},
								{ value: NUDGE, label: "Nudge settings", disabled: false },
								{
									value: LAYOUT_GUIDES,
									label: "Layout guides",
									disabled: false,
									checked: model.guidesHidden !== true,
								},
								{
									value: RULERS,
									label: "Rulers",
									disabled: false,
									checked: model.rulers === true,
								},
								{
									value: CALM_BOTS,
									label: "Show bots at work without motion",
									disabled: false,
									checked: model.calm === true,
								},
								// a phone looks, presents and comments: the panels, the keys and the pointer's own
								// ways are not its to set, so the menu holds only what it can use
							].filter((row) => !phone || PHONE_FILE_ROWS.has(row.value)),
						},
						onEmit: (event) =>
							event._tag === "PickedRename"
								? DesignPageMessage.Naming({ step: NameStep.Opened({ was: event.was }) })
								: exportOf(event.value),
					}),
				// where the menu's Import HTML chooses its files
				file !== undefined &&
					!locked &&
					h.input
						.key("page")
						.attrs({
							type: "file",
							accept: PAGE_FILES,
							multiple: "",
							tabindex: "-1",
							"aria-label": "Import a page",
							...sx(visuallyHidden),
						})
						.value("")
						.ref(PageInput)
						.on("change", ({ files }) =>
							files.length === 0 ? undefined : DesignPageMessage.PickedHtml({ files: [...files] }),
						),
				// with no design read there is nothing to present, talk about or copy
				...(canvas === undefined
					? []
					: [
							// the header's actions keep their places too: one that does not apply is off, and
							// its title says what it waits for
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({
									title:
										tops.length > 0
											? "Show the frames of this page one at a time"
											: "Add a frame to present it",
								})
								.disabled(tops.length === 0)
								.on("click", DesignPageMessage.ClickedPresent())
								.children("Present"),
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ "aria-pressed": model.side._tag === "Comments" ? "true" : "false" })
								.on("click", DesignPageMessage.ClickedComments())
								.children(commentsWord(openIn(thread))),
							// the selected layer's HTML to copy. Not on a phone: it ran over the file's name
							h.span
								.key("layer-tools")
								.attrs(sx(styles.layerTools))
								.children(
									// one weight with File, Present and Comments beside it
									Button(h, { size: "sm", emphasis: "ghost" })
										.key("copy-html")
										.attrs({
											title:
												selected === undefined
													? "Pick a layer to copy its HTML"
													: "Copy the picked layer's HTML",
										})
										.disabled(selected === undefined)
										.on("click", DesignPageMessage.ClickedCopyHtml())
										.children("Copy HTML"),
								),
						]),
			],
		}
		const notice =
			file !== undefined &&
			archived &&
			FileMenu(h, {
				key: `archived:${file.id}`,
				props: { id: file.id, title: file.title, archived: true, list: "designs" },
				onEmit: only({}),
			})
		// no canvas to draw: said in words, in place of panels and a stage nobody could use
		const notLoaded = h.div
			.attrs(sx(styles.root))
			.children(
				missing === "loading"
					? h.p.attrs({ role: "status", ...sx(styles.empty) }).children("Loading design…")
					: NotLoaded(h, { key: "not-loaded", props: { what: "this design", page: true } }),
			)
		// where this person last looked is read as the file opens, and kept as it changes
		const overlays = [
			// where this person last looked is read as the file opens, and kept as it changes
			file !== undefined &&
				h.span
					.key("read-places")
					.attrs({ "aria-hidden": "true", hidden: "" })
					.onMount(
						ReadPlaces({ design: file.id }).pipe(
							Mount.map((places) => DesignPageMessage.ReadPlaces({ places })),
						),
					),
			file !== undefined &&
				page !== undefined &&
				model.framing === "done" &&
				model.fitted !== undefined &&
				h.span
					.key("keep-place")
					.attrs({ "aria-hidden": "true", hidden: "" })
					.onMount(
						KeepPlace({
							design: file.id,
							page: page.id,
							camera: model.camera,
							fitted: model.fitted,
						}),
					),
			model.comparing !== undefined &&
				Compare(h, {
					key: "compare",
					props: { id: h.props.id, target: { _tag: "Version", ...model.comparing } },
					onEmit: () => DesignPageMessage.ComparedVersion({}),
				}),
			model.labelling !== undefined &&
				LabelVersion(h, {
					key: "label-version",
					props: { id: h.props.id, version: model.labelling },
					onEmit: () => DesignPageMessage.LabellingVersion({}),
				}),
			model.importingWeb === true &&
				ImportWeb(h, {
					key: "import-web",
					onEmit: {
						Closed: () => DesignPageMessage.ShownImportWeb({ open: false }),
						Brought: ({ read }) => DesignPageMessage.ReadHtml({ read, near: null }),
					},
				}),
			model.nudging === true &&
				NudgeSettings(h, {
					far: model.farNudge ?? FAR_NUDGE,
					set: (px) => DesignPageMessage.SetFarNudge({ px }),
					closed: DesignPageMessage.ShownNudge({ open: false }),
				}),
			model.stopComponent !== undefined &&
				ConfirmDialog(h, {
					key: "stop-component",
					open: true,
					title: `Stop ${layers.find((each) => each.id === model.stopComponent)?.name || "this frame"} being a component?`,
					description:
						"Every instance of it becomes a plain frame that looks the same and no longer follows it.",
					confirmLabel: "Detach them and stop",
					onCancel: DesignPageMessage.CanceledStopComponent(),
					onConfirm: DesignPageMessage.ConfirmedStopComponent(),
				}),
			presentingFrame !== undefined &&
				preview !== undefined &&
				Present(h, {
					title: file?.title ?? "the design",
					frame: { id: presentingFrame.id, label: labelOf(presentingFrame, tops) },
					at: followed === undefined ? (showing?.at ?? 0) : null,
					count: tops.length,
					choices: preview,
					modes: modesShown(tokensOf(canvas)),
					mode: showing?.mode,
					expired: showing?.trial?.frame === presentingFrame.id && !preview.active,
					html: aloneHtml(preview.canvas, presentingFrame.id, { width: showing?.width }),
					widths: widthsOffered(layers, tokensOf(canvas)),
					width: showing?.width,
					faces: fontFaces(engineCanvas(canvas)),
					page: { background: page?.background, tokens: tokensOf(canvas) },
					to: {
						tried: (trial) => DesignPageMessage.TriedChoice({ trial }),
						moded: (mode) => DesignPageMessage.TriedMode({ mode }),
						wide: (width) => DesignPageMessage.TriedWidth({ width }),
						closed: () => DesignPageMessage.ClosedPresent(),
						pressed: (key) => DesignPageMessage.PressedPresentKey({ key }),
						followed: (frame) => DesignPageMessage.FollowedLink({ frame }),
					},
				}),
		]
		const inMenu = <const C extends View.Content<Msg, unknown>>(
			view: (area: ContextMenuArea) => C,
		) =>
			ContextMenu(h, {
				key: "layers-here",
				state: model.choice?.menu ?? contextMenuClosed,
				onStateChange: (menu) => DesignPageMessage.ChangedChoice({ menu }),
				entries:
					menuPage !== null
						? pageEntries(pages.length)
						: under.length > 0
							? choices(looking, under, labelOnStage)
							: layerEntries(menuOn),
				onSelect: (event) => {
					if (menuPage !== null) {
						return pageAsked(event, menuPage)
					}
					if (under.length === 0) {
						return layerPicked(event, menuOn)
					}
					const layer = chosen(event)
					return layer === undefined
						? undefined
						: DesignPageMessage.PickedLayer({ layer, shift: false })
				},
				// a field typed in keeps the browser's own menu, for its spelling and its paste
				disabled:
					sideLocked ||
					typing !== null ||
					model.renaming !== null ||
					(model.renamingPage ?? null) !== null ||
					commentingAt(model.mode) !== null,
				view,
			})
		const pageOf = <const C extends ReadonlyArray<View.Input<Msg, unknown>>>(...body: C) =>
			Page(h, bar, notice, ...body)
		// the layers and pages, and the theme, in the column the shell gives
		const sidePanel = (area: ContextMenuArea) =>
			SidePanel(h, {
				locked: sideLocked,
				inColumn: h.props.framed === true,
				tab: model.sideTab ?? "design",
				theme:
					model.sideTab === "theme"
						? Theme(h, {
								locked: sideLocked,
								query: model.themeQuery ?? "",
								describing: model.describing ?? null,
								tokens: tokensOf(canvas),
								mode: themeModeOf(canvas, model.themeMode),
								textStyles: textStylesOf(canvas),
								fonts: fontsOf(canvas),
								missing: MissingFonts(h, {
									key: "missing-fonts",
									props: {
										locked: sideLocked,
										carried: fontsOf(canvas).map(({ family }) => family),
										fonts: fontsUsed(engineCanvas(canvas)).flatMap(
											({ family, from, layers: in_ }) =>
												from === "missing" ? [{ family, layers: in_ }] : [],
										),
									},
									onEmit: {
										PickedLayers: (event) =>
											DesignPageMessage.PickedFontLayers({ layers: event.layers }),
										PickedFiles: ({ files }) => DesignPageMessage.PickedFonts({ files }),
										Wanted: ({ from, replaces }) =>
											DesignPageMessage.WantedFont({ from, texts: [], replaces }),
										Replaced: ({ family, stack }) =>
											DesignPageMessage.ReplacedFont({ family, stack }),
									},
								}),
								to: {
									searched: (query) => DesignPageMessage.SearchedTheme({ query }),
									tokenSet: (name, value) => DesignPageMessage.SetToken({ name, value }),
									tokenSetInMode: (name, value) =>
										DesignPageMessage.SetTokenInMode({ name, value }),
									modePicked: (mode) => DesignPageMessage.PickedThemeMode({ mode }),
									modeAdded: () => DesignPageMessage.AddedMode(),
									modeRenamed: (to) => DesignPageMessage.RenamedMode({ to }),
									tokenAdded: (kind) => DesignPageMessage.AddedToken({ kind }),
									tokenRenamed: (from, to) => DesignPageMessage.RenamedToken({ from, to }),
									tokenCopied: (name) => DesignPageMessage.CopiedToken({ name }),
									describing: (name) => DesignPageMessage.DescribingToken({ name }),
									tokenDescribed: (name, words) =>
										DesignPageMessage.DescribedToken({ name, words }),
									themeCopied: () => DesignPageMessage.CopiedTheme(),
									themePasted: () => DesignPageMessage.PressedPasteTheme(),
									textStyleSet: (name, value) => DesignPageMessage.SetTextStyle({ name, value }),
									textStyleAdded: () => DesignPageMessage.AddedTextStyle(),
									fontsPicked: (files) => DesignPageMessage.PickedFonts({ files: [...files] }),
									fontRemoved: (family) => DesignPageMessage.RemovedFont({ family }),
								},
							})
						: [],
				icons:
					model.sideTab === "icons" &&
					IconPicker(h, {
						key: "icons",
						props: { locked: sideLocked },
						onEmit: {
							PickedIcon: ({ icon }) => DesignPageMessage.PutIcon({ html: iconHtml(icon) }),
						},
					}),
				menuArea: area,
				components: ComponentList(h, {
					locked: sideLocked,
					components: componentsOf(layers)
						.filter(
							(each) => componentQuery === "" || searchFold(each.name).includes(componentQuery),
						)
						.map((each) => ({
							id: each.id,
							name: each.name,
						})),
					find: model.componentFind ?? "",
					instances: layers.flatMap((each) =>
						each.master === null || each.deleted ? [] : [{ master: each.master }],
					),
					to: {
						inserted: (component) => DesignPageMessage.InsertedInstance({ component }),
						find: (text) => DesignPageMessage.SearchedComponents({ text }),
						instancesPicked: (component) => DesignPageMessage.PickedInstances({ component }),
					},
				}),
				pages: PageList(h, {
					locked: sideLocked,
					pages,
					page: page?.id,
					renaming: model.renamingPage ?? null,
					menuArea: area,
					to: {
						added: () => DesignPageMessage.ClickedAddPage(),
						picked: (id) => DesignPageMessage.PickedPage({ page: id }),
						renaming: (id) => DesignPageMessage.RenamingPage({ page: id }),
						renamed: (id, name) => DesignPageMessage.RenamedPage({ page: id, name }),
						moved: (id, over, side) => DesignPageMessage.MovedPage({ page: id, over, side }),
						idle: () => DesignPageMessage.Pointed(),
					},
				}),
				tops: stage.tops,
				inside: stage.inside,
				dimmed,
				selected: pickedId,
				also,
				hovered: model.hovered ?? null,
				renaming: model.renaming,
				folded: new Set(model.folded ?? []),
				versionsOpen: model.versionsOpen === true,
				labelledOnly: model.labelledOnly === true,
				find: model.find ?? "",
				rowTo: model.rowTo ?? null,
				versions,
				byOf,
				linkedTo,
				talkedOf,
				after: AgentEdits(h, {
					key: `agent-edits:${h.props.id}`,
					props: { id: h.props.id, locked: sideLocked },
				}),
				to: {
					tabbed: (tab) => DesignPageMessage.PickedSideTab({ tab }),
					picked: (layer, shift) => DesignPageMessage.SteppedRow({ layer, shift }),
					hovered: (layer) => DesignPageMessage.Hovered({ layer }),
					renaming: (layer) => DesignPageMessage.RenamingLayer({ layer }),
					renamed: (layer, name) => DesignPageMessage.RenamedLayer({ layer, name }),
					flagged: (layer, slot) => DesignPageMessage.ToggledFlag({ layer, slot }),
					dropped: (drop) => DesignPageMessage.DroppedLayer(drop),
					folded: (frame) => DesignPageMessage.ToggledFold({ frame }),
					shown: (layer) => DesignPageMessage.ShownPicked({ layer }),
					compare: (mark, shown) => DesignPageMessage.ComparedVersion({ pair: { mark, shown } }),
					versionPicked: (mark) => DesignPageMessage.ClickedVersion({ mark }),
					versionLabelled: (mark, was) =>
						DesignPageMessage.LabellingVersion({ version: { mark, was } }),
					labelledOnly: (on) => DesignPageMessage.ToggledLabelledOnly({ on }),
					versionsToggled: (open) => DesignPageMessage.ToggledVersions({ open }),
					found: (text) => DesignPageMessage.TypedFind({ text }),
					idle: () => DesignPageMessage.Pointed(),
					// ⌘D as the canvas hears it; any other key the canvas answers, as there
					pressed: (pressed) =>
						phone
							? undefined
							: pressed.mod && !pressed.alt && pressed.key.toLowerCase() === "d"
								? DesignPageMessage.PressedDuplicate()
								: heardOnRow(pressed)
									? DesignPageMessage.PressedRowKey(pressed)
									: undefined,
				},
			})
		const canvasArea = (area: ContextMenuArea) =>
			area(h.div.attrs({ tabindex: "-1" }), "layer-canvas", styles.around).children(
				Stage(
					h,
					{
						camera: model.camera,
						tops: stage.tops,
						inside: stage.inside,
						selected: pickedId,
						hovered: archived || playing !== null ? null : (model.hovered ?? null),
						deep: model.deep === true,
						panning: model.mode._tag === "Panning",
						commenting: model.mode._tag === "Commenting",
						background: page?.background,
						typing,
						refused: model.refused,
						archived: locked,
						shows:
							model.mode._tag === "Typing" && model.mode.shows !== undefined
								? { content: model.mode.shows, runs: model.mode.showsRuns }
								: undefined,
						caretAt: model.mode._tag === "Typing" ? (model.mode.at ?? null) : null,
						drop: model.drop,
						// what a copy or a cut puts on the clipboard: every layer picked
						html:
							selected === undefined
								? null
								: copiedHtml(
										pickedHtml(engineCanvas(canvas), layers, [selected.id, ...also]),
										h.props.id,
									),
						pointers: model.points.flatMap((point) =>
							model.pointersHidden !== true &&
							point.page === page?.id &&
							point.x !== null &&
							point.y !== null
								? [
										{
											key: `${point.from}:${point.tab}`,
											name: nameOf(point.from),
											color: personColor(point.from),
											words: point.words,
											x: (point.x - model.camera.x) * model.camera.zoom,
											y: (point.y - model.camera.y) * model.camera.zoom,
										},
									]
								: [],
						),
						atWork: inFrames(working, layers),
						calm: model.calm === true,
						also,
						lone: selected === undefined ? (loneFrame(layers, page?.id)?.id ?? null) : null,
						guided: guided?.id ?? null,
						led: leadingBot === undefined ? null : (workingIn(leadingBot, layers)?.id ?? null),
						guidesHidden: model.guidesHidden === true,
						// layers meet the guides dragged out of the rulers, while they are shown
						...(model.rulers === true
							? {
									snapGuides: guidesOnScreen(rulerGuidesIn(page?.guides), model.camera),
								}
							: {}),
						theirs: new Map([
							...ringed(working, model.calm === true),
							...model.points.flatMap((point): ReadonlyArray<readonly [string, string]> =>
								point.layer === null ? [] : [[point.layer, personColor(point.from)]],
							),
						]),
						handles:
							playing !== null
								? null
								: handled !== null && pickedBoxes.length > 1
									? { ...boxAround(pickedBoxes), turn: 0 }
									: handled,
						turns: pickedBoxes.length < 2,
						size:
							selected === undefined ||
							locked ||
							typing !== null ||
							playing !== null ||
							model.box === null
								? null
								: sizeSaid(pickedBoxes, model.lie, model.camera.zoom),
						talked: model.pinsHidden === true || playing !== null ? [] : talked,
						strays: playing === null ? strays : [],
						pins: model.pins,
						tokens: tokensOf(canvas),
						fonts: fontsOf(canvas),
						pen: pen === null ? null : penShown(pen, model.camera),
						marquee: model.marquee,
						armed: armedOf(model.mode),
						guides: model.guides,
						measures: model.measures,
						points: pointsShown({ ...model, pathPoints: pointsOf(model.mode) }, layers),
						playing:
							played === undefined
								? null
								: {
										frame: played.id,
										page: PlayedFrame(h, {
											frame: played.id,
											label: labelOf(played, tops),
											html: aloneHtml(engineCanvas(canvas), played.id, {
												width: trying?.frame === played.id ? trying.width : undefined,
											}),
											faces: fontFaces(engineCanvas(canvas)),
											heard: (heard) =>
												heard._tag === "Placed"
													? DesignPageMessage.PlayPlaced({ box: heard.box })
													: heard._tag === "Followed"
														? DesignPageMessage.PlayFollowed({ frame: heard.frame })
														: DesignPageMessage.PlayStopped(),
										}),
									},
						play:
							playable === undefined || playing !== null
								? null
								: {
										frame: playable.id,
										pressed: DesignPageMessage.ClickedPlay({ frame: playable.id }),
									},
						to: (message) => message,
					},
					GuideOverlay(h, {
						box: model.guidedBox,
						guides: guided?.guides ?? null,
						zoom: model.camera.zoom,
					}),
					model.pixelsOff?.includes("grid") !== true && PixelGrid(h, model.camera),
					model.rulers === true &&
						Rulers(h, {
							camera: model.camera,
							view: model.view,
							guides: rulerGuidesIn(page?.guides),
							guiding: model.guiding ?? null,
							to: (dragged) => DesignPageMessage.DraggedGuide(dragged),
						}),
					// the space between a flex frame's layers and inside its edges, to drag
					SpacingHandles(h, {
						zones:
							selected === undefined ||
							model.within === undefined ||
							model.within === null ||
							pickedBoxes.length > 1
								? []
								: zonesOf(
										drawnAll.find((each) => each.id === selected.id) ?? selected,
										layers,
										model.within,
									),
						frame: model.mode._tag === "Idle" ? handled : null,
						zoom: model.camera.zoom,
						pulling: model.drag._tag === "Spacing" ? model.drag : null,
						pulled: (pull) => DesignPageMessage.SpacingPulled({ pull }),
					}),
					// an open gradient's handles, over the layer's own
					GradientHandles(h, {
						layer: looking.find((each) => each.id === selected?.id),
						picking: model.side._tag === "Inspector" ? model.picking : null,
						frame: handled,
						tokens: tokensOf(canvas),
						tinted: (props, value, live) =>
							DesignPageMessage.Tinted({ props: [...keyedIn(state, props)], value, live }),
					}),
					// the pen's keys are not on the screen anywhere else
					pen !== null &&
						h.p
							.attrs({ role: "status", ...sx(styles.hint) })
							.children(
								pen.points.length === 0
									? "Click to start a path, or the end of one to go on with it."
									: "Click to add a point. Enter keeps the path, Escape puts the pen away.",
							),
					model.mode._tag === "Commenting" &&
						model.mode.at === null &&
						h.p
							.attrs({ role: "status", ...sx(styles.hint) })
							.children("Click a layer to comment on it, or any other point of the page."),
					armedOf(model.mode) !== null &&
						h.p
							.attrs({ role: "status", ...sx(styles.hint) })
							.children(
								armedOf(model.mode) === "text"
									? "Click where the text goes, or drag to set how wide it is. Enter adds it too."
									: armedOf(model.mode) === "frame"
										? `Drag on the canvas to draw it, or click to add it at ${sizeWords(presetNamed(model.preset))}. Enter adds one too.`
										: "Drag on the canvas to draw it, or click to add it at its starting size. Enter adds it too.",
							),
					pen === null &&
						armedOf(model.mode) === null &&
						model.mode._tag !== "Commenting" &&
						model.stacking === "saying" &&
						h.p
							.attrs({ role: "status", ...sx(styles.hint) })
							.children(
								"This frame stacks its layers. To place one freely, turn on its Absolute position.",
							),
					// someone brought an earlier version back: said to everyone on the design, since
					// what they made after it has left the canvas without a word otherwise
					pen === null &&
						model.stacking !== "saying" &&
						earlierShown(versions) &&
						h.p
							.attrs({ role: "status", ...sx(styles.hint) })
							.children(
								locked
									? "An earlier version is shown. What was made after it is kept."
									: "An earlier version is shown. What was made after it is kept: bring it back from Versions.",
							),
					played !== undefined &&
						PlayBar(h, {
							label: labelOf(played, tops),
							back: stillThere(layers, playing?.trail ?? []).length > 0,
							href: designPlayHref(h.props.id, played.id),
							to: { back: DesignPageMessage.PlayBack(), ended: DesignPageMessage.PlayStopped() },
						}),
					playing !== null && played === undefined && PlayLeft(h, DesignPageMessage.PlayStopped()),
					// a phone looks, presents and comments. Said while there is something to look at, or
					// a person would press on a layer and take the page for broken
					pen === null &&
						model.stacking !== "saying" &&
						!earlierShown(versions) &&
						!locked &&
						tops.length > 0 &&
						playing === null &&
						h.p.key("look-only").attrs(sx(styles.hint, styles.phoneOnly)).children(PHONE_LOOKS),
					model.error !== null &&
						h.div
							.attrs(sx(styles.notice))
							.children(InlineNotice(h, { tone: "danger", text: model.error })),
					h.div
						.key("said")
						.attrs({ role: "status", ...sx(visuallyHidden) })
						.children(
							model.said.words !== "" &&
								h.span.key(`said-${model.said.count}`).children(model.said.words),
						),
					// while the pen is up its hint says what to do, and the canvas takes its clicks
					pen === null &&
						canvas !== undefined &&
						tops.length === 0 &&
						h.div.attrs(sx(styles.empty)).children(
							h.p.children("Nothing on this page yet."),
							// SEEN as a newcomer: the whiteboard's empty page says which keys draw and that a
							// picture pastes or drops; this one said only "Add a frame". A phone has no keys, and
							// changes nothing
							!locked &&
								h.p
									.attrs(sx(styles.wideText, styles.emptyHint))
									.children(
										"Press ",
										Kbd(h, "F", { size: "sm" }),
										" and drag out a frame, then ",
										Kbd(h, "R", { size: "sm" }),
										" for a box, ",
										Kbd(h, "O", { size: "sm" }),
										" for an ellipse, ",
										Kbd(h, "T", { size: "sm" }),
										" for words.",
									),
							!locked && h.p.attrs(sx(styles.wideText, styles.emptyHint)).children(EMPTY_PASTE),
							!locked &&
								h.span.attrs(sx(styles.wideText, styles.emptyAction)).children(
									Button(h, { size: "sm" })
										.on("click", DesignPageMessage.ShownImportWeb({ open: true }))
										.children("Import from the web"),
								),
							// a phone looks, presents and comments: what it would add has nowhere to be styled
							!locked && h.p.attrs(sx(styles.phoneOnly)).children("Add to it on a wider screen."),
							// the one thing a phone can do with it: take its link to where it can be drawn on
							!locked &&
								h.span
									.attrs(sx(styles.phoneOnly, styles.emptyAction))
									.children(
										Button(h, { size: "sm" })
											.on("click", DesignPageMessage.ClickedCopyLink())
											.children("Copy link to open it on a computer"),
									),
							!locked &&
								h.span
									.attrs(sx(styles.wideOnly, styles.emptyAction))
									.children(
										Button(h, { size: "sm" })
											.on("click", DesignPageMessage.ClickedAddFirst())
											.children("Add a frame"),
									),
						),
					// the canvas kit's zoom: fit, the selection and 100% are in its level's menu
					h.div.attrs(sx(styles.zoom, zoomInPanel && styles.zoomOnPhone)).children(
						ZoomControl(h, {
							zoom: model.camera.zoom,
							selection: selected !== undefined,
							actualSizeKey: keysOf("zoomReset"),
							// a phone has no keys to name
							noKeys: phone,
							onZoomOut: DesignPageMessage.ClickedZoom({ direction: -1 }),
							onZoomIn: DesignPageMessage.ClickedZoom({ direction: 1 }),
							onPick: (value) => DesignPageMessage.PickedZoom({ value }),
						}),
					),
				),
				// beside the stage, not in it: what is typed in the box is not the canvas's keys
				...commentBox,
				...PanelsAway(h, {
					panels,
					name: title,
					shown: DesignPageMessage.ShowedPanels(),
				}),
				model.mode._tag === "Saying" &&
					WordsSaying(h, {
						words: model.mode.words,
						color: personColor(mine ?? ""),
						at:
							model.aim === null
								? {
										x: (model.view?.width ?? 0) / 2,
										y: (model.view?.height ?? 0) / 2,
									}
								: {
										x: (model.aim.x - model.camera.x) * model.camera.zoom,
										y: (model.aim.y - model.camera.y) * model.camera.zoom,
									},
						typed: (words) => DesignPageMessage.SaidWords({ words }),
						ended: (by) => DesignPageMessage.EndedWords({ by }),
					}),
			)
		// the comments, or the inspector: what stands across from the layers
		const beside =
			model.side._tag === "Comments"
				? h.aside.attrs({ "aria-label": "Comments", ...sx(styles.comments) }).children(
						ThreadPanel(h, {
							key: `comments:${h.props.id}`,
							props: {
								homeType: "doc",
								home: h.props.id,
								archived,
								heading: "Comments",
								// with the comment tool a new one is written where it is put, on the canvas
								spot:
									selected === undefined || model.mode._tag === "Commenting"
										? null
										: {
												quote: labelOf(selected).slice(0, 500),
												at: Math.max(0, layers.indexOf(selected)),
												item: selected.id,
												// where its pin is now, at the layer's top right corner, in the
												// page's own pixels: where it stays if the layer is deleted
												...(model.box === null || page === undefined
													? {}
													: {
															place: {
																page: page.id,
																x: Math.round(
																	(model.box.x + model.box.width) / model.camera.zoom +
																		model.camera.x,
																),
																y: Math.round(model.box.y / model.camera.zoom + model.camera.y),
															},
														}),
											},
								gone: commented.flatMap(({ id, gone }) => (gone ? [id] : [])),
								finds: true,
								pinPresses: model.side.pinPresses ?? 0,
								order: commented.toSorted((a, b) => a.place - b.place).map((each) => each.id),
								open: model.side.open,
							},
							onEmit: (event) =>
								event._tag === "OpenedSpot"
									? DesignPageMessage.OpenedComment({ id: event.id })
									: event._tag === "CanceledSpot"
										? DesignPageMessage.CanceledComment()
										: undefined,
						}),
					)
				: panels !== "shown"
					? false
					: Inspector(h, {
							part: partPicked(model, layers),
							props: instanceProps,
							propsEditor,
							choices: variantChoices,
							// the variant being edited counts only for the component it is of
							editing:
								model.editing !== undefined && model.editing.component === selected?.id
									? model.editing
									: null,
							code:
								drawnOwner === undefined && selected?.component === true
									? {
											path: selected.source?.path ?? "",
											export: selected.source?.export ?? "default",
										}
									: null,
							top: PanelTop(h, {
								here: (others.length > 0 || working.length > 0) && faces(),
								zoom: model.camera.zoom,
								selection: selected !== undefined,
								actualSizeKey: keysOf("zoomReset"),
								toggles: [
									{
										value: DEEP_PICK,
										label: "Click picks the deepest layer",
										checked: model.deep === true,
									},
									{
										value: PIXEL_GRID,
										label: "Pixel grid, from 600%",
										checked: model.pixelsOff?.includes("grid") !== true,
									},
									{
										value: PIXEL_SNAP,
										label: "Snap to whole pixels",
										checked: model.pixelsOff?.includes("snap") !== true,
									},
									{
										value: LAYOUT_GUIDES,
										label: "Layout guides",
										checked: model.guidesHidden !== true,
									},
									{
										value: RULERS,
										label: "Rulers",
										checked: model.rulers === true,
									},
									{
										value: POINTERS,
										label: "Other people's pointers",
										checked: model.pointersHidden !== true,
									},
									{
										value: PINS,
										label: "Comments on the canvas",
										checked: model.pinsHidden !== true,
									},
								],
								picked: (value) => exportOf(value) ?? DesignPageMessage.PickedZoom({ value }),
							}),
							instead:
								armedOf(model.mode) === "frame" &&
								FramePresets(h, {
									key: "frame-sizes",
									props: { current: model.preset },
									onEmit: ({ name }) => DesignPageMessage.PickedPreset({ name }),
								}),
							picked: 1 + alsoOf(model).length,
							...(model.eachSide !== undefined && { eachSide: model.eachSide }),
							borderSide:
								model.borderSide?.layer === selected?.id
									? (model.borderSide?.side ?? "all")
									: "all",
							layer: inspected?.layer,
							state,
							widths:
								selected === undefined || playable === undefined
									? undefined
									: {
											own: stored.find((each) => each.id === playable.id)?.styles["width"] ?? "",
											trying,
											offered: widthsOffered(stored, tokensOf(canvas)),
											changes: widthChanges(
												drawn(recolored).find((each) => each.id === selected.id) ?? selected,
												tokensOf(canvas),
											),
										},
							pressable:
								selected !== undefined &&
								buttonOf(selected, (id) => drawnAll.find((each) => each.id === id)) !== undefined,
							mixed: inspected?.mixed ?? new Set(),
							locked,
							closed: archived ? lockedWords(h, "design", archived) : undefined,
							picking: model.picking,
							typing: model.typing ?? null,
							page,
							spare: pages.length > 1,
							frames:
								selected === undefined ? [] : framesFor(new Set([selected.id, ...also]), layers),
							targets: linkTargets(pages, layers),
							colors: colorsIn(layers),
							refusals: model.refusals ?? 0,
							partName: (path: string) => partLabel(layers, path),
							used: usedColors(within, tokensOf(canvas)),
							recolor,
							tokens: tokensOf(canvas),
							fonts: fontsOf(canvas),
							textStyles: textStylesOf(canvas),
							motions: motionsOf(canvas),
							parent:
								selected?.parent === null || selected === undefined
									? undefined
									: layers.find((each) => each.id === selected.parent),
							component: layers.find(
								(each) => each.id === (drawnOwner ?? selected)?.master && !each.deleted,
							),
							texts: textsOf(layers, drawnOwner?.master ?? selected?.master ?? ""),
							saves:
								selected === undefined
									? false
									: ExportSection(h, {
											kind: selected.kind,
											drawn:
												model.box === null
													? null
													: {
															width: model.box.width / model.camera.zoom,
															height: model.box.height / model.camera.zoom,
														},
											settings: settingsFor(selected, model.exports),
											canSave: !locked && drawnOwner === undefined && model.editing === undefined,
											changed: model.exports?.[selected.id] !== undefined,
											formats: formatsFor(model.formats ?? []),
											otherFiles: layers.reduce(
												(count, layer) =>
													also.has(layer.id)
														? count + settingsFor(layer, model.exports).length
														: count,
												0,
											),
											pages:
												pickedBoxes.length > 1 &&
												[selected.id, ...also].every(
													(id) => layers.find((each) => each.id === id)?.kind === "frame",
												),
											to: {
												changed: (settings) =>
													DesignPageMessage.ChangedExports({ layer: selected.id, settings }),
												kept: () => DesignPageMessage.ClickedSaveExports(),
												saved: () => DesignPageMessage.ClickedExportAll(),
												combined: () => DesignPageMessage.ClickedCombinedPdf(),
												copied: (as) =>
													as === "png"
														? DesignPageMessage.ClickedCopyPng()
														: DesignPageMessage.ClickedCopyCode({ as }),
											},
										}),
							connect: ConnectAgent(h, { key: "connect-agent", props: {} }),
							computed: model.computed,
							drawn:
								model.lie === null
									? null
									: {
											width: model.lie.width / model.camera.zoom,
											height: model.lie.height / model.camera.zoom,
										},
							to: {
								colorNamed: (color) => DesignPageMessage.NamedColor({ color }),
								propSet: (prop, value) => DesignPageMessage.ChangedPropValue({ prop, value }),
								propRenamed: (prop, name) =>
									DesignPageMessage.RenamedProp({
										component: pickedComponent.id,
										prop,
										name,
									}),
								propDeleted: (prop) =>
									DesignPageMessage.ClickedDeleteProp({ component: pickedComponent.id, prop }),
								propDefault: (prop, option) =>
									DesignPageMessage.ClickedMakeDefault({
										component: pickedComponent.id,
										prop,
										option,
									}),
								propOptionAdded: (prop) =>
									DesignPageMessage.ClickedAddOption({ component: pickedComponent.id, prop }),
								propOptionRenamed: (prop, option, name) =>
									DesignPageMessage.RenamedOption({
										component: pickedComponent.id,
										prop,
										option,
										name,
									}),
								propOptionDeleted: (prop, option) =>
									DesignPageMessage.ClickedDeleteOption({
										component: pickedComponent.id,
										prop,
										option,
									}),
								propPicked: (layer) => DesignPageMessage.PressedLayer({ layer, shift: false }),
								codeCopied: () => DesignPageMessage.ClickedUpdateInCode(),
								editingOption: (prop, option) =>
									DesignPageMessage.PickedVariant({
										component: pickedComponent.id,
										prop,
										option,
									}),
								partInstance: () =>
									DesignPageMessage.PressedLayer({
										layer: ownerOf(selected?.id ?? ""),
										shift: false,
									}),
								motionUsed: (name) => DesignPageMessage.UsedMotion({ name }),
								motionSet: (name, steps) => DesignPageMessage.SetMotion({ name, steps }),
								motionStepMoved: (name, index, to) =>
									DesignPageMessage.MovedMotionStep({ name, index, to }),
								motionRenamed: (from, to) => DesignPageMessage.RenamedMotion({ from, to }),
								motionPlayed: () => DesignPageMessage.PressedPlayMotion(),
								textStyleUsed: (style) => DesignPageMessage.UsedTextStyle({ style }),
								textStyleMade: () => DesignPageMessage.MadeTextStyle(),
								componentToggled: () => DesignPageMessage.ToggledComponent(),
								instanceAdded: () => DesignPageMessage.AddedInstance(),
								wentToComponent: () => DesignPageMessage.WentToComponent(),
								detached: () => DesignPageMessage.Detached(),
								worded: (text, words) => DesignPageMessage.Worded({ text, words }),
								partReset: (path) => DesignPageMessage.ClickedResetPart({ path }),
								instanceReset: () => DesignPageMessage.ClickedResetInstance(),
								fontWanted: (from) =>
									DesignPageMessage.WantedFont({
										from,
										texts: textsPicked(model, layers).map((text) => text.id),
									}),
								contentSet: (content, live) => DesignPageMessage.SetContent({ content, live }),
								fillPicked: (file) => DesignPageMessage.PickedFill({ file }),
								aligned: (how) => DesignPageMessage.Aligned({ how }),
								stroked: (width) => DesignPageMessage.Stroked({ width }),
								moved: (frame) => DesignPageMessage.MovedInto({ frame }),
								linked: (frame) => DesignPageMessage.Linked({ frame }),
								pageNamed: (name) => DesignPageMessage.NamedPage({ page: page?.id ?? "", name }),
								pageRemoved: () => DesignPageMessage.RemovedPage({ page: page?.id ?? "" }),
								pageBackground: (value) =>
									DesignPageMessage.PaintedPage({ page: page?.id ?? "", value }),
								screened: (width, height) => DesignPageMessage.Screened({ width, height }),
								picking: (prop) => DesignPageMessage.TogglePicker({ prop }),
								eachSide: (label) => DesignPageMessage.ToggledEachSide({ label }),
								stateShown: (shown) => DesignPageMessage.ShowedState({ state: shown }),
								widthShown: (width, from) => DesignPageMessage.ShowedWidth({ width, from }),
								borderSided: (side) => DesignPageMessage.PickedBorderSide({ side }),
								tinted: (props, value, live) =>
									DesignPageMessage.Tinted({ props: [...keyedIn(state, props)], value, live }),
								named: (name) => DesignPageMessage.Named({ name }),
								iconSwapped: (icon) => DesignPageMessage.SwappedIcon({ icon }),
								wrote: (content) => DesignPageMessage.Wrote({ content }),
								typed: (content) => DesignPageMessage.Typed({ content }),
								styled: (props, value) =>
									DesignPageMessage.Styled({ props: [...keyedIn(state, props)], value }),
								absoluted: () => DesignPageMessage.ToggledAbsolute(),
								sized: (axis, as) => DesignPageMessage.PickedSizing({ axis, as }),
								constrained: (axis, as) => DesignPageMessage.PickedConstraint({ axis, as }),
								laidOut: (as) => DesignPageMessage.PickedLayout({ as }),
								dressed: (styles) =>
									DesignPageMessage.Dressed({
										styles: styles.map(([prop, value]) => [
											keyedIn(state, [prop])[0] ?? prop,
											value,
										]),
									}),
								guided: (text) => DesignPageMessage.GuidesSet({ text }),
								recolored: (from, to, live) => DesignPageMessage.Recolored({ from, to, live }),
								oriented: (how) => DesignPageMessage.Oriented({ how }),
								hiddenToggled: (layer) => DesignPageMessage.ToggledFlag({ layer, slot: "hidden" }),
							},
						})
		if (h.props.framed !== true) {
			return pageOf(
				canvas === undefined
					? notLoaded
					: h.div.attrs(sx(styles.root)).children(
							...overlays,
							inMenu((area) =>
								placeKept(h, () =>
									h.div
										.attrs(sx(styles.both))
										.children(
											panels === "shown" && sidePanel(area),
											panels !== "hidden" && strip,
											canvasArea(area),
										),
								),
							),
							beside,
						),
			)
		}
		// framed: this page draws the frame of the app, so the sidebar's column holds its own side. The
		// frame's rail and the list of designs are what the app passed in
		const frame = <const S extends AppShellSlots<Msg>>(slots: S) =>
			AppShell(h, {
				key: "shell",
				props: { ownKeys: ownKeysOf(h), label: "Designs", ...SHELL_FRAME },
				onEmit: {},
				slots,
			})
		const level = model.level ?? INSIDE
		const name = file?.title ?? "Design"
		// the section's list, as the app passed it; a press on the open design's own row opens it
		const listed = h.div.key("listed").onMount(HearOpenRow({})).children(h.slots.list)
		const column = (area: ContextMenuArea) => {
			switch (level._tag) {
				case "Inside":
					return h.div
						.key("inside")
						.attrs(sx(sidebar.frame, styles.column))
						.children(
							...insideHeader(h, {
								section: "Designs",
								name,
								up: () => DesignPageMessage.ClickedUp(),
							}),
							sidePanel(area),
						)
				case "List":
					return h.div.key("list").attrs(sx(sidebar.frame)).children(listed)
			}
		}
		if (canvas === undefined) {
			// in the menu already, as the loaded page is: the rail stays the one it was as the design
			// comes, or is said not to be there
			return inMenu(() =>
				frame({
					rail: h.slots.rail,
					sidebar: h.div.attrs(sx(sidebar.frame)).children(listed),
					main: gone ? none : pageOf(notLoaded),
				}),
			)
		}
		return inMenu((area) =>
			frame({
				rail: h.slots.rail,
				sidebar: column(area),
				main: pageOf(
					h.div.attrs(sx(styles.root)).children(
						...overlays,
						placeKept(h, () =>
							h.div.attrs(sx(styles.both)).children(panels !== "hidden" && strip, canvasArea(area)),
						),
						beside,
					),
				),
			}),
		)
	}),
})

/** The part of an instance that is picked, named for the header; none for a plain pick. */
const partPicked = (
	model: { readonly selected: string | null },
	layers: ReadonlyArray<Layer>,
): { readonly instance: string; readonly name: string; readonly label: string } | null => {
	const picked = pickedOf(model.selected)
	if (picked?._tag !== "part") {
		return null
	}
	const instance = layers.find((each) => each.id === picked.instance)
	return {
		instance: picked.instance,
		name: instance?.name === undefined || instance.name === "" ? "an instance" : instance.name,
		label: layers.find((each) => each.id === picked.path)?.name || picked.path,
	}
}

/** The design page, with the clipboard its copies go to. */
export const DesignPage = DesignPageMade.pipe(
	Component.provide(CopyText.layer),
	Component.provide(OpenTab.layer),
	Component.provide(CopyHtml.layer),
	Component.provide(PickScreenColor.layer),
)

export { anchors, centredOn, designTrail, nudged }
