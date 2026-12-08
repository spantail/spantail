import {
	type AgentSession,
	formatDuration,
	type Project,
	repoFullNameFromUrl,
	todayInTimezone,
	type WorkspaceWithRole,
} from "@spantail/core";
import { SpantailApiError } from "@spantail/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderGitIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { AgentSessionDetail } from "@/components/agent-session-detail";
import { DockedPanel } from "@/components/docked-panel";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { formatDay } from "@/lib/format";
import { useWorkspace } from "@/lib/workspace";

/**
 * The detail panel of one of the caller's own sessions on the Agent activity
 * page: the session, the work entries linked to it, and — for a session in
 * Other — the ways to sort it into a workspace.
 */
export function AgentActivityPanel({
	session,
	project,
	index,
	total,
	onPrev,
	onNext,
	onClose,
}: {
	session: AgentSession;
	project?: Project;
	index: number;
	total: number;
	onPrev?: () => void;
	onNext?: () => void;
	onClose: () => void;
}) {
	const { t } = useTranslation();
	const timezone = useUserTimezone();
	return (
		<DockedPanel
			title={session.title ?? t("agentSessions.untitled")}
			index={index}
			total={total}
			onPrev={onPrev}
			onNext={onNext}
			onClose={onClose}
			labels={{
				prev: t("agents.panel.prevSession"),
				next: t("agents.panel.nextSession"),
				close: t("agents.panel.close"),
				resize: t("agents.panel.resize"),
				moveHint: t("agents.panel.moveHint"),
			}}
		>
			<div className="flex flex-col gap-5">
				<AgentSessionDetail
					session={session}
					project={project}
					timezone={timezone}
				/>
				<LinkedWorkEntries session={session} />
				{session.workspaceId === null && <SortOther session={session} />}
			</div>
		</DockedPanel>
	);
}

function SectionLabel({ children }: { children: React.ReactNode }) {
	return (
		<p className="text-muted-foreground text-[11px] font-medium tracking-wider uppercase">
			{children}
		</p>
	);
}

/** The work entries the caller logged from this session. */
function LinkedWorkEntries({ session }: { session: AgentSession }) {
	const { t, i18n } = useTranslation();
	const timezone = useUserTimezone();
	const entries = useQuery({
		queryKey: [
			"work-entries",
			session.workspaceId,
			"agent-session",
			session.id,
		],
		queryFn: () => api.listAgentSessionWorkEntries(session.id),
	});
	if (!entries.data?.length) return null;
	return (
		<section className="flex flex-col gap-2">
			<SectionLabel>{t("agentActivity.panel.workEntries")}</SectionLabel>
			<ul className="flex flex-col gap-1.5">
				{entries.data.map((entry) => (
					<li
						key={entry.id}
						className="bg-background flex items-baseline justify-between gap-3 rounded-lg border px-3 py-2 text-sm"
					>
						<span className="flex min-w-0 flex-col">
							<span className="truncate">{entry.description}</span>
							<span className="text-muted-foreground text-xs">
								{formatDay(entry.entryDate, i18n.language, {
									now: todayInTimezone(timezone),
								})}
							</span>
						</span>
						<span className="text-muted-foreground shrink-0 text-xs tabular-nums">
							{formatDuration(entry.durationMinutes)}
						</span>
					</li>
				))}
			</ul>
		</section>
	);
}

/**
 * Sorting a session in Other: link its repository to a project (under the
 * repository mapping's permissions, which sorts the caller's past and future
 * sessions of it), or assign only this session.
 */
