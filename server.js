// 온라인 틀린그림찾기 (2인 대결) 서버 — 외부 라이브러리 없이 Node.js만으로 동작합니다.
// 버전 1: 코드로 그림 자동 생성 / 버전 2: 참여자가 올린 사진 5장으로 차이 자동 생성
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { generateScene, SCENE_W, SCENE_H } = require("./scene");

const PORT = process.env.PORT || 3000;
const STAGES = 5;
const STAGE_MS = (Number(process.env.STAGE_SECONDS) || 90) * 1000; // 스테이지당 90초
const COUNTDOWN_MS = 3000;
const REVEAL_MS = 8000; // 스테이지 끝나고 정답 보여주는 시간 (8초)
const PENALTY_MS = 3000; // 틀리게 누르면 3초 클릭 금지
const PHOTO_DIFFS = 6;
const MAX_PHOTO_BYTES = 1500 * 1024;
const ROOM_TTL_MS = 30 * 60 * 1000;

const INDEX_PATH = [path.join(__dirname, "public", "index.html"), path.join(__dirname, "index.html")].find((p) =>
  fs.existsSync(p)
);
if (!INDEX_PATH) {
  console.error("index.html 파일을 찾을 수 없어요. server.js와 같은 위치에 index.html을 올려주세요.");
  process.exit(1);
}
const INDEX_HTML = fs.readFileSync(INDEX_PATH);

const rooms = new Map();

function genCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do code = Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join("");
  while (rooms.has(code));
  return code;
}

function createRoom(code) {
  const room = {
    code,
    mode: 1, // 1 = 자동 그림, 2 = 내 사진
    players: { 1: null, 2: null },
    names: { 1: "", 2: "" },
    photos: [], // { id, by, buf, w, h, grid }
    phase: "lobby", // lobby | countdown | playing | reveal | final
    stageIdx: 0,
    stages: [],
    gameNo: 0,
    found: [], // { i, by }
    scores: { 1: 0, 2: 0 },
    lockUntil: { 1: 0, 2: 0 },
    phaseEnd: 0,
    timer: null,
    clients: new Map(),
    emptySince: Date.now(),
  };
  rooms.set(code, room);
  return room;
}

function isOnline(room, id) {
  return !!id && room.clients.has(id) && room.clients.get(id).size > 0;
}

function stageKey(room) {
  return `${room.gameNo}-${room.stageIdx}`;
}

function publicState(room) {
  const now = Date.now();
  const stage = room.stages[room.stageIdx];
  const showAll = room.phase === "reveal" || room.phase === "final";
  return {
    code: room.code,
    mode: room.mode,
    phase: room.phase,
    stageIdx: room.stageIdx,
    stageCount: STAGES,
    stageKey: stage ? stageKey(room) : null,
    diffCount: stage ? stage.diffs.length : 0,
    found: stage ? room.found.map((f) => ({ ...stage.diffs[f.i], i: f.i, by: f.by })) : [],
    reveal: stage && showAll ? stage.diffs : null,
    scores: room.scores,
    timeLeft: room.phaseEnd ? Math.max(0, room.phaseEnd - now) : null,
    stageMs: STAGE_MS,
    lockLeft: { 1: Math.max(0, room.lockUntil[1] - now), 2: Math.max(0, room.lockUntil[2] - now) },
    photos: room.photos.map((p) => ({ id: p.id, by: p.by })),
    seats: {
      1: { taken: !!room.players[1], name: room.names[1], online: isOnline(room, room.players[1]) },
      2: { taken: !!room.players[2], name: room.names[2], online: isOnline(room, room.players[2]) },
    },
  };
}

function broadcast(room) {
  const state = publicState(room);
  for (const [id, set] of room.clients) {
    const you = room.players[1] === id ? 1 : room.players[2] === id ? 2 : 0;
    const data = `data: ${JSON.stringify({ ...state, you })}\n\n`;
    for (const res of set) res.write(data);
  }
}

// ---------- 진행 ----------
function setPhase(room, phase, ms, next) {
  if (room.timer) clearTimeout(room.timer);
  room.timer = null;
  room.phase = phase;
  room.phaseEnd = ms ? Date.now() + ms : 0;
  if (ms && next) {
    room.timer = setTimeout(() => {
      room.timer = null;
      next();
      broadcast(room);
    }, ms);
  }
}

