import t from "../../services/ExtraSettingsText";
import React from "react";
import { warningLevel } from "../../services/DebuffDisplay";
import "../../styles/components/parser/debuff-grid.css";

// 真實追蹤和設定頁試看使用相同元件。倒數由追蹤器提供，CSS 只負責顯示與光暈。
function Effect({ row, layout }) {
	const level   = warningLevel(row);
	const time    = Math.ceil(row.remaining * 10) / 10;
	const seconds = layout !== "icon" && time > 0 && time < 10 ? time.toFixed(1) : Math.ceil(time);
	const ratio   = Math.min(1, row.remaining / (row.duration || 30));
	const timer   = <span className='db-time'>{seconds}</span>;
	return (
		<div className={"db-item db-" + level} title={row.targetName + " · " + row.effectName} style={{ "--ratio" : ratio }}>
			<div className='db-icon'>
				<img src={"img/icons/effects/" + row.effectId + ".jpg"} alt={row.effectName}/>
				{layout === "icon" && timer}
			</div>
			{layout !== "icon" && <div className='db-strip'>
				{layout === "normal" && <span className='db-effect'>{row.effectName}</span>}
				{timer}
			</div>}
		</div>
	);
}

export default function DebuffGrid({ groups, options, layout, onRemove }) {
	const style = {
		"--db-scale"  : (options.scale || 100) / 100,
		"--size"      : options.size + "px",
		"--gap"       : options.gap + "px",
		"--intensity" : options.power / 100,
		"--warn"      : options.warn,
		"--urgent"    : options.urgent,
		"--expired"   : options.expired,
	};
	return (
		<div style={style} className={"db-grid db-layout-" + layout + (options.pulse ? " db-breathe" : "")}>
			{groups.map(group => {
				const first  = group.rows[0];
				const status = first.present === false ? t("離場") : first.status === "paused" ? t("暫停") : first.status === "unknown" ? t("未知") : "";
				const name   = options.hideSingle && groups.length === 1 ? "" : group.label;
				return (
					<div className={onRemove && options.remove !== "hidden" ? "db-group db-cancellable" : "db-group"} key={group.id}>
						{(name || status) && <div className='db-name' title={group.label}>
							{name && <span>{name}</span>}{status && <small>{status}</small>}
						</div>}
						<div className='db-items'>
							{group.rows.map(row => <Effect key={row.key} row={row} layout={layout}/>)}
						</div>
						{onRemove && options.remove !== "hidden" && <button type='button'
							className={"db-remove db-" + options.remove} title={t("取消追蹤") + " " + group.label}
							aria-label={t("取消追蹤") + " " + group.label} onClick={() => onRemove(group.id)}>×</button>}
					</div>
				);
			})}
		</div>
	);
}