function SortOther({ session }: { session: AgentSession }) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const { workspaces } = useWorkspace();
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
	const [dialog, setDialog] = useState<"link" | "assign" | null>(null);
	const repo = session.repositoryUrl
		? repoFullNameFromUrl(session.repositoryUrl)
		: null;
	const open = workspaces.filter((ws) => !ws.archivedAt);
	// Who may edit the repository mapping: instance admins, and the admins of
	// the workspace it maps into.
	const linkable = me.data?.user.isAdmin
		? open
		: open.filter((ws) => ws.role === "owner" || ws.role === "admin");
	const assignable = open.filter((ws) => ws.role !== null);
	const refresh = () =>
		Promise.all(
			["agent-activity", "agent-activity-sessions", "agent-sessions"].map(
				(key) => queryClient.invalidateQueries({ queryKey: [key] }),
			),
		);

	const link = useMutation({
		mutationFn: ({ projectId }: { projectId: string }) =>
			api.linkAgentSessionRepository(session.id, { projectId }),
		onSuccess: async ({ moved }) => {
			setDialog(null);
			toast.success(t("agentActivity.sort.linked", { repo, count: moved }));
			await refresh();
		},
		onError: (error: Error) =>
			toast.error(
				error instanceof SpantailApiError && error.status === 409
					? t("agentActivity.sort.alreadyLinked", { repo })
					: error.message,
			),
	});
	const assign = useMutation({
		mutationFn: (input: { workspaceId: string; projectId: string | null }) =>
			api.assignAgentSession(session.id, input),
		onSuccess: async () => {
			setDialog(null);
			toast.success(t("agentActivity.sort.assigned"));
			await refresh();
		},
		onError: (error: Error) => toast.error(error.message),
	});

	return (
		<section className="flex flex-col gap-2 border-t pt-4">
			{repo === null ? (
				<p className="text-muted-foreground text-sm">
					{t("agentActivity.sort.noRepository")}
				</p>
			) : (
				<>
					<p className="text-muted-foreground text-sm">
						{t("agentActivity.sort.linkHint", { repo })}
					</p>
					{linkable.length > 0 ? (
						<Button
							variant="outline"
							size="sm"
							className="self-start"
							onClick={() => setDialog("link")}
						>
							<FolderGitIcon />
							{t("agentActivity.sort.link")}
						</Button>
					) : (
						<p className="text-muted-foreground text-xs">
							{t("agentActivity.sort.adminOnly")}
						</p>
					)}
				</>
			)}
			{assignable.length > 0 && (
				<button
					type="button"
					onClick={() => setDialog("assign")}
					className="text-muted-foreground hover:text-foreground self-start text-sm underline underline-offset-4"
				>
					{t("agentActivity.sort.assign")}
				</button>
			)}
			<DestinationDialog
				open={dialog === "link"}
				onOpenChange={(next) => setDialog(next ? "link" : null)}
				title={t("agentActivity.sort.link")}
				description={t("agentActivity.sort.linkDescription", { repo })}
				workspaces={linkable}
				projectRequired
				pending={link.isPending}
				onSubmit={(_, projectId) => {
					if (projectId) link.mutate({ projectId });
				}}
			/>
			<DestinationDialog
				open={dialog === "assign"}
				onOpenChange={(next) => setDialog(next ? "assign" : null)}
				title={t("agentActivity.sort.assign")}
				description={t("agentActivity.sort.assignDescription")}
				workspaces={assignable}
				projectRequired={false}
				pending={assign.isPending}
				onSubmit={(workspaceId, projectId) =>
					assign.mutate({ workspaceId, projectId })
				}
			/>
		</section>
	);
}

// Select value for "no project".
const NONE = "none";

/** Picks a workspace and one of its projects (optional unless required). */
function DestinationDialog({
	open,
	onOpenChange,
	title,
	description,
	workspaces,
	projectRequired,
	pending,
	onSubmit,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: string;
	workspaces: WorkspaceWithRole[];
	projectRequired: boolean;
	pending: boolean;
	onSubmit: (workspaceId: string, projectId: string | null) => void;
}) {
	const { t } = useTranslation();
	const [workspaceId, setWorkspaceId] = useState("");
	const [projectId, setProjectId] = useState(NONE);
	const projects = useQuery({
		queryKey: ["projects", workspaceId],
		queryFn: () => api.listProjects(workspaceId),
		enabled: open && Boolean(workspaceId),
	});
	const live = (projects.data ?? []).filter((p) => !p.archivedAt);
	const ready =
		Boolean(workspaceId) && (!projectRequired || projectId !== NONE);
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>
				<div className="flex flex-col gap-4">
					<div className="flex flex-col gap-1.5">
						<Label>{t("agentActivity.sort.workspace")}</Label>
						<Select
							value={workspaceId}
							onValueChange={(id) => {
								setWorkspaceId(id);
								setProjectId(NONE);
							}}
						>
							<SelectTrigger
								className="w-full"
								aria-label={t("agentActivity.sort.workspace")}
							>
								<SelectValue placeholder={t("agentActivity.sort.choose")} />
							</SelectTrigger>
							<SelectContent>
								{workspaces.map((ws) => (
									<SelectItem key={ws.id} value={ws.id}>
										{ws.name}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
					<div className="flex flex-col gap-1.5">
						<Label>{t("agentActivity.sort.project")}</Label>
						<Select
							value={projectId}
							onValueChange={setProjectId}
							disabled={!workspaceId}
						>
							<SelectTrigger
								className="w-full"
								aria-label={t("agentActivity.sort.project")}
							>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value={NONE}>
									{projectRequired
										? t("agentActivity.sort.choose")
										: t("agentSessions.detail.noProject")}
								</SelectItem>
								{live.map((project) => (
									<SelectItem key={project.id} value={project.id}>
										{project.name}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
				</div>
				<DialogFooter>
					<Button
						disabled={!ready || pending}
						onClick={() =>
							onSubmit(workspaceId, projectId === NONE ? null : projectId)
						}
					>
						{title}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
