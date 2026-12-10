const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim());
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
  },
});
const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 2;
const CHARACTERS = ["fuego", "agua"];
const players = new Map();

app.use(express.static(path.join(__dirname, "public")));

function getLobbyState(player) {
  const occupied = { fuego: false, agua: false };
  for (const other of players.values()) {
    if (other.character) occupied[other.character] = true;
  }

  return {
    miPersonaje: player.character,
    ocupados: occupied,
    jugadores: players.size,
    iniciado: player.started,
  };
}

function sendLobbyStates() {
  for (const [id, player] of players) {
    io.to(id).emit("estado_lobby", getLobbyState(player));
  }
}

io.on("connection", (socket) => {
  if (players.size >= MAX_PLAYERS) {
    socket.emit("lobby_lleno");
    socket.disconnect(true);
    return;
  }

  const player = { character: null, started: false, lastPositionAt: 0 };
  players.set(socket.id, player);
  sendLobbyStates();

  socket.on("elegir_personaje", (character) => {
    if (!players.has(socket.id) || player.started) return;
    if (!CHARACTERS.includes(character)) {
      socket.emit("error_lobby", "El personaje seleccionado no es válido.");
      return;
    }

    if (player.character) {
      socket.emit("error_lobby", "Ya elegiste un personaje.");
      return;
    }

    const alreadyTaken = Array.from(players.entries()).some(
      ([id, other]) => id !== socket.id && other.character === character
    );
    if (alreadyTaken) {
      socket.emit("error_lobby", "Ese personaje ya fue elegido.");
      sendLobbyStates();
      return;
    }

    player.character = character;
    sendLobbyStates();

    if (players.size === MAX_PLAYERS && Array.from(players.values()).every((p) => p.character)) {
      for (const [id, current] of players) {
        current.started = true;
        const partner = Array.from(players.entries()).find(([otherId]) => otherId !== id)[1];
        io.to(id).emit("iniciar_juego", {
          personaje: current.character,
          otroPersonaje: partner.character,
        });
      }
      sendLobbyStates();
    }
  });

  socket.on("posicion_jugador", (position) => {
    if (!players.has(socket.id) || !player.started || !position) return;
    const { x, y } = position;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    const now = Date.now();
    if (now - player.lastPositionAt < 40) return;
    player.lastPositionAt = now;

    socket.broadcast.emit("posicion_companero", {
      personaje: player.character,
      x: Math.max(0, Math.min(960, x)),
      y: Math.max(0, Math.min(540, y)),
    });
  });

  socket.on("disconnect", () => {
    const wasPlaying = player.started;
    players.delete(socket.id);

    if (wasPlaying) {
      for (const [id] of players) {
        const remainingPlayer = players.get(id);
        remainingPlayer.started = false;
        io.to(id).emit("companero_desconectado");
      }
    }
    sendLobbyStates();
  });
});

server.listen(PORT, () => {
  console.log(`Servidor listo en http://localhost:${PORT}`);
});
