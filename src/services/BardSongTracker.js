export const bardKey = "ember.bard.v1";
export const songs = [3559, 114, 116];
export const defaults = {
	enabled    : false, combatOnly : true, missing    : false, clip       : "", gap        : 0,
	cut3559    : 2, cut114     : 11, cut116     : 2, lead3559   : 3, lead114    : 3, lead116    : 3,
};

export function readBard() {
	try {
		return { ...defaults, ...JSON.parse(window.localStorage.getItem(bardKey)) };
	} catch {
		return defaults;
	}
}

export function saveBard(options) {
	window.localStorage.setItem(bardKey, JSON.stringify({ ...options, updated : Date.now() }));
	window.dispatchEvent(new Event(bardKey));
}

export class BardSongTracker {
	constructor() {
		this.reset();
	}

	reset() {
		this.id    = 0;
		this.end   = 0;
		this.stamp = 0;
	}

	handle(data, player) {
		const line = data.line;
		if (data.isImported || !Array.isArray(line) || !player || ![21, 31, 25].includes(Number(line[0])) ||
			Number.parseInt(line[2], 16) !== Number(player)) {
			return;
		}

		const time = Date.parse(line[1]);
		if (!Number.isFinite(time) || time < this.stamp) {
			return;
		}

		let id       = 0;
		let duration = 0;
		switch (Number(line[0])) {
			case 21:
				id = Number.parseInt(line[4], 16);
				if (!songs.includes(id)) {
					return;
				}

				duration = 45000;
				break;
			case 31: {
				// 台服 ACT 量譜：低 16 位是職業，高 16 位是剩餘毫秒。
				const gauge = Number.parseInt(line[3], 16);
				const flags = Number.parseInt(line[5], 16);
				if (gauge % 65536 !== 23 || !Number.isFinite(flags)) {
					return;
				}

				duration = Math.floor(gauge / 65536);
				id       = [0, 114, 116, 3559][Math.floor(flags / 256) % 4];
				if (duration > 45000 || Boolean(duration) !== Boolean(id)) {
					return;
				}

				break;
			}

			default:
				break;
		}

		this.stamp = time;
		this.id    = id;
		this.end   = time + duration;
	}

	snapshot(options, combat, now = Date.now()) {
		const left = Math.max(0, (this.end - now) / 1000);
		const id   = left ? this.id : 0;
		const due  = id ? left <= options["cut" + id] + options["lead" + id] : options.missing;
		return { id, left, warning : due && (!options.combatOnly || combat === true) };
	}
}

const bard = new BardSongTracker();

export default bard;
