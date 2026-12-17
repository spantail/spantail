import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { GithubMapping, Project } from "#core";

import { GithubSteps } from "@/components/github-steps";
import { ProjectIcon } from "@/components/project-icon";
import { GitHubIcon } from "@/components/provider-icons";
import {
	ConfirmDialog,
	EmptyRow,
	Field,
	GridRow,
	RowMenu,
	SettingsCard,
	SettingsList,
} from "@/components/settings-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { renamedRepoRefusal } from "@/lib/renamed-repo-refusal";
import { useSettingsWorkspace } from "@/lib/settings-workspace";

export const Route = createFileRoute("/settings/repositories")({
	component: RepositoriesPage,
});

const COLS = "minmax(0,1fr) minmax(0,1fr) 7rem 2.5rem";
const REPO_PATTERN = /^[\w.-]+\/[\w.-]+$/;

// Workspace-scoped GitHub repository → project links: the single source of
// truth that resolves @spantail comments and #N log-work calls to a project,
// and that places agent activity in the repository.
function RepositoriesPage() {
	const { selected, readOnly } = useSettingsWorkspace();
	const instance = useQuery({
		queryKey: ["instance"],
		queryFn: () => api.getInstance(),
	});
	if (!selected) return null;
	const appOn = instance.data?.githubAppEnabled === true;
	return (
		<div key={selected.id} className="flex flex-col gap-5">
			<GithubSteps here="/settings/repositories" />
			<LinkedReposCard workspaceId={selected.id} />
			{appOn && !readOnly && <CandidatesCard workspaceId={selected.id} />}
		</div>
	);
}

function useActiveProjects(workspaceId: string) {
	const projects = useQuery({
		queryKey: ["projects", workspaceId],
		queryFn: () => api.listProjects(workspaceId),
	});
	return {
		all: projects.data ?? [],
		active: (projects.data ?? []).filter((p) => p.status === "active"),
	};
}

function useLinkRepo(workspaceId: string) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: { repoFullName: string; projectId: string }) =>
			api.createGithubMapping(workspaceId, input),
		onSuccess: async (_data, input) => {
			toast.success(
				t("settings.repositories.linked", { repo: input.repoFullName }),
			);
			await Promise.all([
				queryClient.invalidateQueries({
					queryKey: ["github-mappings", workspaceId],
				}),
				queryClient.invalidateQueries({
					queryKey: ["github-unmapped", workspaceId],
				}),
			]);
		},
		onError: (err: Error, input) =>
			toast.error(
				renamedRepoRefusal(t, err, input.repoFullName) ?? err.message,
			),
	});
}

