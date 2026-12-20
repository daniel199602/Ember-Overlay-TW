import bard from "../services/BardSongTracker";
import playerLife from "../services/PlayerLife";
import { combatSignal } from "../services/SpellVisibility";
import EffectNameService from "../services/EffectNameService";
import store from "../redux/store/index";
import { parseGameData, parseEnmity, parseAggroList, parseParty, parseLogLine, updateState } from "../redux/actions/index";
import Constants from "../constants";
import tracker from "../services/MultiTargetTracker";

class MessageProcessor {
	processMessage(e) {
		let data = e;
		let type = false;

		if (typeof data !== "object" || (data !== null && data.data)) {
			try {
				data = JSON.parse(e.data);
			} catch {}
		}

		if (typeof data !== "object" || data === null) {
			if (data) {
				try {
					data = JSON.parse(data);

					if (data.combatants) {
						type = "GetCombatants";
					}
				} catch {}
			}

			if (!type) {
				return;
			}
		}

		type = type || data.msgtype || data.type;

		if (
			[
				"onOverlayDataUpdate",
				"SendCharName",
				"CombatData",
				"EnmityAggroList",
				"EnmityTargetData",
				"ChangePrimaryPlayer",
				"PartyChanged",
				"LogLine",
				"GetCombatants",
				"ChangeZone",
			].indexOf(type) === -1
		) {
			return;
		}

		// 260 在原版白名單外，先讀取狀態，不增加 Redux 或 TTS 的事件量。
		if (type === "LogLine") {
			combatSignal.read(data);
			const player = store.getState().internal.character_id;
			playerLife.read(data, player);
			bard.handle(data, player);
		}

		// 25、261 等事件不在原版 LogLine 白名單內。旁路讀取，避免額外 dispatch 或改動 TTS。
		if (tracker.enabled) {
			try {
				tracker.handleMessage(type, data, store.getState());
			} catch (error) {
				tracker.setEnabled(false);
				console.warn("多目標追蹤已停用", error);
			}
		}

		let state_data;

		switch (type) {
			case "onOverlayDataUpdate":
			case "CombatData":
				const detail = (type === "onOverlayDataUpdate") ? data.detail : data.msg || data;

				store.dispatch(parseGameData(detail));
				break;

			case "EnmityAggroList":
				if (data.AggroList && !data.AggroList.length) {
					break;
				}

				store.dispatch(parseAggroList(data));
				break;

			case "EnmityTargetData":
				if (!data.Entries || !data.Entries.length) {
					break;
				}

				store.dispatch(parseEnmity(data));
				break;

			case "ChangePrimaryPlayer":
			case "SendCharName":
				if (Number(type === "ChangePrimaryPlayer" ? data.charID : data.msg.charID) !== Number(store.getState().internal.character_id)) {
					playerLife.reset();
					bard.reset();
				}

				state_data = {
					key : [
						"internal.character_name",
						"internal.character_id",
					],
					value : [
						(type === "ChangePrimaryPlayer") ? data.charName : data.msg.charName,
						(type === "ChangePrimaryPlayer") ? data.charID : data.msg.charID,
					],
				};

				store.dispatch(updateState(state_data));
				break;

			case "ChangeZone":
				bard.reset();
				state_data = {
					key   : "internal.current_zone_id",
					value : data.zoneID,
				};

				store.dispatch(updateState(state_data));
				break;

			case "GetCombatants":
				const char_id = store.getState().internal.character_id;

				for (const combatant of data.combatants) {
					if (char_id === combatant.ID) {
						const job = Constants.GameJobsID[combatant.Job];

						if (!job) {
							break;
						}

						state_data = {
							key : [
								"internal.character_job",
								"internal.character_level",
							],
							value : [
								job.abbreviation,
								combatant.Level,
							],
						};

						if (job.abbreviation !== "BRD") {
							bard.reset();
						}

						store.dispatch(updateState(state_data));
						break;
					}
				}

				break;

			case "PartyChanged":
				store.dispatch(parseParty(data));
				break;

			case "LogLine":
				const allowed_codes = [1, 3, 21, 22, 26, 30, 33, 37, 39];

				if (allowed_codes.indexOf(Number(data.line[0])) === -1) {
					break;
				}

				// 名稱學習或設定視窗發生例外時，原本的技能計時及 TTS 仍須收到事件。
				try {
					EffectNameService.collectLogLine(data, store.getState().internal.character_id);
				} catch (error) {
					console.warn("無法學習技能名稱", error);
				}

				store.dispatch(parseLogLine(data));
				break;

			default:
				break;
		}
	}
}

export default new MessageProcessor();
