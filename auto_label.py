"""Auto label v1: cuboid do máy gán cho 200 track pilot (nguồn "Auto" trong bộ Auto and human label).

Khác refit v1 (scripts/refit_v1.py):
  - dùng 10 sweep đã bù ego-motion cho vật đứng yên (nhiều point hơn ~9x); vật đang chạy chỉ dùng key-frame
    để không bị vệt kéo dài;
  - fit trong hệ nhìn từ cảm biến (không phải hệ box GT) nên lưới góc của L-shape không vô tình trùng yaw GT;
  - mặt đất = phân vị 5% độ cao trong vùng 1,5x + 0,2 m (không dùng chiều cao GT).
Vẫn giữ quy tắc chống "trap": point lấy trong vùng 1,5x box GT, có lẫn nhiễu.

Box xuất ra ở hệ box GT: [x, y, z, w, l, h, yaw]. Error so với GT tính bằng IoU 3D, lệch tâm BEV, lệch yaw (đối xứng 180°).
Chạy: python auto_label.py items.json sweeps.json refit.json auto_label.json
"""
import json
import sys
import time

import numpy as np

VERSION = "auto-1.0.0"
PT = 50.0


def lshape(p, d0=0.01):
    best = None
    for th in np.deg2rad(np.arange(0, 90, 1.0)):
        e1, e2 = np.array([np.cos(th), np.sin(th)]), np.array([-np.sin(th), np.cos(th)])
        c1, c2 = p @ e1, p @ e2
        d1 = np.minimum(c1.max() - c1, c1 - c1.min())
        d2 = np.minimum(c2.max() - c2, c2 - c2.min())
        sc = float(np.sum(1.0 / np.maximum(np.minimum(d1, d2), d0)))
        if best is None or sc > best[0]:
            best = (sc, th)
    th = best[1]
    e1, e2 = np.array([np.cos(th), np.sin(th)]), np.array([-np.sin(th), np.cos(th)])
    c1, c2 = p @ e1, p @ e2
    return th, [c1.min(), c1.max(), c2.min(), c2.max()]


def fit_box(p3, sensor_xy, prior, zg):
    """p3: point (hệ cảm biến-nhìn) đã bỏ mặt đất. Trả (x, y, zc, w, l, h, yaw) trong cùng hệ."""
    w_p, l_p, h_p = prior
    if len(p3) < 3:
        c = p3[:, :2].mean(0) if len(p3) else np.zeros(2)
        ray = c - sensor_xy
        ray = ray / max(np.linalg.norm(ray), 1e-6)
        ctr = c + ray * l_p / 2
        return ctr[0], ctr[1], zg + h_p / 2, w_p, l_p, h_p, float(np.arctan2(ray[1], ray[0])), True
    th, b = lshape(p3[:, :2])
    e1, e2 = np.array([np.cos(th), np.sin(th)]), np.array([-np.sin(th), np.cos(th)])
    long1 = (b[1] - b[0]) >= (b[3] - b[2])
    tg = (l_p, w_p) if long1 else (w_p, l_p)
    for k, (ax, t) in enumerate(zip((e1, e2), tg)):
        lo, hi = b[2 * k], b[2 * k + 1]
        if hi - lo < t:                                   # kéo dài phía xa cảm biến tới kích thước điển hình
            s = float(sensor_xy @ ax)
            if abs(s - lo) <= abs(s - hi):
                hi = lo + t
            else:
                lo = hi - t
        b[2 * k], b[2 * k + 1] = lo, hi
    ext1, ext2 = b[1] - b[0], b[3] - b[2]
    ctr = e1 * (b[0] + b[1]) / 2 + e2 * (b[2] + b[3]) / 2
    if ext1 >= ext2:
        l, w, yaw = ext1, ext2, th
    else:
        l, w, yaw = ext2, ext1, th + np.pi / 2
    top = max(float(np.percentile(p3[:, 2], 98)), zg + 0.3)
    h = max(top - zg, h_p if len(p3) < 30 else 0.3)
    return ctr[0], ctr[1], zg + h / 2, w, l, h, float(yaw), False


def corners2(x, y, l, w, yaw):
    c, s = np.cos(yaw), np.sin(yaw)
    return [(x + c * u - s * v, y + s * u + c * v) for u, v in ((l / 2, w / 2), (-l / 2, w / 2), (-l / 2, -w / 2), (l / 2, -w / 2))]


