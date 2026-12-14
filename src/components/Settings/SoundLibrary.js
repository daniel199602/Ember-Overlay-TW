import { readBard, saveBard } from "../../services/BardSongTracker";
import t from "../../services/ExtraSettingsText";
import React from "react";
import { cooldownKey, readCooldownSounds } from "../../services/CooldownSound";
import library from "../../services/SoundStore";
import LocalizationService from "../../services/LocalizationService";
import { soundsKey, readEffectSounds } from "../../services/MultiTargetAlarm";
import { Button, Container, Message, Segment } from "semantic-ui-react";

class SoundLibrary extends React.Component {
	state = { cooldowns : {}, effects : {}, clips : [], busy : true, playing : null, pending : null, error : "" };

	async componentDidMount() {
		this.active     = true;
		this.syncChoice = event => {
			if (event && event.key !== cooldownKey && event.key !== soundsKey && event.key !== null) {
				return;
			}

			try {
				this.setState({ cooldowns : readCooldownSounds(), effects : readEffectSounds() });
			} catch {
				this.setState({ error : "無法讀取提醒設定，請允許本機儲存。" });
			}
		};

		this.syncChoice();
		window.addEventListener("storage", this.syncChoice);
		try {
			const clips = [];
			await library.iterate(clip => {
				clips.push(clip);
			});
			if (this.active) {
				this.setState({ clips, busy : false });
			}
		} catch {
			if (this.active) {
				this.setState({ error : "無法開啟音效庫，請檢查此瀏覽器是否允許 IndexedDB。" });
			}
		}
	}

	componentWillUnmount() {
		this.active = false;
		window.removeEventListener("storage", this.syncChoice);
		this.stop();
	}

	// 同時最多只有一段音訊。停止、切換或離開設定時都要釋放物件網址。
	stop() {
		if (this.audio) {
			this.audio.onended = null;
			this.audio.onerror = null;
			this.audio.pause();
			URL.revokeObjectURL(this.url);
			this.audio = null;
		}

		if (this.active) {
			this.setState({ playing : null });
		}
	}

	async preview(clip) {
		const wasPlaying = this.state.playing === clip.id;
		this.stop();
		if (wasPlaying) {
			return;
		}

		const audio   = new Audio();
		this.audio    = audio;
		this.url      = URL.createObjectURL(clip.file);
		audio.volume  = clip.volume / 100;
		audio.onended = () => this.stop();
		// 前一段 play 的 Promise 可能在新音檔開始後才失敗，避免誤停新音檔。
		const fail = () => {
			if (this.audio === audio) {
				this.stop();
				this.setState({ error : "無法播放，請確認音檔格式或瀏覽器的播放權限。" });
			}
		};

		audio.onerror = fail;
		audio.src     = this.url;
		this.setState({ playing : clip.id, error : "" });
		try {
			await audio.play();
		} catch {
			fail();
		}
	}

	// 成功寫入後才替換清單，儲存失敗時仍可使用原本的音效。
	async save(clip, remove = false) {
		this.setState({ busy : true, pending : null, error : "" });
		try {
			if (remove) {
				if (this.state.playing === clip.id) {
					this.stop();
				}

				await library.removeItem(clip.id);
				// 刪除音檔後，使用此音效的技能回復語音，不意外改播其他共用音效。
				this.changeCooldown(choices => {
					for (const key of Object.keys(choices)) {
						if (choices[key] === clip.id) {
							choices[key] = "";
						}
					}
				});
			} else {
				await library.setItem(clip.id, clip);
			}

			if (readBard().clip === clip.id) {
				saveBard({ ...readBard(), clip : remove ? "" : clip.id });
			}

			// 音量更新時也通知面板重新載入共用音檔，刪除只清除相關的配對。
			if (Object.values(this.state.effects).includes(clip.id)) {
				this.changeEffect(effects => {
					if (remove) {
						for (const id of Object.keys(effects)) {
							if (effects[id] === clip.id) {
								effects[id] = "";
							}
						}
					}
				});
			}

			if (this.active) {
				const clips = this.state.clips.slice();
				const index = clips.findIndex(item => item.id === clip.id);
				if (remove) {
					clips.splice(index, 1);
				} else if (index < 0) {
					clips.push(clip);
				} else {
					clips[index] = clip;
				}

				this.setState({ clips, busy : false });
			}
		} catch {
			if (this.active) {
				const original = this.state.clips.find(item => item.id === clip.id);
				if (original && this.audio && this.state.playing === clip.id) {
					this.audio.volume = original.volume / 100;
				}

				this.setState({ busy : false, error : "變更未儲存，請檢查可用空間與儲存權限。" });
			}
		}
	}

	upload(input) {
		const file  = input.files[0];
		input.value = "";
		if (!file) {
			return;
		}

		if (!file.size || !/\.(mp3|wav|ogg|m4a)$/i.test(file.name) || (file.type && !file.type.startsWith("audio/") && file.type !== "application/ogg")) {
			this.setState({ error : "請選擇非空白的 MP3、WAV、OGG 或 M4A 音檔。" });
			return;
		}

		// 同名檔案也使用不同 ID，不覆蓋先前匯入的版本。
		const id = window.crypto.getRandomValues(new Uint32Array(4)).join("-");
		this.save({ id, file, name : file.name, volume : 50 });
	}

	// 音效清單是既有追蹤設定的子集。只讀 Redux，不改動原本的技能選擇。
	changeEffect(change) {
		try {
			const effects = readEffectSounds();
			change(effects);
			window.localStorage.setItem(soundsKey, JSON.stringify({ sounds : effects, updated : Date.now() }));
			this.setState({ effects, error : "" });
		} catch {
			this.setState({ error : "無法儲存提醒效果，請檢查本機儲存權限。" });
		}
	}

