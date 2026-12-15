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
import { invalidateWorkEntryData } from "@/lib/query";

/**
 * The GitHub panel footer's delete button, for an issue or pull request the
 * viewer's own work entries or sessions link to, with its confirmation.
 * Deleting removes only the viewer's own link to it across the workspace;
 * the issue or pull request and everyone else's links stay.
 */
export function GithubUnlinkAction({
	workspaceId,
	repo,
	number,
	onUnlinked,
}: {
	workspaceId: string;
	repo: string;
	number: number;
	onUnlinked: () => void;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const [open, setOpen] = useState(false);
	const unlink = useMutation({
		mutationFn: () =>
			api.unlinkWorkspaceGithubItem(workspaceId, { repo, number }),
		onSuccess: () => {
			toast.success(t("projectPage.github.unlink.unlinked"));
			setOpen(false);
			// The entries' GitHub chips and the GitHub lists and panels, and
			// the references a session shows.
			invalidateWorkEntryData(queryClient, workspaceId);
			for (const key of ["agent-sessions", "agent-session-github-items"]) {
				queryClient.invalidateQueries({ queryKey: [key] });
			}
			onUnlinked();
		},
		onError: (err: Error) =>
			toast.error(
				isArchivedWorkspaceRefusal(err)
					? t("projectPage.github.unlink.archived")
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
				{t("projectPage.github.unlink.action")}
			</Button>
			<AlertDialog open={open} onOpenChange={setOpen}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							{t("projectPage.github.unlink.title")}
						</AlertDialogTitle>
						<AlertDialogDescription>
							{t("projectPage.github.unlink.description")}
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>
							{t("projectPage.github.unlink.cancel")}
						</AlertDialogCancel>
						<AlertDialogAction
							className={buttonVariants({ variant: "destructive" })}
							disabled={unlink.isPending}
							onClick={(event) => {
								// Stay open until the unlink settles; success closes it.
								event.preventDefault();
								unlink.mutate();
							}}
						>
							{t("projectPage.github.unlink.confirm")}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}
