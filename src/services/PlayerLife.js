// 只控制本人歌曲與多目標音訊。死亡期間仍由各追蹤器正常處理事件。
class PlayerLife {
	constructor() {
		this.listeners = new Set();
		this.reset();
	}

	reset() {
		this.dead = false;
		this.last = 0;
	}

	onDeath(stop) {
		this.listeners.add(stop);
		return () => this.listeners.delete(stop);
	}

	read(data, player) {
		const line = data.line;
		if (!player || data.isImported || !Array.isArray(line)) {
			return;
		}

		const code = Number(line[0]);
		if (![25, 37, 38, 39].includes(code) || Number.parseInt(line[2], 16) !== Number(player)) {
			return;
		}

		// 37、38 的 HP 在序號或狀態欄之後。39 則緊接在姓名後面。
		const hp   = code === 25 ? "0" : line[code === 39 ? 4 : 5];
		const time = Date.parse(line[1]);
		if (!/^\d+$/.test(String(hp)) || !Number.isFinite(time) || time < this.last) {
			return;
		}

		this.last  = time;
		const dead = Number(hp) === 0;
		if (dead !== this.dead) {
			this.dead = dead;
			if (dead) {
				for (const stop of this.listeners) {
					stop();
				}
			}
		}
	}
}

export default new PlayerLife();
