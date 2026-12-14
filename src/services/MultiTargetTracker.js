// 實驗功能：與原版 SpellService 完全分開，不修改既有計時或 TTS。
// LogLine 的 ID 是十六進位字串；Redux character_id 為數字。
const parseHex = value => {
	if (typeof value !== "string" || !/^[\da-f]+$/i.test(value)) {
		return null;
	}

	const id = Number.parseInt(value, 16);
	return Number.isSafeInteger(id) && id > 0 && id <= 0xFFFFFFFF ? id : null;
};

// 261 欄位可能缺失，未知不能被當成 false。
const parseTargetable = value => {
	const normalized = String(value).toLowerCase();
	if (normalized === "true" || normalized === "1") {
		return true;
	}

	if (normalized === "false" || normalized === "0") {
		return false;
	}

	return null;
};

export class MultiTargetTracker {
	constructor(now = () => Date.now()) {
		this.now     = now;
		this.enabled = false;
		this.history = [];
		this.clear();
	}

	setEnabled(enabled) {
		this.enabled = Boolean(enabled);
		this.record(enabled ? "啟用追蹤" : "停用追蹤", 0, this.effects.size);
		// 關閉或重新開啟時，不沿用上一場的資料。
		this.clear();
	}

	clear() {
		this.revision  = 0;
		this.hits      = new Map();
		this.request   = null;
		this.nextCheck = 0;
		this.cooldown  = 0;
		this.apiStatus = "等待追蹤目標";
		this.filtered  = 0;
		this.effects   = new Map();
		this.actors    = new Map();
		this.counts    = { gain : 0, lose : 0, death : 0, memory : 0, targetable : 0 };
		this.logs      = {};
		this.inCombat  = null;
	}

	// 僅保存最近 100 次診斷，不記錄玩家姓名、角色 ID 或完整 LogLine。
	record(reason, id, detail) {
		this.history.push([this.now(), reason, id.toString(16).toUpperCase(), detail]);
		if (this.history.length > 100) {
			this.history.shift();
		}
	}

	// 羅波那會把同一效果同步給機制用實體。只採信明確的單體命中，
	// 並從八組動作結果中讀取附加狀態 (0E) 的效果 ID，避免誤擋同時發生的其他狀態。
	rememberHit(line, state) {
		const id = parseHex(line[6]);
		if (!id || !line[1] || parseHex(line[2]) !== Number(state.internal.character_id) || line[46] !== "1") {
			return;
		}

		// 實測木人持續受到本人攻擊時，API 仍回傳 false。只接受本人的單體直接傷害
		// （03 且有非零傷害資料），不把 DoT 跳傷、範圍波及或單純施放當作命中。
		const actor = this.actors.get(id);
		if (id >= 0x40000000 && id < 0x50000000 && (!actor || (!actor.memoryBlocked && actor.present !== false)) && parseHex(line[8]) % 256 === 3 && parseHex(line[9])) {
			// 21 可能早於 26。只要這隻怪的 API 持續回報相同的 false，
			// 切換目標或停手都不代表轉場。第一次查詢前只短暫保留命中。
			this.updateActor(id, { hitUntil : this.now() + 5000, hitConfirmed : Boolean(actor && actor.fromApi && actor.targetable === false && actor.validUntil > this.now()) });
		}

		for (let i = 8; i < 24; i += 2) {
			if ((parseHex(line[i]) % 256) !== 14) {
				continue;
			}

			const effect = Math.floor(parseHex(line[i + 1]) / 65536);
			const token  = [line[1], parseHex(line[2]), effect].join("/");
			this.hits.set(token, id);
			if (this.hits.size > 64) {
				this.hits.delete(this.hits.keys().next().value);
			}

			// 狀態先於技能送達時，只撤回同一批次的新增或刷新。
			for (const [key, row] of this.effects) {
				if (row.token === token && row.targetId !== id) {
					if (row.previous) {
						this.effects.set(key, row.previous);
					} else {
						this.effects.delete(key);
					}

					this.filtered += 1;
					this.record("排除同步狀態", row.targetId, effect);
				}
			}
		}
	}

	remove(key) {
		// 手動移除後，只有新的 26 事件才可以重新建立該列。
		this.effects.delete(key);
	}

	forgetActor(id) {
		for (const [key, effect] of this.effects) {
			if (effect.targetId === id) {
				this.effects.delete(key);
			}
		}

		this.actors.delete(id);
	}

