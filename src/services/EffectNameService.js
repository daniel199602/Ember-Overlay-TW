import SkillData from "../constants/SkillData";

// 技能與狀態分屬兩套 ID。狀態的細分類沿用遊戲資料，避免別名改動影響監控。
const lookup = (type, id) => (type === "skill" ? SkillData.oGCDSkills : SkillData.Effects)[id];
const keyOf  = entry => entry.type + ":" + entry.id;
const unique = list => [...new Set(list.filter(Boolean))];
const hex    = value => /^[\da-f]{1,8}$/i.test(value) ? Number.parseInt(value, 16) : 0;

class EffectNameService {
	constructor() {
		this.storageKey = "ember-effect-name-candidates";
		this.toggleKey  = this.storageKey + "-enabled";
		this.listeners  = new Set();
		this.entries    = new Map();
		this.enabled    = true;
		this.reload();
		// Overlay 和設定可能分處兩個視窗。單例在整個頁面存活期間只註冊一次。
		window.addEventListener("storage", event => {
			if ([null, this.storageKey, this.toggleKey].includes(event.key)) {
				this.reload();
			}
		});
	}

	subscribe(listener) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	notify() {
		for (const listener of this.listeners) {
			listener();
		}
	}

	reload(silent = false) {
		try {
			this.enabled = localStorage.getItem(this.toggleKey) !== "false";
			const rows   = JSON.parse(localStorage.getItem(this.storageKey) || "[]");
			const next   = new Map();

			for (const row of rows) {
				// 相容舊版候選表。即使遊戲資料改版移除了 ID，也保留原有紀錄。
				const entry = { other : [], aliases : [], ...row, id : String(row.id) };
				if (!["skill", "effect"].includes(entry.type) || !/^[1-9]\d*$/.test(entry.id) ||
					typeof entry.act !== "string" || typeof entry.en !== "string" ||
					![entry.other, entry.aliases].every(a => Array.isArray(a) && a.every(v => typeof v === "string"))) {
					throw new Error("名稱資料格式錯誤");
				}

				next.set(keyOf(entry), entry);
			}

			this.entries = next;
			this.error   = "";
		} catch {
			this.error = "無法讀取名稱紀錄，已停止寫入以保留原資料。";
		}

		if (!silent || this.error) {
			this.notify();
		}
	}

	save(next, enabled = this.enabled) {
		try {
			if (enabled !== this.enabled) {
				localStorage.setItem(this.toggleKey, String(enabled));
			} else {
				localStorage.setItem(this.storageKey, JSON.stringify([...next.values()]));
			}

			this.entries = next;
			this.enabled = enabled;
			this.error   = "";
		} catch {
			this.error = "名稱未儲存，請檢查本機儲存權限與空間，再重新載入。";
		}

		this.notify();
		return !this.error;
	}

	// 僅在新名稱或手動修改時重新確認儲存內容，避免設定視窗覆蓋剛學到的名稱。
	change(update) {
		this.reload(true);
		if (this.error) {
			return false;
		}

		const next = new Map(this.entries);
		update(next);
		return this.save(next);
	}

	setAliases(key, text) {
		const aliases = unique(text.split(/[,，、\n]/).map(value => value.trim()));
		return this.change(next => {
			const entry = next.get(key) || this.catalog().get(key);
			if (entry && (aliases.length || entry.act)) {
				const { type, id, en, act, other } = entry;
				next.set(key, { type, id, en, act, other, aliases });
			} else {
				next.delete(key);
			}
		});
	}

	// 管理頁開啟時才建立內建索引。瀏覽與搜尋不會將未學習的資料寫進備份。
	catalog() {
		if (!this.index) {
			this.index = new Map();
			for (const [type, source] of [["skill", SkillData.oGCDSkills], ["effect", SkillData.Effects]]) {
				for (const [id, data] of Object.entries(source)) {
					const row = { type, id, en : data.locales.name.en, act : "", aliases : [], other : [] };
					const key = keyOf(row);
					this.index.set(key, { ...row, key, category : data.type || type, jobs : Array.isArray(data.jobs) ? data.jobs : [], cn : data.locales.name.cn || "" });
				}
			}
		}

		return this.index;
	}

	getEntries() {
		return [...this.entries.values()].map(entry => {
			const data = lookup(entry.type, entry.id);
			return { ...entry, key : keyOf(entry), category : data?.type || entry.type, jobs : Array.isArray(data?.jobs) ? data.jobs : [] };
		});
	}

	collectLogLine(payload, player) {
		const line = payload?.line;
		if (!this.enabled || this.error || !Array.isArray(line) || !Number(player)) {
			return;
		}

		const code  = Number(line[0]);
		const skill = code === 21 || code === 22;
		// 26、30 的來源位於第 6 欄，不能用目標或目前選取的怪物推測施放者。
		if ((!skill && code !== 26 && code !== 30) || hex(line[skill ? 2 : 5]) !== Number(player)) {
			return;
		}

		const id   = String(hex(line[skill ? 4 : 2]));
		const type = skill ? "skill" : "effect";
		const data = lookup(type, id);
		const name = line[skill ? 5 : 3];
		const act  = typeof name === "string" ? name.trim() : "";
		const key  = type + ":" + id;
		const old  = this.entries.get(key);

		if (!data || !act || /^(?:unknown|[?？]+|0x[\da-f]+)$/i.test(act) || old?.act === act || old?.other.includes(act)) {
			return;
		}

		this.change(next => {
			const row = next.get(key);
			// 保留第一個遊戲名稱，其他語言仍能搜尋。自訂別名不受後續事件影響。
			const other = unique([...(row?.other || []), act]).filter(value => value !== (row?.act || act));
			next.set(key, { type, id, act : row?.act || act, en : data.locales.name.en, other, aliases : row?.aliases || [] });
		});
	}

	// 僅擴充設定選單。原版會依英文名去重，已學到的同名狀態需補回實際 ID。
	options(category, options) {
		const type = category === "skill" ? "skill" : "effect";
		const byId = new Map(options.map(option => [String(option.value), option]));
		for (const row of this.entries.values()) {
			if (type === "effect" && row.type === type && lookup(type, row.id)?.type === category && !byId.has(row.id)) {
				byId.set(row.id, { key : row.id, value : row.id, text : row.en });
			}
		}

		return [...byId.values()].map(option => {
			const id    = option.value;
			const row   = this.entries.get(type + ":" + id);
			const names = lookup(type, id)?.locales.name;
			const label = unique([row?.aliases[0], row?.act, option.text]).join(" · ");
			const terms = unique([label, names?.en, names?.cn, ...(row?.other || []), ...(row?.aliases || []), id]);
			return { ...option, text : label, "data-terms" : terms.join(" ").toLowerCase() };
		});
	}
}

export default new EffectNameService();
