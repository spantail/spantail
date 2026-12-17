import type {
	AcceptInvitationInput,
	AccessOptions,
	AddProjectMemberInput,
	AddWorkspaceMemberInputData,
	AgentSession,
	AgentSessionCall,
	AgentSessionIngestInput,
	AgentSessionLinks,
	AgentSessionSummary,
	AgentSessionSummaryQueryData,
	AiAgent,
	ApiError,
	ApproveCredentialInput,
	AssignAgentSessionInput,
	AuthUser,
	Comment,
	ConnectedApp,
	ConnectPollResult,
	ConnectRequest,
	ConnectStart,
	CreatedEnvironmentToken,
	CreatedOAuthApp,
	CreatedUser,
	CreateEnvironmentTokenInput,
	CreateGithubMappingInput,
	CreateInvitationInputData,
	CreateOAuthAppInput,
	CreateProjectInput,
	CreateReportInput,
	CreateReportShareInput,
	CreateReportTemplateInput,
	CreateUserInputData,
	CreateWorkEntriesBatchInputData,
	CreateWorkEntriesBatchResult,
	CreateWorkEntryInputData,
	CreateWorkspaceInput,
	DeleteAgentSessionsInput,
	EmailSettings,
	GithubAppStatus,
	GithubIdentityStatus,
	GithubInstallationRepo,
	GithubManifestInitInput,
	GithubMapping,
	GithubRefItem,
	GithubUnmappedRepo,
	IngestConnection,
	Instance,
	Invitation,
	InvitationPreview,
	LinkAgentSessionRepositoryInput,
	LinkAgentSessionRepositoryResult,
	LinkLookupQueryData,
	ListAgentSessionCallsQueryData,
	ListAgentSessionsQueryData,
	ListInboxQueryData,
	ListReportsQueryData,
	ListWorkEntriesQueryData,
	ListWorkspaceProjectMembersQuery,
	LogWorkFromGithubInput,
	LogWorkFromGithubResult,
	MailFolder,
	MailFolderCounts,
	MailItem,
	MailItemDetail,
	ManagedUser,
	OAuthApp,
	OAuthAppSecret,
	OauthSettings,
	PollConnectInput,
	PreviewReportInput,
	Project,
	ProjectGithubItem,
	ProjectGithubItemDetail,
	ProjectGithubQuery,
	ProjectMember,
	ProjectMemberAvatar,
	ReactionEmoji,
	ReactionSummary,
	Recipient,
	Report,
	ReportDiscussion,
	ReportMeta,
	ReportSend,
	ReportShare,
	ReportSummary,
	ReportTemplate,
	SearchResponse,
	SendReportInput,
	SendReportResult,
	StartConnectInput,
	UnlinkGithubItemResult,
	UnreadCount,
	UpdateAccountPreferencesInput,
	UpdateAiAgentInput,
	UpdateCredentialAccessInput,
	UpdateEmailSettingsInput,
	UpdateMessageInput,
	UpdateOauthSettingsInput,
	UpdateProjectInput,
	UpdateReportInput,
	UpdateReportTemplateInput,
	UpdateReportTemplateStateInput,
	UpdateUserInput,
	UpdateWorkEntryInput,
	UpdateWorkspaceInput,
	UserIngestToken,
	WorkEntry,
	WorkEntryGithubRefTotal,
	WorkEntryLinks,
	WorkEntrySummary,
	WorkEntrySummaryQueryData,
	WorkEntryTagsQuery,
	Workspace,
	WorkspaceGithubItemQuery,
	WorkspaceGithubQuery,
	WorkspaceMember,
	WorkspaceWithRole,
} from "#core";

export interface Me {
	user: AuthUser;
	memberships: WorkspaceWithRole[];
}

export interface SpantailClientOptions {
	/** Absolute base URL of the Spantail instance, e.g. https://spantail.example.com */
	baseUrl: string;
	/**
	 * Bearer credential: a signed-in device's API token or an OAuth access
	 * token. Unset for a cookie session (the web app).
	 */
	token?: string;
	/** Custom fetch implementation (e.g. an in-process loopback in a Worker). */
	fetch?: typeof fetch;
	/**
	 * Programmatic client hint sent as the X-Spantail-Client header, which the
	 * server records as a work entry's source. Only "cli" / "mcp" are honored:
	 * "web" and "api" are derived server-side from the auth channel, so they are
	 * not offered here.
	 */
	client?: "cli" | "mcp";
}

export class SpantailApiError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
		/** Set when a renamed repository is still linked under this name. */
		readonly previousRepoFullName?: string,
	) {
		super(message);
		this.name = "SpantailApiError";
	}
}

type Query = Record<string, string | number | boolean | undefined>;

