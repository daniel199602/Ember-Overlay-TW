import LocalizationService from "./LocalizationService";
import messages from "../constants/ExtraSettingsLocales.json";

// 沿用原版介面語言代碼。每次渲染才讀取，切換語言不需重建表單或變更儲存資料。
// 僅翻譯固定文案。外部瀏覽器錯誤若無對應譯文，保留原始訊息。
export default function t(source, language = LocalizationService.getLanguage()) {
	if (language === "cn" || !Object.prototype.hasOwnProperty.call(messages, source)) {
		return source;
	}

	const row = messages[source];
	return row[language] || row.en || source;
}

// 原版使用的語言縮寫與瀏覽器日期格式代碼有差異。
export function formatTime(value) {
	const language = LocalizationService.getLanguage();
	const locale   = { cn : "zh-TW", kr : "ko", jp : "ja", ua : "uk" }[language] || language;
	return new Date(value).toLocaleString(locale);
}
