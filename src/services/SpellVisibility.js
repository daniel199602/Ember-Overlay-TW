// 只讀取遊戲的戰鬥狀態。ACT 的遭遇結算時間、傷害與目前目標都不能代表進脫戰。
// 即使 Debuff 監控未啟用，也要保留掛載技能視窗前最近一次確認的狀態。
class CombatSignal {
	constructor() {
		this.current   = null;
		this.listeners = new Set();
	}

	read(data) {
		if (data.isImported || !Array.isArray(data.line) || Number(data.line[0]) !== 260) {
			return;
		}

		const flag = String(data.line[3]).toLowerCase();
		if (!["0", "1", "true", "false"].includes(flag)) {
			return;
		}

		const active = flag === "1" || flag === "true";
		if (this.current !== active) {
			this.current = active;
			for (const listener of this.listeners) {
				listener(active);
			}
		}
	}

	subscribe(listener) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}
}

export const combatSignal = new CombatSignal();

// 每個技能視窗只有一個延遲計時器。手動操作後等下一次真正的進脫戰才接管，
// 避免重複的 260 事件把玩家正在檢查的畫面收起來。
export class SpellVisibility {
	constructor(onChange) {
		this.onChange    = onChange;
		this.unsubscribe = combatSignal.subscribe(active => this.sync(active));
	}

	configure(autoOpen, autoClose, delay, editing) {
		this.autoOpen  = autoOpen;
		this.autoClose = autoClose;
		this.delay     = Math.max(0, Math.min(60, Number(delay) || 0));
		this.editing   = editing;
		this.sync(combatSignal.current, true);
	}

	sync(active, initial = false) {
		clearTimeout(this.timer);
		if (this.editing || (initial && !this.autoClose)) {
			this.onChange(false);
		} else if (active === true) {
			if (this.autoOpen || initial) {
				this.onChange(false);
			}
		} else if (this.autoClose) {
			// 初次載入尚未收到 260 時只決定初始外觀，不推定遊戲已脫戰。
			if (initial || !this.delay) {
				this.onChange(true);
			} else {
				this.timer = setTimeout(() => this.onChange(true), this.delay * 1000);
			}
		}
	}

	manual(minimized) {
		clearTimeout(this.timer);
		this.onChange(minimized);
	}

	dispose() {
		clearTimeout(this.timer);
		this.unsubscribe();
	}
}
