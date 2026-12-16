import type { CredentialAccess, CredentialAccessInput } from "@spantail/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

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
 * Changes what a signed-in device or an allowed app may access, with the
 * same choice as when allowing it. It applies to the credential's next request;
 * its scopes are not edited here (the person allows it again).
 */
export function CredentialAccessDialog({
	open,
	onOpenChange,
	name,
	access,
	admin,
	queryKey,
	sendsActivity = false,
	save,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	name: string;
	access: CredentialAccess;
	admin: boolean;
	queryKey: string;
	/** Whether it also sends agent activity, which the access does not limit. */
	sendsActivity?: boolean;
	save: (access: CredentialAccessInput) => Promise<void>;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const [draft, setDraft] = useState<AccessDraft>(() =>
		draftFromAccess(access),
	);
	const input = accessInput(draft);
	const update = useMutation({
		mutationFn: save,
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: [queryKey] });
			onOpenChange(false);
			toast.success(t("settings.saved"));
		},
	});
	// Each opening starts from the saved access, not a canceled edit.
	const [wasOpen, setWasOpen] = useState(open);
	if (open !== wasOpen) {
		setWasOpen(open);
		if (open) setDraft(draftFromAccess(access));
	}

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!next) update.reset();
				onOpenChange(next);
			}}
		>
			<DialogContent size="lg">
				<DialogHeader>
					<DialogTitle>
						{t("credentialAccess.configureTitle", { name })}
					</DialogTitle>
					<DialogDescription>
						{t("credentialAccess.configureDescription")}
						{sendsActivity && (
							<span className="block">
								{t("credentialAccess.configureDeviceNote")}
							</span>
						)}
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
