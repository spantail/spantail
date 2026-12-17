import type { Context } from "hono";
import {
	createGithubRepoMapping,
	getGithubAppConfig,
	getGithubRepoMappingByFullName,
	getGithubRepoMappingByRepoId,
	listGithubInstallations,
	type ProjectRow,
} from "#db";

import type { AppEnv } from "../../types";
import { AppError } from "../errors";
import { listInstallationRepos } from "./api";
import { getInstallationToken } from "./app-auth";

/**
 * Maps a repository (lowercase "owner/repo") to a project. The caller has
 * already checked the caller may edit the project's workspace mappings. Repo
 * full names are unique instance-wide, so a repository mapped anywhere
 * conflicts with 409. So does one renamed on GitHub and still mapped under its
 * previous name; that conflict names the previous name, never where it is
 * mapped, which the caller may not be allowed to see.
 *
 * When an installation covers the repo, its identity is resolved server-side
 * (never client-supplied): the repo id enables rename self-healing and the
 * installation id keeps enrichment/PR-linking on the right installation in
 * multi-installation instances. Best-effort — a GitHub failure just records a
 * manual mapping.
 */
export async function createRepoMapping(
	c: Context<AppEnv>,
	project: ProjectRow,
	fullName: string,
) {
	if (await getGithubRepoMappingByFullName(c.var.db, fullName)) {
		throw new AppError(
			"conflict",
			"This repository is already linked to a project",
		);
	}
	let resolved: { repoId: number; installationId: number } | null = null;
	const config = await getGithubAppConfig(c.var.db);
	if (config) {
		for (const installation of await listGithubInstallations(c.var.db)) {
			if (installation.suspendedAt) continue;
			try {
				const token = await getInstallationToken(
					c.env.BETTER_AUTH_SECRET,
					config,
					installation.installationId,
				);
				const repo = (await listInstallationRepos(token)).find(
					(candidate) => candidate.full_name.toLowerCase() === fullName,
				);
				if (repo) {
					resolved = {
						repoId: repo.id,
						installationId: installation.installationId,
					};
					break;
				}
			} catch (error) {
				console.error("github mapping installation lookup failed", error);
			}
		}
	}
	const renamed =
		resolved && (await getGithubRepoMappingByRepoId(c.var.db, resolved.repoId));
	if (renamed) {
		throw new AppError(
			"conflict",
			`This repository is already linked under its previous name, ${renamed.repoFullName}. Unlink that name first.`,
			{ previousRepoFullName: renamed.repoFullName },
		);
	}
	return createGithubRepoMapping(c.var.db, {
		repoFullName: fullName,
		repoId: resolved?.repoId ?? null,
		projectId: project.id,
		workspaceId: project.workspaceId,
		source: resolved ? "installation" : "manual",
		installationId: resolved?.installationId ?? null,
	});
}
