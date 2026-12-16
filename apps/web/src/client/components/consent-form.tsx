import {
	type ApproveCredentialInput,
	TOKEN_SCOPES,
	type TokenScope,
} from "@spantail/core";
import { PlugIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import {
	type AccessDraft,
	ALL_ACCESS,
	accessInput,
	CredentialAccessPicker,
} from "@/components/credential-access-picker";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

/** The scopes a space-separated OAuth `scope` asks for that people allow. */
export function requestedConsentScopes(scope: string | undefined) {
	const requested = (scope ?? "").split(" ");
	return TOKEN_SCOPES.filter((s) => requested.includes(s));
}

/** Which app asks: its name, and the host it identified itself with. */
export function ConsentSubject({
	name,
	host,
}: {
	name: string;
	host: string | null;
}) {
	return (
		<div className="bg-muted flex items-center gap-3 rounded-md p-3">
			<PlugIcon className="text-muted-foreground size-5 shrink-0" />
			<div className="min-w-0">
				<p className="truncate text-sm font-medium">{name}</p>
				{host && (
					<p className="text-muted-foreground truncate text-xs">{host}</p>
				)}
			</div>
		</div>
	);
}

/**
 * The consent form shared by every credential a person allows in the
 * browser — a signed-in device (`/connect`), an MCP client or app on the
 * consent screen (`/consent`), and a script app (`/device`): what asks
 * (`subject`), the scopes it may have (each can be unticked; `admin` is never
 * ticked by default), what it may access (All by default, or only selected
 * workspaces and projects), and Allow / Deny.
 */
export function ConsentForm({
	subject,
	scopes,
	deciding,
	failed,
	hint,
	onDecide,
}: {
	subject: ReactNode;
	scopes: readonly TokenScope[];
	deciding: boolean;
	failed: boolean;
	hint?: string;
	/** What the person allows, or null to deny. */
	onDecide: (approval: ApproveCredentialInput | null) => void;
}) {
	const { t } = useTranslation();
	const [granted, setGranted] = useState<Set<TokenScope>>(
		() => new Set(scopes.filter((scope) => scope !== "admin")),
	);
	const [access, setAccess] = useState<AccessDraft>(ALL_ACCESS);
	const approvedAccess = accessInput(access);

	return (
		<div className="flex flex-col gap-4">
			{subject}
			<div className="flex flex-col gap-3">
				<p className="text-sm font-medium">{t("consent.scopesLabel")}</p>
				{scopes.map((scope) => (
					<div key={scope} className="flex items-start gap-2">
						<Checkbox
							id={`scope-${scope}`}
							checked={granted.has(scope)}
							onCheckedChange={(checked) =>
								setGranted((current) => {
									const next = new Set(current);
									if (checked === true) next.add(scope);
									else next.delete(scope);
									return next;
								})
							}
						/>
						<Label
							htmlFor={`scope-${scope}`}
							className="flex flex-col items-start gap-0.5 font-normal"
						>
							<span className="font-medium">
								{t(`consent.scopes.${scope}.title`)}
							</span>
							<span className="text-muted-foreground text-xs">
								{t(`consent.scopes.${scope}.description`)}
							</span>
						</Label>
					</div>
				))}
			</div>
			<CredentialAccessPicker
				value={access}
				onChange={setAccess}
				admin={granted.has("admin")}
			/>
			<p className="text-muted-foreground text-sm">
				{hint ?? t("consent.hint")}
			</p>
			{failed && (
				<p className="text-destructive text-sm">{t("consent.failed")}</p>
			)}
			<div className="flex gap-2">
				<Button
					className="flex-1"
					disabled={deciding || granted.size === 0 || !approvedAccess}
					onClick={() =>
						approvedAccess &&
						onDecide({
							scopes: TOKEN_SCOPES.filter((s) => granted.has(s)),
							access: approvedAccess,
						})
					}
				>
					{t("consent.approveAction")}
				</Button>
				<Button
					variant="outline"
					className="flex-1"
					disabled={deciding}
					onClick={() => onDecide(null)}
				>
					{t("consent.denyAction")}
				</Button>
			</div>
		</div>
	);
}
