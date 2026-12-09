import {
	MAX_WORK_ENTRY_GITHUB_REFS,
	parseGithubRefInput,
	type WorkEntryGithubRef,
} from "@spantail/core";
import { XIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { GitHubIcon } from "@/components/provider-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * The GitHub issues and pull requests a work entry carries: chips, plus an
 * input that takes `owner/repo#N` or a github.com issue / pull request URL.
 */
export function GithubRefsField({
	value,
	onChange,
}: {
	value: WorkEntryGithubRef[];
	onChange: (refs: WorkEntryGithubRef[]) => void;
}) {
	const { t } = useTranslation();
	const [text, setText] = useState("");
	const [invalid, setInvalid] = useState(false);
	const full = value.length >= MAX_WORK_ENTRY_GITHUB_REFS;

	const add = () => {
		const ref = parseGithubRefInput(text);
		if (!ref) {
			setInvalid(true);
			return;
		}
		if (!value.some((r) => r.repo === ref.repo && r.number === ref.number)) {
			onChange([...value, ref]);
		}
		setText("");
	};

	return (
		<div className="flex flex-col gap-2">
			<Label htmlFor="entry-github-ref">{t("entries.links.github")}</Label>
			{value.length > 0 && (
				<ul className="flex flex-wrap gap-1.5">
					{value.map((ref) => (
						<li
							key={`${ref.repo}#${ref.number}`}
							className="bg-muted inline-flex items-center gap-1 rounded-md py-0.5 pr-0.5 pl-2 text-xs"
						>
							<GitHubIcon className="text-muted-foreground size-3" />
							<span className="font-mono">
								{ref.repo}#{ref.number}
							</span>
							<button
								type="button"
								className="text-muted-foreground hover:text-foreground rounded p-0.5"
								aria-label={t("entries.links.removeGithub", {
									ref: `${ref.repo}#${ref.number}`,
								})}
								onClick={() => onChange(value.filter((r) => r !== ref))}
							>
								<XIcon className="size-3" />
							</button>
						</li>
					))}
				</ul>
			)}
			<div className="flex gap-2">
				<Input
					id="entry-github-ref"
					value={text}
					disabled={full}
					placeholder={t("entries.links.githubPlaceholder")}
					aria-invalid={invalid || undefined}
					onChange={(e) => {
						setText(e.target.value);
						setInvalid(false);
					}}
					onKeyDown={(e) => {
						// Enter adds the ref instead of submitting the entry.
						if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
							e.preventDefault();
							if (text.trim()) add();
						}
					}}
				/>
				<Button
					type="button"
					variant="outline"
					disabled={full || !text.trim()}
					onClick={add}
				>
					{t("entries.links.add")}
				</Button>
			</div>
			{invalid && (
				<p className="text-destructive text-xs">
					{t("entries.links.githubInvalid")}
				</p>
			)}
		</div>
	);
}