/**
 * Admin read scoping for user-scoped collections (see docs/permissions.md): an
 * instance admin reads another user's data with `ownerUserId`; a workspace admin
 * reads a workspace's data with `workspaceId` (the scoped `R*`). Omit both to
 * read your own.
 */
export type AdminListParams = {
	ownerUserId?: string;
	workspaceId?: string;
};

export class SpantailClient {
	private readonly baseUrl: string;
	private readonly token?: string;
	private readonly fetchImpl: typeof fetch;
	private readonly client?: "cli" | "mcp";

	constructor(options: SpantailClientOptions) {
		this.baseUrl = options.baseUrl.replace(/\/$/, "");
		this.token = options.token;
		this.fetchImpl = options.fetch ?? ((...args) => globalThis.fetch(...args));
		this.client = options.client;
	}

	private async request<T>(
		method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
		path: string,
		options: {
			query?: Query;
			body?: unknown;
			// Pre-serialized payload (e.g. an image upload) sent verbatim with its own
			// content type, bypassing JSON encoding.
			rawBody?: { data: Blob; contentType: string };
			// Send no Authorization header: for public calls that a client with a
			// stale (e.g. revoked) token must still be able to make.
			anonymous?: boolean;
		} = {},
	): Promise<T> {
		const url = new URL(`${this.baseUrl}/api/v2${path}`);
		for (const [key, value] of Object.entries(options.query ?? {})) {
			if (value !== undefined) url.searchParams.set(key, String(value));
		}

		const headers: Record<string, string> = {};
		if (this.token && !options.anonymous)
			headers.authorization = `Bearer ${this.token}`;
		if (this.client) headers["x-spantail-client"] = this.client;
		if (options.rawBody) headers["content-type"] = options.rawBody.contentType;
		else if (options.body !== undefined)
			headers["content-type"] = "application/json";

		const res = await this.fetchImpl(url.toString(), {
			method,
			headers,
			body: options.rawBody
				? options.rawBody.data
				: options.body === undefined
					? undefined
					: JSON.stringify(options.body),
		});

		if (res.status === 204) return undefined as T;
		const payload = (await res.json().catch(() => null)) as {
			error?: Partial<ApiError["error"]>;
		} | null;
		if (!res.ok) {
			throw new SpantailApiError(
				res.status,
				payload?.error?.code ?? "unknown",
				payload?.error?.message ?? `Request failed with status ${res.status}`,
				payload?.error?.previousRepoFullName,
			);
		}
		return payload as T;
	}

	me(): Promise<Me> {
		return this.request("GET", "/me");
	}

	/**
	 * Updates the caller's own account preferences (timezone); returns updated me.
	 * Interactive sessions only (cookie auth) — like the avatar routes, this is a
	 * profile operation and rejects token callers.
	 */
	updateAccountPreferences(input: UpdateAccountPreferencesInput): Promise<Me> {
		return this.request("PATCH", "/me", { body: input });
	}

	/** Replaces the caller's avatar with the given image blob; returns updated me. */
	updateAvatar(image: Blob): Promise<Me> {
		return this.request("PUT", "/me/avatar", {
			rawBody: { data: image, contentType: image.type },
		});
	}

	/** Removes the caller's avatar. */
	removeAvatar(): Promise<void> {
		return this.request("DELETE", "/me/avatar");
	}

	/** Global top-bar search: work entries (visible) and the caller's reports. */
	search(q: string): Promise<SearchResponse> {
		return this.request("GET", "/search", { query: { q } });
	}

	// --- Instance-wide user management (instance admin only) ---

	listUsers(): Promise<ManagedUser[]> {
		return this.request("GET", "/users");
	}

	createUser(input: CreateUserInputData): Promise<CreatedUser> {
		return this.request("POST", "/users", { body: input });
	}

	updateUser(id: string, input: UpdateUserInput): Promise<ManagedUser> {
		return this.request("PATCH", `/users/${id}`, { body: input });
	}

	deleteUser(id: string): Promise<void> {
		return this.request("DELETE", `/users/${id}`);
	}

	listInvitations(): Promise<Invitation[]> {
		return this.request("GET", "/invitations");
	}

	createInvitation(input: CreateInvitationInputData): Promise<Invitation> {
		return this.request("POST", "/invitations", { body: input });
	}

	revokeInvitation(id: string): Promise<void> {
		return this.request("DELETE", `/invitations/${id}`);
	}

	/** Public: validates an invitation token and returns the invited email. */
	getInvitation(token: string): Promise<InvitationPreview> {
		return this.request("GET", `/invitations/accept/${token}`);
	}

	/** Public: accepts an invitation, creating the account. */
	acceptInvitation(token: string, input: AcceptInvitationInput): Promise<void> {
		return this.request("POST", `/invitations/accept/${token}`, {
			body: input,
		});
	}

	/**
	 * Public: the instance's version, sign-in options, and email delivery. A
	 * signed-in caller also gets the GitHub App flag and the update check.
	 */
	getInstance(): Promise<Instance> {
		return this.request("GET", "/instance");
	}

