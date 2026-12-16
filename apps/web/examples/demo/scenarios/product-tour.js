// The product tour: Alice ends her day. She sees what people and agents did,
// logs one more piece of work, turns the day into a report, sends it, and
// answers a teammate's. Under two minutes, paced for a screen recording.
//
// It runs inside the page, with nothing to install: see the demo README for how
// to start it. Each scene is one function below, with the line the viewer reads.
// Rows are found by what they are, never by a date or a seeded text, so it runs
// on any day the dataset is seeded on.
(() => {
	const TEAMMATE = "Bilal Rahman";
	const PROJECT = "Platform Core";
	const PANEL = "[aria-labelledby=docked-panel-title]";

	// --- What a viewer sees: a cursor and one line of text -------------------
	const overlay = document.createElement("div");
	overlay.setAttribute("aria-hidden", "true");
	overlay.innerHTML = `
		<style>
			#tour-cursor { position: fixed; left: 0; top: 0; z-index: 2147483647; pointer-events: none;
				transition: transform 700ms cubic-bezier(.4, 0, .2, 1); }
			#tour-cursor svg { filter: drop-shadow(0 1px 2px rgb(0 0 0 / .5)); display: block; }
			#tour-cursor i { position: absolute; left: -14px; top: -14px; width: 32px; height: 32px;
				border-radius: 50%; background: rgb(59 130 246 / .55); opacity: 0; }
			#tour-cursor.press i { animation: tour-press 450ms ease-out; }
			@keyframes tour-press { from { opacity: 1; transform: scale(.3) } to { opacity: 0; transform: scale(1.5) } }
			#tour-line { position: fixed; left: 50%; bottom: 28px; z-index: 2147483646; pointer-events: none;
				translate: -50% 0; padding: 12px 22px; border-radius: 999px; background: rgb(15 23 42 / .94);
				border: 1px solid rgb(255 255 255 / .16); color: white; font: 500 18px/1.35 system-ui, sans-serif;
				white-space: nowrap; box-shadow: 0 8px 30px rgb(0 0 0 / .4); opacity: 0; transition: opacity 350ms; }
			#tour-line.on { opacity: 1; }
		</style>
		<div id="tour-line"></div>
		<div id="tour-cursor"><i></i><svg width="22" height="26" viewBox="0 0 22 26">
			<path d="M2 2v19l5-4.6 3.2 7.4 3.6-1.6-3.2-7.2H18z" fill="#fff" stroke="#0f172a" stroke-width="1.6" stroke-linejoin="round"/></svg></div>`;
	const line = overlay.querySelector("#tour-line");
	const cursor = overlay.querySelector("#tour-cursor");

	const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	const say = async (text) => {
		line.classList.remove("on");
		await wait(350);
		line.textContent = text;
		if (text) line.classList.add("on");
	};
	const pointAt = async (x, y) => {
		// The line steps aside for a click it would cover.
		if (y > innerHeight - 110) line.classList.remove("on");
		cursor.style.transform = `translate(${x}px, ${y}px)`;
		await wait(750);
	};

	// --- Finding things ------------------------------------------------------
	const until = async (what, find) => {
		for (let tries = 0; tries < 100; tries++) {
			const found = find();
			if (found) return found;
			await wait(100);
		}
		throw new Error(`could not find ${what}`);
	};
	const visible = (el) => el.getClientRects().length > 0;
	const all = (selector, root = document) =>
		[...root.querySelectorAll(selector)].filter(visible);
	const nameOf = (el) =>
		(el.getAttribute("aria-label") ?? el.innerText ?? "")
			.replace(/\s+/g, " ")
			.trim();
	/** The first visible button, tab, link or option whose name matches. */
	const control = (name, root) =>
		until(`"${name}"`, () =>
			all("button, a, [role=tab]", root).find(
				(el) =>
					!el.disabled &&
					(name instanceof RegExp
						? name.test(nameOf(el))
						: nameOf(el) === name),
			),
		);
	/** The element that says exactly this, such as a section's heading. */
	const label = (text, root) =>
		until(`"${text}"`, () =>
			all("main *, [aria-labelledby] *", root).find(
				(el) => el.childElementCount === 0 && nameOf(el) === text,
			),
		);
	const dialog = () => until("a dialog", () => all("[role=dialog]")[0]);

	// --- Acting like a person ------------------------------------------------
	const scrollerOf = (el) => {
		for (let at = el.parentElement; at; at = at.parentElement)
			if (
				at.scrollHeight > at.clientHeight + 1 &&
				/auto|scroll/.test(getComputedStyle(at).overflowY)
			)
				return at;
		return document.scrollingElement;
	};
	const scrollBy = async (scroller, distance, ms = 1200) => {
		const from = scroller.scrollTop;
		const start = performance.now();
		for (let t = 0; t < 1; ) {
			await wait(16);
			t = Math.min((performance.now() - start) / ms, 1);
			scroller.scrollTop = from + distance * (t * t * (3 - 2 * t));
		}
	};
	/** Brings an element to a third of the way down the screen. */
	const scrollTo = (el, ms) =>
		scrollBy(
			scrollerOf(el),
			el.getBoundingClientRect().top - innerHeight / 3,
			ms,
		);
	const click = async (el) => {
		const inView = () => {
			const box = el.getBoundingClientRect();
			return box.top >= 60 && box.bottom <= innerHeight - 20;
		};
		if (!inView()) await scrollTo(el, 700);
		const box = el.getBoundingClientRect();
		const x = box.left + Math.min(box.width / 2, 160);
		const y = box.top + box.height / 2;
		await pointAt(x, y);
		cursor.classList.remove("press");
		void cursor.offsetWidth;
		cursor.classList.add("press");
		const init = {
			bubbles: true,
			cancelable: true,
			button: 0,
			clientX: x,
			clientY: y,
			pointerType: "mouse",
		};
		el.dispatchEvent(new PointerEvent("pointermove", init));
		el.dispatchEvent(new PointerEvent("pointerdown", init));
		el.dispatchEvent(new MouseEvent("mousedown", init));
		if (el.matches("input, textarea")) el.focus();
		el.dispatchEvent(new PointerEvent("pointerup", init));
		el.dispatchEvent(new MouseEvent("mouseup", init));
		el.click();
		await wait(350);
		if (line.textContent) line.classList.add("on");
	};
	const type = async (el, text) => {
		await click(el);
		const { set } = Object.getOwnPropertyDescriptor(
			Object.getPrototypeOf(el),
			"value",
		);
		for (let end = 1; end <= text.length; end++) {
			set.call(el, text.slice(0, end));
			el.dispatchEvent(new Event("input", { bubbles: true }));
			await wait(28);
		}
		await wait(300);
	};

	// --- The scenes ----------------------------------------------------------
	const entryRows = () => all("li[data-nav-index] > button");

	/** Work time and agent tokens are on one screen. */
	async function home() {
		await control("Home").then(click);
		await until("today's work", () => entryRows()[0]);
		await say("Your team's work and your AI agents' work, in one place");
		await wait(3200);
		await scrollTo(entryRows()[0], 1800);
		await wait(2000);
	}

	/** Logging takes seconds, and an entry names its pull request. */
	async function logWork() {
		// The pull request of the newest entry on the project that names one.
		const workspaces = await api("/workspaces");
		const here = workspaces.find((w) => location.pathname === `/w/${w.slug}`);
		const entries = await api(`/work-entries?workspaceId=${here.id}&limit=50`);
		const projects = await api(`/workspaces/${here.id}/projects`);
		const project = projects.find((p) => p.name === PROJECT);
		const ref = entries.find(
			(e) => e.projectId === project.id && e.githubRefs.length > 0,
		).githubRefs[0];

		await say("Log work in seconds, and link the pull request it was for");
		await control("Log work").then(click);
		const form = await dialog();
		await click(await until("project", () => all("[role=combobox]", form)[0]));
		await click(
			await until(PROJECT, () =>
				all("[role=option]").find((el) => nameOf(el) === PROJECT),
			),
		);
		await type(
			form.querySelector("#entry-description"),
			"Walked the team through the rate limits",
		);
		await type(form.querySelector("#entry-duration"), "45m");
		await type(
			form.querySelector("#entry-github-ref"),
			`${ref.repo}#${ref.number}`,
		);
		await control("Add", form).then(click);
		await wait(700);
		await click(form.querySelector("button[type=submit]"));
		await until("the new entry", () =>
			entryRows().find((row) => row.innerText.includes("Walked the team")),
		).then((row) => scrollTo(row, 600));
		await wait(1800);
	}

	/** Agent sessions arrive by themselves, tied to the work they were for. */
	async function sessions() {
		await say(
			"Agent sessions are captured for you, next to the work they were for",
		);
		// The newest entry that names an agent.
		const entry = await until("an entry with a session", () =>
			entryRows().find((row) => /Claude Code|Codex/.test(row.innerText)),
		);
		await click(entry);
		const session = await until("its session", () =>
			all(`${PANEL} button`).find((el) => /\d+(\.\d+)?[KM]/.test(el.innerText)),
		);
		await wait(2200);
		await click(session);
		await wait(900);
		await say("What the agent did, its tokens, its time, its pull request");
		await wait(2500);
		const pull = await until("its pull request", () =>
			all(`${PANEL} a[href*="github.com"]`).at(-1),
		);
		await scrollTo(pull, 900);
		await wait(1800);
		await control("Close panel").then(click);
	}

	/** What a pull request took: people's hours and agents' tokens. */
	async function github() {
		await say("See what every pull request took, in hours and in tokens");
		await control(/^GitHub \d+$/).then(click);
		await wait(5000);
	}

	/** Who moves a project forward. */
	async function project() {
		await say("Open a project to see who is moving it forward");
		await control(PROJECT).then(click);
		const people = await label("work time");
		await wait(2500);
		await scrollTo(people, 1500);
		await wait(3000);
	}

	/** Every agent, bot and workspace of one person. */
	async function agents() {
		await say("All your agents and bots, across every workspace");
		await control("Agent activity").then(click);
		const bots = await label("Bots");
		await wait(2500);
		await scrollTo(bots, 2200);
		await wait(2000);
		await control("Close").then(click);
	}

	/** A day's entries are its report. */
	async function report() {
		await say("Turn the day into a report with one click");
		await control("Home").then(click);
		// The newest day with more than a single entry on it.
		const day = await until("a day's report button", () =>
			all("button[aria-label^='Create daily report']").find(
				(button) =>
					all("li[data-nav-index]", button.closest("section")).length > 1,
			),
		);
		await scrollTo(day, 1000);
		await click(day);
		const composer = await dialog();
		await wait(3500);
		await control("Create report", composer).then(click);
		await wait(1800);
	}

	/** It reaches the team inside Spantail. */
	async function send() {
		await say("Send it to your team");
		await control("Send to").then(click);
		const form = await dialog();
		await control(new RegExp(`^${TEAMMATE}`), form).then(click);
		await type(
			form.querySelector("#send-message"),
			"Rate limits are nearly there. Can you take a look tomorrow?",
		);
		await wait(400);
		await click(form.querySelector("button[type=submit]"));
		await wait(1800);
	}

	/** A report is where the conversation happens. */
	async function reply() {
		await say("And talk about the work where it is reported");
		await control("Close").then(click);
		await control("Notifications").then(click);
		const message = await until(
			"a teammate's message",
			() => all("a[href*='/messages/inbox/']")[0],
		);
		await click(message);
		const reaction = await control("Add reaction");
		await wait(1800);
		await click(reaction);
		await control("Thumbs up").then(click);
		const comment = all("textarea").at(-1);
		await type(comment, "Nice progress! Let's go through it tomorrow.");
		await control("Comment").then(click);
		await wait(2500);
	}

	const api = async (path) => {
		const response = await fetch(`/api/v2${path}`);
		if (!response.ok) throw new Error(`${path} answered ${response.status}`);
		return response.json();
	};

	async function run() {
		const start = performance.now();
		const seconds = () => Math.round((performance.now() - start) / 1000);
		document.body.append(overlay);
		cursor.style.transform = `translate(${innerWidth / 2}px, ${innerHeight / 2}px)`;
		const scenes = [
			home,
			logWork,
			sessions,
			github,
			project,
			agents,
			report,
			send,
			reply,
		];
		for (const scene of scenes) {
			window.productTour = `${scene.name}, at ${seconds()}s`;
			try {
				await scene();
			} catch (error) {
				window.productTour = `stopped in "${scene.name}" at ${seconds()}s: ${error.message}`;
				await say(`The tour ${window.productTour}`);
				return;
			}
		}
		await say("People and agents. One record of the work.");
		await wait(3000);
		window.productTour = `finished in ${seconds()}s`;
		overlay.remove();
	}
	run();
	return "started";
})();
