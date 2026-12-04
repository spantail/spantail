import { todayInTimezone } from "@spantail/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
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
import { formatInstantDate, formatTimestamp } from "@/lib/format";

/** The user's connected machines (user ingest tokens), each revocable. */
export function MachinesCard() {
	const { t, i18n } = useTranslation();
	const timezone = useUserTimezone();
	const today = todayInTimezone(timezone);
	const queryClient = useQueryClient();

	const machines = useQuery({
		queryKey: ["ingest-tokens"],
		queryFn: () => api.listIngestTokens(),
	});
	const revoke = useMutation({
		mutationFn: (id: string) => api.revokeIngestToken(id),
		onSuccess: () =>
			queryClient.invalidateQueries({ queryKey: ["ingest-tokens"] }),
	});

	return (
		<Card>
			<CardHeader>
				<CardTitle className="font-heading text-base">
					{t("settings.machines.title")}
				</CardTitle>
				<CardDescription>{t("settings.machines.description")}</CardDescription>
			</CardHeader>
			<CardContent>
				{machines.data?.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						{t("settings.machines.empty")}
					</p>
				) : (
					<Table className="[&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3">
						<TableHeader>
							<TableRow>
								<TableHead>{t("settings.machines.machine")}</TableHead>
								<TableHead>{t("settings.machines.connected")}</TableHead>
								<TableHead>{t("settings.machines.lastUsed")}</TableHead>
								<TableHead />
							</TableRow>
						</TableHeader>
						<TableBody>
							{(machines.data ?? []).map((machine) => (
								<TableRow key={machine.id}>
									<TableCell>{machine.machineName}</TableCell>
									<TableCell className="text-muted-foreground">
										{formatInstantDate(
											machine.createdAt,
											i18n.language,
											timezone,
											{ now: today },
										)}
									</TableCell>
									<TableCell className="text-muted-foreground">
										{machine.lastUsedAt
											? formatTimestamp(
													machine.lastUsedAt,
													i18n.language,
													timezone,
													{ now: today },
												)
											: t("settings.machines.never")}
									</TableCell>
									<TableCell className="text-right">
										<Button
											variant="ghost"
											size="sm"
											disabled={revoke.isPending}
											onClick={() => revoke.mutate(machine.id)}
										>
											{t("settings.machines.revokeAction")}
										</Button>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				)}
			</CardContent>
		</Card>
	);
}