	getEmailSettings(): Promise<EmailSettings> {
		return this.request("GET", "/instance/settings/email");
	}

	updateEmailSettings(input: UpdateEmailSettingsInput): Promise<EmailSettings> {
		return this.request("PATCH", "/instance/settings/email", { body: input });
	}

	getOauthSettings(): Promise<OauthSettings> {
		return this.request("GET", "/instance/settings/oauth");
	}

	updateOauthSettings(input: UpdateOauthSettingsInput): Promise<OauthSettings> {
		return this.request("PATCH", "/instance/settings/oauth", { body: input });
	}

	// --- GitHub integration (issue #159) ---

	getGithubAppStatus(): Promise<GithubAppStatus> {
		return this.request("GET", "/instance/github");
	}

	createGithubAppManifest(
		input: GithubManifestInitInput,
	): Promise<{ action: string; manifest: string }> {
		return this.request("POST", "/instance/github/app/manifest", {
			body: input,
		});
	}

	deleteGithubApp(): Promise<void> {
		return this.request("DELETE", "/instance/github/app");
	}

	listGithubInstallationRepos(
		installationId: number,
	): Promise<{ repos: GithubInstallationRepo[] }> {
		return this.request(
			"GET",
			`/instance/github/installations/${installationId}/repos`,
		);
	}

	listGithubMappings(workspaceId: string): Promise<GithubMapping[]> {
		return this.request(
			"GET",
			`/workspaces/${workspaceId}/linked-repositories`,
		);
	}

	createGithubMapping(
		workspaceId: string,
		input: CreateGithubMappingInput,
	): Promise<GithubMapping> {
		return this.request(
			"POST",
			`/workspaces/${workspaceId}/linked-repositories`,
			{
				body: input,
			},
		);
	}

	deleteGithubMapping(workspaceId: string, mappingId: string): Promise<void> {
		return this.request(
			"DELETE",
			`/workspaces/${workspaceId}/linked-repositories/${mappingId}`,
		);
	}

	listGithubUnmappedRepos(
		workspaceId: string,
	): Promise<{ repos: GithubUnmappedRepo[] }> {
		return this.request(
			"GET",
			`/workspaces/${workspaceId}/linked-repositories/candidates`,
		);
	}

	getGithubIdentity(): Promise<GithubIdentityStatus> {
		return this.request("GET", "/me/github");
	}

	disconnectGithubIdentity(): Promise<void> {
		return this.request("DELETE", "/me/github");
	}

	listWorkspaces(): Promise<WorkspaceWithRole[]> {
		return this.request("GET", "/workspaces");
	}

	createWorkspace(input: CreateWorkspaceInput): Promise<Workspace> {
		return this.request("POST", "/workspaces", { body: input });
	}

	getWorkspace(id: string): Promise<Workspace> {
		return this.request("GET", `/workspaces/${id}`);
	}

	updateWorkspace(id: string, input: UpdateWorkspaceInput): Promise<Workspace> {
		return this.request("PATCH", `/workspaces/${id}`, { body: input });
	}

	deleteWorkspace(id: string): Promise<void> {
		return this.request("DELETE", `/workspaces/${id}`);
	}

	uploadWorkspaceLogo(id: string, file: Blob): Promise<Workspace> {
		return this.request("PUT", `/workspaces/${id}/logo`, {
			rawBody: { data: file, contentType: file.type },
		});
	}

	removeWorkspaceLogo(id: string): Promise<void> {
		return this.request("DELETE", `/workspaces/${id}/logo`);
	}

	listMembers(workspaceId: string): Promise<WorkspaceMember[]> {
		return this.request("GET", `/workspaces/${workspaceId}/members`);
	}

	addMember(
		workspaceId: string,
		input: AddWorkspaceMemberInputData,
	): Promise<WorkspaceMember> {
		return this.request("POST", `/workspaces/${workspaceId}/members`, {
			body: input,
		});
	}

	removeMember(workspaceId: string, userId: string): Promise<void> {
		return this.request(
			"DELETE",
			`/workspaces/${workspaceId}/members/${userId}`,
		);
	}

	listProjects(workspaceId: string): Promise<Project[]> {
		return this.request("GET", `/workspaces/${workspaceId}/projects`);
	}

	createProject(
		workspaceId: string,
		input: CreateProjectInput,
	): Promise<Project> {
		return this.request("POST", `/workspaces/${workspaceId}/projects`, {
			body: input,
		});
	}

	getProject(id: string): Promise<Project> {
		return this.request("GET", `/projects/${id}`);
	}

	updateProject(id: string, input: UpdateProjectInput): Promise<Project> {
		return this.request("PATCH", `/projects/${id}`, { body: input });
	}

