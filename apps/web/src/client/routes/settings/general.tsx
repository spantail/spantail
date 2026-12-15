import {
	ICON_IMAGE_MAX_BYTES,
	ICON_IMAGE_MIME_TYPES,
	isIconImageMimeType,
	type WorkspaceAccentColor,
	type WorkspaceWithRole,
} from "@spantail/core";
import type { Me } from "@spantail/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ArchiveIcon, ArchiveRestoreIcon, CheckIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
	ConfirmDialog,
	Field,
	SaveRow,
	SettingsCard,
} from "@/components/settings-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WorkspaceAvatar } from "@/components/workspace-avatar";
import { api } from "@/lib/api";
import { useSettingsWorkspace } from "@/lib/settings-workspace";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/settings/general")({
	component: GeneralPage,
});

function GeneralPage() {
	const { selected, canManage, canDelete } = useSettingsWorkspace();
	if (!selected) return null;
	const archived = Boolean(selected.archivedAt);
	return (
		<div key={selected.id} className="flex flex-col gap-5">
			<WorkspaceCard workspace={selected} />
			<ColorCard workspace={selected} />
			{canManage && !archived && <ArchiveCard workspace={selected} />}
			{canManage && archived && <RestoreCard workspace={selected} />}
			{canDelete && !archived && <DeleteCard workspace={selected} />}
		</div>
	);
}

/** Refreshes the workspaces (they come with the signed-in user). */
function useRefreshWorkspaces() {
	const queryClient = useQueryClient();
	return () => queryClient.invalidateQueries({ queryKey: ["me"] });
}

/**
 * The workspace's name, URL name and logo. The logo uploads when picked; the
 * typed fields save with the card's Save.
 */
function WorkspaceCard({ workspace }: { workspace: WorkspaceWithRole }) {
	const { t } = useTranslation();
	const { readOnly } = useSettingsWorkspace();
	const refresh = useRefreshWorkspaces();
	const inputRef = useRef<HTMLInputElement>(null);
	const [name, setName] = useState(workspace.name);
	const [slug, setSlug] = useState(workspace.slug);
	const [error, setError] = useState<string | null>(null);
	const dirty = name !== workspace.name || slug !== workspace.slug;

	const save = useMutation({
		mutationFn: () => api.updateWorkspace(workspace.id, { name, slug }),
		onSuccess: async () => {
			setError(null);
			await refresh();
			toast.success(t("settings.saved"));
		},
		onError: (err: Error) => setError(err.message),
	});
	const upload = useMutation({
		mutationFn: (file: File) => api.uploadWorkspaceLogo(workspace.id, file),
		onSuccess: async () => {
			await refresh();
			toast.success(t("settings.saved"));
		},
		onError: (err: Error) => toast.error(err.message),
	});
	const remove = useMutation({
		mutationFn: () => api.removeWorkspaceLogo(workspace.id),
		onSuccess: async () => {
			await refresh();
			toast.success(t("settings.general.logoRemoved"));
		},
		onError: (err: Error) => toast.error(err.message),
	});
	const logoBusy = upload.isPending || remove.isPending;

	function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		if (!isIconImageMimeType(file.type)) {
			toast.error(t("settings.imageErrorType"));
			return;
		}
		if (file.size > ICON_IMAGE_MAX_BYTES) {
			toast.error(t("settings.imageErrorSize"));
			return;
		}
		upload.mutate(file);
	}

	return (
		<SettingsCard
			title={t("settings.general.workspace")}
			onSubmit={() => save.mutate()}
			footer={
				!readOnly && (
					<SaveRow
						dirty={dirty}
						pending={save.isPending}
						error={error}
						onDiscard={() => {
							setName(workspace.name);
							setSlug(workspace.slug);
							setError(null);
						}}
					/>
				)
			}
		>
			<div className="grid grid-cols-1 gap-5 @lg:grid-cols-[auto_1fr]">
				<div className="flex flex-col items-start gap-2">
					<WorkspaceAvatar
						name={workspace.name}
						logoUrl={workspace.logoUrl}
						className="size-16 text-xl"
					/>
					{!readOnly && (
						<>
							<div className="flex gap-1.5">
								<Button
									type="button"
									variant="outline"
									size="sm"
									disabled={logoBusy}
									onClick={() => inputRef.current?.click()}
								>
									{t("settings.general.logoUpload")}
								</Button>
								{workspace.logoUrl && (
									<Button
										type="button"
										variant="ghost"
										size="sm"
										disabled={logoBusy}
										onClick={() => remove.mutate()}
									>
										{t("settings.general.logoRemove")}
									</Button>
								)}
							</div>
							<p className="text-muted-foreground max-w-44 text-xs">
								{t("settings.general.logoHint")}
							</p>
							<input
								ref={inputRef}
								type="file"
								accept={ICON_IMAGE_MIME_TYPES.join(",")}
								className="hidden"
								onChange={onFileChange}
							/>
						</>
					)}
				</div>
				<div className="grid content-start gap-4">
					<Field id="ws-name" label={t("settings.name")}>
						<Input
							id="ws-name"
							value={name}
							disabled={readOnly}
							required
							onChange={(e) => setName(e.target.value)}
						/>
					</Field>
					<Field id="ws-slug" label={t("settings.urlName")}>
						<Input
							id="ws-slug"
							className="font-mono"
							value={slug}
							disabled={readOnly}
							pattern="[a-z0-9](?:[a-z0-9-]*[a-z0-9])?"
							maxLength={50}
							required
							onChange={(e) => setSlug(e.target.value)}
						/>
					</Field>
				</div>
			</div>
		</SettingsCard>
	);
}

