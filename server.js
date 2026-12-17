const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const players = new Map();

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'ONLINE', active_pilots: players.size }));
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('SkyContract Multiplayer Combat Server Running');
});

const wss = new WebSocketServer({ server });

function broadcast(payload, excludeUserId = null) {
  const data = JSON.stringify(payload);
  for (const [uid, p] of players.entries()) {
    if (uid !== excludeUserId && p.ws.readyState === 1) {
      p.ws.send(data);
    }
  }
}

wss.on('connection', (ws) => {
  let currentUserId = null;

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());

      if (msg.type === 'JOIN') {
        currentUserId = msg.userId;
        players.set(currentUserId, {
          ws,
          userId: msg.userId,
          callsign: msg.callsign || 'PILOT',
          jetCode: msg.jetCode || '1001',
          faction: msg.faction || 'ALLIED',
          pos: msg.pos || { x: 0, y: 420, z: 400 },
          rot: msg.rot || { x: 0, y: 0, z: 0 },
          hp: 100,
          disconnectedAt: null
        });
        console.log(`[JOIN] ${msg.callsign} (${msg.jetCode}) entered airspace.`);
      }

      if (msg.type === 'TELEMETRY' && currentUserId && players.has(currentUserId)) {
        const p = players.get(currentUserId);
        p.pos = msg.pos;
        p.rot = msg.rot;
        p.hp = msg.hp;
      }

      if (msg.type === 'MISSILE_FIRED' || msg.type === 'INTERCEPT_WARNING' || msg.type === 'DECLARE_OUT') {
        broadcast({
          type: msg.type,
          fromId: currentUserId,
          fromCallsign: players.get(currentUserId)?.callsign || 'UNKNOWN',
          targetId: msg.targetId || null,
          detail: msg.detail || ''
        }, currentUserId);
      }
    } catch (err) {
      console.error('Bad packet:', err.message);
    }
  });

  ws.on('close', () => {
    if (currentUserId && players.has(currentUserId)) {
      const p = players.get(currentUserId);
      p.disconnectedAt = Date.now();
      console.log(`[DISCONNECT] ${p.callsign} — 30s Autopilot Grace Period started.`);
      setTimeout(() => {
        const check = players.get(currentUserId);
        if (check && check.disconnectedAt && Date.now() - check.disconnectedAt >= 29000) {
          players.delete(currentUserId);
          broadcast({ type: 'PILOT_LEFT', userId: currentUserId, callsign: check.callsign });
        }
      }, 30000);
    }
  });
});

setInterval(() => {
  const snapshot = [];
  for (const [, p] of players.entries()) {
    if (p.disconnectedAt) {
      p.pos.z -= 4.5;
      p.pos.x += Math.sin(Date.now() * 0.002) * 3.0;
    }
    snapshot.push({
      userId: p.userId,
      callsign: p.callsign,
      jetCode: p.jetCode,
      faction: p.faction,
      pos: p.pos,
      rot: p.rot,
      hp: p.hp
    });
  }
  if (snapshot.length > 0) {
    broadcast({ type: 'WORLD_STATE', players: snapshot });
  }
}, 50);

server.listen(PORT, () => {
  console.log(`SkyContract Combat Server listening on port ${PORT}`);
});
