import library from "./SoundStore";

// 此對照表只適用於個人技能冷卻。default 為共用音效，空字串表示保留原版語音。
// 未指定的技能跟隨共用設定，不更動 Redux、隊友語音或多目標循環提醒。
export const cooldownKey = "ember.cooldown.sounds.v1";

export function readCooldownSounds() {
	const data = JSON.parse(window.localStorage.getItem(cooldownKey) || "{}");
	return data && typeof data === "object" && !Array.isArray(data) ? data : {};
}

class CooldownSound {
	active = new Set();
	generation = 0;

	// 僅在原版判定需要播報的當下讀取，設定視窗變更後下一次冷卻即生效。
	notify(id, speak) {
		let selected;
		try {
			const choices = readCooldownSounds();
			selected      = Object.prototype.hasOwnProperty.call(choices, id) ? choices[id] : choices.default;
		} catch {}

		if (!selected) {
			speak();
			return;
		}

		this.play(selected, speak);
	}

	async play(selected, speak) {
		const generation = this.generation;
		let audio;
		let url;
		let finished     = false;
		let started      = false;

		// Error 事件與 play() 拒絕可能一起抵達。只釋放一次，且僅在尚未出聲時退回 TTS。
		const finish = failed => {
			if (finished) {
				return;
			}

			finished = true;
			this.active.delete(finish);
			if (audio) {
				audio.onerror   = null;
				audio.onended   = null;
				audio.onplaying = null;
				audio.pause();
			}

			if (url) {
				URL.revokeObjectURL(url);
			}

			if (failed && !started && generation === this.generation) {
				speak();
			}
		};

		try {
			const clip = await library.getItem(selected);
			if (generation !== this.generation) {
				return;
			}

			if (!clip) {
				finish(true);
				return;
			}

			audio = new Audio();
			url   = URL.createObjectURL(clip.file);
			this.active.add(finish);
			audio.loop      = false;
			audio.volume    = clip.volume / 100;
			audio.onplaying = () => {
				started = true;
			};

			audio.onended = () => finish(false);
			audio.onerror = () => finish(true);
			audio.src     = url;
			await audio.play();
			started = true;
		} catch {
			finish(true);
		}
	}

	// 面板卸載或重設時，同時取消播放中與仍在等候 IndexedDB 的提醒。
	stop() {
		this.generation += 1;
		for (const finish of this.active) {
			finish(false);
		}
	}
}

export default new CooldownSound();