	updateActor(id, patch) {
		if (id === null) {
			return;
		}

		// 快取少量怪物資料，讓第一次上 DoT 時也可能已有 261 狀態。
		// 限制非追蹤怪物的快取量；追蹤中的資料不會被這裡清除。
		if (!this.actors.has(id) && this.actors.size >= 1024) {
			const trackedIds = new Set(Array.from(this.effects.values(), effect => effect.targetId));
			for (const oldId of this.actors.keys()) {
				if (!trackedIds.has(oldId)) {
					this.actors.delete(oldId);
					break;
				}
			}

			if (this.actors.size >= 1024) {
				return;
			}
		}

		const old = this.actors.get(id) || { targetable : null, present : null };
		// 只有明確的可選取性變化才使舊查詢失效。座標等增量資料不影響判斷。
		if (patch.targetable !== undefined) {
			this.revision      += 1;
			patch.revision      = this.revision;
			patch.fromApi       = false;
			patch.hitUntil      = 0;
			patch.hitConfirmed  = false;
			patch.memoryBlocked = patch.targetable === false;
		}

		this.actors.set(id, { revision : this.revision, ...old, ...patch });
	}

	handleMessage(type, data, state) {
		if (!this.enabled || state.internal.mode !== "spells") {
			return;
		}

		if (type === "ChangeZone") {
			// 地圖切換後，實體 ID 不能再當作上一張地圖的同一實體。
			if (Number(data.zoneID) !== Number(state.internal.current_zone_id)) {
				this.clear();
			}

			return;
		}

		if (type === "ChangePrimaryPlayer" || type === "SendCharName") {
			const newId = type === "ChangePrimaryPlayer" ? data.charID : data.msg && data.msg.charID;
			if (Number(newId) !== Number(state.internal.character_id)) {
				this.clear();
			}

			return;
		}

		if (type !== "LogLine" || data.isImported || !Array.isArray(data.line)) {
			return;
		}

		this.handleLog(data.line, state);
	}