	deleteProject(id: string): Promise<void> {
		return this.request("DELETE", `/projects/${id}`);
	}

	uploadProjectIcon(id: string, file: Blob): Promise<Project> {
		return this.request("PUT", `/projects/${id}/icon`, {
			rawBody: { data: file, contentType: file.type },
		});
	}

	removeProjectIcon(id: string): Promise<void> {
		return this.request("DELETE", `/projects/${id}/icon`);
	}

	/** Members of a single project. */
	listProjectMembers(projectId: string): Promise<ProjectMember[]> {
		return this.request("GET", `/projects/${projectId}/members`);
	}

	addProjectMember(
		projectId: string,
		input: AddProjectMemberInput,
	): Promise<ProjectMember> {
		return this.request("POST", `/projects/${projectId}/members`, {
			body: input,
		});
	}

	removeProjectMember(projectId: string, userId: string): Promise<void> {
		return this.request("DELETE", `/projects/${projectId}/members/${userId}`);
	}

	/**
	 * Project memberships across a workspace; `userId: "me"` narrows them to the
	 * caller's own.
	 */
	listWorkspaceProjectMembers(
		workspaceId: string,
		query: ListWorkspaceProjectMembersQuery = {},
	): Promise<ProjectMemberAvatar[]> {
		return this.request("GET", `/workspaces/${workspaceId}/project-members`, {
			query,
		});
	}

	listWorkEntries(query: ListWorkEntriesQueryData): Promise<WorkEntry[]> {
		return this.request("GET", "/work-entries", { query });
	}

	/** Minutes and entry counts per group (`groupBy`, up to four keys). */
	getWorkEntrySummary({
		groupBy,
		...query
	}: WorkEntrySummaryQueryData): Promise<WorkEntrySummary> {
		return this.request("GET", "/work-entries/summary", {
			query: { ...query, groupBy: groupBy?.join(",") },
		});
	}

	listWorkEntryTags(query: WorkEntryTagsQuery): Promise<string[]> {
		return this.request("GET", "/work-entries/tags", { query });
	}

	createWorkEntry(input: CreateWorkEntryInputData): Promise<WorkEntry> {
		return this.request("POST", "/work-entries", { body: input });
	}

	/**
	 * Atomic bulk insert for data migration: all entries or none are created.
	 * Entries carrying an externalId upsert instead of duplicating on re-send.
	 */
	createWorkEntriesBatch(
		input: CreateWorkEntriesBatchInputData,
	): Promise<CreateWorkEntriesBatchResult> {
		return this.request("POST", "/work-entries/batch", { body: input });
	}

	getWorkEntry(id: string): Promise<WorkEntry> {
		return this.request("GET", `/work-entries/${id}`);
	}

	/** V2 agent sessions a work entry is linked to, filtered to what the caller may read. */
	listWorkEntryAgentSessions(id: string): Promise<AgentSession[]> {
		return this.request("GET", `/work-entries/${id}/agent-sessions`, {});
	}

	/**
	 * A work entry's GitHub issues and pull requests, each with the work logged
	 * on it in the workspace (only entries the caller may read count).
	 */
	listWorkEntryGithubRefTotals(id: string): Promise<WorkEntryGithubRefTotal[]> {
		return this.request("GET", `/work-entries/${id}/github-items`);
	}

	/**
	 * UC2 of the GitHub integration: log work against a GitHub issue. The
	 * server resolves the project from the repo mapping and parses the raw
	 * args string — callers send remotes and args verbatim.
	 */
	logWorkFromGithub(
		input: LogWorkFromGithubInput,
	): Promise<LogWorkFromGithubResult> {
		return this.request("POST", "/work-entries/from-github", { body: input });
	}

	updateWorkEntry(id: string, input: UpdateWorkEntryInput): Promise<WorkEntry> {
		return this.request("PATCH", `/work-entries/${id}`, { body: input });
	}

	deleteWorkEntry(id: string): Promise<void> {
		return this.request("DELETE", `/work-entries/${id}`);
	}

	listReportTemplates(): Promise<ReportTemplate[]> {
		return this.request("GET", "/report-templates");
	}

	createReportTemplate(
		input: CreateReportTemplateInput,
	): Promise<ReportTemplate> {
		return this.request("POST", "/report-templates", { body: input });
	}

	getReportTemplate(id: string): Promise<ReportTemplate> {
		return this.request("GET", `/report-templates/${id}`);
	}

	updateReportTemplate(
		id: string,
		input: UpdateReportTemplateInput,
	): Promise<ReportTemplate> {
		return this.request("PATCH", `/report-templates/${id}`, { body: input });
	}

	/** Manager-only: enable or disable a template. */
	updateReportTemplateState(
		templateId: string,
		input: UpdateReportTemplateStateInput,
	): Promise<ReportTemplate> {
		return this.request("PUT", `/report-templates/${templateId}/enabled`, {
			body: input,
		});
	}

