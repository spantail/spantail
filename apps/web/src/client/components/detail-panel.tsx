import type { AgentSession, GithubItemFacts, WorkEntry } from "@spantail/core";
import { aiAgentDisplayName } from "@spantail/core";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { AgentTypeIcon } from "@/components/agent-icon";
import { AgentSessionDeleteAction } from "@/components/agent-session-delete";
import { AgentSessionDetail } from "@/components/agent-session-detail";
import {
	DockedPanel,
	type DockedPanelLabels,
	type DockedPanelProps,
} from "@/components/docked-panel";
import { EntryDetailPanel } from "@/components/entry-detail-panel";
import { GithubKindIcon, githubItemLabel } from "@/components/github-refs";
import { GithubUnlinkAction } from "@/components/github-unlink";
import { PersonAvatar } from "@/components/person-avatar";
import {
	ExternalMark,
	GithubItemBody,
	type GithubItemSource,
	githubItemUrl,
	useGithubItemDetail,
} from "@/components/project/github-item";
import { SortOther } from "@/components/sort-other";
import { useProjectsById } from "@/hooks/use-projects";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";

/**
 * What a docked detail panel shows: a session, a work entry, or a GitHub
 * issue or pull request (a project's, or the user's own on Home).
 */
export type DetailItem =
	| { kind: "session"; session: AgentSession }
	| { kind: "entry"; entry: WorkEntry }
	| {
			kind: "github";
			source: GithubItemSource;
			repo: string;
			number: number;
			item: GithubItemFacts | null;
	  };

const idOf = (item: DetailItem) =>
	item.kind === "session"
		? item.session.id
		: item.kind === "entry"
			? item.entry.id
			: `${item.repo}#${item.number}`;

interface DetailPanelProps {
	/** The row opened from the caller's list. */
	item: DetailItem;
	/** Position of `item` in the caller's list, or -1 when it isn't a row in it. */
	index: number;
	total: number;
	onPrev?: () => void;
	onNext?: () => void;
	onClose: () => void;
	/** Edits a work entry in the entry dialog; absent outside the workspace shell. */
	onEditEntry?: (entry: WorkEntry) => void;
	/** After the opened entry (`item`) is deleted, with its id. */
	onEntryDeleted?: (id: string) => void;
	/**
	 * Names a session's user (the project page, where sessions are everyone's):
	 * the person leads above the title and the agent goes under it.
	 */
	personOf?: (userId: string) => { name: string; imageUrl: string | null };
	/**
	 * Names the member on every work entry, the viewer's own included (the
	 * project page, where entries are everyone's).
	 */
	showEntryMember?: boolean;
}

/**
 * One docked panel per thing — a session or a work entry. From one, the other
 * opens in its place with a way back; the header still moves through the
 * caller's list.
 */
export function DetailPanel({
	item,
	onEditEntry,
	onEntryDeleted,
	personOf,
	showEntryMember,
	...nav
}: DetailPanelProps) {
	const { t } = useTranslation();
	const [sub, setSub] = useState<DetailItem | null>(null);
	// A new row from the list starts again from itself.
	const itemId = idOf(item);
	const [openedId, setOpenedId] = useState(itemId);
	if (openedId !== itemId) {
		setOpenedId(itemId);
		setSub(null);
	}
	const open = (next: DetailItem) => {
		// Opening the row's own item again is the way back.
		setSub(next.kind === item.kind && idOf(next) === itemId ? null : next);
	};
	// A work entry opened in the panel follows its edits: keyed under the
	// workspace's work entries, which saving one invalidates.
	const subEntry = sub?.kind === "entry" ? sub.entry : null;
	const liveEntry = useQuery({
		queryKey: ["work-entries", subEntry?.workspaceId, "entry", subEntry?.id],
		queryFn: () => api.getWorkEntry(subEntry?.id as string),
		enabled: subEntry !== null,
		initialData: subEntry ?? undefined,
	});
	const shown =
		subEntry && liveEntry.data
			? { kind: "entry" as const, entry: liveEntry.data }
			: (sub ?? item);
	// The header moves through the caller's list, so it is named after its rows.
	const labels =
		item.kind === "github"
			? {
					prev: t("projectPage.github.prev"),
					next: t("projectPage.github.next"),
					close: t("agents.panel.close"),
					resize: t("agents.panel.resize"),
					moveHint: t("agents.panel.moveHint"),
				}
			: item.kind === "session"
				? {
						prev: t("agents.panel.prevSession"),
						next: t("agents.panel.nextSession"),
						close: t("agents.panel.close"),
						resize: t("agents.panel.resize"),
						moveHint: t("agents.panel.moveHint"),
					}
				: {
						prev: t("entries.panel.prevEntry"),
						next: t("entries.panel.nextEntry"),
						close: t("entries.panel.close"),
						resize: t("entries.panel.resize"),
						moveHint: t("entries.panel.moveHint"),
					};
	const back = sub
		? {
				label:
					item.kind === "github"
						? t("projectPage.github.back")
						: item.kind === "session"
							? t("agentSessions.panel.backToSession")
							: t("agentSessions.panel.backToEntry"),
				onClick: () => setSub(null),
			}
		: undefined;

	if (shown.kind === "github") {
		return (
			<GithubItemPanel
				{...nav}
				labels={labels}
				back={back}
				shown={shown}
				personOf={personOf}
				onOpenEntry={(entry) => open({ kind: "entry", entry })}
				onOpenSession={(session) => open({ kind: "session", session })}
			/>
		);
	}
	if (shown.kind === "session") {
		return (
			<AgentSessionPanel
				{...nav}
				labels={labels}
				session={shown.session}
				back={back}
				personOf={personOf}
				onOpenEntry={(entry) => open({ kind: "entry", entry })}
			/>
		);
	}
	const entry = shown.entry;
	return (
		<EntryDetailPanel
			{...nav}
			labels={labels}
			entry={entry}
			back={back}
			onEdit={onEditEntry && (() => onEditEntry(entry))}
			onOpenSession={(session) => open({ kind: "session", session })}
			showMember={showEntryMember}
			onDeleted={(id) => (sub ? setSub(null) : onEntryDeleted?.(id))}
		/>
	);
}