	handleLog(line, state) {
		const code = Number(line[0]);
		// 僅統計支援的事件，不保存原始戰鬥內容。34 的名牌開關不能證明目標可攻擊。
		if ([3, 4, 25, 26, 30, 33, 34, 260, 261].includes(code)) {
			this.logs[code] = (this.logs[code] || 0) + 1;
		}

		// 使用原版已確認的團滅代碼。不把普通脫戰當成團滅。
		if (code === 1 || (code === 33 && line[3] === "40000005")) {
			this.clear();
			return;
		}

		if (code === 21) {
			this.rememberHit(line, state);
			return;
		}

		if (code === 34) {
			// 名牌變化只使舊判斷失效，不直接認定可選取或死亡。
			const id = parseHex(line[4]);
			if (Array.from(this.effects.values()).some(row => row.targetId === id)) {
				this.updateActor(id, { targetable : null });
				this.record("名牌變化", id, line[6]);
				this.nextCheck = 0;
			}

			return;
		}

		if (code === 260) {
			// 遊戲戰鬥狀態，而不是 ACT 自身的 encounter 計時狀態。
			this.inCombat = parseTargetable(line[3]);
			// 短暫回戰或狀態不明都會中斷等待，重複的脫戰事件不延後收合。
			if (this.inCombat !== false) {
				for (const effect of this.effects.values()) {
					delete effect.foldAfter;
				}
			}

			return;
		}

		if (code === 25) {
			const id = parseHex(line[2]);
			if (id === null) {
				return;
			}

			if (Array.from(this.effects.values()).some(effect => effect.targetId === id)) {
				this.counts.death += 1;
				this.record("死亡移除", id, 25);
			}

			// 只刪除死亡目標的效果，不影響同名或其他目標。
			this.forgetActor(id);
			return;
		}

		if (code === 3 || code === 4) {
			const id = parseHex(line[2]);
			if (id !== null && id >= 0x40000000 && id < 0x50000000) {
				// 04 只是離開觀測範圍或離場，不代表死亡。
				this.updateActor(id, { present : code === 3, targetable : null });
			}

			return;
		}

		if (code === 261) {
			const id = parseHex(line[3]);
			if (id === null || id < 0x40000000 || id >= 0x50000000) {
				return;
			}

			const change = line[2];
			if (change === "Remove") {
				this.updateActor(id, { present : false, targetable : null });
				return;
			}

			if (change !== "Add" && change !== "Change") {
				return;
			}

			this.counts.memory += 1;
			// Add 可能省略預設值；只有明確提供 IsTargetable 才判定。
			const patch = change === "Add" ? { present : true, targetable : null } : { present : true };
			for (let i = 4; i + 1 < line.length; i += 2) {
				if (line[i] === "IsTargetable") {
					patch.targetable        = parseTargetable(line[i + 1]);
					this.counts.targetable += 1;
				}
			}

			this.updateActor(id, patch);
			return;
		}

		if (code !== 26 && code !== 30) {
			return;
		}

		const sourceId = parseHex(line[5]);
		const targetId = parseHex(line[7]);
		const effectId = parseHex(line[2]);
		// 第一版僅追蹤自己對 NPC 實體施放的效果，避免隊友或自身 Debuff 混入。
		if (sourceId === null || sourceId !== Number(state.internal.character_id) || effectId === null || targetId === null || targetId < 0x40000000 || targetId >= 0x50000000) {
			return;
		}

		const key       = `${sourceId}-${targetId}-${effectId}`;
		const current   = this.effects.get(key);
		const eventTime = Date.parse(line[1]);
		// 舊的移除事件晚到時，不可清掉已經刷新過的效果。
		if (current && eventTime < current.eventTime) {
			return;
		}

		if (code === 30) {
			const old = this.effects.get(key);
			if (old) {
				this.counts.lose += 1;
				this.record("狀態結束", targetId, effectId);
				// 狀態消失不等於怪物死亡：保留該列並顯示 0 秒。
				old.expiresAt = this.now();
				old.eventTime = eventTime;
			}

			return;
		}

		const config      = state.settings.spells_mode;
		const selectedIds = [].concat(config.dots || [], config.debuffs || []).map(String);
		// 只接收使用者原本就設定追蹤的十進位效果 ID。
		if (selectedIds.indexOf(String(effectId)) === -1) {
			return;
		}

		const duration = Number(line[4]);
		if (!Number.isFinite(duration) || duration <= 0) {
			return;
		}

		// 缺少單體結果或屬於 22 範圍技能時，維持每個 26 各自獨立。
		const token = [line[1], sourceId, effectId].join("/");
		const hit   = this.hits.get(token);
		if (hit && hit !== targetId) {
			this.filtered += 1;
			this.record("排除同步狀態", targetId, effectId);
			return;
		}

		this.record(current ? "刷新" : "建立", targetId, effectId);
		this.counts.gain += 1;
		// Map.set 相同 Key 只刷新原資料；新怪物才增加新列。
		this.effects.set(key, {
			key,
			eventTime,
			token,
			// 僅保留一層以處理事件順序，避免刷新時累積歷史鏈。
			previous   : current && { ...current, previous : null },
			sourceId,
			targetId,
			effectId,
			duration,
			targetName : line[8] || "Unknown target",
			effectName : line[3] || String(effectId),
			expiresAt  : this.now() + (duration * 1000),
		});
		// 成功收到效果獲得事件，只能證明目標當時存在，不能證明可選取。
		this.updateActor(targetId, { present : true });
	}

	// 260 只能確認玩家脫戰，不能判定敵人死亡。歸零和脫戰必須同時成立五秒。
	// 收合後不參與查詢與提醒，避免下一場戰鬥又響起；26 重新施加會建立全新的列。
	// 關閉偏好可展開保留的資料，不新增計時器，也不影響 25、團滅與換圖清除。
	foldExpired(enabled) {
		const now = this.now();
		for (const effect of this.effects.values()) {
			if (!enabled) {
				delete effect.folded;
				delete effect.foldAfter;
			} else if (!effect.folded && this.inCombat === false && effect.expiresAt <= now) {
				if (effect.foldAfter === undefined) {
					effect.foldAfter = now + 5000;
				} else if (now >= effect.foldAfter) {
					effect.folded = true;
					this.record("脫戰歸零收合", effect.targetId, effect.effectId);
				}
			}
		}
	}

	// 共用面板的更新時鐘，合併所有已追蹤 ID。無目標時不送請求，
	// 一般每兩秒確認一次，名牌變更可提前確認，但最快每半秒一次。
	checkTargets(api) {
		const now = this.now();
		if (!this.enabled || !this.effects.size || now < this.nextCheck || now < this.cooldown) {
			return;
		}

		if (this.request && now < this.request.deadline) {
			return;
		}

		if (this.request) {
			this.finishCheck(this.request, null);
		}

		if (!api || typeof api.callHandler !== "function") {
			this.apiStatus = "無法使用目標查詢";
			return;
		}

		const ids = [...new Set(Array.from(this.effects.values()).filter(row => !row.folded).map(row => row.targetId))];
		if (!ids.length) {
			return;
		}

		const request  = { deadline : now + 4000, actors : new Map(ids.map(id => [id, this.actors.get(id)])) };
		this.request   = request;
		this.nextCheck = now + 2000;
		this.cooldown  = now + 500;
		try {
			api.callHandler(JSON.stringify({ call : "getCombatants", ids }), result => this.finishCheck(request, result));
		} catch {
			this.finishCheck(request, null);
		}
	}