	/** Manager-only: make this template the sole instance default. */
	setDefaultReportTemplate(templateId: string): Promise<ReportTemplate> {
		return this.request("PUT", "/instance/default-report-template", {
			body: { templateId },
		});
	}

	deleteReportTemplate(id: string): Promise<void> {
		return this.request("DELETE", `/report-templates/${id}`);
	}

	/**
	 * Metadata only (no rendered body); fetch the full report with getReport.
	 * Admins pass ownerUserId (R) or workspaceId (R*) to read others' reports.
	 */
	listReports(
		query: ListReportsQueryData & AdminListParams = {},
	): Promise<ReportMeta[]> {
		return this.request("GET", "/reports", { query });
	}

	/** How many reports `listReports` pages through with the same filters. */
	getReportSummary(
		query: Omit<ListReportsQueryData, "limit" | "offset"> &
			AdminListParams = {},
	): Promise<ReportSummary> {
		return this.request("GET", "/reports/summary", { query });
	}

	/** Distinct template ids that own at least one of the caller's reports. */
	listReportTemplateIdsInUse(): Promise<string[]> {
		return this.request("GET", "/reports/template-ids");
	}

	createReport(input: CreateReportInput): Promise<Report> {
		return this.request("POST", "/reports", { body: input });
	}

	/**
	 * Renders a report from the given fields without persisting it — drives the
	 * compose dialog's live preview. `content` is the rendered Markdown including
	 * the YAML front-matter header (strip it for display).
	 */
	previewReport(input: PreviewReportInput): Promise<{
		content: string;
		totalMinutes: number;
		entryCount: number;
		projectCount: number;
		// Initial name/note rendered from the template's name/note Liquid; the
		// compose form adopts them until the user edits the fields.
		suggestedName: string;
		suggestedNote: string;
	}> {
		return this.request("POST", "/reports/preview", { body: input });
	}

	getReport(id: string): Promise<Report> {
		return this.request("GET", `/reports/${id}`);
	}

	/** Re-renders the report from updated fields, appending a new version. */
	updateReport(id: string, input: UpdateReportInput): Promise<Report> {
		return this.request("PATCH", `/reports/${id}`, { body: input });
	}

	deleteReport(id: string): Promise<void> {
		return this.request("DELETE", `/reports/${id}`);
	}

	listReportShares(reportId: string): Promise<ReportShare[]> {
		return this.request("GET", `/reports/${reportId}/share-links`);
	}

	createReportShare(
		reportId: string,
		input: CreateReportShareInput = {},
	): Promise<ReportShare> {
		return this.request("POST", `/reports/${reportId}/share-links`, {
			body: input,
		});
	}

	/** Revokes a share link; it stays listed as revoked. */
	revokeReportShare(shareId: string): Promise<void> {
		return this.request("DELETE", `/share-links/${shareId}`);
	}

	// --- Internal "Send to" + inbox ---

	/** Candidate recipients for a report: its workspaces' members, minus you. */
	listReportRecipients(reportId: string): Promise<Recipient[]> {
		return this.request("GET", `/reports/${reportId}/recipients`);
	}

	/** Drops a frozen snapshot of the report into each recipient's inbox. */
	sendReport(
		reportId: string,
		input: SendReportInput,
	): Promise<SendReportResult> {
		return this.request("POST", `/reports/${reportId}/sends`, { body: input });
	}

	/** The report's send history (owner only): one entry per "Send to" batch. */
	listReportSends(reportId: string): Promise<ReportSend[]> {
		return this.request("GET", `/reports/${reportId}/sends`);
	}

	/**
	 * Lists a mailbox folder. Defaults to the Inbox. Admins pass ownerUserId (read
	 * a user's mailbox, R) or workspaceId (the workspace's deliveries, R*).
	 */
	listInbox(
		folder: MailFolder = "inbox",
		query: Omit<ListInboxQueryData, "folder"> & AdminListParams = {},
	): Promise<MailItem[]> {
		return this.request("GET", "/messages", { query: { folder, ...query } });
	}

	getMailboxCounts(): Promise<MailFolderCounts> {
		return this.request("GET", "/messages/counts");
	}

	getInboxUnreadCount(): Promise<UnreadCount> {
		return this.request("GET", "/messages/unread-count");
	}

	/** Opens a mailbox item by delivery id; the server resolves received vs sent. */
	getInboxMessage(id: string): Promise<MailItemDetail> {
		return this.request("GET", `/messages/${id}`);
	}

	/**
	 * Changes the caller's state of a mailbox item: read or unread (a received
	 * copy) and its starred/archived/trashed flags (a received copy, or a sent
	 * batch with `scope: "sent"`).
	 */
	updateMessage(id: string, input: UpdateMessageInput): Promise<void> {
		return this.request("PATCH", `/messages/${id}`, { body: input });
	}

