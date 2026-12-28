# 東海大學電機系排課系統

https://jfts0310.github.io/THUschedule/

給電機系排課用的課表。打開就能看，按「編輯」輸入密碼就可以排課。by HC＆JFTS

## 可以做什麼

- 看每個年級、每位老師的課表，手機一次看一天
- 把課從左邊清單拖到課表上，或在課程視窗裡選時間；手機用後者
- 拖曳時標出能不能放：同年級的獨立必修不能重疊，同一位老師或同一間教室撞到時會提醒
- 和學校公布的電機系課表比對，勾選後更新時間、教室、新開的課
- 列出衝堂、還沒排的課、各年級和老師的節數，找共同空堂
- 拆分、合併課程，從其他學期複製，復原和重做
- 下載總表 PDF 或圖片、老師個人課表、Excel、日曆檔、備份

## 資料放在哪裡

| 在哪裡開 | 資料 |
|---|---|
| NAS（有 PHP） | 讀寫 NAS 上的 `schedule_data.json`，存檔後其他裝置幾秒內會更新 |
| GitHub Pages | 只能讀這個 repo 裡的 `schedule_data.json`，編輯的內容只存在自己的瀏覽器。密碼寫在 `js/constants.js`，看得到原始碼的人都看得到，只用來避免誤按 |

要更新 GitHub Pages 上的課表：在編輯模式按「下載 → 系統備份」，把檔案改名成 `schedule_data.json`，放進 repo。

兩台裝置同時改的時候，後存的那台會看到詢問視窗，選要留哪一份。

## 更新 NAS

1. 先把 NAS 上的 `schedule_data.json` 另外存一份。
2. 上傳 `index.html`、`api.php`、`js/`、`css/`。`teachers.txt` 有改才傳。**不要上傳 `schedule_data.json`**，會蓋掉 NAS 上的課表。
3. 把 `config.sample.php` 複製成 `config.php`，填上編輯密碼，放到同一個資料夾。沒有設定密碼就不能存檔。`config.php` 不要放進 GitHub。
4. 確認網頁伺服器（`http` 或 `www` 群組）可以寫入這個資料夾。
5. 刪掉 NAS 上舊的 `core.js`、`ui.js`、`io.js`、`styles.css`。

每次存檔前會把舊的課表備份到 `backup/`，每小時最多一份，留最近 60 份。

不要直接點兩下 `index.html`，瀏覽器會擋住程式，要透過網址打開。

## 開發

沒有建置步驟。在專案資料夾執行 `python -m http.server`，打開 http://localhost:8000 。要測 NAS 存檔就改用 `php -S localhost:8000`。

| 檔案 | 內容 |
|---|---|
| `js/model.js` | 衝堂、統計、拆分合併、學校課表比對 |
| `js/store.js`、`js/sync.js` | 資料、復原、和 NAS 同步 |
| `js/timetable.js`、`js/sidebar.js`、`js/dialogs.js` | 課表與拖曳、課程清單、各種視窗 |
| `js/exporters.js`、`js/importers.js` | 下載、匯入 |
| `js/constants.js` | 節次、年級、校必修預設時間 |

測試：打開 http://localhost:8000/tests/ 。

學校課表來自 [THUwU](https://github.com/JFTS0310/THUwU_EE) 每天更新的 `course-data/`。
