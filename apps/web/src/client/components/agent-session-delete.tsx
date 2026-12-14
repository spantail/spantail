import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2Icon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { isArchivedWorkspaceRefusal } from "@/components/machines-card";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/api";
import { invalidateProjectGithub } from "@/lib/query";

/**
 * The panel footer's delete button for the viewer's own session, with its
 * confirmation. Deleting removes the session's record; the work entries
 * linked to it stay, only unlinked.
 */
export function AgentSessionDeleteAction({
	sessionId,
	onDeleted,
}: {
	sessionId: string;
	onDeleted: () => void;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const [open, setOpen] = useState(false);
	const deleteSession = useMutation({
		mutationFn: () => api.deleteAgentSessions({ ids: [sessionId] }),
		onSuccess: () => {
			toast.success(t("agentSessions.delete.deleted"));
			setOpen(false);
			// Session lists and counts, the links on work entries, the
			// sessions an issue lists, and the per-machine session counts.
			for (const key of [
				"agent-sessions",
				"agent-session-summary",
				"agent-session-links",
				"work-entry-links",
				"work-entry-agent-sessions",
				"ingest-tokens",
			]) {
				queryClient.invalidateQueries({ queryKey: [key] });
			}
			invalidateProjectGithub(queryClient);
			onDeleted();
		},
		onError: (err: Error) =>
			toast.error(
				isArchivedWorkspaceRefusal(err)
					? t("agentSessions.delete.archived")
					: err.message,
			),
	});

	return (
		<>
			<Button
				variant="ghost"
				size="sm"
				onClick={() => setOpen(true)}
				className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive mr-auto"
			>
				<Trash2Icon />
				{t("agentSessions.delete.action")}
			</Button>
			<AlertDialog open={open} onOpenChange={setOpen}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							{t("agentSessions.delete.title")}
						</AlertDialogTitle>
						<AlertDialogDescription>
							{t("agentSessions.delete.description")}
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>
							{t("agentSessions.delete.cancel")}
						</AlertDialogCancel>
						<AlertDialogAction
							className={buttonVariants({ variant: "destructive" })}
							disabled={deleteSession.isPending}
							onClick={(event) => {
								// Stay open until the delete settles; success closes it.
								event.preventDefault();
								deleteSession.mutate();
							}}
						>
							{t("agentSessions.delete.confirm")}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}
