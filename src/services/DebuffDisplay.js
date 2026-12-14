// 僅儲存顯示偏好；戰鬥中的 ID、剩餘秒數與編號都不跨場保存。
export const displayKey = "ember.multitarget.display.v1";
export const defaults = {
	enabled     : false,
	layout      : "normal",
	scale       : 100,
	size        : 44,
	gap         : 18,
	power       : 90,
	pulse       : true,
	hideSingle  : true,
	hideAbsent  : true,
	foldExpired : true,
	remove      : "hover",
	warn        : "#ffcf45",
	urgent      : "#ff862d",
	expired     : "#ff384d",
	muted       : false,
	debug       : false,
};

export function readDisplay() {
	try {
		return { ...defaults, ...JSON.parse(window.localStorage.getItem(displayKey) || "{}") };
	} catch {
		return { ...defaults };
	}
}

// 原版只略過個人的狀態列；保留所有技能、增益以及隊友資訊，不能改到 Redux 原物件。
export function cooldownRows(spells) {
	const result = {};
	for (const [key, spell] of Object.entries(spells)) {
		if (spell.party || !["dot", "debuff"].includes(spell.subtype)) {
			result[key] = spell;
		}
	}

	return result;
}

// 每個目標的順序與同名編號只在首次出現時指定。另一隻死亡後不重排存活者。
// 同名群組全數移除再從 ① 開始，避免長時間運作累積已死亡的目標。
export class TargetGroups {
	constructor() {
		this.entries = new Map();
		this.names   = new Map();
	}

	update(rows) {
		const active = new Set(rows.map(row => row.targetId));
		for (const [id, entry] of this.entries) {
			if (!active.has(id)) {
				this.entries.delete(id);
				entry.series.live -= 1;
				if (!entry.series.live) {
					this.names.delete(entry.name);
				}
			} else {
				entry.rows = [];
			}
		}

		for (const row of rows) {
			const { targetId : id, targetName : name } = row;
			if (!this.entries.has(id)) {
				const series = this.names.get(name) || { live : 0, next : 0 };
				series.live += 1;
				series.next += 1;
				this.names.set(name, series);
				this.entries.set(id, { id, name, series, number : series.next, rows : [] });
			}

			this.entries.get(id).rows.push(row);
		}

		return Array.from(this.entries.values(), entry => {
			const number = entry.number <= 20 ? String.fromCodePoint(0x245F + entry.number) : "#" + entry.number;
			const label  = entry.series.next > 1 ? entry.name + " " + number : entry.name;
			return { id : entry.id, label, rows : entry.rows };
		});
	}
}

export function warningLevel(row) {
	if (row.status === "unknown" || row.status === "paused" || row.present === false) {
		return "idle";
	}

	if (row.remaining <= 0) {
		return "expired";
	}

	if (row.remaining <= 3) {
		return "urgent";
	}

	return row.remaining <= 5 ? "warn" : "normal";
}
