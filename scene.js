// 버전 1: 코드로 그림을 자동 생성하고 차이점을 만드는 모듈
// 그림은 도형(primitive) 목록으로 표현되고, 화면(index.html)이 그대로 그립니다.
// 색은 [hue, saturation, lightness] 배열로 저장합니다.
const W = 800;
const H = 560;
const DIFF_COUNT = 7;

function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateScene(seed) {
  const rand = makeRng(seed);
  const R = (a, b) => a + rand() * (b - a);
  const RI = (a, b) => Math.floor(R(a, b + 1));
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  const objs = []; // { prims, eligible, kind }
  const add = (prims, eligible, kind) => objs.push({ prims, eligible, kind });

  // ---------- 하늘 ----------
  const skyH = R(195, 215);
  add([{ t: "grad", x: 0, y: 0, w: W, h: 330, c: [skyH, 70, 62], c2: [skyH - 10, 60, 86] }], false, "sky");

  // 해 (하늘을 4칸으로 나눠 한 칸 차지)
  const skySlots = shuffle([0, 1, 2, 3]);
  const sunX = skySlots[0] * 200 + R(60, 140);
  const sunY = R(55, 90);
  const sunR = R(24, 32);
  const sunPrims = [];
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI * 2 * i) / 8;
    sunPrims.push({
      t: "line",
      x1: sunX + Math.cos(a) * (sunR + 5),
      y1: sunY + Math.sin(a) * (sunR + 5),
      x2: sunX + Math.cos(a) * (sunR + 15),
      y2: sunY + Math.sin(a) * (sunR + 15),
      w: 3,
      c: [45, 95, 55],
    });
  }
  sunPrims.push({ t: "circle", x: sunX, y: sunY, r: sunR, c: [48, 100, 58] });
  add(sunPrims, true, "sun");

  // 산
  const mCount = RI(3, 4);
  for (let i = 0; i < mCount; i++) {
    const cx = R(0, W);
    const mw = R(260, 380);
    const top = R(200, 245);
    add(
      [{ t: "poly", p: [cx - mw / 2, 330, cx + R(-30, 30), top, cx + mw / 2, 330], c: [R(120, 160), R(15, 30), R(45, 60)] }],
      false,
      "mountain"
    );
  }

  // 구름
  for (let k = 1; k <= 3; k++) {
    const cx = skySlots[k] * 200 + R(55, 145);
    const cy = R(40, 140);
    const s = R(0.8, 1.15);
    const col = [0, 0, R(96, 100)];
    add(
      [
        { t: "ellipse", x: cx, y: cy + 8 * s, rx: 46 * s, ry: 16 * s, c: col },
        { t: "circle", x: cx - 18 * s, y: cy, r: 18 * s, c: col },
        { t: "circle", x: cx + 6 * s, y: cy - 8 * s, r: 22 * s, c: col },
        { t: "circle", x: cx + 26 * s, y: cy + 2 * s, r: 15 * s, c: col },
      ],
      true,
      "cloud"
    );
  }

  // 새
  const birds = [];
  for (let tries = 0; birds.length < 5 && tries < 200; tries++) {
    const x = R(40, W - 40);
    const y = R(50, 190);
    if (birds.some((b) => Math.hypot(b[0] - x, b[1] - y) < 70)) continue;
    if (Math.hypot(sunX - x, sunY - y) < sunR + 40) continue;
    birds.push([x, y]);
    const s = R(0.8, 1.2);
    const col = [0, 0, 20];
    add(
      [
        { t: "line", x1: x - 10 * s, y1: y - 5 * s, x2: x, y2: y, w: 2.5, c: col },
        { t: "line", x1: x, y1: y, x2: x + 10 * s, y2: y - 5 * s, w: 2.5, c: col },
      ],
      true,
      "bird"
    );
  }

  // ---------- 땅 ----------
  add([{ t: "rect", x: 0, y: 330, w: W, h: H - 330, c: [R(95, 115), R(45, 60), R(48, 56)] }], false, "ground");

  // 집/나무 자리: 4칸
  const slots = shuffle([0, 1, 2, 3]);
  const houseCount = RI(1, 2);
  const slotKinds = slots.map((s, i) => ({ s, kind: i < houseCount ? "house" : "tree" })).sort((a, b) => a.s - b.s);

  // 길 (첫 번째 집 문에서 아래로)
  const firstHouse = slotKinds.find((k) => k.kind === "house");
  const pathX = firstHouse.s * 190 + 20 + 95;
  add(
    [{ t: "poly", p: [pathX - 12, 405, pathX + 12, 405, pathX + 60, H, pathX - 60, H], c: [35, 35, 72] }],
    false,
    "path"
  );

  for (const { s, kind } of slotKinds) {
    const cx = s * 190 + 20 + 95;
    const base = R(398, 412);
    if (kind === "house") buildHouse(cx, base);
    else buildTree(cx, base);
  }

  function buildHouse(cx, base) {
    const w = R(140, 160);
    const h = R(95, 115);
    const x0 = cx - w / 2;
    const y0 = base - h;
    const wallC = [R(0, 360), R(35, 60), R(70, 82)];
    const roofC = [pick([0, 10, 20, 200, 220, 280]), R(40, 60), R(35, 45)];
    const roofH = R(55, 70);
    // 굴뚝 (지붕 뒤)
    const chX = cx + R(18, w / 2 - 28);
    add([{ t: "rect", x: chX, y: y0 - roofH + 8, w: 16, h: roofH - 10, c: [10, 35, 40] }], true, "chimney");
    add([{ t: "rect", x: x0, y: y0, w, h, c: wallC }], false, "wall");
    add([{ t: "poly", p: [x0 - 12, y0, cx, y0 - roofH, x0 + w + 12, y0], c: roofC }], false, "roof");
    // 문
    const doorW = 28;
    const doorH = 46;
    const doorX = cx - doorW / 2 + R(-15, 15);
    add([{ t: "rect", x: doorX, y: base - doorH, w: doorW, h: doorH, c: [R(15, 35), R(40, 60), R(28, 38)] }], true, "door");
    add([{ t: "circle", x: doorX + doorW - 7, y: base - doorH / 2, r: 2.8, c: [48, 90, 55] }], true, "knob");
    // 창문 2개 (문 양옆)
    for (const side of [-1, 1]) {
      const ww = 26;
      const wh = 24;
      const wx = side < 0 ? x0 + R(10, 18) : x0 + w - ww - R(10, 18);
      const wy = y0 + R(14, 24);
      add(
        [
          { t: "rect", x: wx - 3, y: wy - 3, w: ww + 6, h: wh + 6, c: [0, 0, 98] },
          { t: "rect", x: wx, y: wy, w: ww, h: wh, c: [200, R(50, 70), R(70, 80)] },
          { t: "line", x1: wx + ww / 2, y1: wy, x2: wx + ww / 2, y2: wy + wh, w: 2, c: [0, 0, 98] },
          { t: "line", x1: wx, y1: wy + wh / 2, x2: wx + ww, y2: wy + wh / 2, w: 2, c: [0, 0, 98] },
        ],
        true,
        "window"
      );
    }
    // 지붕 다락 동그란 창
    add(
      [
        { t: "circle", x: cx, y: y0 - roofH * 0.42, r: 9, c: [0, 0, 98] },
        { t: "circle", x: cx, y: y0 - roofH * 0.42, r: 6.5, c: [200, 60, 75] },
      ],
      true,
      "roundwin"
    );
  }

  function buildTree(cx, base) {
    const trunkC = [R(20, 30), R(40, 55), R(25, 35)];
    const leafC = [R(95, 135), R(40, 60), R(30, 42)];
    if (rand() < 0.6) {
      // 둥근 나무
      const th = R(48, 60);
      add([{ t: "rect", x: cx - 8, y: base - th, w: 16, h: th, c: trunkC }], true, "trunk");
      const cy = base - th - R(30, 38);
      const rr = R(38, 46);
      add(
        [
          { t: "circle", x: cx - rr * 0.55, y: cy + 10, r: rr * 0.7, c: leafC },
          { t: "circle", x: cx + rr * 0.55, y: cy + 10, r: rr * 0.7, c: leafC },
          { t: "circle", x: cx, y: cy - 6, r: rr * 0.85, c: leafC },
        ],
        true,
        "canopy"
      );
      // 열매
      const fruitC = pick([[0, 80, 50], [30, 90, 55], [50, 90, 55]]);
      const n = RI(3, 5);
      const placed = [];
      for (let tries = 0; placed.length < n && tries < 100; tries++) {
        const fx = cx + R(-rr * 0.9, rr * 0.9);
        const fy = cy + R(-rr * 0.6, rr * 0.6);
        if (placed.some((p) => Math.hypot(p[0] - fx, p[1] - fy) < 40)) continue;
        placed.push([fx, fy]);
        add([{ t: "circle", x: fx, y: fy, r: R(4, 5.5), c: fruitC }], true, "fruit");
      }
    } else {
      // 뾰족한 나무
      const th = R(28, 36);
      add([{ t: "rect", x: cx - 7, y: base - th, w: 14, h: th, c: trunkC }], true, "trunk");
      const prims = [];
      for (let i = 0; i < 3; i++) {
        const yb = base - th - i * 34;
        const hw = 48 - i * 11;
        prims.push({ t: "poly", p: [cx - hw, yb, cx, yb - 52, cx + hw, yb], c: leafC });
      }
      add(prims, true, "pine");
      // 장식 (작은 별)
      const sx = cx;
      const sy = base - th - 2 * 34 - 52 - 6;
      const star = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (Math.PI * i) / 5;
        const rr = i % 2 ? 3.5 : 8;
        star.push(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr);
      }
      add([{ t: "poly", p: star, c: [50, 95, 55] }], true, "star");
    }
  }

  // ---------- 앞쪽 소품 (지터 격자) ----------
  const cols = 9;
  const cellW = W / cols;
  let mailboxPlaced = false;
  for (const rowY of [472, 528]) {
    for (let i = 0; i < cols; i++) {
      const x = i * cellW + cellW / 2 + R(-14, 14);
      const y = rowY + R(-8, 8);
      const roll = rand();
      if (!mailboxPlaced && rowY === 472 && i === RI(0, 8)) {
        mailboxPlaced = true;
        buildMailbox(x, y + 18);
      } else if (roll < 0.5) buildFlower(x, y + 18);
      else if (roll < 0.65) buildRock(x, y + 8);
      else if (roll < 0.8) buildMushroom(x, y + 16);
      else if (roll < 0.9) buildBush(x, y + 14);
    }
  }

  function buildFlower(x, y) {
    const petalC = [pick([0, 30, 55, 280, 320, 200]), R(70, 90), R(60, 70)];
    const centerC = [R(40, 50), 95, R(45, 55)];
    const prims = [
      { t: "line", x1: x, y1: y, x2: x, y2: y - 26, w: 2.5, c: [110, 50, 32] },
      { t: "ellipse", x: x + 6, y: y - 10, rx: 6, ry: 3, c: [110, 50, 38] },
    ];
    for (let i = 0; i < 5; i++) {
      const a = (Math.PI * 2 * i) / 5 - Math.PI / 2;
      prims.push({ t: "circle", x: x + Math.cos(a) * 6.5, y: y - 30 + Math.sin(a) * 6.5, r: 5, c: petalC });
    }
    prims.push({ t: "circle", x, y: y - 30, r: 4, c: centerC });
    add(prims, true, "flower");
  }

  function buildRock(x, y) {
    const rx = R(15, 22);
    const ry = R(9, 13);
    add(
      [
        { t: "ellipse", x, y, rx, ry, c: [R(20, 40), R(5, 12), R(52, 62)] },
        { t: "ellipse", x: x - rx * 0.35, y: y - ry * 0.35, rx: rx * 0.3, ry: ry * 0.25, c: [0, 0, 80] },
      ],
      true,
      "rock"
    );
  }

  function buildMushroom(x, y) {
    const capC = pick([[0, 75, 50], [30, 70, 50], [280, 40, 55]]);
    const cap = [];
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI + (Math.PI * i) / 10;
      cap.push(x + Math.cos(a) * 14, y - 14 + Math.sin(a) * 12);
    }
    add(
      [
        { t: "rect", x: x - 4, y: y - 15, w: 8, h: 15, c: [40, 30, 90] },
        { t: "poly", p: cap, c: capC },
        { t: "circle", x: x - 5, y: y - 20, r: 2.3, c: [0, 0, 98] },
        { t: "circle", x: x + 5, y: y - 18, r: 2, c: [0, 0, 98] },
      ],
      true,
      "mushroom"
    );
  }

  function buildBush(x, y) {
    const c = [R(95, 130), R(40, 55), R(32, 40)];
    add(
      [
        { t: "circle", x: x - 10, y: y - 6, r: 10, c },
        { t: "circle", x: x + 10, y: y - 6, r: 10, c },
        { t: "circle", x, y: y - 13, r: 12, c },
      ],
      true,
      "bush"
    );
  }

  function buildMailbox(x, y) {
    add(
      [
        { t: "rect", x: x - 2.5, y: y - 30, w: 5, h: 30, c: [25, 40, 30] },
        { t: "rect", x: x - 12, y: y - 44, w: 24, h: 15, c: [210, 50, 45] },
        { t: "rect", x: x + 10, y: y - 50, w: 3, h: 12, c: [0, 85, 50] },
      ],
      true,
      "mailbox"
    );
  }

  // ---------- 차이점 만들기 ----------
  const left = objs.map((o) => ({ ...o, prims: o.prims.map((p) => ({ ...p, c: p.c && [...p.c], c2: p.c2 && [...p.c2], p: p.p && [...p.p] })) }));
  const right = objs.map((o) => ({ ...o, prims: o.prims.map((p) => ({ ...p, c: p.c && [...p.c], c2: p.c2 && [...p.c2], p: p.p && [...p.p] })) }));

  const diffs = [];
  const candidates = shuffle(objs.map((o, i) => i).filter((i) => objs[i].eligible));
  for (const i of candidates) {
    if (diffs.length >= DIFF_COUNT) break;
    const box = bboxOf(objs[i].prims);
    const size = Math.max(box.w, box.h);
    if (size > 140) continue;

    // 가능한 변화 종류
    // 어려운 난이도: 큰 물체는 통째로 없애지 않음 (너무 티 나서)
    const types = ["color"];
    if (size <= 60 && !["trunk", "canopy", "pine"].includes(objs[i].kind)) types.push("remove");
    if (size >= 14 && size <= 110) types.push("scale");
    if (size <= 50) types.push("move");
    const type = pick(types);

    let region = { x: box.x + box.w / 2, y: box.y + box.h / 2, r: size / 2 + 6 };
    let dx = 0;
    let dy = 0;
    if (type === "move") {
      dx = pick([-1, 1]) * R(14, 20);
      dy = pick([-1, 1]) * R(0, 8);
      const ux = Math.min(box.x, box.x + dx);
      const uy = Math.min(box.y, box.y + dy);
      const uw = box.w + Math.abs(dx);
      const uh = box.h + Math.abs(dy);
      region = { x: ux + uw / 2, y: uy + uh / 2, r: Math.max(uw, uh) / 2 + 6 };
    }
    if (type === "scale") region.r = (size * 1.3) / 2 + 6;
    region.r = Math.min(Math.max(region.r, 18), 72);
    if (region.x - region.r < 0 || region.x + region.r > W || region.y - region.r < 0 || region.y + region.r > H) {
      if (type === "move" || type === "scale") continue;
    }
    if (diffs.some((d) => Math.hypot(d.x - region.x, d.y - region.y) < d.r + region.r + 4)) continue;

    const target = rand() < 0.5 ? left : right;
    const obj = target[i];
    if (type === "remove") obj.removed = true;
    else if (type === "color") {
      const colored = obj.prims.filter((p) => p.c);
      const p = pick(colored);
      const [h, s, l] = p.c;
      if (s < 15) p.c = [pick([0, 210, 45]), 55, Math.min(80, Math.max(30, l > 50 ? l - 22 : l + 22))];
      else p.c = [(h + pick([-1, 1]) * R(55, 120) + 360) % 360, s, l];
      // 같은 색을 쓰는 같은 물체의 부분도 함께 (꽃잎 전체 등). 꽃은 절반 확률로 한 장만
      if (!(obj.kind === "flower" && rand() < 0.5)) {
        for (const q of obj.prims) if (q !== p && q.c && sameColor(q.c, [h, s, l])) q.c = [...p.c];
      }
    } else if (type === "scale") {
      const k = rand() < 0.5 ? 1.25 : 0.78;
      const cx = box.x + box.w / 2;
      const cy = box.y + box.h / 2;
      obj.prims = obj.prims.map((p) => scalePrim(p, cx, cy, k));
    } else if (type === "move") {
      obj.prims = obj.prims.map((p) => scalePrim(p, 0, 0, 1, dx, dy));
    }
    diffs.push({ x: round(region.x), y: round(region.y), r: round(region.r) });
  }

  const flat = (list) => list.filter((o) => !o.removed).flatMap((o) => o.prims).map(roundPrim);
  return { W, H, left: flat(left), right: flat(right), diffs };
}

