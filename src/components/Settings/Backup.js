import React from "react";
import { Container, Segment, Button, Message } from "semantic-ui-react";
import cache from "localforage";
import store from "../../redux/store";
import library from "../../services/SoundStore";
import { cooldownKey, readCooldownSounds } from "../../services/CooldownSound";
import { soundsKey, readEffectSounds } from "../../services/MultiTargetAlarm";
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
		keys          : { cooldowns : cooldownKey, effects : soundsKey, display : displayKey, names : "ember-effect-name-candidates" },
	};
}

function Summary({ data }) {
	const mode = data.settings.spells_mode;
	return <div>
		<p>備份時間 · {new Date(data.created).toLocaleString()}</p>
		<p>個人技能 {mode.spells.length} · DoT／Debuff {mode.dots.length + mode.debuffs.length} · 中文名稱 {data.names.length} · 音檔 {data.clips.length}</p>
		{data.clips.length > 0 && <details><summary>查看音檔與音量</summary>
			{data.clips.map(clip => <div key={clip.id} style={{ overflowWrap : "anywhere" }}>{clip.name} · {clip.volume}%</div>)}
		</details>}
	</div>;
}

function download(text) {
	const url  = URL.createObjectURL(new Blob([text], { type : "application/json" }));
	const a    = document.createElement("a");
	a.href     = url;
	a.download = "Ember-TW-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
	document.body.appendChild(a);
	a.click();
	a.remove();
	// 讓內嵌瀏覽器有時間接手下載，之後釋放記憶體。
	window.setTimeout(() => URL.revokeObjectURL(url), 10000);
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
				<h3>完整備份與還原</h3>
				<p>目前位置 · {window.location.origin}</p>
				<p>在原本的 ACT 設定視窗建立備份，再到新網址的 ACT 設定視窗還原。一般瀏覽器的資料可能不同。</p>
				<p>包含主設定、中文名稱、Debuff 顯示、自訂音效、音量和技能配對。保留目的端 Discord Webhook，不搬移戰鬥紀錄與 ACT 視窗位置。</p>
				<Button primary disabled={busy} onClick={() => this.run(async () => this.preview(await pack(await snapshot(environment())), false))}>建立完整備份</Button>
				<Button disabled={busy} onClick={() => this.input.current.click()}>選擇備份檔</Button>
				<input ref={this.input} hidden type='file' accept='.json,application/json' onChange={this.choose}/>
				{previous && <Button disabled={busy} onClick={() => this.run(async () => this.preview(await cache.getItem(previousKey), true))}>還原前備份</Button>}
				<details style={{ marginTop : 14 }}>
					<summary>無法選檔？貼上完整備份文字</summary>
					<textarea aria-label='備份文字' style={{ width : "100%", color : "#172536" }} ref={this.paste} rows={3}/>
					<Button disabled={busy} onClick={() => this.run(() => this.preview(this.paste.current.value, true))}>檢查並預覽</Button>
				</details>
				{busy && <p role='status'>處理中，請勿關閉視窗或修改設定。</p>}
				{error && <Message negative role='alert'>{error}</Message>}
				{note && <Message positive role='status'>{note}</Message>}
			</Segment>
			{result && <Segment>
				<h3>{result.importing ? "還原預覽" : "備份已準備好"}</h3>
				<Summary data={result.data}/>
				<p>單檔上限 128 MiB。檔案未加密，可能含個人名稱、自訂 CSS 和音檔，請勿公開分享。</p>
				<Button onClick={() => download(result.text)}>下載 JSON 備份檔</Button>
				<details style={{ marginTop : 12 }}><summary>無法下載？選取文字後按 Ctrl+C 複製</summary>
					<textarea readOnly aria-label='完整備份內容' rows={3} style={{ width : "100%", color : "#172536", userSelect : "text" }} value={result.text} onFocus={e => e.target.select()} onClick={e => e.target.select()}/>
				</details>
				{result.importing && <div>
					<p>{!result.data.clips.length && "這份備份沒有音檔，還原後音效庫會是空的。"}請在非戰鬥時操作，關閉其他設定視窗。還原會取代目前設定及整個音效庫，並重新載入同網址的 Overlay。只保留最近一次還原前的備份。</p>
					<label><input type='checkbox' checked={confirmed} onChange={e => this.setState({ confirmed : e.target.checked })}/> 我信任此備份，並同意取代目前資料</label>
					<div style={{ marginTop : 12 }}><Button primary disabled={!confirmed || busy} onClick={this.apply}>確認還原</Button>
						<Button onClick={() => this.setState({ result : null, confirmed : false })}>取消</Button></div>
				</div>}
			</Segment>}
		</Container>;
	}
}
