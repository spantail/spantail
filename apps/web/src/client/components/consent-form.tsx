import { PlugIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

/** The scopes the consent screen offers, in display order. */
export const CONSENT_SCOPES = ["read", "write", "admin"] as const;
export type ConsentScope = (typeof CONSENT_SCOPES)[number];

/** The scopes a space-separated OAuth `scope` asks for that people approve. */
export function requestedConsentScopes(scope: string | undefined) {
	const requested = (scope ?? "").split(" ");
	return CONSENT_SCOPES.filter((s) => requested.includes(s));
}

/**
 * The approval shared by the consent screen and the device verification
 * page: which app asks, the scopes it asked for (each can be unticked;
 * `admin` is never ticked by default), and Allow / Deny.
 */
export function ConsentForm({
	name,
	host,
	scopes,
	deciding,
	failed,
	onDecide,
}: {
	name: string;
	host: string | null;
	scopes: readonly ConsentScope[];
	deciding: boolean;
	failed: boolean;
	onDecide: (accept: boolean, granted: ConsentScope[]) => void;
}) {
	const { t } = useTranslation();
	const [granted, setGranted] = useState<Set<ConsentScope>>(
		() => new Set(scopes.filter((scope) => scope !== "admin")),
	);

	return (
		<div className="flex flex-col gap-4">
			<div className="bg-muted flex items-center gap-3 rounded-md p-3">
				<PlugIcon className="text-muted-foreground size-5 shrink-0" />
				<div className="min-w-0">
					<p className="truncate text-sm font-medium">{name}</p>
					{host && (
						<p className="text-muted-foreground truncate text-xs">{host}</p>
					)}
				</div>
			</div>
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
			<p className="text-muted-foreground text-sm">{t("consent.hint")}</p>
			{failed && (
				<p className="text-destructive text-sm">{t("consent.failed")}</p>
			)}
			<div className="flex gap-2">
				<Button
					className="flex-1"
					disabled={deciding || granted.size === 0}
					onClick={() =>
						onDecide(
							true,
							CONSENT_SCOPES.filter((s) => granted.has(s)),
						)
					}
				>
					{t("consent.approveAction")}
				</Button>
				<Button
					variant="outline"
					className="flex-1"
					disabled={deciding}
					onClick={() => onDecide(false, [])}
				>
					{t("consent.denyAction")}
				</Button>
			</div>
		</div>
	);
}