	// 使用原始技能 ID 保存每個選擇。切換職業後仍保留其他職業的設定。
	changeCooldown(change) {
		try {
			const cooldowns = readCooldownSounds();
			change(cooldowns);
			window.localStorage.setItem(cooldownKey, JSON.stringify(cooldowns));
			this.setState({ cooldowns, error : "" });
		} catch {
			this.setState({ error : "無法儲存冷卻音效設定，請檢查本機儲存權限。" });
		}
	}

	soundSelect(id, label, effect = false) {
		const { cooldowns, clips, busy } = this.state;
		const shared                     = id === "default";
		const choices                    = effect ? this.state.effects : cooldowns;
		const value                      = Object.prototype.hasOwnProperty.call(choices, id) ? choices[id] : (shared ? "" : "inherit");
		return (
			<label key={id} className='sound-choice'>
				<span style={{ flex : 1 }}>{label}</span>
				<select disabled={busy}
					value={value} onChange={event => {
						const choice = event.target.value;
						// 沒有個別設定才繼承。空字串代表明確選擇「不提醒」或「原版 TTS」。
						const change = settings => {
							if (choice === "inherit") {
								delete settings[id];
							} else {
								settings[id] = choice;
							}
						};

						if (effect) {
							this.changeEffect(change);
						} else {
							this.changeCooldown(change);
						}
					}}>
					{!shared && <option value='inherit'>{t("跟隨共用設定")}</option>}
					<option value=''>{effect ? t("不提醒") : t("原版 TTS 語音")}</option>
					{clips.map((clip, index) => <option key={clip.id} value={clip.id}>{index + 1}. {clip.name}（{clip.volume}%）</option>)}
				</select>
			</label>
		);
	}

	render() {
		const { clips, busy, playing, pending, error } = this.state;
		const ids                                      = [...new Set([...(this.props.dots || []), ...(this.props.debuffs || [])].map(Number))];
		return (
			<Container fluid className='section-container sound-library'>
				<h2>{t("自訂音效庫")}</h2>
				<Segment>
					<h3>{t("冷卻監控音效")}</h3>
					<p>{t("技能冷卻時，依照 TTS 設定的時機播放一次。")}</p>
					{!this.props.useTTS && <Message warning>{t("目前個人技能 TTS 已關閉，請先在技能設定開啟。")}</Message>}
					{this.soundSelect("default", t("共用設定"))}
					{(this.props.skills || []).map(id => this.soundSelect(id, (LocalizationService.getoGCDSkillName(id) || t("技能"))))}
				</Segment>
				<Segment>
					<h3>{t("Debuff 音效")}</h3>
					<p>{t("啟用多目標追蹤後，DoT 或 Debuff 剩 5 秒時開始循環播放，補上效果後停止。")}</p>
					{this.soundSelect("default", t("共用設定"), true)}
					{!ids.length && <p>{t("請先在技能設定加入要追蹤的 DoT 或 Debuff。")}</p>}
					{ids.map(id => this.soundSelect(id, (LocalizationService.getEffectName(id) || t("效果")), true))}
				</Segment>
				<Segment>
					<h3>{t("音檔管理")}</h3>
					<p>{t("音檔保存在此瀏覽器。清除網站資料會移除音檔和設定。")}</p>
					<label>{t("加入音檔（MP3、WAV、OGG、M4A）")} <input disabled={busy} type='file' accept='.mp3,.wav,.ogg,.m4a' onChange={event => this.upload(event.target)}/></label>
				</Segment>
				{error && <Message negative>{t(error)}</Message>}
				{!busy && !clips.length && <p>{t("尚未加入音效。")}</p>}
				{clips.map((clip, index) => (
					<Segment key={clip.id}>
						<h4 style={{ overflowWrap : "anywhere" }}>{index + 1}. {clip.name} · {Math.ceil(clip.file.size / 1024)} KB</h4>
						<Button size='small' disabled={busy} onClick={() => this.preview(clip)}>{playing === clip.id ? t("停止") : t("試聽")}</Button>
						<label> {t("音量")} <input type='range' min='0' max='100' disabled={busy} value={this.state.editing === clip.id ? this.state.volume : clip.volume}
							onChange={event => {
								const volume = Number(event.target.value);
								if (this.audio && playing === clip.id) {
									this.audio.volume = volume / 100;
								}

								this.setState({ editing : clip.id, volume });
							}} onBlur={event => this.commitVolume(clip, event.target)}
							onMouseUp={event => this.commitVolume(clip, event.target)}
							onKeyUp={event => this.commitVolume(clip, event.target)}
							onTouchEnd={event => this.commitVolume(clip, event.target)}/>
						{this.state.editing === clip.id ? this.state.volume : clip.volume}% </label>
						{pending === clip.id ? (
							<React.Fragment>
								{t("確定刪除此音效？")}
								<Button negative size='small' disabled={busy} onClick={() => this.save(clip, true)}>{t("確認刪除")}</Button>
								<Button size='small' onClick={() => this.setState({ pending : null })}>{t("取消")}</Button>
							</React.Fragment>
						) : <Button size='small' disabled={busy} onClick={() => this.setState({ pending : clip.id })}>{t("刪除")}</Button>}
					</Segment>
				))}
			</Container>
		);
	}

	// 拖曳時立即調整試聽，放開才寫入，避免每一格都重存音檔。
	commitVolume(clip, input) {
		const volume = Number(input.value);
		if (!this.state.busy && volume !== clip.volume) {
			this.setState({ editing : null });
			this.save({ ...clip, volume });
		}
	}
}

export default SoundLibrary;
