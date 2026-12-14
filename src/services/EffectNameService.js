import SkillData from "../constants/SkillData";

class EffectNameService {
	constructor() {
		this.entries    = new Map();
		this.listeners  = new Set();
		this.storageKey = "ember-effect-name-candidates";

		try {
			const stored = JSON.parse(localStorage.getItem(this.storageKey) || "[]");

			for (const entry of stored) {
				this.entries.set(`${entry.type}:${entry.id}`, entry);
			}
		} catch {
			this.entries.clear();
		}
	}

	subscribe(listener) {
		this.listeners.add(listener);

		const handleStorage = event => {
			if (event.key !== this.storageKey) {
				return;
			}

			this.reloadStorage();
		};

		const handleClear = () => {
			this.reloadStorage();
		};

		window.addEventListener("storage", handleStorage);
		window.addEventListener("ember-effect-name-candidates-clear", handleClear);

		return () => {
			this.listeners.delete(listener);
			window.removeEventListener("storage", handleStorage);
			window.removeEventListener("ember-effect-name-candidates-clear", handleClear);
		};
	}

	reloadStorage() {
		this.entries.clear();

		try {
			const stored = JSON.parse(localStorage.getItem(this.storageKey) || "[]");

			for (const entry of stored) {
				this.entries.set(`${entry.type}:${entry.id}`, entry);
			}
		} catch {
			this.entries.clear();
		}

		this.notify();
	}

	saveStorage() {
		try {
			localStorage.setItem(this.storageKey, JSON.stringify(this.getEntries()));
		} catch {
			// Keep the in-memory collection available if localStorage is unavailable.
		}
	}

	notify() {
		for (const listener of this.listeners) {
			listener();
		}
	}

	registerEffect(effect_id, act_name) {
		this.register("effect", SkillData.Effects, effect_id, act_name);
	}

	registerSkill(skill_id, act_name) {
		this.register("skill", SkillData.oGCDSkills, skill_id, act_name);
	}

	register(type, data_set, id_value, act_name) {
		this.reloadStorage();

		const id        = String(id_value);
		const candidate = String(act_name || "").trim();
		const data      = data_set[id];

		if (!data || !candidate) {
			return;
		}

		const cn = data.locales?.name?.cn;

		if (String(cn || "").trim()) {
			return;
		}

		const key = `${type}:${id}`;

		if (this.entries.has(key)) {
			return;
		}

		this.entries.set(key, {
			type,
			id,
			en  : data.locales?.name?.en || candidate,
			act : candidate,
		});

		this.saveStorage();
		this.notify();
	}

	getEntries() {
		return Array.from(this.entries.values()).sort((a, b) => {
			if (a.type !== b.type) {
				return (a.type < b.type) ? -1 : 1;
			}

			return a.en.localeCompare(b.en);
		});
	}

	clear() {
		this.entries.clear();

		try {
			localStorage.removeItem(this.storageKey);
		} catch {
			// Keep the in-memory collection cleared if localStorage is unavailable.
		}

		window.dispatchEvent(new Event("ember-effect-name-candidates-clear"));
		this.notify();
	}

	collectLogLine(payload) {
		const data = payload?.line;

		if (!Array.isArray(data)) {
			return;
		}

		const event_code = Number(data[0]);

		if (event_code === 21 || event_code === 22) {
			const skill_id = String(parseInt(data[4], 16));

			this.registerSkill(skill_id, data[5]);
		} else if (event_code === 26 || event_code === 30) {
			const effect_id = String(parseInt(data[2], 16));

			this.registerEffect(effect_id, data[3]);
		}
	}
}

export default new EffectNameService();