function startGame(room) {
  room.gameNo++;
  room.scores = { 1: 0, 2: 0 };
  room.stages = [];
  if (room.mode === 1) {
    for (let i = 0; i < STAGES; i++) room.stages.push(makeSceneStage());
  } else {
    const order = shuffle(room.photos.slice(0, STAGES));
    for (const photo of order) room.stages.push(makePhotoStage(photo));
  }
  beginStage(room, 0);
}

function beginStage(room, idx) {
  room.stageIdx = idx;
  room.found = [];
  room.lockUntil = { 1: 0, 2: 0 };
  setPhase(room, "countdown", COUNTDOWN_MS, () => setPhase(room, "playing", STAGE_MS, () => endStage(room)));
}

function endStage(room) {
  setPhase(room, "reveal", REVEAL_MS, () => {
    if (room.stageIdx + 1 < room.stages.length) beginStage(room, room.stageIdx + 1);
    else setPhase(room, "final", 0);
  });
}

function backToLobby(room) {
  setPhase(room, "lobby", 0);
  room.stages = [];
  room.found = [];
  room.stageIdx = 0;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function makeSceneStage() {
  const scene = generateScene(crypto.randomInt(2 ** 31));
  // 판정용 좌표는 0~1 비율 (r은 가로 기준)
  return {
    kind: "scene",
    render: { kind: "scene", W: scene.W, H: scene.H, left: scene.left, right: scene.right },
    diffs: scene.diffs.map((d) => ({ x: d.x / SCENE_W, y: d.y / SCENE_H, r: d.r / SCENE_W })),
    aspect: SCENE_H / SCENE_W,
  };
}

// 사진에서 무늬(밝기 변화)가 많은 칸을 골라 차이를 만듭니다. 실제 변형은 화면에서 같은 값으로 적용.
function makePhotoStage(photo) {
  const { cols, rows, v, s } = photo.grid;
  const aspect = photo.h / photo.w;
  const cells = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) cells.push({ c, r, v: v[r * cols + c] || 0, s: s[r * cols + c] || 0 });
  const sorted = cells.slice().sort((a, b) => b.v - a.v);
  const strong = sorted.slice(0, Math.max(8, Math.floor(cells.length * 0.45))).filter((c) => c.v > 6);
  const R = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  const ops = [];
  const tryFill = (pool) => {
    for (const cell of shuffle(pool.slice())) {
      if (ops.length >= PHOTO_DIFFS) return;
      const r = R(0.034, 0.05); // 가로 대비 반지름 (작을수록 어려움)
      const x = (cell.c + R(0.25, 0.75)) / cols;
      const y = (cell.r + R(0.25, 0.75)) / rows;
      const ry = r / aspect; // 세로 비율로 환산한 반지름
      if (x - r < 0.02 || x + r > 0.98 || y - ry < 0.02 || y + ry > 0.98) continue;
      if (ops.some((o) => Math.hypot(o.x - x, (o.y - y) * aspect) < (o.r + r) * 1.4)) continue;

      const types = ["bright", "clone", "mirror", "blur"];
      if (cell.s > 0.18) types.push("hue", "hue");
      const type = pick(types);
      const op = { type, x, y, r };
      if (type === "hue") op.p = pick([1, 2]);
      if (type === "bright") op.p = pick([1.45, 0.55]);
      if (type === "blur") op.p = 6;
      if (type === "clone") {
        // 다른 무늬 있는 칸에서 복사
        const src = shuffle(strong.slice()).find((sc) => {
          const sx = (sc.c + 0.5) / cols;
          const sy = (sc.r + 0.5) / rows;
          return (
            Math.hypot(sx - x, (sy - y) * aspect) > r * 4 &&
            sx - r > 0.01 && sx + r < 0.99 && sy - ry > 0.01 && sy + ry < 0.99
          );
        });
        if (!src) continue;
        op.sx = (src.c + 0.5) / cols;
        op.sy = (src.r + 0.5) / rows;
      }
      ops.push(op);
    }
  };
  tryFill(strong);
  if (ops.length < PHOTO_DIFFS) tryFill(cells); // 무늬가 적은 사진이면 범위를 넓혀서
  const side = Math.random() < 0.5 ? "left" : "right";
  return {
    kind: "photo",
    render: { kind: "photo", photoId: photo.id, w: photo.w, h: photo.h, ops, side },
    diffs: ops.map((o) => ({ x: o.x, y: o.y, r: o.r })),
    aspect,
  };
}

