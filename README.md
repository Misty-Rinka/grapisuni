# grapisuni

個人小站：[grapisuni.vc.ci](https://grapisuni.vc.ci/)

- 暗夜玻璃 Bento 風格（純靜態 HTML / CSS / JS / SVG，零建置步驟）
- 首頁：香港即時時間、訪客 IP 與地理位置（ipapi.is 免費版）、純淨度圓環（可選 Scamalytics 代理）、Scamalytics 風險報告連結
- `/blog/`、`/picks/`：博客與站主推薦

## 啟用 Scamalytics 風險分數（可選）

Scamalytics 官方 API v3 需要 API key（免費額度），且不應把 key 放進公開的前端。若日後架設了代理（例如 Cloudflare Worker），在 `assets/app.js` 頂部設定 `SCAMALYTICS_PROXY_URL`，代理回傳 `{ "fraud_score": 12, "risk": "low" }` 即可自動填入純淨度圓環（`purity = 100 - fraud_score`）。
