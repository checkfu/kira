import { SecureRandom } from "effect/crypto"
import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { BotChatFiles, ChatFeedOf, HoldForNewChat, SendToBot } from "./bots/Chat.ts"
import { RetireBot } from "./bots/Retired.ts"
import { DropKeptFile } from "./bots/KeptFiles.ts"
import { BotLibraryOf, BotsLibraryOf, KeptFilesOf } from "./bots/LibraryReads.ts"
import { HoldForNewSession } from "./CodeStartFiles.ts"
import { AnswerBotQuestion, BotAsksOf, DropBotAsk, ReadBotAsks } from "./bots/Asks.ts"
import { ChatAppsOf, LinkChatApp, UnlinkChatApp } from "./bots/ChatApp.ts"
import { ChatAppOf } from "./kira/ChatApps.ts"
import { BeginSignIn, SignInOf } from "./bots/ConnectionSignIn.ts"
import { ConnectionKeyOf, KeepConnectionKey, RemoveConnectionKey } from "./bots/ConnectionKey.ts"
import { AnswerBotAsk, BrowserLink } from "./BrowserPane.ts"
import { AnswerServerForm } from "./FormCard.ts"
import { SaveCloud } from "./ProjectCloud.ts"
import { CatalogEntryOf, CatalogOf } from "./bots/ConnectApp.ts"
import {
	AddGroupMember,
	AnswerPass,
	GroupOf,
	GroupsOf,
	MakeGroup,
	EditGroup,
	GiveToBot,
	PutAwayGroup,
	RemoveGroupMember,
	SeeGroupChat,
	MarkUnread,
	TakeBackFromGroup,
	SayToGroup,
} from "./bots/GroupCalls.ts"
import { BringLayers } from "./bots/BringCalls.ts"
import { CodeFilesReads } from "./SavedFiles.ts"
import { ForgetHostHook, HostHookOf, RegisterHostHook } from "./settings/HostHook.ts"
import {
	RemoveRepoAccess,
	RemoveSecret,
	RepoAccessOf,
	SecretsOf,
	SetRepoAccess,
	SetSecret,
	UseGitHubApp,
} from "./ProjectSecrets.ts"
import { FilesBackLive } from "./CodeFilesBack.ts"
import { BotClient } from "./BotClient.ts"
import { CatalogClient } from "./CatalogClient.ts"
import { ImportWebPage } from "./design/StyledPage.ts"
import { ChatAppClient, ProjectChatAppClient } from "./ChatAppClient.ts"
import { ConnectionClient } from "./ConnectionClient.ts"
import { ConnectionSignInClient } from "./ConnectionSignInClient.ts"
import { GroupClient } from "./GroupClient.ts"
import { BotSecretClient, ProjectClient } from "./ProjectClient.ts"
import {
	AllowPublicLinks,
	MakePublicLink,
	LinkHidesOf,
	PublicLinksOf,
	RefreshPublicLink,
	TurnOffPublicLink,
} from "./PublicLinks.ts"
import {
	ForgetGitHub,
	GitHubConnectionOf,
	LeaveForGitHub,
	SignInToGitHub,
	SignOutOfGitHub,
} from "./GitHubConnection.ts"
import { AgreeOnDevice, PushOf, ReadDevice, TurnOffDevice, TurnOnDevice } from "./DeviceNotices.ts"
import { ModelKeysClient } from "./ModelKeysClient.ts"
import { ModelKeysOf, RemoveModelKey, SetModelKey } from "./ModelKeys.ts"
import { PictureKeyClient, PictureKeyOf, RemovePictureKey, SetPictureKey } from "./PictureKey.ts"
import { CodeClient } from "./CodeClient.ts"
import { SendCode } from "./CodeSend.ts"
import { Picking } from "./SessionPick.ts"
import { RunLayers } from "./SessionRun.ts"
import {
	BackupModels,
	CodeAsks,
	CodeCommands,
	CodeFeedOf,
	CodeHostSettings,
	CodeModels,
} from "./CodeRun.ts"
import { TurnLayers } from "./CodeTurns.ts"
import { ShellLayers } from "./TerminalShells.ts"
import { KeepTerminals } from "./TerminalsKept.ts"
import { KeepPreview } from "./PreviewKept.ts"
import { ConversationsThere } from "./ConversationsThere.ts"
import { MachineBranches } from "./MachineBranches.ts"
import { PullLayers } from "./PullAtHost.ts"
import { MachineSetupLayers } from "./MachineSetup.ts"
import { ShowThinking, ThinkingShown } from "./bots/Thinking.ts"
import { OpenInEditor, ReadEditor } from "./OpenIn.ts"
import { CheckRepo } from "./RepoCheck.ts"
import { WaitingLayers } from "./WaitingMessages.ts"
import { KiraClient } from "./kira/Client.ts"
import { kiraOver } from "./Kira.ts"
import { LoadAfresh } from "./LazyPage.ts"
import { PointAt, Presence, Pulses } from "./PulseLine.ts"
import { GetDoor } from "./settings/Door.ts"
import { KeepDisplay, ReadDisplay } from "./DisplayKept.ts"
import { KeepDiffLayout } from "./CodeDiffLayout.ts"
import { KeepFold, KeepTab, ReadFavorites } from "./FavoritesKept.ts"
import { KeepFolds } from "./doc/Folds.ts"
import { KeepDetailsOpen } from "./doc/DetailsOpen.ts"
import { KeepWalk, ReadWalk } from "./issue/Walk.ts"
import { KeepEnter, ReadEnter } from "./EnterKept.ts"
import { KeepLeeway, MoveLeeway, PickAgentMode, ReadLeeway } from "./SessionLeeway.ts"
import { CompactSession, MoveModel, PickAgentOption } from "./SessionModel.ts"
import { KeepOnboarding, ReadOnboarding } from "./Onboarding.ts"
import { Kept } from "./Kept.ts"
import { filePickerLayer } from "./ui/uicontext/components/FilePicker.core.ts"

