# 魔術 App 原生 iOS 版（自己用，免費簽名）

PWA 包成原生 App：狀態列藏起來，充電幻象全螢幕、右上角不會露真電池。
功能與網頁版相同，API 連 doodle-morph.guanxing.workers.dev（需網路）。

## 編譯（不用 Mac、不用付錢）
1. GitHub 建一個 **private** repo，把這個資料夾全部推上去。
   （不要放任何密碼/金鑰進 repo，這專案不需要。）
2. repo 的 Actions 頁籤 →「Build unsigned IPA」→ Run workflow。
3. 跑完下載 artifact `MagicApp-unsigned-ipa`，解壓得到 `MagicApp-unsigned.ipa`。

## 裝到手機（免費簽名，7 天續一次）
任選一種，都用你自己的 Apple ID，不用付開發者年費：

### SideStore（推薦，不用電腦常開）
1. 照 https://sidestore.io 教學裝 SideStore（第一次需要電腦配對一次）。
2. SideStore 裡點 +，選 `MagicApp-unsigned.ipa`，用 Apple ID 簽名安裝。
3. 每 7 天在同一個 Wi-Fi 下開 SideStore 按 Refresh 續簽（可設自動）。

### AltStore
1. 電腦裝 AltServer：https://altstore.io ，手機裝 AltStore。
2. AltStore 裡 My Apps → + → 選 IPA 安裝。
3. 7 天內電腦開著 AltServer、同 Wi-Fi 會自動續簽。

注意：免費 Apple ID 同時最多簽 3 個 App；App 名字顯示「備忘錄」。

## 更新 App 內容
網頁版更新後，在這資料夾跑：
```
bash scripts/sync-www.sh   # 同步最新 PWA 靜態檔進 www/
git add -A && git commit -m update && git push
```
Actions 自動編譯，下載新 IPA 重裝（資料保留）。

## 本機結構
- `www/` 網頁版靜態檔（API 已改絕對網址、service worker 已移除）
- `ios/` Capacitor iOS 專案（狀態列隱藏、圖示、相機/相簿/麥克風權限文字已設）
- `capacitor.config.json` App 名稱「備忘錄」、bundle id `tw.guanxing.magicapp`
