import type { Project } from "@spantail/core";

import { projectColor } from "@/lib/hue";
import { cn } from "@/lib/utils";

/** The first character of a project name, for the icon fallback. */
function projectInitial(name: string): string {
	return (Array.from(name.trim())[0] ?? "").toUpperCase();
}

/**
 * A project's icon: its uploaded image when set, otherwise the name's initial
 * on the project colour — the same scheme as the workspace icon. The colour is
 * the one charts use for the project. Decorative — the project name is always
 * adjacent — so hidden from a11y.
 */
export function ProjectIcon({
	project,
	size = 16,
	className,
}: {
	project: Pick<Project, "name" | "hue"> & { iconUrl?: string | null };
	size?: number;
	className?: string;
}) {
	const style = { width: size, height: size };
	if (project.iconUrl) {
		return (
			<img
				src={project.iconUrl}
				alt=""
				aria-hidden
				style={style}
				className={cn("shrink-0 rounded-[22%] object-cover", className)}
			/>
		);
	}
	return (
		<span
			aria-hidden
			style={{
				...style,
				backgroundColor: projectColor(project.hue),
				fontSize: Math.round(size * 0.62),
			}}
			className={cn(
				"inline-flex shrink-0 select-none items-center justify-center rounded-[22%] font-semibold text-white leading-none",
				className,
			)}
		>
			{projectInitial(project.name)}
		</span>
	);
}
