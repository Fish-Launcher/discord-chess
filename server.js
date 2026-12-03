import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { Chess } from "chess.js";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

app.use(express.static(path.join(__dirname, "dist")));

const rooms = new Map();

function getBestBotMove(chess) {
  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) return null;

  const pieceValues = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  let bestMove = moves[Math.floor(Math.random() * moves.length)];
  let bestScore = -999;

  for (const move of moves) {
    let score = Math.random() * 0.5;
    if (move.captured) {
      score += pieceValues[move.captured] * 10;
    }
    chess.move(move);
    if (chess.inCheck()) score += 2;
    if (chess.isCheckmate()) score += 1000;
    chess.undo();

    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }
  return bestMove;
}

io.on("connection", (socket) => {
  socket.on("joinRoom", ({ instanceId, username, mode }) => {
    socket.join(instanceId);

    if (!rooms.has(instanceId)) {
      rooms.set(instanceId, {
        chess: new Chess(),
        players: {},
        mode: mode || "bot",
        lastMove: null,
      });
    }

    const room = rooms.get(instanceId);

    if (mode && room.mode !== mode) {
      room.mode = mode;
      room.chess.reset();
      room.lastMove = null;
      if (mode === "bot") {
        room.players.w = { id: socket.id, name: username };
        room.players.b = { id: "BOT", name: "Chess Bot" };
      } else {
        room.players = { w: { id: socket.id, name: username } };
      }
    } else {
      if (!room.players.w) {
        room.players.w = { id: socket.id, name: username };
      } else if (room.mode === "pvp" && !room.players.b && room.players.w.id !== socket.id) {
        room.players.b = { id: socket.id, name: username };
      }

      if (room.mode === "bot") {
        room.players.b = { id: "BOT", name: "Chess Bot" };
      }
    }

    emitRoomState(instanceId, room);
  });

  socket.on("makeMove", ({ instanceId, from, to }) => {
    const room = rooms.get(instanceId);
    if (!room) return;

    const turn = room.chess.turn();
    const activePlayer = room.players[turn];

    if (!activePlayer || activePlayer.id !== socket.id) return;

    try {
      const move = room.chess.move({ from, to, promotion: "q" });
      if (!move) return;

      room.lastMove = { from: move.from, to: move.to, captured: move.captured };
      emitRoomState(instanceId, room);

      if (room.mode === "bot" && !room.chess.isGameOver() && room.chess.turn() === "b") {
        setTimeout(() => {
          const botMove = getBestBotMove(room.chess);
          if (botMove) {
            const executed = room.chess.move(botMove);
            room.lastMove = { from: executed.from, to: executed.to, captured: executed.captured };
            emitRoomState(instanceId, room);
          }
        }, 450);
      }
    } catch (e) {
      // Ignore invalid moves
    }
  });

  socket.on("resetGame", ({ instanceId }) => {
    const room = rooms.get(instanceId);
    if (!room) return;
    room.chess.reset();
    room.lastMove = null;
    emitRoomState(instanceId, room);
  });
});

function emitRoomState(instanceId, room) {
  io.to(instanceId).emit("gameState", {
    fen: room.chess.fen(),
    players: room.players,
    turn: room.chess.turn(),
    isGameOver: room.chess.isGameOver(),
    status: getStatusText(room.chess),
    mode: room.mode,
    lastMove: room.lastMove,
  });
}

function getStatusText(chess) {
  if (chess.isCheckmate()) return `Checkmate! ${chess.turn() === "w" ? "Black" : "White"} wins!`;
  if (chess.isDraw()) return "Draw!";
  const turnName = chess.turn() === "w" ? "White" : "Black";
  return chess.inCheck() ? `${turnName} is in Check!` : `${turnName}'s turn`;
}

const PORT = process.env.PORT || 3001;
httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`Chess server ready on port ${PORT}`);
});
