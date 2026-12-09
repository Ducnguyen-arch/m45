# M45 · Đánh giá độ khó cuboid (web tĩnh)

Web cho nhóm chấm độ khó đặt cuboid 3D trên 200 track pilot (nuScenes v1.0-mini) của dự án M45.
Bản chạy trên GitHub Pages: https://ducnguyen-arch.github.io/m45/

| File | Vai trò |
|---|---|
| `index.html` | toàn bộ giao diện (đánh giá, tổng hợp, hướng dẫn) |
| `items.json`, `items.js` | metadata 200 object, point LiDAR vùng 1,5× box, chuỗi số point theo track, feature 4.3/4.4, cờ track 5.2, reason code v0, nhóm H4 (`items.js` để mở được bằng `file://`) |
| `refit.json`, `refit.js` | box refit (L-shape / min-rect, chỉ dữ liệu / có prior) và trap test cho 200 object, kèm kích thước điển hình theo category (task 5.1, 5.3) |
| `auto_label.json`, `auto_label.js` | cuboid **Auto** do máy gán cho 200 track (L-shape + prior, 10 sweep cho vật đứng yên), kèm IoU / lệch tâm / lệch yaw so với GT, dùng cho tab Auto and human label |
| `sweeps.json`, `sweeps.js` | point của 9 sweep trước key-frame (`data/nuscenes/sweeps/LIDAR_TOP`), đã bù ego-motion, cho chế độ 10 sweep và thí nghiệm H4 |
| `sprites/Pxxx.jpg` | ảnh camera của từng object gộp 1 file: ngữ cảnh 800×450, crop, 4 frame khác của track |
| `config.js` | URL Google Apps Script nơi lưu đánh giá |
| `apps_script.gs` | backend Google Sheets: dán vào Apps Script của Sheet |

Tạo lại dữ liệu từ repo dự án (ngưỡng lấy từ `configs/default.yaml`, config 0.3.0):
1. `PYTHONPATH=src python scripts/export_review_web.py` → ảnh + point key-frame
2. `python scripts/pack_review_sprites.py outputs/review_web outputs/review_site` → sprite
3. `PYTHONPATH=src python scripts/export_review_extra.py --part K --nparts 5` (K = 0…4), rồi `... --merge --nparts 5 --out t059-lidarpoint` → feature, track, reason code, H4, sweeps
4. `PYTHONPATH=src python scripts/refit_v1.py --out outputs/refit/refit_v1.json` → chép thành `refit.json` (và `refit.js` = `window.M45_REFIT=` + nội dung)
5. `python scripts/auto_label.py items.json sweeps.json refit.json auto_label.json` → cuboid Auto (`auto_label.js` = `window.M45_AUTO=` + nội dung)

## Các tab
- **Đánh giá**: ảnh camera, point 3D (1 sweep / 10 sweep), phiếu chấm, gán cuboid blind (mục 6). Track H4 khoá chế độ theo nhóm A/B tới khi lưu. Box refit và cuboid người khác chỉ hiện sau khi đã lưu track.
- **Tổng hợp**: độ khó theo số point/class/khoảng cách, đồng thuận, tiến độ.
- **Xếp hạng**: chọn nguồn nhãn hard (hợp nguồn theo metric_spec §4 / refit / cuboid người gán / độ khó người chấm) và ngưỡng IoU 0,3/0,5/0,7, yaw 20/30/45°; baseline vs score logistic (GroupKFold theo scene), PR-AUC, precision@K, CI bootstrap; error refit theo nhóm số point + trap test; Spearman theo nhóm class; partial Spearman (H1/H2); Wilcoxon H4; tải `hard_cases.csv`.
- **Auto and human label**: mỗi track một cuboid Auto (máy) đặt cạnh đánh giá và cuboid của người; IoU theo nhóm số point (Auto / refit / người), lọc track máy và người bất đồng về hard, tải `auto_and_human_label.csv` (cột `label_source` = auto / human).
- **Đồng thuận**: Krippendorff α (độ khó, đủ điều kiện), IoU giữa người gán cuboid, phân công 2 người / object, bộ calibration 10 object, `assignment.csv`.

## Apps Script
`apps_script.gs` bản v3 lưu thêm điều kiện sweep (H4) và cuboid. Sau khi dán bản mới: Deploy → Manage deployments → bút chì → Version: New version → Deploy (URL giữ nguyên). Chưa deploy thì đánh giá vẫn lưu, nhưng cuboid và điều kiện sweep bị bỏ.

## Nơi lưu đánh giá
Trang tự chọn: chạy trong claude.ai thì lưu vào kho chung của artifact; chạy trên github.io thì lưu vào Google Sheet theo `config.js`.
Nếu `sheetUrl` để trống, trang chỉ xem được.

## Dữ liệu và giấy phép
Ảnh và point cloud trích từ nuScenes v1.0-mini (Motional, https://www.nuscenes.org/), giấy phép CC BY-NC-SA 4.0:
chỉ dùng phi thương mại, phải ghi nguồn, sản phẩm phái sinh giữ cùng giấy phép.
