import {
	type AiAgent,
	aiAgentDisplayName,
	MAX_AI_AGENT_NAME_LENGTH,
} from "@spantail/core";
import type { Me } from "@spantail/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { LaptopIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { AiAgentLabel } from "@/components/ai-agent-label";
import {
	CardNote,
	EmptyRow,
	Field,
	GridRow,
	SeeAlso,
	SettingsCard,
	SettingsList,
	useSettingsDates,
} from "@/components/settings-kit";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAiAgents } from "@/hooks/use-ai-agents";
import { api } from "@/lib/api";

export const Route = createFileRoute("/settings/agents")({
	component: AgentsPage,
});

// Agents say which AI tool and account did the work; Devices & apps says
// where it was sent from. Each page points at the other.
function AgentsPage() {
	const { t } = useTranslation();
	return (
		<>
			<AgentsCard />
			<RecordingCard />
			<SeeAlso to="/settings/devices" icon={<LaptopIcon />}>
				{t("settings.agents.seeDevicesBefore")}
				<span className="text-foreground font-medium">
					{t("settings.pages.devices.title")}
				</span>
				{t("settings.agents.seeDevicesAfter")}
			</SeeAlso>
		</>
	);
}

const COLS = "minmax(0,1.3fr) minmax(0,1.3fr) 6rem 7rem";

/**
 * The user's agents, registered automatically from the AI provider accounts
 * their activity reports. Each can be renamed; the account's details are
 * shown here only, to their user.
 */
function AgentsCard() {
	const { t } = useTranslation();
	const dates = useSettingsDates();
	const agents = useAiAgents();
	// The agent the open rename dialog is about (null: closed).
	const [renaming, setRenaming] = useState<AiAgent | null>(null);

	return (
		<SettingsCard title={t("settings.agents.yours")}>
			<SettingsList
				cols={COLS}
				labels={[
					t("settings.agents.agent"),
					t("settings.agents.details"),
					t("settings.agents.since"),
					"",
				]}
			>
				{agents.data?.length === 0 && (
					<EmptyRow>{t("settings.agents.empty")}</EmptyRow>
				)}
				{(agents.data ?? []).map((agent) => (
					<GridRow key={agent.id} cols={COLS}>
						<AiAgentLabel agent={agent} className="font-medium" />
						<span
							className="text-muted-foreground min-w-0 truncate"
							title={agent.accountId ?? undefined}
						>
							{[t(`settings.agents.kind.${agent.kind}`), agent.plan]
								.filter(Boolean)
								.join(" · ")}
						</span>
						<span className="text-muted-foreground tabular-nums">
							{dates.date(agent.createdAt)}
						</span>
						<span className="text-right">
							<Button
								variant="ghost"
								size="sm"
								onClick={() => setRenaming(agent)}
							>
								{t("settings.agents.rename")}
							</Button>
						</span>
					</GridRow>
				))}
			</SettingsList>
			<CardNote icon={false}>{t("settings.agents.detailsNote")}</CardNote>
			{renaming && (
				<RenameAgentDialog agent={renaming} onClose={() => setRenaming(null)} />
			)}
		</SettingsCard>
	);
}

function RenameAgentDialog({
	agent,
	onClose,
}: {
	agent: AiAgent;
	onClose: () => void;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const [name, setName] = useState(agent.name ?? "");
	const rename = useMutation({
		mutationFn: () =>
			api.updateAiAgent(agent.id, { name: name.trim() || null }),
		onSuccess: () => {
			onClose();
			toast.success(t("settings.saved"));
			// Session lists carry agent names too.
			queryClient.invalidateQueries({ queryKey: ["ai-agents"] });
			queryClient.invalidateQueries({ queryKey: ["agent-sessions"] });
			queryClient.invalidateQueries({ queryKey: ["work-entry-links"] });
		},
		onError: (err: Error) => toast.error(err.message),
	});
	const shownAs = aiAgentDisplayName({ ...agent, name: name.trim() || null });

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<form
					className="grid gap-4"
					onSubmit={(e) => {
						e.preventDefault();
						rename.mutate();
					}}
				>
					<DialogHeader>
						<DialogTitle>{t("settings.agents.renameTitle")}</DialogTitle>
						<DialogDescription>
							{t("settings.agents.renameDescription")}
						</DialogDescription>
					</DialogHeader>
					<Field
						id="agent-name"
						label={t("settings.agents.name")}
						hint={t("settings.agents.shownAs", { name: shownAs })}
					>
						<Input
							id="agent-name"
							autoFocus
							value={name}
							maxLength={MAX_AI_AGENT_NAME_LENGTH}
							onChange={(e) => setName(e.target.value)}
						/>
					</Field>
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							{t("settings.cancel")}
						</Button>
						<Button type="submit" disabled={rename.isPending}>
							{t("settings.save.save")}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/**
 * Whether ingest records agent session titles. Server-side state, because the
 * server drops the title on ingest when it is off.
 */
function RecordingCard() {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() });
	const mutation = useMutation({
		mutationFn: (recordAgentSessionTitles: boolean) =>
			api.updateAccountPreferences({ recordAgentSessionTitles }),
		onSuccess: (updated) => {
			queryClient.setQueryData<Me>(["me"], updated);
			toast.success(t("settings.saved"));
		},
		onError: () => toast.error(t("errors.generic")),
	});

	return (
		<SettingsCard title={t("settings.agents.recording")}>
			<div className="flex items-start justify-between gap-6">
				<div>
					<p className="text-sm font-medium">
						{t("settings.agents.recordTitles")}
					</p>
					<p className="text-muted-foreground mt-0.5 text-sm">
						{t("settings.agents.recordTitlesDescription")}
					</p>
				</div>
				<Switch
					aria-label={t("settings.agents.recordTitles")}
					checked={me.data?.user.recordAgentSessionTitles ?? true}
					disabled={!me.data || mutation.isPending}
					onCheckedChange={(checked) => mutation.mutate(checked)}
				/>
			</div>
		</SettingsCard>
	);
}