// ---------- HTTP ----------
function readBody(req, limit) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        req.destroy();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString() || "{}"));
      } catch {
        resolve({});
      }
    });
  });
}

function json(res, status, obj) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

const cleanName = (n) => String(n || "").trim().slice(0, 12);
const validId = (id) => typeof id === "string" && /^[a-zA-Z0-9-]{8,64}$/.test(id);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname;

  if (req.method === "GET" && (p === "/" || p === "/index.html")) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(INDEX_HTML);
  }
  if (req.method === "GET" && p === "/health") return json(res, 200, { ok: true });

  if (req.method === "POST" && p === "/api/create") return json(res, 200, { code: createRoom(genCode()).code });

  if (req.method === "GET" && p === "/api/events") {
    const room = rooms.get(String(url.searchParams.get("room") || "").toUpperCase());
    const id = url.searchParams.get("id");
    if (!room) return json(res, 404, { error: "방이 없어요" });
    if (!validId(id)) return json(res, 400, { error: "잘못된 요청" });
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(": connected\n\n");
    if (!room.clients.has(id)) room.clients.set(id, new Set());
    room.clients.get(id).add(res);
    broadcast(room);
    const ping = setInterval(() => res.write(": ping\n\n"), 20000);
    req.on("close", () => {
      clearInterval(ping);
      const set = room.clients.get(id);
      if (set) {
        set.delete(res);
        if (!set.size) room.clients.delete(id);
      }
      if (!room.clients.size) room.emptySince = Date.now();
      broadcast(room);
    });
    return;
  }

  // 현재 스테이지 그림 데이터
  if (req.method === "GET" && p === "/api/stage") {
    const room = rooms.get(String(url.searchParams.get("room") || "").toUpperCase());
    if (!room) return json(res, 404, { error: "방이 없어요" });
    const stage = room.stages[room.stageIdx];
    if (!stage || url.searchParams.get("key") !== stageKey(room)) return json(res, 404, { error: "스테이지 없음" });
    return json(res, 200, process.env.DEBUG_DIFFS ? { ...stage.render, diffs: stage.diffs } : stage.render);
  }

  // 업로드된 사진
  if (req.method === "GET" && p === "/api/photo") {
    const room = rooms.get(String(url.searchParams.get("room") || "").toUpperCase());
    const photo = room && room.photos.find((ph) => ph.id === url.searchParams.get("pid"));
    if (!photo) return json(res, 404, { error: "사진 없음" });
    res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" });
    return res.end(photo.buf);
  }

  if (req.method === "POST" && p.startsWith("/api/")) {
    const body = await readBody(req, p === "/api/photo-upload" ? 3 * 1024 * 1024 : 10000);
    if (!body) return json(res, 413, { error: "사진이 너무 커요" });
    const room = rooms.get(String(body.room || "").toUpperCase());
    if (!room) return json(res, 404, { error: "방이 없어요" });
    if (!validId(body.id)) return json(res, 400, { error: "잘못된 요청" });
    const id = body.id;
    const me = room.players[1] === id ? 1 : room.players[2] === id ? 2 : 0;
    const bothHere = room.players[1] && room.players[2];

    if (p === "/api/sit") {
      const color = Number(body.seat);
      if (color !== 1 && color !== 2) return json(res, 400, { error: "잘못된 자리" });
      if (me) return json(res, 400, { error: "이미 참가 중이에요" });
      const owner = room.players[color];
      if (owner && isOnline(room, owner)) return json(res, 409, { error: "이미 누가 있어요" });
      room.players[color] = id;
      room.names[color] = cleanName(body.name) || `플레이어${color}`;
      broadcast(room);
      return json(res, 200, { ok: true });
    }

    if (!me) return json(res, 403, { error: "관전 중이에요" });

    if (p === "/api/leave") {
      room.players[me] = null;
      room.names[me] = "";
      broadcast(room);
      return json(res, 200, { ok: true });
    }

    if (p === "/api/mode") {
      if (room.phase !== "lobby") return json(res, 400, { error: "게임 중에는 바꿀 수 없어요" });
      const mode = Number(body.mode);
      if (mode !== 1 && mode !== 2) return json(res, 400, { error: "잘못된 버전" });
      room.mode = mode;
      broadcast(room);
      return json(res, 200, { ok: true });
    }

    if (p === "/api/photo-upload") {
      if (room.phase !== "lobby") return json(res, 400, { error: "게임 중에는 올릴 수 없어요" });
      if (room.photos.length >= STAGES) return json(res, 400, { error: `사진은 ${STAGES}장까지예요` });
      const data = String(body.data || "");
      const m = data.match(/^data:image\/jpeg;base64,(.+)$/);
      if (!m) return json(res, 400, { error: "이미지 형식이 이상해요" });
      const buf = Buffer.from(m[1], "base64");
      if (buf.length > MAX_PHOTO_BYTES) return json(res, 413, { error: "사진이 너무 커요" });
      const w = Number(body.w);
      const h = Number(body.h);
      const g = body.grid || {};
      const cols = Number(g.cols);
      const rows = Number(g.rows);
      if (!(w > 50 && h > 50 && w <= 2000 && h <= 2000)) return json(res, 400, { error: "사진 크기가 이상해요" });
      if (!(cols > 0 && rows > 0 && cols * rows <= 1000 && Array.isArray(g.v) && Array.isArray(g.s)))
        return json(res, 400, { error: "사진 분석 정보가 없어요" });
      room.photos.push({
        id: crypto.randomBytes(6).toString("hex"),
        by: me,
        buf,
        w,
        h,
        grid: { cols, rows, v: g.v.slice(0, cols * rows).map(Number), s: g.s.slice(0, cols * rows).map(Number) },
      });
      broadcast(room);
      return json(res, 200, { ok: true });
    }

    if (p === "/api/photo-delete") {
      if (room.phase !== "lobby") return json(res, 400, { error: "게임 중에는 지울 수 없어요" });
      room.photos = room.photos.filter((ph) => ph.id !== body.pid);
      broadcast(room);
      return json(res, 200, { ok: true });
    }

    if (p === "/api/start") {
      if (room.phase !== "lobby" && room.phase !== "final") return json(res, 400, { error: "이미 진행 중이에요" });
      if (!bothHere) return json(res, 400, { error: "상대가 아직 없어요" });
      if (room.mode === 2 && room.photos.length < STAGES)
        return json(res, 400, { error: `사진 ${STAGES}장이 필요해요 (지금 ${room.photos.length}장)` });
      startGame(room);
      broadcast(room);
      return json(res, 200, { ok: true });
    }

    if (p === "/api/lobby") {
      if (room.phase !== "final") return json(res, 400, { error: "게임이 끝난 뒤에 할 수 있어요" });
      backToLobby(room);
      broadcast(room);
      return json(res, 200, { ok: true });
    }

    if (p === "/api/click") {
      if (room.phase !== "playing") return json(res, 400, { error: "지금은 찾을 수 없어요" });
      const now = Date.now();
      if (room.lockUntil[me] > now) return json(res, 429, { error: "잠깐! 클릭 금지 중", lockLeft: room.lockUntil[me] - now });
      const x = Number(body.x);
      const y = Number(body.y);
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return json(res, 400, { error: "잘못된 위치" });
      const stage = room.stages[room.stageIdx];
      const dist = (d) => Math.hypot(d.x - x, (d.y - y) * stage.aspect);
      // 이미 찾은 곳 근처는 무시 (패널티 없음)
      if (room.found.some((f) => dist(stage.diffs[f.i]) < stage.diffs[f.i].r * 1.2))
        return json(res, 200, { result: "already" });
      const hit = stage.diffs.findIndex((d, i) => !room.found.some((f) => f.i === i) && dist(d) < d.r * 1.15);
      if (hit < 0) {
        room.lockUntil[me] = now + PENALTY_MS;
        broadcast(room);
        return json(res, 200, { result: "wrong" });
      }
      room.found.push({ i: hit, by: me });
      room.scores[me]++;
      if (room.found.length >= stage.diffs.length) endStage(room);
      broadcast(room);
      return json(res, 200, { result: "hit" });
    }
  }

  json(res, 404, { error: "not found" });
});

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (!room.clients.size && now - room.emptySince > ROOM_TTL_MS) {
      if (room.timer) clearTimeout(room.timer);
      rooms.delete(code);
    }
  }
}, 60 * 1000);

server.listen(PORT, () => console.log(`틀린그림찾기 서버 실행 중: http://localhost:${PORT}`));
