import { ENVIRONMENT_TOKEN_EXPIRY_DAYS } from "@spantail/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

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
import { Label } from "@/components/ui/label";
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
 * Issues an environment token — an ingest token to place in an environment
 * where nobody can sign in, such as CI — and shows its plaintext once.
 */
export function EnvironmentTokenDialog() {
	const { t } = useTranslation();
	const queryClient = useQueryClient();
	const [open, setOpen] = useState(false);
	const [name, setName] = useState("");
	const [expiry, setExpiry] = useState("90");
	const [createdToken, setCreatedToken] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);

	const create = useMutation({
		mutationFn: () =>
			api.createEnvironmentToken({
				name,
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

	function onOpenChange(next: boolean) {
		setOpen(next);
		if (!next) {
			setName("");
			setExpiry("90");
			setCreatedToken(null);
			setCopied(false);
			create.reset();
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<Button variant="outline" size="sm" onClick={() => setOpen(true)}>
				{t("settings.machines.environment.addAction")}
			</Button>
			<DialogContent size="lg">
				{createdToken === null ? (
					<form
						className="flex flex-col gap-4"
						onSubmit={(e) => {
							e.preventDefault();
							create.mutate();
						}}
					>
						<DialogHeader>
							<DialogTitle>
								{t("settings.machines.environment.title")}
							</DialogTitle>
							<DialogDescription>
								{t("settings.machines.environment.description")}
							</DialogDescription>
						</DialogHeader>
						<div className="flex flex-col gap-2">
							<Label htmlFor="environment-token-name">
								{t("settings.machines.environment.name")}
							</Label>
							<Input
								id="environment-token-name"
								value={name}
								maxLength={100}
								onChange={(e) => setName(e.target.value)}
								placeholder={t("settings.machines.environment.namePlaceholder")}
								required
							/>
						</div>
						<div className="flex flex-col gap-2">
							<Label>{t("settings.machines.environment.expiry")}</Label>
							<Select value={expiry} onValueChange={setExpiry}>
								<SelectTrigger>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{ENVIRONMENT_TOKEN_EXPIRY_DAYS.map((days) => (
										<SelectItem key={days} value={String(days)}>
											{t("settings.machines.environment.days", { count: days })}
										</SelectItem>
									))}
									<SelectItem value={NO_EXPIRY}>
										{t("settings.machines.environment.noExpiry")}
									</SelectItem>
								</SelectContent>
							</Select>
						</div>
						{create.error && (
							<p className="text-destructive text-sm">{create.error.message}</p>
						)}
						<DialogFooter>
							<DialogClose asChild>
								<Button type="button" variant="outline">
									{t("settings.machines.cancel")}
								</Button>
							</DialogClose>
							<Button type="submit" disabled={create.isPending}>
								{t("settings.machines.environment.createAction")}
							</Button>
						</DialogFooter>
					</form>
				) : (
					<>
						<DialogHeader>
							<DialogTitle>
								{t("settings.machines.environment.createdTitle")}
							</DialogTitle>
							<DialogDescription>
								{t("settings.machines.environment.createdDescription")}
							</DialogDescription>
						</DialogHeader>
						<div className="flex items-center gap-2">
							<code className="bg-muted flex-1 overflow-x-auto rounded-md p-2 text-xs">
								{createdToken}
							</code>
							<Button
								variant="outline"
								size="icon"
								aria-label={t("settings.machines.environment.copyAction")}
								onClick={async () => {
									await navigator.clipboard.writeText(createdToken);
									setCopied(true);
								}}
							>
								{copied ? <CheckIcon /> : <CopyIcon />}
							</Button>
						</div>
						<DialogFooter>
							<DialogClose asChild>
								<Button>{t("settings.machines.environment.doneAction")}</Button>
							</DialogClose>
						</DialogFooter>
					</>
				)}
			</DialogContent>
		</Dialog>
	);
}
