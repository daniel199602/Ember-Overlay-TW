// 設定視窗與追蹤面板共用選擇。只保存音效 ID，音檔仍留在原有 IndexedDB。
export const alarmKey = "ember.multitarget.alarm.v1";

// 使用十進位效果 ID，跨語系、跨怪物與重載後仍套用相同選擇。
export const effectKey = "ember.multitarget.effects.v1";

export const soundsKey = "ember.multitarget.sounds.v2";

// 第一次使用新版時，把舊的共用選擇套用至原先勾選的每個效果；保留舊資料。
export function readEffectSounds() {
	const saved = window.localStorage.getItem(soundsKey);
	if (saved) {
		return JSON.parse(saved).sounds;
	}

	const sounds = {};
	const clip   = (window.localStorage.getItem(alarmKey) || "").split("/")[0];
	if (clip) {
		for (const id of JSON.parse(window.localStorage.getItem(effectKey) || "[]")) {
			sounds[id] = clip;
		}
	}

	return sounds;
}

// 只載入目前追蹤的效果。個別不提醒（空字串）優先於共用音效。
export function resolveEffectSounds(sounds, ids) {
	const result = {};
	for (const id of ids) {
		const clip = Object.prototype.hasOwnProperty.call(sounds, id) ? sounds[id] : sounds.default;
		if (clip) {
			result[id] = clip;
		}
	}

	return result;
}

// 每個面板只有一個音訊來源，沿用面板原本的 250ms 更新，不另外建立計時器。
export default class MultiTargetAlarm {
	constructor() {
		this.effects = new Map();
		this.muted   = false;
		this.error   = "";
		this.version = 0;
	}

	// 切換、刪除或修改音量時重新讀取。較舊的非同步回覆不可蓋過新選擇。
	async load(library, sounds) {
		this.reset();
		const version = this.version;
		const clips   = new Map();
		await Promise.all([...new Set(Object.values(sounds))].map(async id => {
			try {
				const clip = await library.getItem(id);
				if (clip) {
					clips.set(id, clip);
				}
			} catch {}
		}));

		if (version !== this.version) {
			return;
		}

		for (const [effect, id] of Object.entries(sounds)) {
			if (clips.has(id)) {
				this.effects.set(Number(effect), clips.get(id));
			} else {
				this.warning = "部分音效無法載入，請重新選擇";
			}
		}
	}

	reset() {
		this.effects.clear();
		this.warning  = "";
		this.last     = null;
		this.version += 1;
		this.stop();
		this.clip  = null;
		this.error = "";
	}

	stop() {
		if (this.audio) {
			this.audio.onerror = null;
			this.audio.onended = null;
			this.audio.pause();
			this.audio = null;
		}

		if (this.url) {
			URL.revokeObjectURL(this.url);
			this.url = null;
		}
	}

	// 相同音檔只排一次。多種音檔輪流播，避免長時間只聽到第一種或同時疊音。
	update(rows, inCombat) {
		const needed = new Set();
		for (const row of rows) {
			if (this.effects.has(row.effectId) && row.present !== false && row.targetable === true &&
				(row.status === "warning" || row.status === "expired")) {
				needed.add(this.effects.get(row.effectId));
			}
		}

		if (!needed.size || this.muted || inCombat === false) {
			this.stop();
			this.clip = null;
			this.last = null;
			return;
		}

		if (this.audio && needed.has(this.clip)) {
			this.audio.loop = needed.size === 1;
			return;
		}

		this.stop();
		if (this.error) {
			return;
		}

		const queue = [...needed];
		this.clip   = queue[(queue.indexOf(this.last) + 1) % queue.length];

		// 瀏覽器可能拒絕自動播放。失敗後等待使用者重試，避免每幀彈錯或持續配置資源。
		const fail = () => {
			this.stop();
			this.error = "無法播放，請確認音檔與播放權限";
		};

		try {
			const audio   = new Audio();
			this.audio    = audio;
			this.url      = URL.createObjectURL(this.clip.file);
			audio.loop    = needed.size === 1;
			audio.onended = () => {
				this.last = this.clip;
				this.stop();
			};

			audio.volume  = this.clip.volume / 100;
			audio.onerror = () => {
				if (this.audio === audio) {
					fail();
				}
			};

			audio.src     = this.url;
			const pending = audio.play();
			if (pending) {
				pending.catch(() => {
					if (this.audio === audio) {
						fail();
					}
				});
			}
		} catch {
			fail();
		}
	}
}
