import { oauthClientHost } from "@spantail/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { PlugIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { SpantailMark } from "@/components/spantail-mark";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { useDocumentTitle } from "@/lib/document-title";
import { signedOAuthQuery } from "@/lib/oauth-request";

/** The scopes the consent screen offers, in display order. */
const SCOPES = ["read", "write", "admin"] as const;
type Scope = (typeof SCOPES)[number];

/**
 * The OAuth consent screen: a client (an MCP client, for example) asks to act
 * as the signed-in user. The authorization server sends the browser here with
 * the signed authorization request in the URL; approving or denying sends it
 * back to the client. `admin` is never ticked by default.
 */
export const Route = createFileRoute("/consent")({
	beforeLoad: async ({ location }) => {
		const { data } = await authClient.getSession();
		if (!data) {
			throw redirect({ to: "/login", search: { redirect: location.href } });
		}
	},
	component: ConsentPage,
});

function ConsentPage() {
	const { t } = useTranslation();
	// The signed authorization request, as the authorization server wrote it.
	const [request] = useState(() => {
		const params = new URLSearchParams(signedOAuthQuery);
		const requested = (params.get("scope") ?? "").split(" ");
		return {
			clientId: params.get("client_id") ?? "",
			scopes: SCOPES.filter((scope) => requested.includes(scope)),
			offlineAccess: requested.includes("offline_access"),
		};
	});
	const [granted, setGranted] = useState<Set<Scope>>(
		() => new Set(request.scopes.filter((scope) => scope !== "admin")),
	);

	const client = useQuery({
		queryKey: ["oauth-client", request.clientId],
		queryFn: async () => {
			const { data, error } = await authClient.oauth2.publicClient({
				query: { client_id: request.clientId },
			});
			if (error) throw new Error(error.message);
			return data;
		},
		enabled: request.clientId !== "",
		retry: false,
	});
	// On success the response redirects the browser back to the client (the
	// auth client follows it); the page only reports failures.
	const decide = useMutation({
		mutationFn: async (accept: boolean) => {
			const scope = [
				...SCOPES.filter((s) => granted.has(s)),
				...(request.offlineAccess ? ["offline_access"] : []),
			].join(" ");
			const { error } = await authClient.oauth2.consent({
				accept,
				...(accept ? { scope } : {}),
				oauth_query: signedOAuthQuery,
			});
			if (error) throw new Error(error.message);
		},
	});

	useDocumentTitle(`${t("consent.title")} | ${t("app.name")}`);

	const host = oauthClientHost(request.clientId);
	const name = client.data?.client_name ?? host ?? request.clientId;

	return (
		<div className="flex min-h-svh flex-col items-center justify-center gap-6 p-4">
			<SpantailMark size={44} />
			<Card className="w-full max-w-sm">
				<CardHeader>
					<CardTitle className="font-heading text-xl">
						{t("consent.title")}
					</CardTitle>
					<CardDescription>{t("consent.description")}</CardDescription>
				</CardHeader>
				<CardContent>
					{client.isPending && request.clientId !== "" ? (
						<p className="text-muted-foreground text-sm">{t("app.loading")}</p>
					) : client.isError || request.clientId === "" ? (
						<p className="text-destructive text-sm">{t("consent.notFound")}</p>
					) : (
						<div className="flex flex-col gap-4">
							<div className="bg-muted flex items-center gap-3 rounded-md p-3">
								<PlugIcon className="text-muted-foreground size-5 shrink-0" />
								<div className="min-w-0">
									<p className="truncate text-sm font-medium">{name}</p>
									{host && (
										<p className="text-muted-foreground truncate text-xs">
											{host}
										</p>
									)}
								</div>
							</div>
							<div className="flex flex-col gap-3">
								<p className="text-sm font-medium">
									{t("consent.scopesLabel")}
								</p>
								{request.scopes.map((scope) => (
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
							<p className="text-muted-foreground text-sm">
								{t("consent.hint")}
							</p>
							{decide.isError && (
								<p className="text-destructive text-sm">
									{t("consent.failed")}
								</p>
							)}
							<div className="flex gap-2">
								<Button
									className="flex-1"
									disabled={decide.isPending || granted.size === 0}
									onClick={() => decide.mutate(true)}
								>
									{t("consent.approveAction")}
								</Button>
								<Button
									variant="outline"
									className="flex-1"
									disabled={decide.isPending}
									onClick={() => decide.mutate(false)}
								>
									{t("consent.denyAction")}
								</Button>
							</div>
						</div>
					)}
				</CardContent>
			</Card>
		</div>
	);
}
