import React from "react";
import { Container, Message, Segment } from "semantic-ui-react";
import { bardKey, songs, readBard, saveBard } from "../../services/BardSongTracker";
import library from "../../services/SoundStore";
import LocalizationService from "../../services/LocalizationService";
import t from "../../services/ExtraSettingsText";
import "../Parser/bard-song.css";

export default class BardSettings extends React.Component {
	state = { bard : readBard(), clips : [], busy : true, error : "" };

	componentDidMount() {
		window.addEventListener("storage", this.reload);
		this.reload();
	}

	componentWillUnmount() {
		window.removeEventListener("storage", this.reload);
		this.request = null;
	}

	reload = async event => {
		if (event && event.key && event.key !== bardKey) {
			return;
		}

		const clips  = [];
		this.request = clips;
		this.setState({ bard : readBard() });
		try {
			await library.iterate(clip => {
				clips.push(clip);
			});
			if (this.request === clips) {
				this.setState({ clips, busy : false });
			}
		} catch {
			if (this.request === clips) {
				this.setState({ error : "無法開啟音效庫，請檢查此瀏覽器是否允許 IndexedDB。" });
			}
		}
	};

	changeBard(key, value) {
		const bard = { ...readBard(), [key] : value };
		try {
			saveBard(bard);
			this.setState({ bard, error : "" });
		} catch {
			this.setState({ error : "無法儲存設定，請確認本機儲存權限。" });
		}
	}

	render() {
		const { bard, busy, clips } = this.state;
		const toggle = (key, label) => <label style={{ marginRight : 16 }}>
			<input type='checkbox' checked={bard[key]} onChange={event => this.changeBard(key, event.target.checked)}/> {t(label)}
		</label>;
		const seconds               = (key, label) => <label style={{ marginRight : 10 }}>{t(label)} <select
			value={bard[key]} onChange={event => this.changeBard(key, Number(event.target.value))}>
			{Array.from({ length : 46 }, (_, i) => <option key={i} value={i}>{i} {t("秒")}</option>)}
		</select></label>;
		return <Container fluid className='section-container sound-library bard-settings'>
			<h2>{t("吟遊詩人歌曲監控")}</h2>
			{this.state.error && <Message negative>{t(this.state.error)}</Message>}
			<Segment>
				{toggle("enabled", "啟用歌曲監控")}
				{bard.enabled && <React.Fragment>
					{toggle("combatOnly", "僅戰鬥中警告")}
					{toggle("missing", "無歌曲時提醒")}
					<div style={{ display : "flex", alignItems : "center", flexWrap : "wrap", gap : 10, margin : "14px 0" }}>
						{t("提前警告")}
						<div className='bard-song bard-warning'><img src='img/icons/skills/3559.jpg' alt=''/><strong>{Math.min(45, bard.cut3559 + bard.lead3559)}</strong></div>
					→ {t("切歌時剩餘")}
						<div className='bard-song bard-switch'><img src='img/icons/skills/3559.jpg' alt=''/><strong>{bard.cut3559}</strong></div>
					</div>
					{songs.map(id => <div key={id} className='sound-choice'>
						<img width={30} height={30} style={{ marginRight : 8 }} src={"img/icons/skills/" + id + ".jpg"} alt=''/>
						<span style={{ flex : 1 }}>{LocalizationService.getoGCDSkillName(id)}</span>
						{seconds("cut" + id, "切歌時剩餘")}
						{seconds("lead" + id, "提前警告")}
					</div>)}
					<h3>{t("循環音效")}</h3>
					<div className='sound-choice'>
						<label>{t("自訂音效庫")} <select disabled={busy} value={bard.clip} onChange={event => this.changeBard("clip", event.target.value)}>
							<option value=''>{t("不提醒")}</option>
							{clips.map(clip => <option key={clip.id} value={clip.id}>{clip.name}（{clip.volume}%）</option>)}
						</select></label>
						{seconds("gap", "播放間隔")}
					</div>
				</React.Fragment>}
			</Segment>
		</Container>;
	}
}
