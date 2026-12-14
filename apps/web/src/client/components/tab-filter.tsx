import { SlidersHorizontalIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
	Popover,
	PopoverClose,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";

// Select value for "no filter".
const ALL = "all";

/**
 * A tab row's Filter button: a popover of the open tab's filter fields
 * (`FilterSelect`s), with the number of active ones on the button, and a way
 * to clear them all.
 */
export function TabFilter({
	activeCount,
	onClear,
	children,
}: {
	activeCount: number;
	onClear: () => void;
	children: ReactNode;
}) {
	const { t } = useTranslation();
	return (
		<Popover>
			<PopoverTrigger asChild>
				<Button variant={activeCount ? "secondary" : "outline"} size="sm">
					<SlidersHorizontalIcon />
					{t("reports.filterAction")}
					{activeCount > 0 && (
						<span className="bg-foreground text-background ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums">
							{activeCount}
						</span>
					)}
				</Button>
			</PopoverTrigger>
			<PopoverContent align="end" className="w-80">
				<div className="flex flex-col gap-3.5">{children}</div>
				<div className="mt-4 flex items-center justify-between">
					<Button
						variant="ghost"
						size="sm"
						className="text-muted-foreground h-8 px-2"
						disabled={!activeCount}
						onClick={onClear}
					>
						{t("reports.filter.clear")}
					</Button>
					<PopoverClose asChild>
						<Button size="sm">{t("reports.filter.done")}</Button>
					</PopoverClose>
				</div>
			</PopoverContent>
		</Popover>
	);
}

/**
 * One filter field: a select with "All" first. Real values are prefixed so
 * none (a tag named "all", say) can be taken for "All". A field that cannot
 * be used yet is disabled, with a hint saying why.
 */
export function FilterSelect({
	label,
	value,
	options,
	onChange,
	disabled,
	hint,
}: {
	label: string;
	value: string | null;
	options: { value: string; label: string }[];
	onChange: (value: string | null) => void;
	disabled?: boolean;
	hint?: string;
}) {
	const { t } = useTranslation();
	return (
		<div className="flex flex-col gap-1.5">
			<Label className="text-xs">{label}</Label>
			<Select
				value={value === null ? ALL : `=${value}`}
				onValueChange={(v) => onChange(v === ALL ? null : v.slice(1))}
				disabled={disabled}
			>
				<SelectTrigger className="h-9 w-full">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectItem value={ALL}>{t("home.filter.all")}</SelectItem>
					{options.map((option) => (
						<SelectItem key={option.value} value={`=${option.value}`}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{hint && <p className="text-muted-foreground text-[11px]">{hint}</p>}
		</div>
	);
}