function ProjectSelect({
	id,
	projects,
	value,
	onChange,
	placeholder,
	className,
}: {
	id?: string;
	projects: Project[];
	value: string;
	onChange: (value: string) => void;
	placeholder: string;
	className?: string;
}) {
	const { t } = useTranslation();
	return (
		<Select value={value} onValueChange={onChange}>
			<SelectTrigger
				id={id}
				className={className}
				aria-label={id ? undefined : t("settings.repositories.project")}
			>
				<SelectValue placeholder={placeholder} />
			</SelectTrigger>
			<SelectContent>
				{projects.map((project) => (
					<SelectItem
						key={project.id}
						value={project.id}
						textValue={project.name}
					>
						<ProjectIcon project={project} />
						{project.name}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

function LinkedReposCard({ workspaceId }: { workspaceId: string }) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const { readOnly } = useSettingsWorkspace();
	const projects = useActiveProjects(workspaceId);
	const mappings = useQuery({
		queryKey: ["github-mappings", workspaceId],
		queryFn: () => api.listGithubMappings(workspaceId),
	});
	const [repo, setRepo] = useState("");
	const [projectId, setProjectId] = useState("");
	const [unlinking, setUnlinking] = useState<GithubMapping | null>(null);
	const link = useLinkRepo(workspaceId);

	const unlink = useMutation({
		mutationFn: (mappingId: string) =>
			api.deleteGithubMapping(workspaceId, mappingId),
		onSuccess: async () => {
			setUnlinking(null);
			toast.success(t("settings.repositories.unlinked"));
			await Promise.all([
				queryClient.invalidateQueries({
					queryKey: ["github-mappings", workspaceId],
				}),
				queryClient.invalidateQueries({
					queryKey: ["github-unmapped", workspaceId],
				}),
			]);
		},
		onError: (err: Error) => toast.error(err.message),
	});

	const rows = mappings.data ?? [];
	const projectById = new Map(projects.all.map((p) => [p.id, p]));
	const trimmed = repo.trim();

	return (
		<SettingsCard
			title={t("settings.repositories.title")}
			description={t("settings.repositories.description")}
		>
			<SettingsList
				cols={COLS}
				labels={[
					t("settings.repositories.repository"),
					t("settings.repositories.project"),
					t("settings.repositories.addedBy"),
					"",
				]}
			>
				{mappings.isSuccess && rows.length === 0 && (
					<EmptyRow>{t("settings.repositories.empty")}</EmptyRow>
				)}
				{rows.map((mapping) => {
					const project = projectById.get(mapping.projectId);
					return (
						<GridRow key={mapping.id} cols={COLS}>
							<span className="flex min-w-0 items-center gap-2 font-mono text-[13px]">
								<GitHubIcon
									decorative
									className="text-muted-foreground size-3.5 shrink-0"
								/>
								<span className="truncate">{mapping.repoFullName}</span>
							</span>
							<span className="flex min-w-0 items-center gap-2">
								{project && <ProjectIcon project={project} size={18} />}
								<span className="truncate">{mapping.projectName}</span>
							</span>
							<span className="text-muted-foreground">
								{mapping.source === "installation"
									? t("settings.repositories.viaApp")
									: t("settings.repositories.viaManual")}
							</span>
							<span className="text-right">
								{!readOnly && (
									<RowMenu
										items={[
											{
												label: t("settings.repositories.unlink"),
												danger: true,
												onSelect: () => setUnlinking(mapping),
											},
										]}
									/>
								)}
							</span>
						</GridRow>
					);
				})}
			</SettingsList>
			{!readOnly && (
				<form
					className="border-border mt-4 flex flex-wrap items-end gap-3 border-t pt-4"
					onSubmit={(e) => {
						e.preventDefault();
						link.mutate(
							{ repoFullName: trimmed, projectId },
							{
								onSuccess: () => {
									setRepo("");
									setProjectId("");
								},
							},
						);
					}}
				>
					<div className="min-w-48 flex-1">
						<Field id="repo" label={t("settings.repositories.repository")}>
							<Input
								id="repo"
								className="font-mono"
								placeholder="owner/repo"
								value={repo}
								onChange={(e) => setRepo(e.target.value)}
							/>
						</Field>
					</div>
					<div className="min-w-40">
						<Field id="repo-project" label={t("settings.repositories.project")}>
							<ProjectSelect
								id="repo-project"
								className="w-full"
								projects={projects.active}
								value={projectId}
								onChange={setProjectId}
								placeholder={t("settings.repositories.choose")}
							/>
						</Field>
					</div>
					<Button
						type="submit"
						disabled={
							!REPO_PATTERN.test(trimmed) || !projectId || link.isPending
						}
					>
						{t("settings.repositories.link")}
					</Button>
				</form>
			)}
			<ConfirmDialog
				open={Boolean(unlinking)}
				onOpenChange={(open) => !open && setUnlinking(null)}
				title={t("settings.repositories.unlinkTitle", {
					repo: unlinking?.repoFullName,
				})}
				description={t("settings.repositories.unlinkDescription")}
				confirmLabel={t("settings.repositories.unlinkConfirm")}
				pending={unlink.isPending}
				onConfirm={() => unlinking && unlink.mutate(unlinking.id)}
			/>
		</SettingsCard>
	);
}

/** Repositories the GitHub App can reach that no project has yet. */
function CandidatesCard({ workspaceId }: { workspaceId: string }) {
	const { t } = useTranslation();
	const projects = useActiveProjects(workspaceId);
	const unmapped = useQuery({
		queryKey: ["github-unmapped", workspaceId],
		queryFn: () => api.listGithubUnmappedRepos(workspaceId),
	});
	const [selections, setSelections] = useState<Record<string, string>>({});
	const link = useLinkRepo(workspaceId);

	const repos = unmapped.data?.repos ?? [];
	if (repos.length === 0) return null;

	return (
		<SettingsCard
			title={t("settings.repositories.candidatesTitle")}
			description={t("settings.repositories.candidatesDescription")}
		>
			<SettingsList>
				{repos.map((repo) => (
					<li
						key={repo.fullName}
						className="flex items-center gap-3 py-2.5 text-sm"
					>
						<span className="flex min-w-0 flex-1 items-center gap-2 font-mono text-[13px]">
							<GitHubIcon
								decorative
								className="text-muted-foreground size-3.5 shrink-0"
							/>
							<span className="truncate">{repo.fullName}</span>
						</span>
						<ProjectSelect
							className="w-40"
							projects={projects.active}
							value={selections[repo.fullName] ?? ""}
							onChange={(value) =>
								setSelections((prev) => ({ ...prev, [repo.fullName]: value }))
							}
							placeholder={t("settings.repositories.projectPlaceholder")}
						/>
						<Button
							variant="outline"
							size="sm"
							disabled={!selections[repo.fullName] || link.isPending}
							onClick={() =>
								link.mutate({
									repoFullName: repo.fullName,
									projectId: selections[repo.fullName] ?? "",
								})
							}
						>
							{t("settings.repositories.link")}
						</Button>
					</li>
				))}
			</SettingsList>
		</SettingsCard>
	);
}
