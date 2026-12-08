import {
	type AgentSession,
	formatDay,
	MAX_LINKED_AGENT_ENTRIES,
	MAX_WORK_ENTRY_GITHUB_REFS,
	parseGithubRefInput,
	todayInTimezone,
	type WorkEntryGithubRef,
} from "@spantail/core";
import { useQuery } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { XIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { AiAgentLabel } from "@/components/ai-agent-label";
import { GitHubIcon } from "@/components/provider-icons";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { formatClock } from "@/lib/format";

/**
 * The GitHub issues and pull requests a work entry carries: chips, plus an
 * input that takes `owner/repo#N` or a github.com issue / pull request URL.
 */
export function GithubRefsField({
	value,
	onChange,
}: {
	value: WorkEntryGithubRef[];
	onChange: (refs: WorkEntryGithubRef[]) => void;
}) {
	const { t } = useTranslation();
	const [text, setText] = useState("");
	const [invalid, setInvalid] = useState(false);
	const full = value.length >= MAX_WORK_ENTRY_GITHUB_REFS;

	const add = () => {
		const ref = parseGithubRefInput(text);
		if (!ref) {
			setInvalid(true);
			return;
		}
		if (!value.some((r) => r.repo === ref.repo && r.number === ref.number)) {
			onChange([...value, ref]);
		}
		setText("");
	};

	return (
		<div className="flex flex-col gap-2">
			<Label htmlFor="entry-github-ref">{t("entries.links.github")}</Label>
			{value.length > 0 && (
				<ul className="flex flex-wrap gap-1.5">
					{value.map((ref) => (
						<li
							key={`${ref.repo}#${ref.number}`}
							className="bg-muted inline-flex items-center gap-1 rounded-md py-0.5 pr-0.5 pl-2 text-xs"
						>
							<GitHubIcon className="text-muted-foreground size-3" />
							<span className="font-mono">
								{ref.repo}#{ref.number}
							</span>
							<button
								type="button"
								className="text-muted-foreground hover:text-foreground rounded p-0.5"
								aria-label={t("entries.links.removeGithub", {
									ref: `${ref.repo}#${ref.number}`,
								})}
								onClick={() => onChange(value.filter((r) => r !== ref))}
							>
								<XIcon className="size-3" />
							</button>
						</li>
					))}
				</ul>
			)}
			<div className="flex gap-2">
				<Input
					id="entry-github-ref"
					value={text}
					disabled={full}
					placeholder={t("entries.links.githubPlaceholder")}
					aria-invalid={invalid || undefined}
					onChange={(e) => {
						setText(e.target.value);
						setInvalid(false);
					}}
					onKeyDown={(e) => {
						// Enter adds the ref instead of submitting the entry.
						if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
							e.preventDefault();
							if (text.trim()) add();
						}
					}}
				/>
				<Button
					type="button"
					variant="outline"
					disabled={full || !text.trim()}
					onClick={add}
				>
					{t("entries.links.add")}
				</Button>
			</div>
			{invalid && (
				<p className="text-destructive text-xs">
					{t("entries.links.githubInvalid")}
				</p>
			)}
		</div>
	);
}

/**
 * Picks the agent activity a work entry is linked to: the caller's own
 * sessions in the workspace, recent first, narrowed to the entry's day unless
 * the user widens it. Only one's own sessions are offered — the server rejects
 * any other — so a link never widens visibility. Sessions already linked stay
 * listed (and checked) even when outside the shown range.
 */
export function AgentSessionsField({
	workspaceId,
	timezone,
	entryDate,
	value,
	onChange,
	linked,
	disabled = false,
}: {
	workspaceId: string;
	timezone: string;
	entryDate: string;
	value: string[];
	onChange: (ids: string[]) => void;
	/** Sessions linked before this edit, so they show outside the range too. */
	linked: AgentSession[];
	disabled?: boolean;
}) {
	const { t, i18n } = useTranslation();
	const { session } = useRouteContext({ from: "/_authed" });
	const [onlyEntryDay, setOnlyEntryDay] = useState(true);
	const today = todayInTimezone(timezone);
	const query = {
		workspaceId,
		userId: session.user.id,
		...(onlyEntryDay && entryDate ? { from: entryDate, to: entryDate } : {}),
		limit: MAX_LINKED_AGENT_ENTRIES,
	};
	const sessions = useQuery({
		queryKey: ["agent-sessions", workspaceId, "linkable", query],
		queryFn: () => api.listAgentSessions(query),
	});

	const listed = sessions.data ?? [];
	const listedIds = new Set(listed.map((s) => s.id));
	const extra = linked.filter(
		(s) => value.includes(s.id) && !listedIds.has(s.id),
	);
	const rows = [...extra, ...listed];
	// Selected ids without a row (a prefill outside the range) still count.
	const unseen = value.filter((id) => !rows.some((s) => s.id === id)).length;
	const toggle = (id: string, checked: boolean) => {
		if (checked) {
			if (value.length < MAX_LINKED_AGENT_ENTRIES) onChange([...value, id]);
		} else {
			onChange(value.filter((v) => v !== id));
		}
	};

	return (
		<div className="flex flex-col gap-2">
			<div className="flex items-center justify-between gap-3">
				<Label>{t("entries.links.agentActivity")}</Label>
				<div className="flex items-center gap-2">
					<Switch
						id="entry-sessions-day"
						checked={onlyEntryDay}
						onCheckedChange={setOnlyEntryDay}
						disabled={disabled}
					/>
					<Label
						htmlFor="entry-sessions-day"
						className="text-muted-foreground text-xs font-normal"
					>
						{t("entries.links.onlyEntryDay")}
					</Label>
				</div>
			</div>
			<div className="max-h-48 overflow-y-auto rounded-md border">
				{rows.length === 0 ? (
					<p className="text-muted-foreground px-3 py-2 text-sm">
						{sessions.isPending || disabled
							? t("entries.links.loading")
							: onlyEntryDay
								? t("entries.links.noSessionsThatDay")
								: t("entries.links.noSessions")}
					</p>
				) : (
					<ul className="divide-y">
						{rows.map((s) => {
							const id = `entry-session-${s.id}`;
							return (
								<li key={s.id}>
									<label
										htmlFor={id}
										className="hover:bg-muted/50 flex cursor-pointer items-center gap-3 px-3 py-2"
									>
										<Checkbox
											id={id}
											checked={value.includes(s.id)}
											disabled={disabled}
											onCheckedChange={(checked) =>
												toggle(s.id, checked === true)
											}
										/>
										<span className="flex min-w-0 flex-1 flex-col">
											<span className="truncate text-sm">
												{s.title?.trim() || t("entries.agentSessions.untitled")}
											</span>
											<span className="text-muted-foreground flex items-center gap-3 text-xs">
												{s.agent ? (
													<AiAgentLabel agent={s.agent} />
												) : (
													t(`agentSessions.agents.${s.product}`)
												)}
												<span className="shrink-0 tabular-nums">
													{formatDay(
														todayInTimezone(timezone, new Date(s.startedAt)),
														i18n.language,
														{ now: today, weekday: "none" },
													)}{" "}
													{formatClock(s.startedAt, timezone)}
												</span>
											</span>
										</span>
									</label>
								</li>
							);
						})}
					</ul>
				)}
			</div>
			{unseen > 0 && (
				<p className="text-muted-foreground text-xs">
					{t("entries.links.moreSelected", { count: unseen })}
				</p>
			)}
		</div>
	);
}
