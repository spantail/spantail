import {
	type AgentSession,
	todayInTimezone,
	utcToZonedTime,
	type WorkEntry,
} from "@spantail/core";
import { useQuery } from "@tanstack/react-query";
import { PencilIcon, Trash2Icon } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";

import {
	DockedPanel,
	type DockedPanelLabels,
	type DockedPanelProps,
} from "@/components/docked-panel";
import { EntryDetail } from "@/components/entry-detail";
import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import { useDeleteWorkEntry } from "@/hooks/use-delete-work-entry";
import { useProjectsById } from "@/hooks/use-projects";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { formatDay } from "@/lib/format";

interface EntryDetailPanelProps {
	entry: WorkEntry;
	/** Position of `entry` in the registered list, or -1 when it isn't in it. */
	index: number;
	/**
	 * Size of the registered list. Independent of `index`: it can be > 0 while
	 * `index` is -1 — an entry opened from elsewhere (e.g. search) that isn't a
	 * row in the list that happens to be mounted. The counter/nav use `index`,
	 * not `total`, to decide whether the entry is navigable.
	 */
	total: number;
	onPrev?: () => void;
	onNext?: () => void;
	onClose: () => void;
	labels: DockedPanelLabels;
	/** Opens the entry dialog to edit; absent outside the workspace shell. */
	onEdit?: () => void;
	back?: DockedPanelProps["back"];
	/** Opens a linked session in the panel, in the entry's place. */
	onOpenSession: (session: AgentSession) => void;
	/**
	 * Names the member above the title on every entry, the viewer's own
	 * included (the project page, where entries are everyone's). Otherwise
	 * only on entries the viewer doesn't own.
	 */
	showMember?: boolean;
	/**
	 * Called after an entry is deleted, with the deleted entry's id (captured at
	 * click time, so a selection change during the async delete can't misattribute
	 * it). Advances the selection or closes.
	 */
	onDeleted: (deletedId: string) => void;
}

/**
 * Work-entry detail docked at the right edge. Wraps the shared {@link DockedPanel}
 * shell with the work-entry read-only body ({@link EntryDetail}) and, inside
 * the workspace shell (where the entry dialog edits), an owner-only
 * edit/delete footer; the frame, resize, Esc close, and header nav live in the
 * shell. It reads the entry's own workspace, so it also opens from a session
 * outside the workspace shell (the Agent activity page).
 */
export function EntryDetailPanel({
	entry,
	index,
	total,
	onPrev,
	onNext,
	onClose,
	labels,
	onEdit,
	back,
	onOpenSession,
	onDeleted,
	showMember,
}: EntryDetailPanelProps) {
	const { t, i18n } = useTranslation();
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
	const timezone = useUserTimezone();
	const today = todayInTimezone(timezone);
	const workspaceId = entry.workspaceId;
	const projectById = useProjectsById([workspaceId]);
	// The entry a delete is acting on, captured when the button is pressed so the
	// success handler reports the right id even if the selection has since moved.
	const deletingIdRef = useRef<string | null>(null);
	const deleteMutation = useDeleteWorkEntry(entry, () => {
		if (deletingIdRef.current) onDeleted(deletingIdRef.current);
	});

	const isOwn = entry.userId === me.data?.user.id;

	// The owner line above the title (and the member lookup it needs) applies
	// to entries the viewer doesn't own, or to every entry with `showMember`.
	const named = showMember || !isOwn;
	const members = useQuery({
		queryKey: ["members", workspaceId],
		queryFn: () => api.listMembers(workspaceId),
		enabled: Boolean(me.data) && named,
	});
	// Agent sessions this entry is linked to. The server filters them by the
	// workspace's session access, so a viewer sees only sessions they may read.
	const linkedSessions = useQuery({
		queryKey: ["work-entry-agent-sessions", workspaceId, entry.id],
		queryFn: () => api.listWorkEntryAgentSessions(entry.id),
	});
	// The entry's issues and pull requests, each with the work logged on it.
	const githubTotals = useQuery({
		queryKey: ["work-entry-github-refs", workspaceId, entry.id],
		queryFn: () => api.listWorkEntryGithubRefTotals(entry.id),
		enabled: entry.githubRefs.length > 0,
	});

	const project = entry.projectId
		? projectById.get(entry.projectId)
		: undefined;
	const projectName = entry.projectId
		? (project?.name ?? entry.projectId)
		: t("projects.unassigned");
	const dateLabel = formatDay(entry.entryDate, i18n.language, { now: today });
	// A start-only or end-only entry shows an open range (`10:00–`, `–11:15`).
	const timeRange =
		entry.startedAt || entry.endedAt
			? `${entry.startedAt ? utcToZonedTime(entry.startedAt, timezone) : ""}–${entry.endedAt ? utcToZonedTime(entry.endedAt, timezone) : ""}`
			: null;
	const author = named
		? (members.data ?? []).find((m) => m.userId === entry.userId)
		: undefined;

	return (
		<DockedPanel
			title={entry.description}
			back={back}
			eyebrow={
				author && (
					<span className="text-muted-foreground flex items-center gap-2 text-xs">
						<PersonAvatar
							name={author.name}
							imageUrl={author.imageUrl}
							size={20}
						/>
						{author.name}
					</span>
				)
			}
			index={index}
			total={total}
			onPrev={onPrev}
			onNext={onNext}
			onClose={onClose}
			labels={labels}
			footer={
				isOwn && onEdit ? (
					<>
						<Button
							variant="ghost"
							size="sm"
							disabled={deleteMutation.isPending}
							onClick={() => {
								deletingIdRef.current = entry.id;
								deleteMutation.mutate();
							}}
							className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive mr-auto"
						>
							<Trash2Icon />
							{t("entries.deleteAction")}
						</Button>
						<Button size="sm" onClick={onEdit}>
							<PencilIcon />
							{t("entries.editAction")}
						</Button>
					</>
				) : undefined
			}
		>
			<EntryDetail
				entry={entry}
				projectName={projectName}
				project={project ?? null}
				dateLabel={dateLabel}
				timeRange={timeRange}
				githubTotals={githubTotals.data ?? null}
				agentSessions={linkedSessions.data ?? []}
				onOpenSession={onOpenSession}
				timezone={timezone}
			/>
		</DockedPanel>
	);
}
