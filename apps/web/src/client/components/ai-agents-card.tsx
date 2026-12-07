import {
	type AiAgent,
	MAX_AI_AGENT_NAME_LENGTH,
	todayInTimezone,
} from "@spantail/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { AgentTypeIcon } from "@/components/agent-icon";
import { AiAgentLabel, aiAgentName } from "@/components/ai-agent-label";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { useUserTimezone } from "@/hooks/use-user-timezone";
import { api } from "@/lib/api";
import { formatInstantDate } from "@/lib/format";

/**
 * The user's agents, registered automatically from the AI provider accounts
 * their activity reports. Each can be renamed; the account's details (kind,
 * plan, account id) are shown here only, to their user.
 */
export function AiAgentsCard() {
	const { t, i18n } = useTranslation();
	const timezone = useUserTimezone();
	const today = todayInTimezone(timezone);
	const queryClient = useQueryClient();

	const agents = useQuery({
		queryKey: ["ai-agents"],
		queryFn: () => api.listAiAgents(),
	});
	// The agent the open rename dialog is about (null: closed).
	const [renaming, setRenaming] = useState<AiAgent | null>(null);
	const [name, setName] = useState("");
	const rename = useMutation({
		mutationFn: (input: { id: string; name: string | null }) =>
			api.updateAiAgent(input.id, { name: input.name }),
		onSuccess: () => {
			setRenaming(null);
			// Session lists carry agent names too.
			queryClient.invalidateQueries({ queryKey: ["ai-agents"] });
			queryClient.invalidateQueries({ queryKey: ["agent-sessions"] });
			queryClient.invalidateQueries({ queryKey: ["work-entry-links"] });
		},
	});

	const openRename = (agent: AiAgent) => {
		setName(agent.name ?? "");
		setRenaming(agent);
	};

	return (
		<Card>
			<CardHeader>
				<CardTitle className="font-heading text-base">
					{t("settings.aiAgents.title")}
				</CardTitle>
				<CardDescription>{t("settings.aiAgents.description")}</CardDescription>
			</CardHeader>
			<CardContent>
				{agents.data?.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						{t("settings.aiAgents.empty")}
					</p>
				) : (
					<Table className="[&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3">
						<TableHeader>
							<TableRow>
								<TableHead>{t("settings.aiAgents.agent")}</TableHead>
								<TableHead>{t("settings.aiAgents.account")}</TableHead>
								<TableHead>{t("settings.aiAgents.registered")}</TableHead>
								<TableHead />
							</TableRow>
						</TableHeader>
						<TableBody>
							{(agents.data ?? []).map((agent) => (
								<TableRow key={agent.id}>
									<TableCell>
										<span className="flex items-center gap-2">
											<AgentTypeIcon
												type={agent.product}
												className="text-muted-foreground size-3.5 shrink-0"
											/>
											<AiAgentLabel agent={agent} />
										</span>
									</TableCell>
									<TableCell className="text-muted-foreground">
										<div>
											{[t(`settings.aiAgents.kind.${agent.kind}`), agent.plan]
												.filter(Boolean)
												.join(" · ")}
										</div>
										{agent.accountId && (
											<div className="font-mono text-xs break-all">
												{agent.accountId}
											</div>
										)}
									</TableCell>
									<TableCell className="text-muted-foreground">
										{formatInstantDate(
											agent.createdAt,
											i18n.language,
											timezone,
											{ now: today },
										)}
									</TableCell>
									<TableCell className="text-right">
										<Button
											variant="ghost"
											size="sm"
											onClick={() => openRename(agent)}
										>
											{t("settings.aiAgents.renameAction")}
										</Button>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				)}
			</CardContent>

			<Dialog
				open={renaming !== null}
				onOpenChange={(open) => !open && setRenaming(null)}
			>
				<DialogContent>
					<form
						className="grid gap-4"
						onSubmit={(e) => {
							e.preventDefault();
							if (renaming)
								rename.mutate({ id: renaming.id, name: name || null });
						}}
					>
						<DialogHeader>
							<DialogTitle>{t("settings.aiAgents.renameTitle")}</DialogTitle>
							<DialogDescription>
								{t("settings.aiAgents.renameDescription")}
							</DialogDescription>
						</DialogHeader>
						<Input
							value={name}
							maxLength={MAX_AI_AGENT_NAME_LENGTH}
							placeholder={
								renaming
									? aiAgentName(t, { ...renaming, name: null })
									: undefined
							}
							aria-label={t("settings.aiAgents.name")}
							onChange={(e) => setName(e.target.value)}
						/>
						<DialogFooter>
							<Button
								type="button"
								variant="outline"
								onClick={() => setRenaming(null)}
							>
								{t("settings.aiAgents.cancel")}
							</Button>
							<Button type="submit" disabled={rename.isPending}>
								{t("settings.aiAgents.save")}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>
		</Card>
	);
}
