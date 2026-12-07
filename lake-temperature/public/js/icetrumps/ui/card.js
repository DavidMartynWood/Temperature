/**
 * Hybrid Option C card: CSS-cropped print art on top + HTML stats.
 */

import { cardDisplayName } from "../deck.js";

const ICONS = {
	thermo: "❄",
	distance: "↔",
	calendar: "▣",
	medal: "◆",
	lifebuoy: "◎",
	snow: "✦",
	shiver: "≈",
	clock: "◷",
};

/**
 * @param {object} opts
 * @param {object|null} opts.card
 * @param {object[]} opts.categories
 * @param {string} opts.backUrl
 * @param {"front"|"back"} [opts.face]
 * @param {boolean} [opts.interactive]
 * @param {string|null} [opts.selectedKey]
 * @param {string|null} [opts.highlightKey]
 * @param {"win"|"lose"|"draw"|null} [opts.highlightResult]
 * @param {boolean} [opts.compact]
 * @param {string} [opts.className]
 * @param {(key: string) => void} [opts.onChoose]
 */
export function renderCard(opts) {
	const {
		card,
		categories,
		backUrl,
		face = "front",
		interactive = false,
		selectedKey = null,
		highlightKey = null,
		highlightResult = null,
		compact = false,
		className = "",
		onChoose,
	} = opts;

	const el = document.createElement("article");
	el.className = `it-card ${compact ? "it-card--compact" : ""} ${className}`.trim();
	el.dataset.face = face;

	if (face === "back" || !card) {
		el.classList.add("it-card--back");
		el.setAttribute("aria-hidden", "true");
		el.innerHTML = `<div class="it-card-back"><img src="${backUrl}" alt="" width="732" height="1181" decoding="async" /></div>`;
		return el;
	}

	const name = cardDisplayName(card);
	const num = String(card.no).padStart(2, "0");
	el.setAttribute("aria-label", `Card ${num}, ${name}`);

	const tableCats = categories.filter((c) => c.slot === "table");
	const tileCats = categories.filter((c) => c.slot === "tile");

	const top = document.createElement("div");
	top.className = "it-card-top";
	const img = document.createElement("img");
	img.className = "it-card-top-img";
	img.src = card.image;
	img.alt = card.alt || `Card ${num}, ${name}`;
	img.width = 732;
	img.height = 1181;
	img.decoding = "async";
	top.appendChild(img);

	// Name, handle and info strip are in the printed photo band. On a short screen that
	// band is cropped above the info strip, so those lines live behind the i button.
	const meta = document.createElement("div");
	meta.className = "it-card-meta";
	meta.hidden = true;
	meta.innerHTML = `
		${card.nickname ? `<p class="it-card-nick">${escapeHtml(card.nickname)}</p>` : ""}
		<p class="it-card-info">Since ${card.swimmingSince} · ${escapeHtml(card.homeWater || "")} · ${escapeHtml(card.swimsIn || "")}</p>
	`;

	const infoBtn = document.createElement("button");
	infoBtn.type = "button";
	infoBtn.className = "it-card-info-btn";
	infoBtn.setAttribute("aria-label", "Show card details");
	infoBtn.textContent = "i";
	infoBtn.hidden = !compact;
	infoBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		const open = meta.hidden;
		meta.hidden = !open;
		fact.hidden = !open;
		infoBtn.setAttribute("aria-expanded", String(open));
	});

	const stats = document.createElement("div");
	stats.className = "it-card-stats";
	stats.setAttribute("role", interactive ? "group" : undefined);

	for (const cat of tableCats) {
		stats.appendChild(
			rowEl(cat, card, {
				interactive,
				selectedKey,
				highlightKey,
				highlightResult,
				onChoose,
			}),
		);
	}

	const tiles = document.createElement("div");
	tiles.className = "it-card-tiles";
	for (const cat of tileCats) {
		tiles.appendChild(
			rowEl(cat, card, {
				interactive,
				selectedKey,
				highlightKey,
				highlightResult,
				onChoose,
				tile: true,
			}),
		);
	}

	const fact = document.createElement("p");
	fact.className = "it-card-fact";
	fact.hidden = compact;
	fact.textContent = card.fact || "";

	const foot = document.createElement("p");
	foot.className = "it-card-foot";
	foot.textContent = "It's never too cold";

	el.append(top, infoBtn, meta, stats, tiles, fact, foot);
	return el;
}

function rowEl(cat, card, opts) {
	const value = card.display[cat.key] ?? "–";
	const lowest = cat.direction === "lower";
	const isHighlight = opts.highlightKey === cat.key;
	const isSelected = opts.selectedKey === cat.key;

	const commonClass = [
		"it-stat",
		opts.tile ? "it-stat--tile" : "",
		isSelected ? "is-selected" : "",
		isHighlight && opts.highlightResult === "win" ? "is-win" : "",
		isHighlight && opts.highlightResult === "lose" ? "is-lose" : "",
		isHighlight && opts.highlightResult === "draw" ? "is-draw" : "",
	]
		.filter(Boolean)
		.join(" ");

	const icon = ICONS[cat.icon] || "•";
	const label = `${escapeHtml(cat.label)}${lowest ? ' <span class="it-lowest">lowest wins</span>' : ""}`;
	const unit = cat.unit ? `<span class="it-unit">${escapeHtml(cat.unit)}</span>` : "";

	if (opts.interactive) {
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = commonClass;
		btn.dataset.category = cat.key;
		btn.innerHTML = `<span class="it-stat-icon" aria-hidden="true">${icon}</span><span class="it-stat-label">${label}</span><span class="it-stat-value">${escapeHtml(String(value))}${unit}</span>`;
		btn.addEventListener("click", () => opts.onChoose?.(cat.key));
		return btn;
	}

	const row = document.createElement("div");
	row.className = commonClass;
	row.dataset.category = cat.key;
	row.innerHTML = `<span class="it-stat-icon" aria-hidden="true">${icon}</span><span class="it-stat-label">${label}</span><span class="it-stat-value">${escapeHtml(String(value))}${unit}</span>`;
	if (isHighlight) {
		const mark = document.createElement("span");
		mark.className = "it-stat-mark";
		mark.setAttribute("aria-hidden", "true");
		mark.textContent =
			opts.highlightResult === "win" ? "✓" : opts.highlightResult === "lose" ? "✗" : "=";
		const value = row.querySelector(".it-stat-value");
		if (value) value.prepend(mark);
		else row.appendChild(mark);
	}
	return row;
}

export function escapeHtml(s) {
	return String(s)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}