	markAllInboxRead(): Promise<void> {
		return this.request("POST", "/messages/read-all");
	}

	/** Your share links over a received message's delivered version. */
	listDeliveryShares(deliveryId: string): Promise<ReportShare[]> {
		return this.request("GET", `/messages/${deliveryId}/share-links`);
	}

	/** Mints a public share link over a received message's delivered version. */
	createDeliveryShare(
		deliveryId: string,
		input: CreateReportShareInput = {},
	): Promise<ReportShare> {
		return this.request("POST", `/messages/${deliveryId}/share-links`, {
			body: input,
		});
	}

	// --- Report discussion (reactions + comments on a Send-to-shared content
	// version; keyed by reportContentId — see Report.reportContentId and
	// MailItem.reportContentId) ---

	getReportDiscussion(reportContentId: string): Promise<ReportDiscussion> {
		return this.request(
			"GET",
			`/report-contents/${reportContentId}/discussion`,
		);
	}

	/**
	 * Sets the caller's emoji on the version's body to an explicit state —
	 * added when `reacted` is true, removed when false. Repeating it is a
	 * no-op. Returns the body's reaction
	 * summary.
	 */
	setReportReaction(
		reportContentId: string,
		emoji: ReactionEmoji,
		reacted: boolean,
	): Promise<ReactionSummary[]> {
		return this.request(
			reacted ? "PUT" : "DELETE",
			`/report-contents/${reportContentId}/reactions/${encodeURIComponent(emoji)}`,
		);
	}

	addReportComment(reportContentId: string, body: string): Promise<Comment> {
		return this.request(
			"POST",
			`/report-contents/${reportContentId}/comments`,
			{
				body: { body },
			},
		);
	}

	updateReportComment(
		reportContentId: string,
		commentId: string,
		body: string,
	): Promise<Comment> {
		return this.request(
			"PATCH",
			`/report-contents/${reportContentId}/comments/${commentId}`,
			{ body: { body } },
		);
	}

	deleteReportComment(
		reportContentId: string,
		commentId: string,
	): Promise<void> {
		return this.request(
			"DELETE",
			`/report-contents/${reportContentId}/comments/${commentId}`,
		);
	}

	/** Sets the caller's emoji on a comment to an explicit state (see
	 * setReportReaction); returns that comment's reaction summary. */
	setReportCommentReaction(
		reportContentId: string,
		commentId: string,
		emoji: ReactionEmoji,
		reacted: boolean,
	): Promise<ReactionSummary[]> {
		return this.request(
			reacted ? "PUT" : "DELETE",
			`/report-contents/${reportContentId}/comments/${commentId}/reactions/${encodeURIComponent(emoji)}`,
		);
	}

	// --- Signing in on a device (V2): device authorization + user ingest tokens ---

	/**
	 * Starts signing in on this device. Public: sent without the client's token,
	 * so a device whose token was revoked can sign in again.
	 */
	startConnect(input: StartConnectInput): Promise<ConnectStart> {
		return this.request("POST", "/connect", {
			body: input,
			anonymous: true,
		});
	}

	/** Polls a connect request; returns the token once the user allows it. */
	pollConnect(input: PollConnectInput): Promise<ConnectPollResult> {
		return this.request("POST", "/connect/token", {
			body: input,
			anonymous: true,
		});
	}

	/** A pending connect request, for the consent page (browser session). */
	getConnectRequest(userCode: string): Promise<ConnectRequest> {
		return this.request(
			"GET",
			`/connect/requests/${encodeURIComponent(userCode)}`,
		);
	}

	/** Allows a connect request with the API credential's scopes and access. */
	approveConnectRequest(
		userCode: string,
		input: ApproveCredentialInput,
	): Promise<void> {
		return this.request(
			"POST",
			`/connect/requests/${encodeURIComponent(userCode)}/approve`,
			{ body: input },
		);
	}

	/**
	 * What a credential being allowed or configured can be limited to: the
	 * workspaces and projects the user can reach, with or without `admin`
	 * (browser session).
	 */
	getAccessOptions(params: { admin: boolean }): Promise<AccessOptions> {
		return this.request("GET", "/me/access-options", {
			query: { admin: params.admin },
		});
	}

	denyConnectRequest(userCode: string): Promise<void> {
		return this.request(
			"POST",
			`/connect/requests/${encodeURIComponent(userCode)}/deny`,
		);
	}

	/** Checks this client's user ingest token (401 when not connected). */
	getIngestConnection(): Promise<IngestConnection> {
		return this.request("GET", "/connection");
	}

	/** Signs this device out by revoking the client's own user ingest token. */
	revokeIngestConnection(): Promise<void> {
		return this.request("DELETE", "/connection");
	}