/**
 * An issue or pull request in the docked panel. When the viewer's own work
 * entries or sessions (their bots' included) link to it, its footer removes
 * that link.
 */
function GithubItemPanel({
	shown,
	personOf,
	onOpenEntry,
	onOpenSession,
	...nav
}: Omit<DetailPanelProps, "item" | "onEditEntry" | "onEntryDeleted"> & {
	shown: Extract<DetailItem, { kind: "github" }>;
	labels: DockedPanelLabels;
	back: DockedPanelProps["back"];
	onOpenEntry: (entry: WorkEntry) => void;
	onOpenSession: (session: AgentSession) => void;
}) {
	const { t } = useTranslation();
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
	const detail = useGithubItemDetail(shown.source, shown.repo, shown.number);
	const myId = me.data?.user.id;
	const own =
		detail.data?.workEntries.find((e) => e.userId === myId) ??
		detail.data?.agentSessions.find((s) => s.userId === myId);
	return (
		<DockedPanel
			{...nav}
			title={
				<span className="flex items-start gap-2">
					<GithubKindIcon item={shown.item} className="mt-1.5" />
					<a
						href={githubItemUrl(shown.repo, shown.number)}
						target="_blank"
						rel="noopener noreferrer"
						className="decoration-foreground/20 hover:decoration-foreground underline underline-offset-4"
					>
						{shown.item?.title ?? githubItemLabel(t, shown.item, shown.number)}
						<ExternalMark />
					</a>
				</span>
			}
			footer={
				own?.workspaceId ? (
					<GithubUnlinkAction
						workspaceId={own.workspaceId}
						repo={shown.repo}
						number={shown.number}
						onUnlinked={nav.onClose}
					/>
				) : undefined
			}
		>
			<GithubItemBody
				source={shown.source}
				repo={shown.repo}
				number={shown.number}
				item={shown.item}
				personOf={personOf ?? ((id) => ({ name: id, imageUrl: null }))}
				onOpenEntry={onOpenEntry}
				onOpenSession={onOpenSession}
			/>
		</DockedPanel>
	);
}

/**
 * A session in the docked panel: its agent above the title, then its body,
 * and — for a session in Other — the ways to sort it into a workspace. The
 * viewer's own sessions (their bots' included) can be deleted from its footer.
 */
function AgentSessionPanel({
	session,
	back,
	personOf,
	onOpenEntry,
	...nav
}: Omit<DetailPanelProps, "item" | "onEditEntry" | "onEntryDeleted"> & {
	session: AgentSession;
	labels: DockedPanelLabels;
	back: DockedPanelProps["back"];
	onOpenEntry: (entry: WorkEntry) => void;
}) {
	const { t } = useTranslation();
	const timezone = useUserTimezone();
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
	const projectById = useProjectsById(
		session.workspaceId ? [session.workspaceId] : [],
	);
	const isOwn = session.userId === me.data?.user.id;
	const agent = (
		<span className="text-muted-foreground inline-flex max-w-full items-center gap-1.5 text-xs">
			<AgentTypeIcon type={session.product} className="size-3.5 shrink-0" />
			{session.agent ? (
				<span className="truncate">{aiAgentDisplayName(session.agent)}</span>
			) : (
				t(`agentSessions.agents.${session.product}`)
			)}
		</span>
	);
	const person = personOf && session.userId ? personOf(session.userId) : null;
	return (
		<DockedPanel
			{...nav}
			title={
				session.title ?? (
					<span className="text-muted-foreground italic">
						{t("agentSessions.untitled")}
					</span>
				)
			}
			back={back}
			eyebrow={
				person ? (
					<span className="text-foreground inline-flex min-w-0 items-center gap-1.5 text-xs font-medium">
						<PersonAvatar
							name={person.name}
							imageUrl={person.imageUrl}
							size={18}
						/>
						<span className="truncate">{person.name}</span>
					</span>
				) : (
					agent
				)
			}
			subtitle={person ? agent : undefined}
			footer={
				isOwn ? (
					<AgentSessionDeleteAction
						sessionId={session.id}
						onDeleted={nav.onClose}
					/>
				) : undefined
			}
		>
			<div className="flex flex-col gap-7">
				<AgentSessionDetail
					session={session}
					project={
						session.projectId ? projectById.get(session.projectId) : undefined
					}
					timezone={timezone}
					onOpenEntry={onOpenEntry}
				/>
				{session.workspaceId === null && <SortOther session={session} />}
			</div>
		</DockedPanel>
	);
}