function sameColor(a, b) {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

function round(v) {
  return Math.round(v * 10) / 10;
}

function roundPrim(p) {
  const o = { ...p };
  for (const k of ["x", "y", "w", "h", "r", "rx", "ry", "x1", "y1", "x2", "y2"]) if (o[k] != null) o[k] = round(o[k]);
  if (o.p) o.p = o.p.map(round);
  if (o.c) o.c = o.c.map((v) => Math.round(v));
  if (o.c2) o.c2 = o.c2.map((v) => Math.round(v));
  return o;
}

function bboxOf(prims) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const ext = (a, b, c, d) => {
    x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d);
  };
  for (const p of prims) {
    if (p.t === "rect" || p.t === "grad") ext(p.x, p.y, p.x + p.w, p.y + p.h);
    else if (p.t === "circle") ext(p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r);
    else if (p.t === "ellipse") ext(p.x - p.rx, p.y - p.ry, p.x + p.rx, p.y + p.ry);
    else if (p.t === "line") ext(Math.min(p.x1, p.x2) - p.w, Math.min(p.y1, p.y2) - p.w, Math.max(p.x1, p.x2) + p.w, Math.max(p.y1, p.y2) + p.w);
    else if (p.t === "poly") for (let i = 0; i < p.p.length; i += 2) ext(p.p[i], p.p[i + 1], p.p[i], p.p[i + 1]);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// (cx,cy) 기준 k배 확대 후 (dx,dy) 이동
function scalePrim(p, cx, cy, k, dx = 0, dy = 0) {
  const X = (v) => cx + (v - cx) * k + dx;
  const Y = (v) => cy + (v - cy) * k + dy;
  const o = { ...p };
  if (o.t === "rect") { o.x = X(p.x); o.y = Y(p.y); o.w = p.w * k; o.h = p.h * k; }
  else if (o.t === "circle") { o.x = X(p.x); o.y = Y(p.y); o.r = p.r * k; }
  else if (o.t === "ellipse") { o.x = X(p.x); o.y = Y(p.y); o.rx = p.rx * k; o.ry = p.ry * k; }
  else if (o.t === "line") { o.x1 = X(p.x1); o.y1 = Y(p.y1); o.x2 = X(p.x2); o.y2 = Y(p.y2); }
  else if (o.t === "poly") o.p = p.p.map((v, i) => (i % 2 ? Y(v) : X(v)));
  return o;
}

module.exports = { generateScene, SCENE_W: W, SCENE_H: H };
