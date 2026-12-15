import {
	ICON_IMAGE_MAX_BYTES,
	ICON_IMAGE_MIME_TYPES,
	isIconImageMimeType,
	type Project,
	type ProjectMemberAvatar,
	type WorkspaceMember,
} from "@spantail/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CheckIcon, FolderIcon, PlusIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { PersonAvatar } from "@/components/person-avatar";
import { ProjectIcon } from "@/components/project-icon";
import {
	CardNote,
	ConfirmDialog,
	Field,
	GridRow,
	RowMenu,
	SettingsCard,
	SettingsList,
	StatusPill,
} from "@/components/settings-kit";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { projectColor } from "@/lib/hue";
import { invalidateWorkEntryData } from "@/lib/query";
import { useSettingsWorkspace } from "@/lib/settings-workspace";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/settings/projects")({
	component: ProjectsPage,
});

// Hand-picked OKLCH hues offered by the color picker.
const PROJECT_HUES = [264, 240, 200, 160, 120, 80, 40, 20, 340, 300];
// Matches the `hue` column default in the db schema.
const DEFAULT_PROJECT_HUE = 264;
// How many avatars to show before collapsing the rest into a "+N" badge.
const MAX_STACKED_AVATARS = 4;
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const COLS = "minmax(0,1fr) 7.5rem 6.5rem 2.5rem";

function ProjectsPage() {
	const { selected } = useSettingsWorkspace();
	if (!selected) return null;
	return <ProjectsCard key={selected.id} workspaceId={selected.id} />;
}

type Confirming = { kind: "archive" | "delete"; project: Project } | null;