	/**
	 * Sends what a hook or the re-read of the agent's local session record
	 * knows about one AI agent session (user ingest token).
	 */
	ingestAgentSession(input: AgentSessionIngestInput): Promise<void> {
		return this.request("POST", "/ingest/agent-sessions", {
			body: input,
		});
	}

	/** Signed-in devices; an instance admin passes ownerUserId to read a user's. */
	listIngestTokens(
		params: Pick<AdminListParams, "ownerUserId"> & {
			/** Also list revoked devices that still carry sessions. */
			includeRevoked?: boolean;
		} = {},
	): Promise<UserIngestToken[]> {
		return this.request("GET", "/ingest-tokens", {
			query: params,
		});
	}

	/**
	 * Issues an environment token (browser session), for an environment where
	 * nobody can sign in; its plaintext is returned this once.
	 */
	createEnvironmentToken(
		input: CreateEnvironmentTokenInput,
	): Promise<CreatedEnvironmentToken> {
		return this.request("POST", "/ingest-tokens", {
			body: input,
		});
	}

	/** Changes what a signed-in device's API credential reaches (browser session). */
	updateIngestTokenAccess(
		id: string,
		input: UpdateCredentialAccessInput,
	): Promise<void> {
		return this.request("PUT", `/ingest-tokens/${id}/access`, {
			body: input,
		});
	}

	/** Signs a device out by revoking its user ingest token. */
	revokeIngestToken(id: string): Promise<void> {
		return this.request("DELETE", `/ingest-tokens/${id}`);
	}

	/** The apps the user allowed through OAuth (browser session). */
	listConnectedApps(): Promise<ConnectedApp[]> {
		return this.request("GET", "/connected-apps");
	}

	/** Changes what a connected app reaches (browser session). */
	updateConnectedAppAccess(
		id: string,
		input: UpdateCredentialAccessInput,
	): Promise<void> {
		return this.request("PUT", `/connected-apps/${id}/access`, {
			body: input,
		});
	}

	/** Revokes a connected app's grant; it stops at once. */
	revokeConnectedApp(id: string): Promise<void> {
		return this.request("DELETE", `/connected-apps/${id}`);
	}

	/** The OAuth apps registered for the REST API (instance admin, browser session). */
	listOAuthApps(): Promise<OAuthApp[]> {
		return this.request("GET", "/oauth-apps");
	}

	/** Registers an OAuth app; a server app's secret is returned this once. */
	createOAuthApp(input: CreateOAuthAppInput): Promise<CreatedOAuthApp> {
		return this.request("POST", "/oauth-apps", { body: input });
	}

	/** Issues a server app a new secret, replacing the old one. */
	rotateOAuthAppSecret(clientId: string): Promise<OAuthAppSecret> {
		return this.request(
			"POST",
			`/oauth-apps/${encodeURIComponent(clientId)}/secret`,
		);
	}

	/** Deletes an OAuth app, revoking every grant and token at once. */
	deleteOAuthApp(clientId: string): Promise<void> {
		return this.request(
			"DELETE",
			`/oauth-apps/${encodeURIComponent(clientId)}`,
		);
	}

	/**
	 * V2 agent sessions: one workspace's (`workspaceId`) under the caller's
	 * access, or the caller's own ones in Other (`destination: "other"`).
	 */
	listAgentSessions(
		query: ListAgentSessionsQueryData,
	): Promise<AgentSession[]> {
		return this.request("GET", "/agent-sessions", { query });
	}

	/**
	 * Sessions for the same filters as listAgentSessions, grouped by up to
	 * four keys: counts, agent time, unknown counts, and tokens per agent.
	 */
	getAgentSessionSummary({
		groupBy,
		...query
	}: AgentSessionSummaryQueryData): Promise<AgentSessionSummary> {
		return this.request("GET", "/agent-sessions/summary", {
			query: { ...query, groupBy: groupBy?.join(",") },
		});
	}

	/** The linked work entries of a page of agent sessions in a workspace. */
	listAgentSessionLinks(
		query: LinkLookupQueryData,
	): Promise<AgentSessionLinks[]> {
		return this.request("GET", "/agent-sessions/links", {
			query: { workspaceId: query.workspaceId, ids: query.ids.join(",") },
		});
	}

	/**
	 * The GitHub issue and the linked agent sessions of a page of work entries
	 * in a workspace.
	 */
	listWorkEntryLinks(query: LinkLookupQueryData): Promise<WorkEntryLinks[]> {
		return this.request("GET", "/work-entries/links", {
			query: { workspaceId: query.workspaceId, ids: query.ids.join(",") },
		});
	}

	/**
	 * A project's GitHub issues and pull requests that its work entries or
	 * agent sessions of the period point at, each with its whole work time and
	 * each agent's tokens (never added up across agents).
	 */
	listProjectGithubItems(
		projectId: string,
		query: ProjectGithubQuery,
	): Promise<ProjectGithubItem[]> {
		return this.request("GET", `/projects/${projectId}/github-items`, {
			query,
		});
	}

