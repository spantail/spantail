import type { ReactNode } from "react";

import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";

/**
 * The card of a page that asks to let a device or an app in. `description`
 * asks for the decision, so a state with nothing left to decide omits it.
 */
export function ConsentCard({
	title,
	description,
	children,
}: {
	title: string;
	description?: string;
	children: ReactNode;
}) {
	return (
		<Card className="w-full max-w-sm">
			<CardHeader>
				<CardTitle className="font-heading text-xl">{title}</CardTitle>
				{description && <CardDescription>{description}</CardDescription>}
			</CardHeader>
			<CardContent>{children}</CardContent>
		</Card>
	);
}