function ProjectsCard({ workspaceId }: { workspaceId: string }) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const { readOnly } = useSettingsWorkspace();
	// `undefined` = closed, `null` = creating, a project = editing it.
	const [editing, setEditing] = useState<Project | null | undefined>();
	const [confirming, setConfirming] = useState<Confirming>(null);

	const projects = useQuery({
		queryKey: ["projects", workspaceId],
		queryFn: () => api.listProjects(workspaceId),
	});
	// Workspace members feed the dialog's member chips.
	const workspaceMembers = useQuery({
		queryKey: ["members", workspaceId],
		queryFn: () => api.listMembers(workspaceId),
	});
	// All project memberships in the workspace, grouped by project for the list.
	const projectMembers = useQuery({
		queryKey: ["project-members", workspaceId],
		queryFn: () => api.listWorkspaceProjectMembers(workspaceId),
	});
	const membersByProject = useMemo(() => {
		const map = new Map<string, ProjectMemberAvatar[]>();
		for (const m of projectMembers.data ?? []) {
			const list = map.get(m.projectId);
			if (list) list.push(m);
			else map.set(m.projectId, [m]);
		}
		return map;
	}, [projectMembers.data]);

	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: ["projects", workspaceId] });

	const status = useMutation({
		mutationFn: (v: { id: string; status: "active" | "archived" }) =>
			api.updateProject(v.id, { status: v.status }),
		onSuccess: async (_data, v) => {
			await refresh();
			setConfirming(null);
			toast.success(
				v.status === "archived"
					? t("settings.projects.archived")
					: t("settings.projects.restored"),
			);
		},
		onError: (err: Error) => toast.error(err.message),
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.deleteProject(id),
		onSuccess: async () => {
			await refresh();
			invalidateWorkEntryData(queryClient, workspaceId);
			setConfirming(null);
			toast.success(t("settings.projects.deleted"));
		},
		onError: (err: Error) => toast.error(err.message),
	});

	const rows = projects.data ?? [];
	const target = confirming?.project;

	return (
		<SettingsCard
			title={t("settings.projects.title")}
			action={
				!readOnly && (
					<Button size="sm" onClick={() => setEditing(null)}>
						<PlusIcon />
						{t("settings.projects.new")}
					</Button>
				)
			}
		>
			{projects.isSuccess && rows.length === 0 ? (
				<div className="flex flex-col items-center gap-1 py-8 text-center">
					<FolderIcon className="text-muted-foreground size-5" />
					<p className="mt-1 text-sm font-medium">
						{t("settings.projects.emptyTitle")}
					</p>
					<p className="text-muted-foreground text-sm">
						{readOnly
							? t("settings.projects.emptyReadOnly")
							: t("settings.projects.empty")}
					</p>
				</div>
			) : (
				<>
					<SettingsList
						cols={COLS}
						labels={[
							t("settings.projects.project"),
							t("settings.projects.members"),
							t("settings.projects.statusColumn"),
							"",
						]}
					>
						{rows.map((project) => {
							const archived = project.status === "archived";
							return (
								<GridRow key={project.id} cols={COLS} muted={archived}>
									<span className="flex min-w-0 items-center gap-2.5">
										<ProjectIcon project={project} size={24} />
										<span className="min-w-0">
											<span className="block truncate font-medium">
												{project.name}
											</span>
											<span className="text-muted-foreground block truncate font-mono text-xs">
												{project.slug}
											</span>
										</span>
									</span>
									<AvatarStack
										members={membersByProject.get(project.id) ?? []}
									/>
									<span>
										{archived ? (
											<StatusPill tone="off">
												{t("settings.projects.status.archived")}
											</StatusPill>
										) : (
											<StatusPill tone="ok">
												{t("settings.projects.status.active")}
											</StatusPill>
										)}
									</span>
									<span className="text-right">
										{!readOnly && (
											<RowMenu
												items={[
													{
														label: t("settings.projects.edit"),
														onSelect: () => setEditing(project),
													},
													archived
														? {
																label: t("settings.projects.restore"),
																onSelect: () =>
																	status.mutate({
																		id: project.id,
																		status: "active",
																	}),
															}
														: {
																label: t("settings.projects.archive"),
																onSelect: () =>
																	setConfirming({ kind: "archive", project }),
															},
													"-",
													{
														label: t("settings.projects.delete"),
														danger: true,
														disabled: !archived,
														hint: t("settings.projects.archiveFirst"),
														onSelect: () =>
															setConfirming({ kind: "delete", project }),
													},
												]}
											/>
										)}
									</span>
								</GridRow>
							);
						})}
					</SettingsList>
					{!readOnly && rows.length > 0 && (
						<CardNote>{t("settings.projects.note")}</CardNote>
					)}
				</>
			)}
			{editing !== undefined && (
				<ProjectDialog
					project={editing}
					workspaceId={workspaceId}
					workspaceMembers={workspaceMembers.data ?? []}
					onClose={() => setEditing(undefined)}
				/>
			)}
			<ConfirmDialog
				open={confirming?.kind === "archive"}
				onOpenChange={(open) => !open && setConfirming(null)}
				title={t("settings.projects.archiveTitle", { name: target?.name })}
				description={t("settings.projects.archiveDescription")}
				confirmLabel={t("settings.projects.archiveConfirm")}
				pending={status.isPending}
				onConfirm={() =>
					target && status.mutate({ id: target.id, status: "archived" })
				}
			/>
			<ConfirmDialog
				open={confirming?.kind === "delete"}
				onOpenChange={(open) => !open && setConfirming(null)}
				title={t("settings.projects.deleteTitle", { name: target?.name })}
				description={t("settings.projects.deleteDescription")}
				confirmLabel={t("settings.projects.deleteConfirm")}
				pending={remove.isPending}
				onConfirm={() => target && remove.mutate(target.id)}
			/>
		</SettingsCard>
	);
}

/** Overlapping avatars for a project's members; trims past MAX_STACKED_AVATARS. */
function AvatarStack({ members }: { members: ProjectMemberAvatar[] }) {
	const { t } = useTranslation();
	if (members.length === 0) {
		return <span className="text-muted-foreground text-xs">—</span>;
	}
	const shown = members.slice(0, MAX_STACKED_AVATARS);
	const overflow = members.length - shown.length;
	return (
		<span className="flex items-center">
			<span className="flex -space-x-1.5">
				{shown.map((m) => (
					<span
						key={m.userId}
						className="ring-card rounded-full ring-2"
						title={m.name}
					>
						<PersonAvatar name={m.name} imageUrl={m.imageUrl} size={22} />
					</span>
				))}
			</span>
			{overflow > 0 && (
				<span
					className="text-muted-foreground ml-1 text-xs"
					title={t("settings.projects.overflow", { count: overflow })}
				>
					+{overflow}
				</span>
			)}
		</span>
	);
}

/** A blob URL previewing a picked file, revoked when the file changes. */
function useObjectUrl(file: File | null): string | null {
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		if (!file) {
			setUrl(null);
			return;
		}
		const next = URL.createObjectURL(file);
		setUrl(next);
		return () => URL.revokeObjectURL(next);
	}, [file]);
	return url;
}

/**
 * One dialog for create and edit. On edit, the member chips are seeded from
 * the project's current members and diffed on save. A picked icon image is
 * held until save, then uploaded once the project exists.
 */
