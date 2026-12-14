// 備份只收錄固定欄位，不複製其他網站資料、同步指令、診斷紀錄、角色 ID 或遷移歷史。
// 音檔以原始位元組編碼；同名檔案仍依 ID 區分，空字串代表明確關閉或改用語音。
const format = "Ember-Overlay-TW";
export const previousKey = "ember.tw.beforeRestore.v1";
export const maxBytes = 128 * 1024 * 1024;

function check(ok, message = "備份格式不完整或資料類型錯誤。") {
	if (!ok) {
		throw new Error(message);
	}
}

function object(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

// 還原後會交給原版設定合併器，先拒絕不安全的屬性與不合理的巢狀深度。
function inspect(value, depth = 0) {
	check(depth < 40);
	if (value && typeof value === "object") {
		for (const key of Object.keys(value)) {
			check(!["__proto__", "prototype", "constructor"].includes(key));
			inspect(value[key], depth + 1);
		}
	}
}

async function checksum(text) {
	check(window.crypto && window.crypto.subtle, "請使用 HTTPS 或 127.0.0.1 的安全環境。");
	const bytes = new TextEncoder().encode(text);
	check(bytes.length <= maxBytes, "備份超過 128 MiB。");
	const hash = await window.crypto.subtle.digest("SHA-256", bytes);
	return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

function encode(file) {
	return new Promise((resolve, reject) => {
		const reader   = new FileReader();
		reader.onload  = () => resolve(reader.result.split(",")[1]);
		reader.onerror = () => reject(new Error("無法讀取音檔。"));
		reader.readAsDataURL(file);
	});
}

// 驗證資料結構與音效引用後才提供預覽，此階段完全不寫入目的端。
function validate(data) {
	inspect(data);
	check(object(data) && data.format === format && data.version === 1, "不支援的備份版本，請使用完整備份檔。");
	const { settings, display, names, clips, cooldowns, effects } = data;
	check(typeof data.created === "string" && Number.isFinite(Date.parse(data.created)));
	check(object(settings) && object(display) && Array.isArray(names) && Array.isArray(clips));
	for (const key of ["interface", "spells_mode", "custom", "tts", "discord", "table_settings", "table_columns", "sort_columns", "detail_data", "intrinsic"]) {
		check(object(settings[key]));
	}

	check(typeof settings.custom.css === "string" && !settings.discord.url);
	const mode = settings.spells_mode;
	for (const key of ["spells", "effects", "dots", "debuffs", "party_spells", "party_effects", "party_dots", "party_debuffs"]) {
		check(Array.isArray(mode[key]));
	}

	// 保護輸入型別，避免無效版面或字串被誤當成布林值而啟用追蹤。
	if (display.layout !== undefined) {
		check(["inherit", "normal", "compact", "icon"].includes(display.layout));
	}

	for (const key of ["enabled", "debug", "muted", "pulse", "hideSingle", "hideAbsent", "foldExpired"]) {
		check(display[key] === undefined || typeof display[key] === "boolean");
	}

	for (const key of ["size", "scale", "gap", "power"]) {
		check(display[key] === undefined || Number.isFinite(display[key]));
	}

	check(object(mode.ui) && object(mode.ui.sections) && object(mode.designer));
	// 舊備份只有 act，新版另存其他語言與手動別名。
	check(data.learnNames === undefined || typeof data.learnNames === "boolean");
	check(names.every(entry => object(entry) && ["skill", "effect"].includes(entry.type) &&
		/^[1-9]\d*$/.test(String(entry.id)) && typeof entry.en === "string" && typeof entry.act === "string" &&
		[entry.other, entry.aliases].every(list => list === undefined || (Array.isArray(list) && list.every(item => typeof item === "string")))));
	const ids = new Set();
	for (const clip of clips) {
		check(object(clip) && typeof clip.id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(clip.id) && !ids.has(clip.id), "音檔識別碼無效或重複。");
		ids.add(clip.id);
		check(typeof clip.name === "string" && /\.(mp3|wav|ogg|m4a)$/i.test(clip.name));
		check(typeof clip.type === "string" && (!clip.type || /^(audio\/|application\/ogg$)/i.test(clip.type)));
		check(Number.isFinite(clip.volume) && clip.volume >= 0 && clip.volume <= 100);
		check(typeof clip.data === "string" && clip.data.length > 0 && clip.data.length % 4 === 0);
	}

	if (data.bard !== undefined) {
		const bard = data.bard;
		check(object(bard));
		for (const [key, value] of Object.entries(bard)) {
			if (["enabled", "combatOnly", "missing"].includes(key)) {
				check(typeof value === "boolean");
			} else if (key === "clip") {
				check(value === "" || ids.has(value));
			} else if (key === "updated") {
				check(Number.isFinite(value));
			} else {
				check(/^(gap|(cut|lead)(3559|114|116))$/.test(key) && Number.isInteger(value) && value >= 0 && value <= 45);
			}
		}
	}

	for (const choices of [cooldowns, effects]) {
		check(object(choices));
		for (const id of Object.values(choices)) {
			check(id === "" || ids.has(id), "音效配對指向不存在的音檔，請先在自訂音效庫重新選擇。");
		}
	}

	return data;
}

export async function pack(data) {
	validate(data);
	const payload = JSON.stringify(data);
	const text    = JSON.stringify({ checksum : await checksum(payload), data });
	check(new Blob([text]).size <= maxBytes, "備份超過 128 MiB。");
	return text;
}

export async function unpack(text) {
	check(typeof text === "string" && text.length <= maxBytes, "備份超過 128 MiB。");
	let envelope;
	try {
		envelope = JSON.parse(text);
	} catch {
		throw new Error("讀取失敗，請選擇完整備份 JSON 或貼上完整備份文字。");
	}

	check(object(envelope) && object(envelope.data) && typeof envelope.checksum === "string", "這不是完整備份檔，原版匯出碼請使用原版匯入功能。");
	check(await checksum(JSON.stringify(envelope.data)) === envelope.checksum, "備份校驗失敗，檔案可能已損壞。");
	const data = validate(envelope.data);
	for (const clip of data.clips) {
		check(atob(clip.data).length > 0);
	}

	return data;
}

// 音檔循序讀寫，限制同時解碼的記憶體，避免寫入失敗後仍有其他請求覆蓋回復資料。
/* eslint-disable no-await-in-loop */
// 透過注入的儲存介面測試還原失敗，不接觸玩家資料。各來源使用自己的設定快取。
export async function snapshot(env) {
	// 使用已持久化的設定；Redux 可能已複製 Settings，初始模組實例會過時。
	const saved    = await env.cache.getItem("settings_cache");
	const settings = JSON.parse(saved || JSON.stringify(env.settings.settings));
	delete settings.discord.url;
	const clips = [];
	let total   = 0;
	for (const key of await env.library.keys()) {
		const clip = await env.library.getItem(key);
		check(clip && clip.id === key && clip.file instanceof Blob, "音效庫正在變更或音檔無法讀取，請重試。");
		total += clip.file.size;
		check(total * 4 / 3 <= maxBytes, "音檔編碼後超過 128 MiB。");
		clips.push({ id : key, name : clip.name, volume : clip.volume, type : clip.file.type, data : await encode(clip.file) });
	}

	return {
		format,
		version    : 1,
		created    : new Date().toISOString(),
		settings,
		clips,
		bard       : env.keys.bard ? JSON.parse(env.storage.getItem(env.keys.bard) || "{}") : undefined,
		display    : JSON.parse(env.storage.getItem(env.keys.display) || "{}"),
		learnNames : env.storage.getItem(env.keys.names + "-enabled") !== "false",
		names      : JSON.parse(env.storage.getItem(env.keys.names) || "[]"),
		cooldowns  : env.readCooldowns(),
		effects    : env.readEffects(),
	};
}

function decode(clip) {
	const raw   = atob(clip.data);
	const bytes = new Uint8Array(raw.length);
	for (let i = 0; i < raw.length; i++) {
		bytes[i] = raw.charCodeAt(i);
	}

	return { id : clip.id, name : clip.name, volume : clip.volume, file : new Blob([bytes], { type : clip.type }) };
}

async function apply(env, data, webhook) {
	const { storage, keys, library, cache } = env;
	const current                           = await library.keys();
	const keep                              = new Set();
	for (const clip of data.clips) {
		await library.setItem(clip.id, decode(clip));
		keep.add(clip.id);
	}

	// 不清空整個資料庫。新音檔成功寫入後，才移除目的端多出的音檔。
	for (const key of current) {
		if (!keep.has(key)) {
			await library.removeItem(key);
		}
	}

	storage.setItem(keys.cooldowns, JSON.stringify(data.cooldowns));
	storage.setItem(keys.effects, JSON.stringify({ sounds : data.effects, updated : Date.now() }));
	storage.setItem(keys.names + "-enabled", String(data.learnNames !== false));
	storage.setItem(keys.names, JSON.stringify(data.names));
	if (keys.bard) {
		storage.setItem(keys.bard, JSON.stringify(data.bard || {}));
	}

	storage.setItem(keys.display, JSON.stringify(data.display));
	const settings = { ...data.settings, discord : { ...data.settings.discord, url : webhook } };
	await cache.setItem("settings_cache", JSON.stringify(settings));
	await env.settings.loadSettings();
}

// IndexedDB 與 localStorage 無共用交易。先持久保存完整回復點，失敗時嘗試還原。
// 載入前一版時也先讀完原檔，讓使用者能反向撤銷這次操作。
export async function restore(env, text) {
	const incoming = await unpack(text);
	const before   = await snapshot(env);
	const backup   = await pack(before);
	const stored   = await env.cache.getItem("settings_cache");
	const webhook  = (stored ? JSON.parse(stored) : env.settings.settings).discord.url || "";
	await env.cache.setItem(previousKey, backup);
	try {
		await apply(env, incoming, webhook);
	} catch {
		try {
			await apply(env, before, webhook);
		} catch {
			throw new Error("還原中斷，部分資料未復原。請先下載「還原前備份」，不要再次匯入。");
		}

		throw new Error("還原失敗，已復原原有資料。請檢查儲存空間。");
	}
}