	/**
	 * A workspace's GitHub issues and pull requests that its work entries or
	 * agent sessions of the period point at — optionally one project's and one
	 * member's — each with its work time and each agent's tokens over that
	 * scope (never added up across agents).
	 */
	listWorkspaceGithubItems(
		workspaceId: string,
		query: WorkspaceGithubQuery,
	): Promise<ProjectGithubItem[]> {
		return this.request("GET", `/workspaces/${workspaceId}/github-items`, {
			query,
		});
	}

	/**
	 * One issue or pull request in a workspace, in full: the work entries and
	 * sessions on it, optionally only one project's and one member's.
	 */
	getWorkspaceGithubItem(
		workspaceId: string,
		ref: { repo: string; number: number },
		query: Omit<WorkspaceGithubItemQuery, "repo" | "number"> = {},
	): Promise<ProjectGithubItemDetail> {
		return this.request(
			"GET",
			`/workspaces/${workspaceId}/github-items/${ref.repo}/${ref.number}`,
			{ query },
		);
	}

	/**
	 * Removes the caller's own link to one issue or pull request anywhere in a
	 * workspace — from their work entries and agent sessions there. The item
	 * and everyone else's links stay.
	 */
	unlinkWorkspaceGithubItem(
		workspaceId: string,
		ref: { repo: string; number: number },
	): Promise<UnlinkGithubItemResult> {
		return this.request(
			"POST",
			`/workspaces/${workspaceId}/github-items/${ref.repo}/${ref.number}/unlink`,
		);
	}

	/** One issue or pull request of a project: its work entries and sessions. */
	getProjectGithubItem(
		projectId: string,
		ref: { repo: string; number: number },
	): Promise<ProjectGithubItemDetail> {
		return this.request(
			"GET",
			`/projects/${projectId}/github-items/${ref.repo}/${ref.number}`,
		);
	}

	/**
	 * Deletes the caller's own sessions: the listed ids (all-or-nothing) or
	 * every session that began on one of their signed-in devices.
	 */
	deleteAgentSessions(
		input: DeleteAgentSessionsInput,
	): Promise<{ count: number }> {
		return this.request("POST", "/agent-sessions/delete", {
			body: input,
		});
	}

	/** Assigns one of the caller's own sessions in Other to a workspace. */
	assignAgentSession(
		id: string,
		input: AssignAgentSessionInput,
	): Promise<void> {
		return this.request(
			"POST",
			`/agent-sessions/${encodeURIComponent(id)}/assign`,
			{ body: input },
		);
	}

	/**
	 * Maps the repository of one of the caller's own sessions in Other to a
	 * project, moving their own sessions of it out of Other.
	 */
	linkAgentSessionRepository(
		id: string,
		input: LinkAgentSessionRepositoryInput,
	): Promise<LinkAgentSessionRepositoryResult> {
		return this.request(
			"POST",
			`/agent-sessions/${encodeURIComponent(id)}/link-repository`,
			{ body: input },
		);
	}

	/** The caller's own agents, with their accounts' details. */
	listAiAgents(): Promise<AiAgent[]> {
		return this.request("GET", "/agents");
	}

	/** Renames one of the caller's agents; null restores its default name. */
	updateAiAgent(id: string, input: UpdateAiAgentInput): Promise<AiAgent> {
		return this.request("PATCH", `/agents/${encodeURIComponent(id)}`, {
			body: input,
		});
	}

	/** One V2 agent session; 404 when the caller cannot read it. */
	getAgentSession(id: string): Promise<AgentSession> {
		return this.request("GET", `/agent-sessions/${encodeURIComponent(id)}`, {});
	}

	/**
	 * An agent session's model calls, oldest first, its subagents' among them. A
	 * fact the agent did not report is null.
	 */
	listAgentSessionCalls(
		id: string,
		query: ListAgentSessionCallsQueryData = {},
	): Promise<AgentSessionCall[]> {
		return this.request(
			"GET",
			`/agent-sessions/${encodeURIComponent(id)}/calls`,
			{ query },
		);
	}

	/** Work entries linked to an agent session, filtered to what the caller may read. */
	listAgentSessionWorkEntries(id: string): Promise<WorkEntry[]> {
		return this.request(
			"GET",
			`/agent-sessions/${encodeURIComponent(id)}/work-entries`,
		);
	}

	/**
	 * An agent session's GitHub issues and pull requests with GitHub's facts
	 * (null for a repository not mapped to its workspace).
	 */
	listAgentSessionGithubItems(id: string): Promise<GithubRefItem[]> {
		return this.request(
			"GET",
			`/agent-sessions/${encodeURIComponent(id)}/github-items`,
		);
	}
}
