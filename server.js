const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });
const PORT = process.env.PORT || 3000;

app.use(express.static("public"));
app.get("/health", (_req, res) => res.json({ ok: true, game: "ADAM FC" }));

const rooms = new Map();
const MODES = { "2v2": 2, "5v5": 5, "11v11": 11 };
const FIELD = { w: 900, h: 560 };
const TEAM_NAMES = ["ريال مدريد", "برشلونة", "ليفربول", "مانشستر سيتي", "الأهلي", "الزمالك", "منتخب مصر"];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const code = () => crypto.randomBytes(3).toString("hex").toUpperCase();

function makePlayer(id, name, team, index, total, bot = false) {
  const y = 280 + (index - (total - 1) / 2) * Math.min(34, 210 / total);
  const x = team === 0 ? 140 + (index % 3) * 36 : 760 - (index % 3) * 36;
  return { id, name, team, x, y, homeX: x, homeY: y, vx: 0, vy: 0, bot, radius: total === 11 ? 10 : 14 };
}
function createRoom(host, name, mode, teamA, teamB) {
  const size = MODES[mode];
  const room = {
    code: code(), mode, size, teams: [teamA, teamB], host,
    players: new Map(), state: "waiting", createdAt: Date.now(),
    ball: { x: 450, y: 280, vx: 0, vy: 0 }, score: [0, 0],
    timeLeft: 180, lastTick: Date.now(), lastBroadcast: 0
  };
  room.players.set(host, { id: host, name, team: 0, slot: 0 });
  rooms.set(room.code, room);
  return room;
}
function publicRoom(room) {
  return {
    code: room.code, mode: room.mode, teams: room.teams,
    state: room.state, players: [...room.players.values()].map(p => ({ name: p.name, team: p.team })),
    maxPlayers: room.size * 2
  };
}
function snapshot(room) {
  return {
    code: room.code, mode: room.mode, teams: room.teams, state: room.state,
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, team: p.team, x: p.x, y: p.y, bot: !!p.bot
    })),
    ball: room.ball, score: room.score, timeLeft: room.timeLeft,
    field: FIELD
  };
}
function assignSlot(room, socketId, name, team) {
  const used = new Set([...room.players.values()].filter(p => p.team === team).map(p => p.slot));
  let slot = 0;
  while (used.has(slot) && slot < room.size) slot++;
  if (slot >= room.size) return false;
  room.players.set(socketId, { id: socketId, name, team, slot });
  return true;
}
function startRoom(room) {
  if (room.state === "playing") return;
  room.state = "playing";
  room.timeLeft = 180;
  room.score = [0, 0];
  room.ball = { x: 450, y: 280, vx: 0, vy: 0 };
  // Empty slots are filled with lightweight computer-controlled teammates/opponents.
  for (let team = 0; team < 2; team++) {
    for (let slot = 0; slot < room.size; slot++) {
      const exists = [...room.players.values()].some(p => p.team === team && p.slot === slot);
      if (!exists) {
        const id = `bot-${team}-${slot}`;
        room.players.set(id, { id, name: "CPU", team, slot, bot: true });
      }
    }
  }
  const list = [...room.players.values()];
  for (const p of list) {
    const pos = makePlayer(p.id, p.name, p.team, p.slot, room.size, !!p.bot);
    Object.assign(p, pos);
  }
  room.lastTick = Date.now();
}
function resetKickoff(room, concedingTeam) {
  room.ball = { x: 450, y: 280, vx: concedingTeam === 0 ? 2.5 : -2.5, vy: 0 };
  for (const p of room.players.values()) {
    p.x = p.homeX; p.y = p.homeY; p.vx = 0; p.vy = 0;
  }
}
function updateRoom(room, dt) {
  if (room.state !== "playing") return;
  room.timeLeft = Math.max(0, room.timeLeft - dt / 1000);
  const b = room.ball;
  const all = [...room.players.values()];
  for (const p of all) {
    let dx = 0, dy = 0;
    if (p.bot) {
      const target = p.slot === 0 ? b : { x: p.homeX + (b.x - 450) * 0.2, y: p.homeY + (b.y - 280) * 0.2 };
      dx = target.x - p.x; dy = target.y - p.y;
      const d = Math.hypot(dx, dy) || 1;
      p.vx = dx / d * (p.slot === 0 ? 0.11 : 0.055);
      p.vy = dy / d * (p.slot === 0 ? 0.11 : 0.055);
    } else {
      p.vx = (p.inputX || 0) * 0.19;
      p.vy = (p.inputY || 0) * 0.19;
    }
    p.x = clamp(p.x + p.vx * dt, 18, FIELD.w - 18);
    p.y = clamp(p.y + p.vy * dt, 18, FIELD.h - 18);
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    if (d < p.radius + 12) {
      const a = Math.atan2(b.y - p.y, b.x - p.x);
      b.x = p.x + Math.cos(a) * (p.radius + 12);
      b.y = p.y + Math.sin(a) * (p.radius + 12);
      b.vx += Math.cos(a) * (p.team === 0 ? 0.025 : -0.025);
      b.vy += Math.sin(a) * 0.025;
    }
  }
  b.x += b.vx * dt; b.y += b.vy * dt;
  b.vx *= Math.pow(0.986, dt / 16); b.vy *= Math.pow(0.986, dt / 16);
  if (b.y < 12 || b.y > FIELD.h - 12) { b.vy *= -0.8; b.y = clamp(b.y, 12, FIELD.h - 12); }
  if (b.x < 4 && b.y > 220 && b.y < 340) { room.score[1]++; resetKickoff(room, 0); }
  else if (b.x > FIELD.w - 4 && b.y > 220 && b.y < 340) { room.score[0]++; resetKickoff(room, 1); }
  else if (b.x < 12 || b.x > FIELD.w - 12) { b.vx *= -0.8; b.x = clamp(b.x, 12, FIELD.w - 12); }
  if (room.timeLeft <= 0) room.state = "finished";
}
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const dt = Math.min(50, now - room.lastTick);
    room.lastTick = now;
    updateRoom(room, dt);
    if (now - room.lastBroadcast >= 50) {
      room.lastBroadcast = now;
      io.to(room.code).emit("state", snapshot(room));
    }
  }
}, 25);

