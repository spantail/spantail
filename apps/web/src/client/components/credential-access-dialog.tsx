import type { CredentialAccess, CredentialAccessInput } from "@spantail/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
	type AccessDraft,
	accessInput,
	CredentialAccessPicker,
	draftFromAccess,
} from "@/components/credential-access-picker";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";

/**
 * Configure: changes what a signed-in machine or a connected app may access,
 * with the same choice as on approval. It applies to the credential's next
 * request; its scopes are not edited here (the person approves it again).
 */
export function CredentialAccessDialog({
	name,
	access,
	admin,
	queryKey,
	save,
}: {
	name: string;
	access: CredentialAccess;
	admin: boolean;
	queryKey: string;
	save: (access: CredentialAccessInput) => Promise<void>;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState<AccessDraft>(() =>
		draftFromAccess(access),
	);
	const input = accessInput(draft);
	const update = useMutation({
		mutationFn: save,
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: [queryKey] });
			setOpen(false);
		},
	});

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<Button
				variant="ghost"
				size="sm"
				onClick={() => {
					// Each opening starts from the saved access, not a canceled edit.
					setDraft(draftFromAccess(access));
					update.reset();
					setOpen(true);
				}}
			>
				{t("credentialAccess.configureAction")}
			</Button>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{t("credentialAccess.configureTitle", { name })}
					</DialogTitle>
					<DialogDescription>
						{t("credentialAccess.configureDescription")}
					</DialogDescription>
				</DialogHeader>
				<CredentialAccessPicker
					value={draft}
					onChange={setDraft}
					admin={admin}
				/>
				{update.isError && (
					<p className="text-destructive text-sm">{update.error.message}</p>
				)}
				<DialogFooter>
					<DialogClose asChild>
						<Button variant="outline">{t("credentialAccess.cancel")}</Button>
					</DialogClose>
					<Button
						disabled={!input || update.isPending}
						onClick={() => input && update.mutate(input)}
					>
						{t("credentialAccess.save")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
