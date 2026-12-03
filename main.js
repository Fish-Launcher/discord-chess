import { DiscordSDK } from "@discord/embedded-app-sdk";
import { io } from "socket.io-client";
import { Chess } from "chess.js";

const CLIENT_ID = "1577876869796331580";
const discordSdk = new DiscordSDK(CLIENT_ID);

const socket = io({
  path: "/socket.io/",
  transports: ["websocket", "polling"],
});

const localChess = new Chess();

let selectedSquare = null;
let legalTargets = [];
let lastMove = null;
let myColor = "w";
let instanceId = "default-room";
let myUsername = `Player #${Math.floor(100 + Math.random() * 900)}`;

// Replace PIECES at the top of main.js with solid glyphs:
const PIECES = {
  p: "♟", r: "♜", n: "♞", b: "♝", q: "♛", k: "♚",
};

// Web Audio API Sound Synthesizer (Zero external files needed)
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

function playSound(type) {
  if (audioCtx.state === "suspended") audioCtx.resume();
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.connect(gain);
  gain.connect(audioCtx.destination);

  const now = audioCtx.currentTime;

  if (type === "move") {
    osc.type = "triangle";
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.08);
    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.08);
    osc.start(now);
    osc.stop(now + 0.08);
  } else if (type === "capture") {
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.14);
    gain.gain.setValueAtTime(0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.14);
    osc.start(now);
    osc.stop(now + 0.14);
  } else if (type === "check") {
    osc.type = "sine";
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.setValueAtTime(680, now + 0.08);
    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.22);
    osc.start(now);
    osc.stop(now + 0.22);
  } else if (type === "gameover") {
    osc.type = "triangle";
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.setValueAtTime(554, now + 0.12);
    osc.frequency.setValueAtTime(659, now + 0.24);
    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.45);
    osc.start(now);
    osc.stop(now + 0.45);
  }
}

async function initDiscord() {
  try {
    await discordSdk.ready();
    instanceId = discordSdk.instanceId || "default-room";
  } catch (e) {
    console.warn("Running outside Discord:", e);
  }
}

function startGame(mode) {
  document.getElementById("menu-screen").classList.add("hidden");
  document.getElementById("app").classList.remove("hidden");
  socket.emit("joinRoom", { instanceId, username: myUsername, mode });
}

function renderBoard() {
  const boardEl = document.getElementById("board");
  boardEl.innerHTML = "";
  const board = localChess.board();
  const isFlipped = myColor === "b";

  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const r = isFlipped ? 7 - i : i;
      const c = isFlipped ? 7 - j : j;

      const squareName = String.fromCharCode(97 + c) + (8 - r);
      const sqEl = document.createElement("div");
      sqEl.className = `square ${(r + c) % 2 === 0 ? "light" : "dark"}`;

      if (selectedSquare === squareName) {
        sqEl.classList.add("selected");
      } else if (lastMove && (lastMove.from === squareName || lastMove.to === squareName)) {
        sqEl.classList.add("last-move");
      }

            const piece = board[r][c];
      if (piece) {
        const span = document.createElement("span");
        span.textContent = PIECES[piece.type];
        span.className = piece.color === "w" ? "piece-white" : "piece-black";
        sqEl.appendChild(span);
      }


      // Highlight legal destinations
      if (legalTargets.includes(squareName)) {
        sqEl.classList.add(piece ? "legal-capture" : "legal-dot");
      }

      sqEl.onclick = () => handleSquareClick(squareName);
      boardEl.appendChild(sqEl);
    }
  }
}

function handleSquareClick(square) {
  // If clicking a legal target square, execute the move
  if (selectedSquare && legalTargets.includes(square)) {
    socket.emit("makeMove", {
      instanceId,
      from: selectedSquare,
      to: square,
    });
    selectedSquare = null;
    legalTargets = [];
    renderBoard();
    return;
  }

  // Otherwise, select a piece belonging to the current turn & player
  const piece = localChess.get(square);
  if (piece && piece.color === localChess.turn() && piece.color === myColor) {
    selectedSquare = square;
    const moves = localChess.moves({ square, verbose: true });
    legalTargets = moves.map((m) => m.to);
  } else {
    selectedSquare = null;
    legalTargets = [];
  }

  renderBoard();
}

socket.on("gameState", (state) => {
  const prevFen = localChess.fen();
  localChess.load(state.fen);

  // Determine player's assigned color
  if (state.players.b?.id === socket.id) {
    myColor = "b";
  } else {
    myColor = "w";
  }

  lastMove = state.lastMove || null;

  // Play appropriate sound when board updates
  if (prevFen !== state.fen && state.lastMove) {
    if (state.isGameOver) {
      playSound("gameover");
    } else if (localChess.inCheck()) {
      playSound("check");
    } else if (state.lastMove.captured) {
      playSound("capture");
    } else {
      playSound("move");
    }
  }

  document.getElementById("status").textContent = state.status;

  const whiteName = state.players.w ? state.players.w.name : "Waiting for player...";
  const blackName = state.players.b ? state.players.b.name : "Waiting for player...";

  if (myColor === "b") {
    document.getElementById("top-player").textContent = `♔ White: ${whiteName}`;
    document.getElementById("bottom-player").textContent = `♚ Black: ${blackName} (You)`;
  } else {
    document.getElementById("top-player").textContent = `♚ Black: ${blackName}`;
    document.getElementById("bottom-player").textContent = `♔ White: ${whiteName} (You)`;
  }

  renderBoard();
});

// Button Events
document.getElementById("menu-bot").onclick = () => startGame("bot");
document.getElementById("menu-pvp").onclick = () => startGame("pvp");

document.getElementById("btn-menu").onclick = () => {
  selectedSquare = null;
  legalTargets = [];
  document.getElementById("app").classList.add("hidden");
  document.getElementById("menu-screen").classList.remove("hidden");
};

document.getElementById("btn-reset").onclick = () => {
  selectedSquare = null;
  legalTargets = [];
  socket.emit("resetGame", { instanceId });
};

initDiscord();