io.on("connection", socket => {
  socket.on("createRoom", (data, cb = () => {}) => {
    const name = String(data?.name || "لاعب").slice(0, 18);
    const mode = MODES[data?.mode] ? data.mode : "5v5";
    const teamA = TEAM_NAMES.includes(data?.teamA) ? data.teamA : TEAM_NAMES[0];
    const teamB = TEAM_NAMES.includes(data?.teamB) ? data.teamB : TEAM_NAMES[1];
    const room = createRoom(socket.id, name, mode, teamA, teamB);
    socket.join(room.code);
    socket.data.room = room.code;
    cb({ ok: true, room: publicRoom(room), host: true });
    io.to(room.code).emit("roomUpdate", publicRoom(room));
  });
  socket.on("joinRoom", (data, cb = () => {}) => {
    const room = rooms.get(String(data?.code || "").toUpperCase());
    if (!room) return cb({ ok: false, error: "الغرفة غير موجودة" });
    if (room.state !== "waiting") return cb({ ok: false, error: "المباراة بدأت بالفعل" });
    if (room.players.size >= room.size * 2) return cb({ ok: false, error: "الغرفة ممتلئة" });
    const name = String(data?.name || "لاعب").slice(0, 18);
    const team = data?.team === 1 ? 1 : ( [...room.players.values()].filter(p=>p.team===0).length <= [...room.players.values()].filter(p=>p.team===1).length ? 0 : 1);
    if (!assignSlot(room, socket.id, name, team)) return cb({ ok: false, error: "هذا الفريق مكتمل، اختر الفريق الآخر" });
    socket.join(room.code); socket.data.room = room.code;
    cb({ ok: true, room: publicRoom(room), host: false });
    io.to(room.code).emit("roomUpdate", publicRoom(room));
  });
  socket.on("startMatch", (_data, cb = () => {}) => {
    const room = rooms.get(socket.data.room);
    if (!room) return cb({ ok: false, error: "الغرفة غير موجودة" });
    if (room.host !== socket.id) return cb({ ok: false, error: "مضيف الغرفة فقط يبدأ المباراة" });
    startRoom(room);
    io.to(room.code).emit("matchStarted", snapshot(room));
  });
  socket.on("input", data => {
    const room = rooms.get(socket.data.room);
    const p = room?.players.get(socket.id);
    if (!p || room.state !== "playing") return;
    p.inputX = clamp(Number(data?.x) || 0, -1, 1);
    p.inputY = clamp(Number(data?.y) || 0, -1, 1);
  });
  socket.on("kick", data => {
    const room = rooms.get(socket.data.room);
    const p = room?.players.get(socket.id);
    if (!p || room.state !== "playing") return;
    if (Math.hypot(room.ball.x - p.x, room.ball.y - p.y) > 95) return;
    const angle = Number.isFinite(data?.angle) ? data.angle : (p.team === 0 ? 0 : Math.PI);
    const power = clamp(Number(data?.power) || 4, 2, 10);
    room.ball.vx = Math.cos(angle) * power;
    room.ball.vy = Math.sin(angle) * power;
  });
  socket.on("disconnect", () => {
    const code = socket.data.room, room = rooms.get(code);
    if (!room) return;
    room.players.delete(socket.id);
    if (room.players.size === 0) rooms.delete(code);
    else {
      if (room.host === socket.id) room.host = [...room.players.keys()][0];
      io.to(code).emit("roomUpdate", publicRoom(room));
    }
  });
});

server.listen(PORT, () => console.log(`ADAM FC running on port ${PORT}`));
