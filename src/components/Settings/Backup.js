import t, { formatTime } from "../../services/ExtraSettingsText";
import names from "../../services/EffectNameService";
import React from "react";
import { Container, Segment, Button, Message } from "semantic-ui-react";
import cache from "localforage";
import store from "../../redux/store";
import library from "../../services/SoundStore";
import { cooldownKey, readCooldownSounds } from "../../services/CooldownSound";
import { soundsKey, readEffectSounds } from "../../services/MultiTargetAlarm";
import { bardKey } from "../../services/BardSongTracker";
import { displayKey } from "../../services/DebuffDisplay";
import { snapshot, pack, unpack, restore, maxBytes, previousKey } from "../../services/FullBackup";

// 僅使用目前設定視窗所屬的來源。檔案由使用者自行搬移，不經網路傳輸。
function environment() {
	return {
		settings      : store.getState().settings_data,
		library,
		cache,
		storage       : window.localStorage,
		readCooldowns : readCooldownSounds,
		readEffects   : readEffectSounds,
		keys          : { bard : bardKey, cooldowns : cooldownKey, effects : soundsKey, display : displayKey, names : names.storageKey },
	};
}

function Summary({ data }) {
	const mode = data.settings.spells_mode;
	return <div>
		<p>{t("備份時間 ·")} {formatTime(data.created)}</p>
		<p>{t("個人技能")} {mode.spells.length} · DoT／Debuff {mode.dots.length + mode.debuffs.length} {t("· 技能名稱與別名")} {data.names.length} {t("· 音檔")} {data.clips.length}</p>
		{data.clips.length > 0 && <details><summary>{t("查看音檔與音量")}</summary>
			{data.clips.map(clip => <div key={clip.id} style={{ overflowWrap : "anywhere" }}>{clip.name} · {clip.volume}%</div>)}
		</details>}
	</div>;
}

// 先使用瀏覽器的剪貼簿介面。若 ACT 內嵌瀏覽器沒有提供或拒絕寫入，
// 改用選取範圍複製。兩者都失敗才顯示文字框，直接保留全選狀態。
class CopyBackup extends React.Component {
	state = { status : "ready" };
	field = React.createRef();

	componentWillUnmount() {
		this.disposed = true;
	}

	copy = async () => {
		if (this.state.status === "pending") {
			return;
		}

		this.setState({ status : "pending" });
		let copied = false;
		try {
			if (navigator.clipboard && navigator.clipboard.writeText) {
				await navigator.clipboard.writeText(this.props.text);
				copied = true;
			}
		} catch {
			// 部分內嵌瀏覽器有提供介面，但沒有自動寫入權限。
		}

		if (this.disposed) {
			return;
		}

		if (!copied) {
			const field = this.field.current;
			field.value = this.props.text;
			field.focus();
			field.select();
			try {
				copied = document.execCommand("copy") === true;
			} catch {
				copied = false;
			}

			if (copied) {
				field.blur();
				field.value = "";
			}
		}

		this.setState({ status : copied ? "done" : "manual" }, () => {
			if (!copied && this.field.current) {
				this.field.current.focus();
				this.field.current.select();
			}
		});
	};

	render() {
		const { status } = this.state;
		const manual     = status === "manual";
		const style      = manual ? { width : "100%", color : "#172536", userSelect : "text" } : { position : "fixed", top : 0, left : "-9999px", opacity : 0, userSelect : "text" };
		return <div>
			<Button primary disabled={status === "pending"} onClick={this.copy}>{status === "pending" ? t("複製中…") : t("一鍵複製完整備份")}</Button>
			{status === "done" && <Message positive role='status'>{t("已複製完整備份。到新網址的「完整備份與還原」貼上文字，或貼到文字檔保存。")}</Message>}
			{manual && <Message warning role='alert'>{t("瀏覽器不允許自動複製。已選取下方全部文字，請按 Ctrl+C。")}</Message>}
			<textarea ref={this.field} readOnly tabIndex={manual ? 0 : -1} aria-hidden={!manual} aria-label={t("完整備份內容")} rows={3} style={style} onClick={event => event.target.select()}/>
		</div>;
	}
}

export default class Backup extends React.Component {
	state = { busy : false, error : "", note : "", result : null, confirmed : false, previous : false };
	input = React.createRef();
	paste = React.createRef();

	componentDidMount() {
		this.active = true;
		cache.keys().then(keys => this.update({ previous : keys.includes(previousKey) })).catch(() => this.update({ error : "無法讀取本機備份。" }));
	}

	componentWillUnmount() {
		this.active = false;
	}

	update(patch) {
		if (this.active) {
			this.setState(patch);
		}
	}