function ProjectDialog({
	project,
	workspaceId,
	workspaceMembers,
	onClose,
}: {
	project: Project | null;
	workspaceId: string;
	workspaceMembers: WorkspaceMember[];
	onClose: () => void;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const isEdit = Boolean(project);
	const [name, setName] = useState(project?.name ?? "");
	const [slug, setSlug] = useState(project?.slug ?? "");
	const [description, setDescription] = useState(project?.description ?? "");
	const [hue, setHue] = useState<number>(project?.hue ?? DEFAULT_PROJECT_HUE);
	// Icon edits are staged: a picked file to upload, or the current image to
	// remove. Neither touches the server before save.
	const [iconFile, setIconFile] = useState<File | null>(null);
	const [removeIcon, setRemoveIcon] = useState(false);
	const iconInputRef = useRef<HTMLInputElement>(null);
	const iconPreviewUrl = useObjectUrl(iconFile);
	const shownIconUrl =
		iconPreviewUrl ?? (removeIcon ? null : (project?.iconUrl ?? null));
	const [memberIds, setMemberIds] = useState<string[]>([]);
	const [error, setError] = useState<string | null>(null);

	// Editing needs the project's current members to seed the chips (and to
	// diff against on save). Seed once when they load; later refetches must not
	// clobber the user's in-progress selection.
	const currentMembers = useQuery({
		queryKey: ["project-member-list", project?.id ?? ""],
		queryFn: () => api.listProjectMembers(project?.id ?? ""),
		enabled: isEdit,
	});
	const seeded = useRef(false);
	useEffect(() => {
		if (!seeded.current && currentMembers.data) {
			seeded.current = true;
			setMemberIds(currentMembers.data.map((m) => m.userId));
		}
	}, [currentMembers.data]);

	const mutation = useMutation({
		mutationFn: async () => {
			if (!project) {
				const created = await api.createProject(workspaceId, {
					slug: slug.trim(),
					name: name.trim(),
					description: description.trim() || undefined,
					hue,
					memberUserIds: memberIds,
				});
				// The project exists now: an icon upload failure must not turn the
				// save into a failure, or a retry would hit a slug conflict.
				if (iconFile) {
					try {
						await api.uploadProjectIcon(created.id, iconFile);
					} catch {
						toast.error(t("settings.projects.iconFailed"));
					}
				}
				return;
			}
			await api.updateProject(project.id, {
				name: name.trim(),
				slug: slug.trim(),
				description: description.trim() || null,
				hue,
			});
			if (iconFile) await api.uploadProjectIcon(project.id, iconFile);
			else if (removeIcon && project.iconUrl) {
				await api.removeProjectIcon(project.id);
			}
			const original = new Set(
				(currentMembers.data ?? []).map((m) => m.userId),
			);
			const chosen = new Set(memberIds);
			await Promise.all([
				...memberIds
					.filter((id) => !original.has(id))
					.map((id) => api.addProjectMember(project.id, { userId: id })),
				...[...original]
					.filter((id) => !chosen.has(id))
					.map((id) => api.removeProjectMember(project.id, id)),
			]);
		},
		onSuccess: async () => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ["projects", workspaceId] }),
				queryClient.invalidateQueries({
					queryKey: ["project-members", workspaceId],
				}),
			]);
			if (isEdit) invalidateWorkEntryData(queryClient, workspaceId);
			onClose();
			toast.success(t("settings.saved"));
		},
		onError: (err: Error) => setError(err.message),
	});

	function onIconFileChange(event: React.ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		if (!isIconImageMimeType(file.type)) {
			setError(t("settings.imageErrorType"));
			return;
		}
		if (file.size > ICON_IMAGE_MAX_BYTES) {
			setError(t("settings.imageErrorSize"));
			return;
		}
		setError(null);
		setIconFile(file);
		setRemoveIcon(false);
	}

	const slugOk = SLUG_PATTERN.test(slug.trim());
	const valid = name.trim().length > 0 && slugOk;
	// Block saving an edit until the current members are known — otherwise the
	// diff would remove every existing member.
	const membersReady = !isEdit || Boolean(currentMembers.data);

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent size="lg">
				<DialogHeader>
					<DialogTitle>
						{isEdit
							? t("settings.projects.editTitle")
							: t("settings.projects.newTitle")}
					</DialogTitle>
				</DialogHeader>
				<form
					className="grid gap-5"
					onSubmit={(e) => {
						e.preventDefault();
						if (valid && membersReady) mutation.mutate();
					}}
				>
					<div className="grid grid-cols-2 gap-3">
						<Field id="pf-name" label={t("settings.projects.name")}>
							<Input
								id="pf-name"
								autoFocus
								value={name}
								onChange={(e) => setName(e.target.value)}
								required
							/>
						</Field>
						<Field
							id="pf-slug"
							label={t("settings.urlName")}
							error={
								slug && !slugOk ? t("settings.projects.slugInvalid") : null
							}
						>
							<Input
								id="pf-slug"
								className="font-mono"
								value={slug}
								onChange={(e) => setSlug(e.target.value)}
								placeholder={t("settings.projects.slugPlaceholder")}
								required
							/>
						</Field>
					</div>
					<div className="flex flex-col gap-1.5">
						<Label>{t("settings.projects.icon")}</Label>
						<div className="flex items-center gap-2">
							<ProjectIcon
								project={{
									name: name.trim() || "?",
									hue,
									iconUrl: shownIconUrl,
								}}
								size={40}
							/>
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={() => iconInputRef.current?.click()}
							>
								{t("settings.projects.iconUpload")}
							</Button>
							{shownIconUrl && (
								<Button
									type="button"
									variant="ghost"
									size="sm"
									onClick={() => {
										setIconFile(null);
										setRemoveIcon(true);
									}}
								>
									{t("settings.general.logoRemove")}
								</Button>
							)}
							<input
								ref={iconInputRef}
								type="file"
								accept={ICON_IMAGE_MIME_TYPES.join(",")}
								className="hidden"
								onChange={onIconFileChange}
							/>
						</div>
						<p className="text-muted-foreground text-xs">
							{t("settings.projects.iconHint")}
						</p>
					</div>
					<div className="flex flex-col gap-1.5">
						<Label>{t("settings.projects.color")}</Label>
						<div className="flex flex-wrap gap-2">
							{PROJECT_HUES.map((option) => {
								const on = hue === option;
								return (
									<button
										key={option}
										type="button"
										aria-label={`${t("settings.projects.color")} ${option}`}
										aria-pressed={on}
										onClick={() => setHue(option)}
										className={cn(
											"flex size-7 items-center justify-center rounded-full",
											on &&
												"ring-foreground ring-offset-popover ring-2 ring-offset-2",
										)}
										style={{ background: projectColor(option) }}
									>
										{on && <CheckIcon className="size-3.5 text-white" />}
									</button>
								);
							})}
						</div>
						<p className="text-muted-foreground text-xs">
							{t("settings.projects.colorHint")}
						</p>
					</div>
					<Field id="pf-desc" label={t("settings.projects.description")}>
						<Textarea
							id="pf-desc"
							rows={2}
							value={description}
							onChange={(e) => setDescription(e.target.value)}
						/>
					</Field>
					<div className="flex flex-col gap-1.5">
						<Label>{t("settings.projects.members")}</Label>
						<MemberChips
							members={workspaceMembers}
							selected={memberIds}
							onToggle={(userId) =>
								setMemberIds((ids) =>
									ids.includes(userId)
										? ids.filter((id) => id !== userId)
										: [...ids, userId],
								)
							}
						/>
						{memberIds.length === 0 && (
							<p className="text-muted-foreground text-xs">
								{t("settings.projects.noMembers")}
							</p>
						)}
					</div>
					{error && <p className="text-destructive text-sm">{error}</p>}
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							{t("settings.cancel")}
						</Button>
						<Button
							type="submit"
							disabled={!valid || !membersReady || mutation.isPending}
						>
							{isEdit ? t("settings.save.save") : t("settings.createAction")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** Toggleable member chips (avatar, name and a check when chosen). */
function MemberChips({
	members,
	selected,
	onToggle,
}: {
	members: WorkspaceMember[];
	selected: string[];
	onToggle: (userId: string) => void;
}) {
	return (
		<div className="flex flex-wrap gap-2">
			{members.map((member) => {
				const on = selected.includes(member.userId);
				return (
					<button
						key={member.userId}
						type="button"
						aria-pressed={on}
						onClick={() => onToggle(member.userId)}
						className={cn(
							"inline-flex items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-1 text-sm",
							on
								? "border-foreground bg-secondary"
								: "border-border text-muted-foreground hover:bg-accent",
						)}
					>
						<PersonAvatar
							name={member.name}
							imageUrl={member.imageUrl}
							size={20}
						/>
						<span className="truncate">{member.name}</span>
						{on && <CheckIcon className="size-3" />}
					</button>
				);
			})}
		</div>
	);
}