// Accent swatches. Colors are inline OKLCH so each tile renders its hue
// regardless of the active workspace theme. "neutral" is the achromatic
// default. `lightSwatch` flags tiles light enough to need a dark check mark.
const ACCENTS: ReadonlyArray<{
	id: WorkspaceAccentColor;
	swatch: string;
	lightSwatch?: boolean;
}> = [
	{ id: "neutral", swatch: "oklch(0.55 0 0)" },
	{ id: "red", swatch: "oklch(0.58 0.19 25)" },
	{ id: "orange", swatch: "oklch(0.65 0.16 55)" },
	{ id: "amber", swatch: "oklch(0.7 0.14 90)", lightSwatch: true },
	{ id: "green", swatch: "oklch(0.6 0.15 150)" },
	{ id: "teal", swatch: "oklch(0.6 0.1 195)" },
	{ id: "blue", swatch: "oklch(0.55 0.16 250)" },
	{ id: "violet", swatch: "oklch(0.55 0.18 295)" },
	{ id: "pink", swatch: "oklch(0.6 0.18 345)" },
];

// Abstract preview decoration: a bar silhouette tinted with the previewed
// accent (--brand, scoped locally by the `.accent-preview` wrapper below).
const PREVIEW_BARS = [44, 70, 52, 84, 60, 30, 26, 76, 58, 90, 64, 48];
const PREVIEW_DIM = new Set([5, 6]);

/** The workspace's color, for everyone in it; a choice saves at once. */
function ColorCard({ workspace }: { workspace: WorkspaceWithRole }) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const { readOnly } = useSettingsWorkspace();
	const selected = workspace.accentColor ?? "neutral";
	const mutation = useMutation({
		mutationFn: (accentColor: WorkspaceAccentColor) =>
			api.updateWorkspace(workspace.id, { accentColor }),
		// Optimistically patch the cached workspace so the choice and the local
		// preview update at once; roll back on error. This never themes the
		// document: the preview is scoped to its own `.accent-preview` wrapper.
		onMutate: async (accentColor) => {
			await queryClient.cancelQueries({ queryKey: ["me"] });
			const previous = queryClient.getQueryData<Me>(["me"]);
			queryClient.setQueryData<Me>(["me"], (old) =>
				old
					? {
							...old,
							memberships: old.memberships.map((w) =>
								w.id === workspace.id ? { ...w, accentColor } : w,
							),
						}
					: old,
			);
			return { previous };
		},
		onSuccess: () => toast.success(t("settings.saved")),
		onError: (_err, _accentColor, context) => {
			if (context?.previous) queryClient.setQueryData(["me"], context.previous);
			toast.error(t("errors.generic"));
		},
		onSettled: () => queryClient.invalidateQueries({ queryKey: ["me"] }),
	});

	return (
		<SettingsCard
			title={t("settings.general.color")}
			description={t("settings.general.colorDescription")}
		>
			<div className="grid gap-5 @3xl:grid-cols-[1fr_15rem]">
				<fieldset
					aria-label={t("settings.general.color")}
					className="grid grid-cols-1 gap-2 @xs:grid-cols-2 @lg:grid-cols-3"
				>
					{ACCENTS.map((accent) => {
						const on = selected === accent.id;
						return (
							<button
								key={accent.id}
								type="button"
								aria-pressed={on}
								disabled={readOnly || mutation.isPending}
								onClick={() => !on && mutation.mutate(accent.id)}
								className={cn(
									"flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed",
									on
										? "border-foreground ring-foreground ring-1"
										: "border-border hover:bg-accent disabled:hover:bg-transparent",
								)}
							>
								<span
									className={cn(
										"flex size-5 shrink-0 items-center justify-center rounded-full",
										accent.lightSwatch ? "text-zinc-900" : "text-white",
									)}
									style={{ background: accent.swatch }}
								>
									{on && <CheckIcon className="size-3" />}
								</span>
								<span className="truncate">
									{t(`settings.general.colors.${accent.id}`)}
								</span>
								{accent.id === "neutral" && (
									<span className="text-muted-foreground ml-auto text-xs">
										{t("settings.general.colorDefault")}
									</span>
								)}
							</button>
						);
					})}
				</fieldset>
				<div
					aria-hidden="true"
					// Scope the previewed accent to this panel only: it renders the
					// edited workspace's accent, not the document's.
					data-accent={selected}
					className="accent-preview border-border flex flex-col justify-between rounded-lg border p-3"
				>
					<div className="flex h-20 items-end gap-1">
						{PREVIEW_BARS.map((height, i) => (
							<span
								// biome-ignore lint/suspicious/noArrayIndexKey: fixed decorative bars
								key={i}
								className="flex-1 rounded-sm"
								style={{
									height: `${height}%`,
									background: "var(--brand)",
									opacity: PREVIEW_DIM.has(i) ? 0.35 : 1,
								}}
							/>
						))}
					</div>
					<div className="mt-3 flex items-center gap-2">
						<span
							className="size-7 rounded-md"
							style={{ background: "var(--brand)" }}
						/>
						<span className="bg-muted h-2 flex-1 rounded-full" />
					</div>
				</div>
			</div>
		</SettingsCard>
	);
}

