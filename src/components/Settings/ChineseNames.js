import React from "react";
import { Button, Container, Form, Table } from "semantic-ui-react";

import EffectNameService from "../../services/EffectNameService";

class ChineseNames extends React.Component {
	constructor(props) {
		super(props);

		this.state = {
			entries : EffectNameService.getEntries(),
			copied  : false,
		};
	}

	componentDidMount() {
		this.unsubscribe = EffectNameService.subscribe(() => {
			this.setState({
				entries : EffectNameService.getEntries(),
			});
		});
	}

	componentWillUnmount() {
		if (this.unsubscribe) {
			this.unsubscribe();
		}
	}

	getText() {
		return this.state.entries.map(entry => {
			const file = (entry.type === "effect") ? "effects.json" : "ogcd-skills.json";

			return `${file}\nID: ${entry.id}\nEN: ${entry.en}\nACT CN: ${entry.act}`;
		}).join("\n\n");
	}

	handleCopy() {
		const text = this.getText();

		const fallbackCopy = () => {
			const element = document.createElement("textarea");

			element.value = text;
			document.body.appendChild(element);
			element.focus();
			element.select();
			document.execCommand("copy");
			document.body.removeChild(element);
		};

		if (navigator.clipboard?.writeText) {
			navigator.clipboard.writeText(text)
				.then(() => this.setState({ copied : true }))
				.catch(() => {
					fallbackCopy();
					this.setState({ copied : true });
				});
		} else {
			fallbackCopy();
			this.setState({ copied : true });
		}
	}

	handleClear() {
		EffectNameService.clear();
		this.setState({ copied : false });
	}

	render() {
		const rows = this.state.entries.map(entry => (
			<Table.Row key={`${entry.type}-${entry.id}`}>
				<Table.Cell>{entry.type}</Table.Cell>
				<Table.Cell>{entry.id}</Table.Cell>
				<Table.Cell>{entry.en}</Table.Cell>
				<Table.Cell>{entry.act}</Table.Cell>
			</Table.Row>
		));

		return (
			<React.Fragment>
				<Container fluid className='section-container'>
					<h2>中文名稱</h2>
					<p>僅顯示已使用、表格中沒有 <code>cn</code> 的效果或技能。</p>
					<Button size='mini' onClick={this.handleCopy.bind(this)}>{(this.state.copied) ? "已複製" : "複製清單"}</Button>
					<Button size='mini' onClick={this.handleClear.bind(this)}>清除清單</Button>
					<Table unstackable>
						<Table.Header>
							<Table.Row>
								<Table.HeaderCell>類型</Table.HeaderCell>
								<Table.HeaderCell>ID</Table.HeaderCell>
								<Table.HeaderCell>英文名稱</Table.HeaderCell>
								<Table.HeaderCell>ACT 名稱</Table.HeaderCell>
							</Table.Row>
						</Table.Header>
						<Table.Body>{rows}</Table.Body>
					</Table>
					<Form>
						<Form.Field>
						</Form.Field>
					</Form>
					{this.state.copied && <div style={{ color : "green" }}>複製成功！</div>}
				</Container>
			</React.Fragment>
		);
	}
}

export default ChineseNames;
