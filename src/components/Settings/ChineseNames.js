import t from "../../services/ExtraSettingsText";
import React from "react";
import { Container, Segment, Button, Input } from "semantic-ui-react";
import names from "../../services/EffectNameService";

const categories = { skill : "冷卻技能", effect : "增益／效果", dot : "DoT", debuff : "Debuff" };

class ChineseNames extends React.Component {
	constructor(props) {
		super(props);
		this.state = { query : "", category : "", job : "", editing : "", draft : "", page : 0 };
	}

	componentDidMount() {
		this.unsubscribe = names.subscribe(() => this.forceUpdate());
	}

	componentWillUnmount() {
		this.unsubscribe();
	}

	// 篩選只影響此頁。共用技能沒有指定職業，於各職業篩選時都保留。
	render() {
		const { query, category, job, editing, draft, page } = this.state;
		const catalog                                        = names.catalog();
		const learned                                        = names.getEntries();
		const entries                                        = learned.map(item => ({ ...item, cn : (catalog.get(item.key) || {}).cn }));
		// 預設只顯示個人紀錄，輸入關鍵字或選擇篩選條件即搜尋完整資料庫。
		if (query.trim() || job || category) {
			for (const item of catalog.values()) {
				if (!names.entries.has(item.key)) {
					entries.push(item);
				}
			}
		}

		const jobs     = [...new Set(Array.from(catalog.values()).flatMap(item => item.jobs))].sort();
		const filtered = entries.filter(item =>
			(!category || item.category === category) && (!job || !item.jobs.length || item.jobs.includes(job)) &&
			[item.id, item.en, item.cn, item.act, ...item.other, ...item.aliases].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
		const pages    = Math.max(1, Math.ceil(filtered.length / 25));
		const current  = Math.min(page, pages - 1);
		const filter   = key => event => this.setState({ [key] : event.target.value, page : 0 });

		return <Container fluid className='section-container sound-library'>
			<Segment>
				<h3>{t("技能名稱管理")}</h3>
				<label><input type='checkbox' checked={names.enabled} disabled={Boolean(names.error)}
					onChange={event => names.save(names.entries, event.target.checked)}/> {t("自動學習自己的技能與狀態名稱")}</label>
				<p>{t("輸入名稱或選擇職業即可搜尋全部內建技能與狀態，尚未施放也能新增別名。")}</p>
				{names.error && <p role='alert'>{t(names.error)}</p>}
				<div className='name-controls'>
					<select aria-label={t("類型")} value={category} onChange={filter("category")}>
						<option value=''>{t("全部類型")}</option>
						{Object.keys(categories).map(key => <option key={key} value={key}>{t(categories[key])}</option>)}
					</select>
					<select aria-label={t("職業")} value={job} onChange={filter("job")}>
						<option value=''>{t("全部職業")}</option>
						{jobs.map(key => <option key={key}>{key}</option>)}
					</select>
					<Input value={query} onChange={filter("query")} placeholder={t("搜尋技能、狀態或別名")}/>
					<span>{filtered.length} / {entries.length} {t("筆")}</span>
				</div>
				{!filtered.length && <p>{entries.length ? t("找不到符合的紀錄。") : t("尚無紀錄。請搜尋技能或在遊戲中使用技能。")}</p>}
				{filtered.slice(current * 25, (current + 1) * 25).map(item =>
					<div className='name-record' key={item.key}>
						<small>{t(categories[item.category])} · {item.id}</small>
						<div>
							<strong>{[item.act, ...item.other].filter(Boolean).join("、") || item.cn || item.en}</strong>
							{(item.act || item.cn) && (item.act || item.cn) !== item.en && <div>{item.en}</div>}
							{item.aliases.length > 0 && <div>{t("別名")} {item.aliases.join("、")}</div>}
						</div>
						{editing === item.key ? <div className='name-controls'>
							<Input autoFocus aria-label={t("自訂別名")} placeholder={t("多個別名用頓號分隔")} value={draft}
								onChange={event => this.setState({ draft : event.target.value })}/>
							<Button size='mini' primary onClick={() => {
								if (names.setAliases(item.key, draft)) {
									this.setState({ editing : "" });
								}
							}}>{t("儲存")}</Button>
							<Button size='mini' onClick={() => this.setState({ editing : "" })}>{t("取消")}</Button>
						</div> : <div>
							<Button size='mini' onClick={() => this.setState({ editing : item.key, draft : item.aliases.join("、") })}>{item.aliases.length ? t("編輯別名") : t("新增別名")}</Button>
						</div>}
					</div>)}
				<div className='name-controls'>
					{pages > 1 && <React.Fragment>
						<Button size='mini' disabled={!current} onClick={() => this.setState({ page : current - 1 })}>{t("上一頁")}</Button>
						{current + 1} / {pages}
						<Button size='mini' disabled={current + 1 >= pages} onClick={() => this.setState({ page : current + 1 })}>{t("下一頁")}</Button>
					</React.Fragment>}
				</div>
			</Segment>
		</Container>;
	}
}

export default ChineseNames;
