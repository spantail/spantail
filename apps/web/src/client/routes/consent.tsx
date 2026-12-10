import { oauthClientHost } from "@spantail/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
	ConsentForm,
	type ConsentScope,
	requestedConsentScopes,
} from "@/components/consent-form";
import { SpantailMark } from "@/components/spantail-mark";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { authClient } from "@/lib/auth-client";
import { useDocumentTitle } from "@/lib/document-title";
import { signedOAuthQuery } from "@/lib/oauth-request";

/**
 * The OAuth consent screen: a client (an MCP client, or an OAuth app an
 * instance admin registered) asks to act as the signed-in user. The
 * authorization server sends the browser here with the signed authorization
 * request in the URL; approving or denying sends it back to the client.
 * `admin` is never ticked by default.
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
		const scope = params.get("scope") ?? "";
		return {
			clientId: params.get("client_id") ?? "",
			scopes: requestedConsentScopes(scope),
			offlineAccess: scope.split(" ").includes("offline_access"),
		};
	});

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
		mutationFn: async ({
			accept,
			granted,
		}: {
			accept: boolean;
			granted: ConsentScope[];
		}) => {
			const scope = [
				...granted,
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
						<ConsentForm
							name={name}
							host={host}
							scopes={request.scopes}
							deciding={decide.isPending}
							failed={decide.isError}
							onDecide={(accept, granted) => decide.mutate({ accept, granted })}
						/>
					)}
				</CardContent>
			</Card>
		</div>
	);
}
