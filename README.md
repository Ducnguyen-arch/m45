# M45 · Đánh giá độ khó cuboid (web tĩnh)

Web cho nhóm chấm độ khó đặt cuboid 3D trên 200 track pilot (nuScenes v1.0-mini) của dự án M45.
Bản chạy trên GitHub Pages: https://ducnguyen-arch.github.io/m45/

| File | Vai trò |
|---|---|
| `index.html` | toàn bộ giao diện (đánh giá, tổng hợp, hướng dẫn) |
| `items.json`, `items.js` | metadata 200 object, point LiDAR vùng 1,5× box, chuỗi số point theo track (`items.js` để mở được bằng `file://`) |
| `sprites/Pxxx.jpg` | ảnh camera của từng object gộp 1 file: ngữ cảnh 800×450, crop, 4 frame khác của track |
| `config.js` | URL Google Apps Script nơi lưu đánh giá |
| `apps_script.gs` | backend Google Sheets: dán vào Apps Script của Sheet |

Tạo lại dữ liệu từ repo dự án:
`PYTHONPATH=src python scripts/export_review_web.py` rồi `python scripts/pack_review_sprites.py outputs/review_web outputs/review_site`.

## Nơi lưu đánh giá
Trang tự chọn: chạy trong claude.ai thì lưu vào kho chung của artifact; chạy trên github.io thì lưu vào Google Sheet theo `config.js`.
Nếu `sheetUrl` để trống, trang chỉ xem được.

## Dữ liệu và giấy phép
Ảnh và point cloud trích từ nuScenes v1.0-mini (Motional, https://www.nuscenes.org/), giấy phép CC BY-NC-SA 4.0:
chỉ dùng phi thương mại, phải ghi nguồn, sản phẩm phái sinh giữ cùng giấy phép.
