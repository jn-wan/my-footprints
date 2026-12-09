# My Footprints

A hand-painted globe of the places I have lived in, eaten at, wandered through and fallen for — from London and beyond.

- **Content:** a Notion database (「我的足跡地圖」). Only rows with 「公開」 ticked appear on the site.
- **Globe & street map:** [MapLibre GL JS](https://maplibre.org/) with free tiles from [OpenFreeMap](https://openfreemap.org/), map data © OpenStreetMap contributors.
- **Site:** [Astro](https://astro.build/), hosted on Vercel. It rebuilds once a day to pick up new Notion entries.

---

## 給自己的使用說明

### 平常怎麼更新內容
1. 在 Notion「我的足跡地圖」新增一筆，填好欄位、上傳照片，勾選「公開」。
2. 等網站每天自動更新一次，或打開你存成書籤的「立即更新」連結：
   `https://<你的網址>/api/rebuild?key=<CRON_SECRET>`
3. 大約 1–3 分鐘後重新整理網站就會看到。

### 欄位小提醒
- **緯度／經度**：在 Google Maps 對地點按右鍵，第一個數字是緯度、第二個是經度。國家會依照座標自動判斷，不用擔心拼法。
- **名稱、城市、簡介**：網站是英文的，建議用英文填寫。
- **類型**：決定網站上的篩選按鈕（景點→Sights、餐廳→Restaurants、咖啡廳→Cafés…）。
- **照片**：第一張是封面。請用 JPG 或 PNG，每張小於 5MB（Notion 免費方案的限制）。HEIC 格式的照片會被略過。
- **頁面內文**：點開那一筆寫的內容，就是網站上的完整心得，可以有標題、清單、引言和照片。

### 要改網站上的固定文字
網站標題、自我介紹等固定文字在 `src/data/site.json`。

### Vercel 環境變數
| 名稱 | 內容 |
| --- | --- |
| `NOTION_TOKEN` | Notion 連接（My Footprints Website）的 API token |
| `CRON_SECRET` | 自己取的一串長密碼，用在「立即更新」連結和每日自動更新 |
| `DEPLOY_HOOK_URL` | Vercel → Settings → Git → Deploy Hooks 建立的網址 |

---

## Development

```bash
npm install
npm run dev     # without NOTION_TOKEN it uses scripts/sample-places.json
npm run build
```

`scripts/fetch-notion.mjs` runs before every build: it reads Notion, saves resized copies of the photos into `public/photos/` (Notion's own photo links expire after about an hour), and writes `src/data/places.json`.