/** What this browser keeps for its person, each read and kept through the one `Kept`. */
const KeptLayers = Layer.mergeAll(
	ReadDisplay.layer,
	KeepDisplay.layer,
	ReadEnter.layer,
	KeepEnter.layer,
	ReadLeeway.layer,
	KeepLeeway.layer,
	ReadOnboarding.layer,
	KeepOnboarding.layer,
	KeepDiffLayout.layer,
	ReadFavorites.layer,
	KeepFold.layer,
	KeepTab.layer,
	KeepFolds.layer,
	KeepDetailsOpen.layer,
	KeepTerminals.layer,
	KeepPreview.layer,
	ReadWalk.layer,
	KeepWalk.layer,
	ReadEditor.layer,
	OpenInEditor.layer,
	ThinkingShown.layer,
	ShowThinking.layer,
).pipe(Layer.provideMerge(Kept.layer))

/**
 * The services that only answer when asked: all of them but the browser's live socket. A page's test
 * gives its own pulse and presence, and takes the rest from here, so one the app gains it has too.
 */
export const askedOver = <E, R>(client: Layer.Layer<KiraClient, E, R>) => {
	const kira = kiraOver(client)
	return Layer.mergeAll(
		kira,
		GetDoor.layer,
		KeptLayers,
		// the way on from a page whose code a deploy took away
		LoadAfresh.layer,
		// a browser has no system pickers: files come by a drop, a paste or the browser's own file
		// field, and a pick asked for anyway is answered "unavailable" rather than left unanswered
		filePickerLayer({}),
		// the models the agents' host can run; asked of the server, which answers none where no host is set up
		CodeModels.layer.pipe(Layer.provide(CodeClient.layer)),
		BackupModels.layer.pipe(Layer.provide(CodeClient.layer)),
		CodeHostSettings.layer.pipe(Layer.provide(CodeClient.layer)),
		CodeAsks.layer.pipe(Layer.provide(CodeClient.layer)),
		// what was written while an agent worked, kept until it is read: listed, taken back, sent again
		WaitingLayers,
		// making a new worktree ready on a person's machine, and its owner's yes to it
		// how a person's own machine is set up: read from it and changed there
		MachineSetupLayers,
		MachineBranches.layer,
		ConversationsThere.layer,
		// a pull request's own page: its files, and the reader's review and merge
		PullLayers,
		// the turns of a session on a person's machine, and putting its files back to before one
		TurnLayers,
		// running a project's run script in a session on a person's machine
		RunLayers,
		// pointing at an element of the app that script started
		Picking.layer,
		// terminals in a session's folder on its person's machine: listed, opened, closed
		ShellLayers,
		// whether a repository can be seen, asked as a project of Code is made
		CheckRepo.layer,
		// sending to a session, ending it, starting it again: from its page or a thread
		CodeCommands.pipe(Layer.provide(kira)),
		SendCode.layer.pipe(Layer.provide(kira)),
		MoveLeeway.layer,
		PickAgentMode.layer,
		MoveModel.layer,
		CompactSession.layer,
		PickAgentOption.layer,
		FilesBackLive.pipe(Layer.provide(kira)),
		// reading the files the agents' host saved of a session: a folder, a file, a search
		CodeFilesReads,
		// the browser an agent drives: its live view's link, and a bot's chat answering its request to take it over
		BrowserLink.layer,
		// a project's cloud environment, saved through the server
		SaveCloud.layer,
		// a person's groups of their own bots: read as the bots work, written to one bot at a time
		GroupsOf.layer.pipe(Layer.provide(GroupClient.layer)),
		GroupOf.layer.pipe(Layer.provide(GroupClient.layer)),
		SeeGroupChat.layer.pipe(Layer.provide(kira)),
		MarkUnread.layer.pipe(Layer.provide(kira)),
		MakeGroup.layer,
		SayToGroup.layer,
		Layer.merge(EditGroup.layer, GiveToBot.layer),
		AddGroupMember.layer,
		RemoveGroupMember.layer,
		TakeBackFromGroup.layer,
		AnswerPass.layer,
		PutAwayGroup.layer,
		// bots brought in from a file
		BringLayers.pipe(Layer.provide(kira), Layer.provide(SecureRandom.layerWebCrypto)),
		// the apps a bot can be connected to: the agent service's own list, read through the server
		CatalogOf.layer.pipe(Layer.provide(CatalogClient.layer)),
		CatalogEntryOf.layer,
		// a project's repository access and secrets: each value goes to the agent service's vault, kept nowhere else
		RepoAccessOf.layer.pipe(Layer.provide(ProjectClient.layer)),
		// whether kira hears from the agent service as sessions move: a person's press registers it
		HostHookOf.layer,
		RegisterHostHook.layer,
		ForgetHostHook.layer,
		SecretsOf.layer.pipe(Layer.provide(ProjectClient.layer), Layer.provide(BotSecretClient.layer)),
		SetRepoAccess.layer,
		UseGitHubApp.layer,
		RemoveRepoAccess.layer,
		SetSecret.layer,
		RemoveSecret.layer,
		// links that open one thing without a sign-in
		PublicLinksOf.layer,
		LinkHidesOf.layer,
		MakePublicLink.layer,
		// a page of the web, for a design
		ImportWebPage.layer,
		RefreshPublicLink.layer,
		TurnOffPublicLink.layer,
		AllowPublicLinks.layer,
		// the workspace's own app on GitHub
		GitHubConnectionOf.layer,
		LeaveForGitHub.layer,
		SignInToGitHub.layer,
		SignOutOfGitHub.layer,
		ForgetGitHub.layer,
		// notices on this device while kira is closed
		PushOf.layer,
		ReadDevice.layer,
		TurnOnDevice.layer,
		TurnOffDevice.layer,
		AgreeOnDevice.layer,
		// a workspace's model keys: each value goes to the agent service, kept nowhere else
		ModelKeysOf.layer.pipe(Layer.provide(ModelKeysClient.layer)),
		SetModelKey.layer,
		RemoveModelKey.layer,
		// the key for the pictures bots make, which kira's server keeps sealed
		PictureKeyOf.layer.pipe(Layer.provide(PictureKeyClient.layer)),
		SetPictureKey.layer,
		RemovePictureKey.layer,
		AnswerBotAsk.layer,
		DropBotAsk.layer,
		AnswerBotQuestion.layer,
		AnswerServerForm.layer,
		// what a person says to their bot in a chat, passed on to its run
		SendToBot.layer.pipe(Layer.provide(kira)),
		// what a bot's run waits on a yes for, read while its card is up
		BotAsksOf.layer.pipe(Layer.provide(BotClient.layer)),
		// and what each conversation that waits asks first, read once for the inbox
		ReadBotAsks.layer.pipe(Layer.provide(BotClient.layer)),
		// a connection's key, from its card to the bot's own vault on the agent service
		ChatAppOf.layer.pipe(
			Layer.provide(ChatAppClient.layer),
			Layer.provide(ProjectChatAppClient.layer),
		),
		SignInOf.layer.pipe(Layer.provide(ConnectionSignInClient.layer)),
		BeginSignIn.layer,
		ChatAppsOf.layer.pipe(Layer.provide(ChatAppClient.layer)),
		LinkChatApp.layer,
		UnlinkChatApp.layer,
		ConnectionKeyOf.layer.pipe(Layer.provide(ConnectionClient.layer)),
		KeepConnectionKey.layer,
		RemoveConnectionKey.layer,
		BotChatFiles.layer.pipe(Layer.provide(BotClient.layer)),
		ChatFeedOf.layer.pipe(Layer.provide(kira)),
		CodeFeedOf.layer.pipe(Layer.provide(kira)),
		// every file a bot saved for its person, over their conversations with it
		Layer.mergeAll(BotLibraryOf.layer, BotsLibraryOf.layer, KeptFilesOf.layer).pipe(
			Layer.provide(BotClient.layer),
		),
		// a bot retired, its turns stopped first by the server
		RetireBot.layer,
		DropKeptFile.layer,
		HoldForNewChat.layer.pipe(Layer.provide(kira), Layer.provide(SecureRandom.layerWebCrypto)),
		HoldForNewSession.layer.pipe(Layer.provide(kira), Layer.provide(SecureRandom.layerWebCrypto)),
	).pipe(Layer.provideMerge(FetchHttpClient.layer))
}

/**
 * Every service the app's screens ask for, over a given client to the board, wired exactly as the
 * browser gets them: `Services` is this over HTTP, and the EveryPageMounts tests mount the whole
 * app over a board in memory with it, so a service a page asks for and nothing here gives fails
 * there as it would in a browser.
 */
export const servicesOver = <E, R>(client: Layer.Layer<KiraClient, E, R>) =>
	Layer.mergeAll(
		// the pulse comes over the browser's socket, asked of the board while the socket is down
		Pulses.layer.pipe(Layer.provide(kiraOver(client))),
		// who else has a record open, on the same socket
		Presence.layer,
		PointAt.layer.pipe(Layer.provide(Presence.layer)),
	).pipe(Layer.provideMerge(askedOver(client)))

/**
 * Every service the app's screens ask for, as the browser provides them. `app.run` takes exactly
 * these: a screen that asks for one more does not compile until it is here.
 */
export const Services = servicesOver(KiraClient.layer)