	async run(task) {
		if (this.running) {
			return;
		}

		this.running = true;
		this.update({ busy : true, error : "", note : "", confirmed : false, result : null });
		try {
			await task();
		} catch (error) {
			this.update({ error : error.message || "操作失敗，請檢查檔案及儲存權限。" });
		} finally {
			this.running = false;
			this.update({ busy : false });
		}
	}

	async preview(text, importing) {
		const data = await unpack(text);
		this.update({ result : { text, data, importing } });
	}

	choose = event => {
		const file         = event.target.files[0];
		event.target.value = "";
		if (file) {
			this.run(async () => {
				if (file.size > maxBytes) {
					throw new Error("檔案超過 128 MiB。");
				}

				await this.preview(await file.text(), true);
			});
		}
	};

	apply = () => {
		const { confirmed, result } = this.state;
		if (!confirmed || !result || !result.importing) {
			return;
		}

		this.run(async () => {
			try {
				await restore(environment(), result.text);
				names.reload();
			} finally {
				cache.keys().then(keys => this.update({ previous : keys.includes(previousKey) })).catch(() => {});
			}

			// 只在全部寫入完成後通知同來源視窗，以正常啟動流程重建 Redux、音效與事件訂閱。
			let note = "還原完成。若畫面沒有更新，請重新載入 ACT 的 Overlay。";
			try {
				store.getState().settings_data.saveToOverlayPlugin();
				window.localStorage.setItem("ember.tw.restored", String(Date.now()));
			} catch {
				note = "本機已還原，請手動重新載入 Overlay 以同步設定。";
			}

			this.update({ note });
		});
	};

	render() {
		const { busy, error, note, result, confirmed, previous } = this.state;
		return <Container fluid className='section-container sound-library'>
			<Segment>
				<h3>{t("完整備份與還原")}</h3>
				<p>{t("目前位置 ·")} {window.location.origin}</p>
				<p>{t("在原本的 ACT 設定視窗建立備份並一鍵複製，再到新網址的 ACT 設定視窗貼上還原。")}</p>
				<p>{t("包含主設定、技能名稱與別名、Debuff 顯示、自訂音效、音量和技能配對。保留目的端 Discord Webhook，不搬移戰鬥紀錄與 ACT 視窗位置。")}</p>
				<Button primary disabled={busy} onClick={() => this.run(async () => this.preview(await pack(await snapshot(environment())), false))}>{t("建立完整備份")}</Button>
				<Button disabled={busy} onClick={() => this.input.current.click()}>{t("匯入舊版 JSON 檔")}</Button>
				<input ref={this.input} hidden type='file' accept='.json,application/json' onChange={this.choose}/>
				{previous && <Button disabled={busy} onClick={() => this.run(async () => this.preview(await cache.getItem(previousKey), true))}>{t("還原前備份")}</Button>}
				<details style={{ marginTop : 14 }}>
					<summary>{t("貼上完整備份文字（Ctrl+V）")}</summary>
					<textarea aria-label={t("備份文字")} style={{ width : "100%", color : "#172536" }} ref={this.paste} rows={3}/>
					<Button disabled={busy} onClick={() => this.run(() => this.preview(this.paste.current.value, true))}>{t("檢查並預覽")}</Button>
				</details>
				{busy && <p role='status'>{t("處理中，請勿關閉視窗或修改設定。")}</p>}
				{error && <Message negative role='alert'>{t(error)}</Message>}
				{note && <Message positive role='status'>{t(note)}</Message>}
			</Segment>
			{result && <Segment>
				<h3>{result.importing ? t("還原預覽") : t("備份已準備好")}</h3>
				<Summary data={result.data}/>
				<p>{t("備份上限 128 MiB。內容未加密，可能含個人名稱、自訂 CSS 和音檔，請勿公開分享。")}</p>
				<CopyBackup text={result.text}/>
				{result.importing && <div>
					<p>{!result.data.clips.length && t("這份備份沒有音檔，還原後音效庫會是空的。")}{t("請在非戰鬥時操作，關閉其他設定視窗。還原會取代目前設定及整個音效庫，並重新載入同網址的 Overlay。只保留最近一次還原前的備份。")}</p>
					<label><input type='checkbox' checked={confirmed} onChange={e => this.setState({ confirmed : e.target.checked })}/> {t("我信任此備份，並同意取代目前資料")}</label>
					<div style={{ marginTop : 12 }}><Button primary disabled={!confirmed || busy} onClick={this.apply}>{t("確認還原")}</Button>
						<Button onClick={() => this.setState({ result : null, confirmed : false })}>{t("取消")}</Button></div>
				</div>}
			</Segment>}
		</Container>;
	}
}
