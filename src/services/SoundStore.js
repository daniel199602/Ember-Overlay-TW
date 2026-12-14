import localForage from "localforage";

// 音檔使用獨立的 IndexedDB，避免佔用設定的 localStorage 配額或進入匯出檔。
// 檔案僅寫到目前瀏覽器來源，不傳送到外部服務。
const library = localForage.createInstance({
	name      : "ember_audio",
	storeName : "clips",
	driver    : localForage.INDEXEDDB,
});

export default library;