function useArchive(workspace: WorkspaceWithRole, archived: boolean) {
	const { t } = useTranslation();
	const refresh = useRefreshWorkspaces();
	return useMutation({
		mutationFn: () => api.updateWorkspace(workspace.id, { archived }),
		onSuccess: async () => {
			await refresh();
			toast.success(
				archived
					? t("settings.general.archived")
					: t("settings.general.restored"),
			);
		},
		onError: (err: Error) => toast.error(err.message),
	});
}

function ArchiveCard({ workspace }: { workspace: WorkspaceWithRole }) {
	const { t } = useTranslation();
	const [confirming, setConfirming] = useState(false);
	const archive = useArchive(workspace, true);
	return (
		<SettingsCard
			title={t("settings.general.archive")}
			description={t("settings.general.archiveDescription")}
			action={
				<Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
					<ArchiveIcon />
					{t("settings.general.archiveAction")}
				</Button>
			}
		>
			<ConfirmDialog
				open={confirming}
				onOpenChange={setConfirming}
				title={t("settings.general.archiveTitle", { name: workspace.name })}
				description={t("settings.general.archiveConfirmDescription")}
				confirmLabel={t("settings.general.archiveConfirm")}
				pending={archive.isPending}
				onConfirm={() =>
					archive.mutate(undefined, { onSuccess: () => setConfirming(false) })
				}
			/>
		</SettingsCard>
	);
}

function RestoreCard({ workspace }: { workspace: WorkspaceWithRole }) {
	const { t } = useTranslation();
	const restore = useArchive(workspace, false);
	return (
		<SettingsCard
			title={t("settings.general.restore")}
			description={t("settings.general.restoreDescription")}
			action={
				<Button
					variant="outline"
					size="sm"
					disabled={restore.isPending}
					onClick={() => restore.mutate()}
				>
					<ArchiveRestoreIcon />
					{t("settings.general.restore")}
				</Button>
			}
		/>
	);
}

/**
 * Deleting a workspace destroys its projects, work entries and agent
 * activity, so it is the owner's (or an instance admin's) and asks for the
 * workspace's URL name first.
 */
function DeleteCard({ workspace }: { workspace: WorkspaceWithRole }) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const [confirming, setConfirming] = useState(false);
	const mutation = useMutation({
		mutationFn: () => api.deleteWorkspace(workspace.id),
		onSuccess: async () => {
			// Both the settings selection and the active workspace self-heal once
			// the membership disappears from ["me"], so no explicit reset is needed.
			await queryClient.invalidateQueries({ queryKey: ["me"] });
			setConfirming(false);
			toast.success(t("settings.general.deleted"));
		},
		onError: (err: Error) => toast.error(err.message),
	});
	return (
		<SettingsCard
			tone="danger"
			title={t("settings.general.delete")}
			description={t("settings.general.deleteDescription")}
			action={
				<Button
					variant="destructive"
					size="sm"
					onClick={() => setConfirming(true)}
				>
					{t("settings.general.deleteAction")}
				</Button>
			}
		>
			<ConfirmDialog
				open={confirming}
				onOpenChange={setConfirming}
				title={t("settings.general.deleteTitle", { name: workspace.name })}
				description={t("settings.general.deleteConfirmDescription")}
				confirmLabel={t("settings.general.deleteConfirm")}
				typeToConfirm={workspace.slug}
				pending={mutation.isPending}
				onConfirm={() => mutation.mutate()}
			/>
		</SettingsCard>
	);
}