def clip(subj, cl):
    def area(p):
        return 0.5 * sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))
    if area(cl) < 0:
        cl = cl[::-1]
    out = subj
    for i in range(len(cl)):
        a, b = cl[i], cl[(i + 1) % len(cl)]
        inp, out = out, []
        if not inp:
            break
        ins = lambda p: (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= -1e-12
        def X(p, q):
            a1, b1 = b[1] - a[1], a[0] - b[0]; c1 = a1 * a[0] + b1 * a[1]
            a2, b2 = q[1] - p[1], p[0] - q[0]; c2 = a2 * p[0] + b2 * p[1]
            d = a1 * b2 - a2 * b1
            return ((b2 * c1 - b1 * c2) / d, (a1 * c2 - a2 * c1) / d) if d else q
        for j in range(len(inp)):
            p, q = inp[j], inp[(j + 1) % len(inp)]
            if ins(q):
                if not ins(p):
                    out.append(X(p, q))
                out.append(q)
            elif ins(p):
                out.append(X(p, q))
    return abs(area(out)) if len(out) >= 3 else 0.0


def iou3(a, g):
    """a, g: (x, y, z, w, l, h, yaw)"""
    I2 = clip(corners2(a[0], a[1], a[4], a[3], a[6]), corners2(g[0], g[1], g[4], g[3], g[6]))
    ov = max(0.0, min(a[2] + a[5] / 2, g[2] + g[5] / 2) - max(a[2] - a[5] / 2, g[2] - g[5] / 2))
    I = I2 * ov
    U = a[3] * a[4] * a[5] + g[3] * g[4] * g[5] - I
    return I / U if U > 0 else 0.0


def yaw_err(a, b):
    d = abs(((a - b) % np.pi + np.pi) % np.pi)
    return float(np.degrees(min(d, np.pi - d)))


def main(items_p, sweeps_p, refit_p, out_p):
    t0 = time.time()
    items = json.load(open(items_p, encoding="utf-8"))["items"]
    sweeps = json.load(open(sweeps_p))["items"]
    prior = json.load(open(refit_p, encoding="utf-8"))["meta"]["prior"]
    res = {}
    for it in items:
        P = np.array(it["pts"], float).reshape(-1, 3) / PT
        nsw = 1
        if not it.get("moving") and it["id"] in sweeps and sweeps[it["id"]]["k"]:
            P = np.vstack([P, np.array(sweeps[it["id"]]["p"], float).reshape(-1, 3) / PT])
            nsw = it.get("nsw", 10)
        s = np.array(it["sensor"], float)
        rot = -np.arctan2(s[1], s[0]) - np.pi / 2                  # cảm biến nằm phía -Y
        R = np.array([[np.cos(rot), -np.sin(rot)], [np.sin(rot), np.cos(rot)]])
        Q = P.copy()
        Q[:, :2] = P[:, :2] @ R.T
        sxy = R @ s[:2]
        zg = float(np.percentile(Q[:, 2], 5)) if len(Q) else -it["h"] / 2
        obj = Q[Q[:, 2] > zg + 0.2]
        x, y, zc, w, l, h, yaw, fallback = fit_box(obj, sxy, prior.get(it["cat"], [1.9, 4.6, 1.7]), zg)
        Ri = R.T                                                   # về hệ box GT
        cx, cy = Ri @ np.array([x, y])
        yaw_gt = float(np.arctan2(np.sin(yaw - rot), np.cos(yaw - rot)))
        box = [round(float(v), 3) for v in (cx, cy, zc, w, l, h)] + [round(yaw_gt, 4)]
        g = (0.0, 0.0, 0.0, it["w"], it["l"], it["h"], 0.0)
        res[it["id"]] = {"box": box, "iou": round(iou3(tuple(box), g), 4), "ctr": round(float(np.hypot(cx, cy)), 3),
                         "yaw": round(yaw_err(yaw_gt, 0.0), 2), "n_used": int(len(obj)), "nsw": nsw, "fallback": fallback}
    meta = {"version": VERSION, "generated": time.strftime("%Y-%m-%d %H:%M"), "n": len(res),
            "method": "L-shape + prior kích thước category, 10 sweep cho vật đứng yên, fit trong hệ nhìn từ cảm biến",
            "box_format": "[x, y, z, w, l, h, yaw] trong hệ box GT"}
    json.dump({"meta": meta, "items": res}, open(out_p, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    iou = np.array([r["iou"] for r in res.values()])
    print(f"{len(res)} track, {time.time() - t0:.0f}s, IoU trung vị {np.median(iou):.3f}")
    for lo, hi in ((1, 6), (6, 21), (21, 100), (100, 10**9)):
        sel = [res[i["id"]]["iou"] for i in items if lo <= i["npts"] < hi]
        print(f"  {lo}-{hi}: n={len(sel)} IoU trung vị {np.median(sel):.3f}")


if __name__ == "__main__":
    main(*sys.argv[1:5])