	finishCheck(request, result) {
		// 換圖、關閉或逾時後的回呼不可污染下一場戰鬥。
		if (this.request !== request) {
			return;
		}

		this.request = null;
		// 回呼有可能在下一次面板更新前抵達，仍必須獨立檢查期限。
		const expired = this.now() >= request.deadline;
		let rows;
		try {
			if (!expired && result) {
				rows = (typeof result === "string" ? JSON.parse(result) : result).combatants;
			}
		} catch {}

		const found = new Map();
		if (Array.isArray(rows)) {
			for (const row of rows) {
				if (row && request.actors.has(row.ID)) {
					found.set(row.ID, parseTargetable(row.IsTargetable));
				}
			}
		}

		const tracked = new Set(Array.from(this.effects.values(), row => row.targetId));
		if (!tracked.size) {
			this.apiStatus = "等待追蹤目標";
			return;
		}

		let known = 0;
		for (const [id, before] of request.actors) {
			const actor = this.actors.get(id);
			if (!tracked.has(id) || !actor || !before || actor.revision !== before.revision || actor.present === false) {
				continue;
			}

			// 261 已提供明確值時，以其後續變更為準，避免固定 false 的 API 覆蓋恢復事件。
			if (!actor.fromApi && typeof actor.targetable === "boolean") {
				continue;
			}

			const value = found.has(id) ? found.get(id) : null;
			if (value === null && !actor.fromApi) {
				continue;
			}

			// 查不到資料只能撤回舊 API 判斷，不能覆寫 261 的明確訊號或刪掉怪物。
			if (value !== null) {
				known += 1;
			}

			if (actor.targetable !== value) {
				this.record("目標查詢", id, value);
			}

			// 只有連續的矛盾回報才能延用命中證據。真實的 true → false、
			// 資料缺失、名牌或 261 變更均會撤銷，避免跨轉場誤報。
			const continuous   = actor.hitConfirmed && actor.validUntil > this.now();
			const hitConfirmed = Boolean(value === false && actor.targetable !== true && (continuous || actor.hitUntil > this.now()));
			if (actor.hitConfirmed !== hitConfirmed && hitConfirmed) {
				this.record("單體命中與查詢矛盾", id, true);
			}

			this.actors.set(id, { ...actor, hitConfirmed, hitUntil : 0, targetable : value, fromApi : true, validUntil : this.now() + 4500 });
		}

		let status = "查無目標";
		if (expired) {
			status = "查詢逾時";
		} else if (!Array.isArray(rows)) {
			status = "查詢失敗";
		} else if (known) {
			status = "已確認 " + known + " / " + tracked.size + " 個目標";
		} else if (found.size) {
			status = Array.from(found.values()).every(value => value === null) ? "缺少可選取欄位" : "等待重新確認";
		}

		if (this.apiStatus !== status) {
			this.apiStatus = status;
			this.record(status, 0, found.size);
		}
	}

	snapshot() {
		const now = this.now();
		return Array.from(this.effects.values()).filter(effect => !effect.folded).map(effect => {
			const actor    = this.actors.get(effect.targetId) || {};
			const reported = actor.fromApi && now >= actor.validUntil ? null : actor.targetable;
			// 只在 API 明確回傳 false 卻有近期命中時採用該目標的命中佐證。未知仍維持靜音。
			const recentHit  = Boolean(actor.fromApi && reported === false && actor.present !== false && actor.hitConfirmed);
			const targetable = recentHit || reported;
			const remaining  = Math.max(0, (effect.expiresAt - now) / 1000);
			let status       = "active";
			// 僅在明確可選取時顯示警告。離場、未知和轉場都不改動絕對到期時間。
			if (targetable === false) {
				status = "paused";
			} else if (targetable !== true) {
				status = "unknown";
			} else if (remaining === 0) {
				status = "expired";
			} else if (remaining <= 5) {
				status = "warning";
			}

			return { ...effect, previous : undefined, remaining, status, recentHit, targetable : targetable === undefined ? null : targetable, present : actor.present };
		});
	}
}

export default new MultiTargetTracker();
