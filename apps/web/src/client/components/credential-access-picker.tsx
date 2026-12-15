import type {
	CredentialAccess,
	CredentialAccessInput,
	CredentialAccessMode,
} from "@spantail/core";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";

/**
 * The access being chosen: everything, or the selected workspaces, each
 * whole (`projectIds: null`) or some of its projects. "Only selected" may be
 * empty while the person is choosing; it cannot be approved empty.
 */
export interface AccessDraft {
	mode: CredentialAccessMode;
	workspaces: Array<{ workspaceId: string; projectIds: string[] | null }>;
}

export const ALL_ACCESS: AccessDraft = { mode: "all", workspaces: [] };

/** The draft a credential's current access starts Configure from. */
export function draftFromAccess(access: CredentialAccess): AccessDraft {
	if (access.mode === "all") return ALL_ACCESS;
	return {
		mode: "selected",
		workspaces: access.workspaces.map((w) => ({
			workspaceId: w.workspaceId,
			projectIds: w.projects?.map((p) => p.projectId) ?? null,
		})),
	};
}

/** The access to send, or null while "Only selected" holds nothing. */
export function accessInput(draft: AccessDraft): CredentialAccessInput | null {
	if (draft.mode === "all") return { mode: "all" };
	return draft.workspaces.length > 0
		? { mode: "selected", workspaces: draft.workspaces }
		: null;
}

/**
 * The access choice of the approval form and of Configure: All (everything
 * the person can reach, including what is added later) or Only selected, a
 * tree of the workspaces they can reach with `admin` (or without) and their
 * projects. Ticking a workspace selects it whole; ticking some of its
 * projects selects only those.
 */
export function CredentialAccessPicker({
	value,
	onChange,
	admin,
}: {
	value: AccessDraft;
	onChange: (value: AccessDraft) => void;
	admin: boolean;
}) {
	const { t } = useTranslation();
	const options = useQuery({
		queryKey: ["access-options", admin],
		queryFn: () => api.getAccessOptions({ admin }),
		enabled: value.mode === "selected",
	});

	// What is no longer offered (an instance admin unticking `admin`) drops out
	// of the selection, so it never asks for more than the person can reach.
	useEffect(() => {
		if (!options.data) return;
		const offered = new Map(
			options.data.map((w) => [w.id, new Set(w.projects.map((p) => p.id))]),
		);
		const kept = value.workspaces.flatMap((w) => {
			const projects = offered.get(w.workspaceId);
			if (!projects) return [];
			if (w.projectIds === null) return [w];
			const projectIds = w.projectIds.filter((id) => projects.has(id));
			return projectIds.length ? [{ ...w, projectIds }] : [];
		});
		if (JSON.stringify(kept) !== JSON.stringify(value.workspaces)) {
			onChange({ ...value, workspaces: kept });
		}
	}, [options.data, value, onChange]);

	const entry = (workspaceId: string) =>
		value.workspaces.find((w) => w.workspaceId === workspaceId);
	const setEntry = (
		workspaceId: string,
		projectIds: string[] | null | undefined,
	) => {
		const rest = value.workspaces.filter((w) => w.workspaceId !== workspaceId);
		onChange({
			...value,
			workspaces:
				projectIds === undefined || projectIds?.length === 0
					? rest
					: [...rest, { workspaceId, projectIds }],
		});
	};

	return (
		<div className="flex flex-col gap-3">
			<p className="text-sm font-medium">{t("credentialAccess.label")}</p>
			{(["all", "selected"] as const).map((mode) => (
				<label key={mode} className="flex items-start gap-2 text-sm">
					<input
						type="radio"
						name="credential-access"
						className="accent-primary mt-0.5"
						checked={value.mode === mode}
						onChange={() => onChange({ ...value, mode })}
					/>
					<span className="flex flex-col gap-0.5">
						<span className="font-medium">
							{t(`credentialAccess.${mode}.title`)}
						</span>
						<span className="text-muted-foreground text-xs">
							{t(`credentialAccess.${mode}.description`)}
						</span>
					</span>
				</label>
			))}
			{value.mode === "selected" && (
				<div className="max-h-64 overflow-y-auto rounded-md border p-3">
					{options.isPending ? (
						<p className="text-muted-foreground text-sm">{t("app.loading")}</p>
					) : options.data?.length ? (
						<ul className="flex flex-col gap-2">
							{options.data.map((workspace) => {
								const selected = entry(workspace.id);
								const whole = selected?.projectIds === null;
								return (
									<li key={workspace.id} className="flex flex-col gap-1.5">
										<div className="flex items-center gap-2">
											<Checkbox
												id={`access-ws-${workspace.id}`}
												checked={
													whole ? true : selected ? "indeterminate" : false
												}
												onCheckedChange={(checked) =>
													setEntry(
														workspace.id,
														checked === true ? null : undefined,
													)
												}
											/>
											<Label
												htmlFor={`access-ws-${workspace.id}`}
												className="font-medium"
											>
												{workspace.name}
											</Label>
											<span className="text-muted-foreground text-xs">
												{t("credentialAccess.wholeWorkspace")}
											</span>
										</div>
										{workspace.projects.length > 0 && (
											<ul className="flex flex-col gap-1.5 pl-6">
												{workspace.projects.map((project) => {
													const projectIds = selected?.projectIds ?? [];
													return (
														<li
															key={project.id}
															className="flex items-center gap-2"
														>
															<Checkbox
																id={`access-project-${project.id}`}
																checked={
																	whole || projectIds.includes(project.id)
																}
																disabled={whole}
																onCheckedChange={(checked) =>
																	setEntry(
																		workspace.id,
																		checked === true
																			? [...projectIds, project.id]
																			: projectIds.filter(
																					(id) => id !== project.id,
																				),
																	)
																}
															/>
															<Label
																htmlFor={`access-project-${project.id}`}
																className="font-normal"
															>
																{project.name}
															</Label>
														</li>
													);
												})}
											</ul>
										)}
									</li>
								);
							})}
						</ul>
					) : (
						<p className="text-muted-foreground text-sm">
							{t("credentialAccess.noOptions")}
						</p>
					)}
				</div>
			)}
		</div>
	);
}

/** A credential's access as one line: All, or its workspaces and projects. */
export function describeCredentialAccess(
	access: CredentialAccess,
	t: (key: string) => string,
): string {
	if (access.mode === "all") return t("credentialAccess.all.title");
	return access.workspaces
		.map((w) =>
			w.projects === null
				? w.name
				: `${w.name}: ${w.projects.map((p) => p.name).join(", ")}`,
		)
		.join(" · ");
}
