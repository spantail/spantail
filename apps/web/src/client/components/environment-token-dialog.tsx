import { ENVIRONMENT_TOKEN_EXPIRY_DAYS } from "@spantail/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CopyIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Field } from "@/components/settings-kit";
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
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";

// Select value for "no expiry" (Radix Select forbids an empty value).
const NO_EXPIRY = "none";

/**
 * Issues an environment token — a token to place where nobody can sign in,
 * such as CI, that can only send activity — and shows it once.
 */
export function EnvironmentTokenDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const [name, setName] = useState("");
	const [expiry, setExpiry] = useState("90");
	const [createdToken, setCreatedToken] = useState<string | null>(null);

	const create = useMutation({
		mutationFn: () =>
			api.createEnvironmentToken({
				name: name.trim(),
				expiresInDays:
					expiry === NO_EXPIRY
						? null
						: (Number(
								expiry,
							) as (typeof ENVIRONMENT_TOKEN_EXPIRY_DAYS)[number]),
			}),
		onSuccess: async (created) => {
			await queryClient.invalidateQueries({ queryKey: ["ingest-tokens"] });
			setCreatedToken(created.token);
		},
	});

	function close(next: boolean) {
		onOpenChange(next);
		if (!next) {
			setName("");
			setExpiry("90");
			setCreatedToken(null);
			create.reset();
		}
	}

	return (
		<Dialog open={open} onOpenChange={close}>
			<DialogContent>
				{createdToken === null ? (
					<form
						className="flex flex-col gap-4"
						onSubmit={(e) => {
							e.preventDefault();
							create.mutate();
						}}
					>
						<DialogHeader>
							<DialogTitle>{t("settings.devices.token.title")}</DialogTitle>
							<DialogDescription>
								{t("settings.devices.token.description")}
							</DialogDescription>
						</DialogHeader>
						<Field
							id="environment-token-name"
							label={t("settings.devices.token.label")}
						>
							<Input
								id="environment-token-name"
								autoFocus
								value={name}
								maxLength={100}
								onChange={(e) => setName(e.target.value)}
								placeholder={t("settings.devices.token.labelPlaceholder")}
								required
							/>
						</Field>
						<Field
							id="environment-token-expiry"
							label={t("settings.devices.token.expiry")}
						>
							<Select value={expiry} onValueChange={setExpiry}>
								<SelectTrigger id="environment-token-expiry" className="w-40">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{ENVIRONMENT_TOKEN_EXPIRY_DAYS.map((days) => (
										<SelectItem key={days} value={String(days)}>
											{t("settings.devices.token.days", { count: days })}
										</SelectItem>
									))}
									<SelectItem value={NO_EXPIRY}>
										{t("settings.devices.noExpiry")}
									</SelectItem>
								</SelectContent>
							</Select>
						</Field>
						{create.error && (
							<p className="text-destructive text-sm">{create.error.message}</p>
						)}
						<DialogFooter>
							<DialogClose asChild>
								<Button type="button" variant="outline">
									{t("settings.cancel")}
								</Button>
							</DialogClose>
							<Button type="submit" disabled={!name.trim() || create.isPending}>
								{t("settings.devices.token.create")}
							</Button>
						</DialogFooter>
					</form>
				) : (
					<>
						<DialogHeader>
							<DialogTitle>
								{t("settings.devices.token.createdTitle")}
							</DialogTitle>
							<DialogDescription>
								{t("settings.devices.token.createdDescription")}
							</DialogDescription>
						</DialogHeader>
						<div className="border-border bg-muted/40 flex items-center gap-2 rounded-lg border px-3 py-2">
							<code className="min-w-0 flex-1 truncate font-mono text-xs">
								{createdToken}
							</code>
							<Button
								variant="ghost"
								size="sm"
								onClick={async () => {
									await navigator.clipboard.writeText(createdToken);
									toast.success(t("settings.copied"));
								}}
							>
								<CopyIcon />
								{t("settings.copy")}
							</Button>
						</div>
						<DialogFooter>
							<DialogClose asChild>
								<Button>{t("settings.done")}</Button>
							</DialogClose>
						</DialogFooter>
					</>
				)}
			</DialogContent>
		</Dialog>
	);
}
