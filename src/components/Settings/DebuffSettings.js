import t from "../../services/ExtraSettingsText";
import React from "react";
import { Container, Segment } from "semantic-ui-react";
import { defaults, displayKey, readDisplay } from "../../services/DebuffDisplay";
import DebuffGrid from "../Parser/DebuffGrid";

// 試看資料與 ACT 完全隔離，切換警示階段不會播放音效或寫入戰鬥紀錄。
export default class DebuffSettings extends React.Component {
	state = { options : readDisplay(), seconds : 3, multiple : true, removed : [] };

	change = patch => {
		const options = { ...this.state.options, ...patch };
		try {
			window.localStorage.setItem(displayKey, JSON.stringify(options));
			this.setState({ options, error : false });
		} catch {
			this.setState({ error : true });
		}
	};

	render() {
		const { options, seconds, multiple } = this.state;
		const layout                         = options.layout === "inherit" ? this.props.layout : options.layout;
		const check                          = (key, label) => <label className='db-check'><input type='checkbox' checked={options[key]} onChange={e => this.change({ [key] : e.target.checked })}/> {label}</label>;
		const range                          = (key, label, min, max, unit) => <label>{label} {options[key]}{unit}<input type='range' min={min} max={max} value={options[key]} onChange={e => this.change({ [key] : Number(e.target.value) })}/></label>;
		const color                          = (key, label) => <label>{label}<input type='color' value={options[key]} onChange={e => this.change({ [key] : e.target.value })}/></label>;
		const sample                         = (id, label, remaining) => ({ id, label, rows : [{ key : id, targetName : label, effectId : 2586, effectName : t("死亡烙印"), remaining, duration : 30, status : "active" }] });
		const groups                         = [sample(1, multiple ? t("訓練木人 ①") : t("訓練木人"), seconds)];
		if (multiple) {
			groups.push(sample(2, t("訓練木人 ②"), 22));
		}

		return <Container fluid className='section-container sound-library'>
			<Segment>
				<h3>{t("Debuff 監控")}</h3>
				{check("enabled", t("啟用多目標追蹤"))}
				<p>{t("個人 DoT／Debuff 會按目標分組。請在技能監控選擇效果，並到自訂音效庫設定提醒。")}</p>
				{this.props.builder && <p>{t("目前使用 UI Builder，請切回原版技能排版才能顯示 Debuff 區。")}</p>}
				{this.state.error && <p role='alert'>{t("無法儲存設定，請確認本機儲存權限。")}</p>}
				<div className='db-options'>
					<label>{t("排版")}<select value={options.layout} onChange={e => this.change({ layout : e.target.value })}>
						<option value='inherit'>{t("跟隨冷卻監控")}</option><option value='normal'>{t("一般")}</option><option value='compact'>{t("緊湊")}</option><option value='icon'>{t("僅圖標")}</option>
					</select></label>
					<label>{t("預覽倒數")}<select value={seconds} onChange={e => this.setState({ seconds : Number(e.target.value) })}>
						{[30, 5, 3, 0].map(n => <option key={n} value={n}>{n} {t("秒")}</option>)}
					</select></label>
					<label>{t("預覽多目標")}<input type='checkbox' checked={multiple} onChange={e => this.setState({ multiple : e.target.checked, removed : [] })}/></label>
				</div>
				{/* 預覽可實際測試滑鼠移入與取消，只影響這個設定視窗的木人。 */}
				<div className='db-sample'>
					<DebuffGrid groups={groups.filter(group => !this.state.removed.includes(group.id))} options={options} layout={layout}
						onRemove={id => this.setState(previous => ({ removed : previous.removed.concat(id) }))}/>
					{this.state.removed.length > 0 && <button type='button' className='ui small button' onClick={() => this.setState({ removed : [] })}>{t("恢復預覽目標")}</button>}
				</div>
				<div className='db-options'>
					{range("scale", t("Debuff 縮放"), 40, 180, "%")}
					{range("size", t("圖標"), 24, 80, "px")}
					{range("gap", t("目標間距"), 4, 40, "px")}
					{range("power", t("光暈"), 0, 100, "%")}
					{color("warn", t("剩餘 5 秒"))}{color("urgent", t("剩餘 3 秒"))}{color("expired", t("效果消失"))}
					{check("pulse", t("光暈呼吸效果"))}
					{check("hideSingle", t("單一目標隱藏名稱"))}
					{check("foldExpired", t("脫戰且歸零 5 秒後收合"))}
					{check("hideAbsent", t("收合離場且歸零的目標"))}
					<label>{t("取消追蹤 ×")}<select value={options.remove} onChange={e => this.change({ remove : e.target.value })}>
						<option value='hover'>{t("滑鼠移入顯示")}</option><option value='always'>{t("永遠顯示")}</option><option value='hidden'>{t("隱藏")}</option>
					</select></label>
					{check("muted", t("Debuff 提醒靜音"))}
					{check("debug", t("顯示診斷紀錄"))}
				</div>
				<p>{t("滑鼠穿透時無法點擊 ×。目標不可選取或狀態未知時，倒數繼續，光暈與音效暫停。")}</p>
				<button type='button' className='ui small button' onClick={() => this.change({ ...defaults, enabled : options.enabled, foldExpired : options.foldExpired, muted : options.muted, debug : options.debug })}>{t("還原顯示預設值")}</button>
			</Segment>
		</Container>;
	}
}
