import { arena, courseTarget, createFlight, step, tickRate } from "./flight.mjs";
import { createEngineCards, updateTestControls } from "./engine-cards.mjs";
import { connectTraining } from "./training-view.mjs";

const canvas = document.getElementById("flight");
const mainContext = canvas.getContext("2d");
const flockCount = document.getElementById("flock-count");
const controlsTemplate = document.getElementById("preview-controls");
const progress = document.getElementById("progress");
const seedInput = document.getElementById("seed");
const playButton = document.getElementById("play");
const pauseButton = document.getElementById("pause");
const runStatus = document.getElementById("run-status");
const runScoreLabel = document.getElementById("run-score-label");
const runScore = document.getElementById("run-score");
const highScore = document.getElementById("high-score");
const highScoreKey = "tiny-flight-lab.high-score.human";
const tickDuration = 1000 / tickRate;
const courseComplete = `Course complete · ${courseTarget.toLocaleString("en-US")} gates`;
const maxSeed = 0xffffffff;
const { width, floor, pilotX, hitbox } = arena;

function loadImage(name) {
  const asset = new Image();
  asset.src = new URL(`./assets/${name}.png`, import.meta.url).href;
  return asset.decode().then(() => asset);
}

const [sky, farRidge, nearRidge, bird, planks, earth] = await Promise.all(
  ["dusk", "far-ridge", "near-ridge", "swift", "planks", "earth"].map(loadImage),
);

mainContext.imageSmoothingEnabled = false;

function parseSeed(value) {
  if (!/^\d{1,10}$/.test(value ?? "")) return null;
  const seed = Number(value);
  return seed <= maxSeed ? seed : null;
}

let courseSeed;

function setSeed(seed) {
  courseSeed = seed;
  seedInput.value = String(seed);
  seedInput.setCustomValidity("");
  const url = new URL(location.href);
  if (url.searchParams.get("seed") !== seedInput.value) {
    url.searchParams.set("seed", seedInput.value);
    history.replaceState(history.state, "", url);
  }
}

function readSeedInput() {
  const seed = parseSeed(seedInput.value);
  if (seed === null) {
    seedInput.setCustomValidity(`Enter a whole number from 0 to ${maxSeed}.`);
    seedInput.reportValidity();
    return null;
  }
  setSeed(seed);
  return seed;
}

function showPreview(seed) {
  // Show the first three seeded openings together. Play starts at the normal opening distance.
  const state = createFlight(seed);
  state.y = 142;
  const previewPositions = [-14, 153, 282];
  state.gates.forEach((gate, index) => { gate.x = previewPositions[index]; });
  draw(state);
  progress.value = "0";
}

let flight = null;
let batchRun = null;
let selectedCard = null;
let previewPaused = false;
let previewSpeed = 1;
let paused = false;
let best = 0;
try {
  const saved = Number(localStorage.getItem(highScoreKey));
  if (Number.isSafeInteger(saved) && saved >= 0) best = saved;
} catch {
  // The session still tracks a best score when storage is unavailable.
}
highScore.textContent = best;
let flapPending = false;
let lastTime = null;
let elapsed = 0;

function repeat(context, asset, y, tileWidth, tileHeight, offset) {
  const origin = -(Math.floor(offset) % tileWidth);
  for (let x = origin; x < width; x += tileWidth) {
    context.drawImage(asset, x, y, tileWidth, tileHeight);
  }
}

function drawGate(context, x, y, gateWidth, height, lower) {
  if (height <= 0 || x >= width || x + gateWidth <= 0) return;
  context.save();
  context.beginPath();
  context.rect(x, y, gateWidth, height);
  context.clip();

  const rows = 72;
  const seam = lower ? y : y + height;
  for (let tileY = lower ? seam : seam - Math.ceil(height / rows) * rows;
    tileY < y + height; tileY += rows) {
    context.drawImage(planks, x, tileY, gateWidth, rows);
  }
  context.fillStyle = "#6f442d";
  context.fillRect(x, y, 2, height);
  context.fillRect(x + gateWidth - 3, y, 3, height);
  context.fillStyle = "#ffc882";
  context.fillRect(x + 2, y, 2, height);

  const capY = lower ? y : y + height - 7;
  context.fillStyle = "#815033";
  context.fillRect(x, capY, gateWidth, 7);
  context.fillStyle = "#e4a061";
  context.fillRect(x + 2, capY + 2, gateWidth - 4, 3);
  context.restore();
}

function draw(state) {
  drawCourse(state);
  drawBird(state);
}

export function drawCourse(state, context = mainContext) {
  const { ticks } = state;
  context.drawImage(sky, 0, 0, width, floor);
  repeat(context, farRidge, 224, 590, 176, 72 + ticks * 0.31);
  repeat(context, nearRidge, 299, 382, 101, 106 + ticks * 0.74);

  for (const gate of state.gates) {
    drawGate(context, gate.x, 0, gate.width, gate.top, false);
    drawGate(context, gate.x, gate.bottom, gate.width, floor - gate.bottom, true);
  }

  repeat(context, earth, floor + 7, earth.width, canvas.height - floor - 7, ticks * 2);
  context.fillStyle = "#253f34";
  context.fillRect(0, floor + 5, width, 2);
  context.fillStyle = "#4e8f68";
  context.fillRect(0, floor, width, 5);
  context.fillStyle = "#83ad71";
  context.fillRect(0, floor, width, 2);

}

export function drawBird(state, y = state.y, spread = 0, context = mainContext) {
  context.save();
  context.translate(pilotX + hitbox / 2 + spread, y + hitbox / 2);
  context.rotate(Math.trunc(state.pitch) * Math.PI / 180);
  context.drawImage(bird, -16, -10, 32, 21);
  context.restore();
}

function updateScores(cleared) {
  const score = String(cleared);
  if (isSelectedFlight() && progress.value !== score) progress.value = score;
  if (runScore.textContent !== score) runScore.textContent = score;
  if (cleared > best) {
    best = cleared;
    highScore.textContent = best;
    try {
      localStorage.setItem(highScoreKey, String(best));
    } catch {
      // The in-memory score remains available until the page is closed.
    }
  }
}

function isSelectedFlight() {
  return flight && selectedCard === null;
}

function updatePreview() {
  flockCount.hidden = batchRun?.card !== selectedCard;
  if (!flockCount.hidden) {
    drawBatch(batchRun);
    return;
  }
  if (isSelectedFlight()) {
    draw(flight);
    progress.value = String(flight.cleared);
  } else {
    showPreview(courseSeed);
  }
}

function selectPilot(card) {
  if (selectedCard === null && flight?.alive) {
    paused = true;
    flapPending = false;
    updateRunControls();
  }
  selectedCard = card;
  canvas.tabIndex = card ? -1 : 0;
  const previewLabel = card?.id === "train" ? "Flight preview. Select a saved experiment to test." : "Model flight preview";
  canvas.setAttribute("aria-label", card ? previewLabel : "Flight game. Press Space or tap to flap.");
  if (card?.pendingBatchPreview) {
    const startedAt = card.pendingBatchPreview;
    card.pendingBatchPreview = null;
    showBatch(startedAt, card);
  } else {
    updatePreview();
  }
}

function updatePlaybackControls() {
  const panel = batchRun?.card.panel;
  const watching = Boolean(batchRun && (!batchRun.done || batchRun.playing.size));
  if (batchRun) {
    batchRun.card.previewRunning = watching;
    updateTestControls(batchRun.card);
  }
  for (const button of document.querySelectorAll(".preview-pause")) {
    const enabled = watching && panel?.contains(button);
    button.disabled = !enabled;
    button.textContent = enabled && previewPaused ? "Resume" : "Pause";
  }
}

function connectPlayback(panel) {
  for (const row of panel.querySelectorAll(".engine-actions")) {
    row.append(controlsTemplate.content.cloneNode(true));
    const speed = row.querySelector(".preview-speed");
    speed.value = String(previewSpeed);
    speed.addEventListener("change", () => {
      previewSpeed = Number(speed.value);
      for (const menu of document.querySelectorAll(".preview-speed")) menu.value = speed.value;
    });
    row.querySelector(".preview-pause").addEventListener("click", () => {
      previewPaused = !previewPaused;
      lastTime = null;
      updatePlaybackControls();
    });
  }
}

function updateRunControls() {
  const active = flight?.alive === true;
  const humanActive = active;
  if (!batchRun) {
    if (!flight) runStatus.textContent = "Ready";
    else if (active) runStatus.textContent = paused ? "Paused" : "Flying";
    else runStatus.textContent = flight.cleared === courseTarget ? courseComplete : "Run ended";
    runScoreLabel.textContent = flight && !active ? "Last run" : "Run score";
  }
  playButton.textContent = humanActive ? "Restart" : "Play";
  pauseButton.hidden = !humanActive;
  seedInput.disabled = humanActive;
  pauseButton.textContent = paused ? "Resume" : "Pause";
  updatePlaybackControls();
}

function stopEngine() {
  if (batchRun) {
    batchRun.request.abort();
    batchRun.card.previewRunning = false;
    updateTestControls(batchRun.card);
    batchRun = null;
  }
  previewPaused = false;
}

function startFlight(seed) {
  flight = createFlight(seed);
  flapPending = false;
  elapsed = 0;
  paused = false;
  lastTime = null;
  updateRunControls();
  updatePreview();
  updateScores(flight.cleared);
}

function play() {
  const seed = readSeedInput();
  if (seed === null) return;
  stopEngine();
  startFlight(seed);
  canvas.focus({ preventScroll: true });
}

async function readStream(response, onEvent) {
  if (!response.ok) throw new Error((await response.json()).error);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error("The preview stream closed early.");
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.error) throw new Error(event.error);
        onEvent(event);
        if (event.type === "end") return;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

// All courses scroll in lockstep. Keep visible openings stable when a
// bird dies by borrowing only newly arriving gates from the next survivor.
function advanceBatch(run, ticks) {
  for (const game of run.playing) {
    ticks = Math.min(ticks, game.actions.length - game.state.ticks);
    if (!ticks) return;
  }
  for (let i = 0; i < ticks && run.playing.size; i++) {
    const leader = run.playing.values().next().value.state;
    const first = leader.gates[0];
    for (const game of run.playing) {
      const state = game.state;
      step(state, game.actions[state.ticks] === "1");
      if (!state.alive || state.cleared === courseTarget) run.playing.delete(game);
    }
    const scene = run.scene;
    if (leader.gates[0] !== first) {
      scene.gates.shift();
      scene.gates.push({ ...leader.gates.at(-1) });
    }
    scene.gates.forEach((gate, index) => { gate.x = leader.gates[index].x; });
    scene.ticks = leader.ticks;
    scene.cleared = leader.cleared;
  }
}

// Translate each bird into the displayed course's coordinates. Blend
// between openings only in the clear space between collision zones.
function projectedHeight(state, scene) {
  let offset = 0;
  const spacing = scene.gates[1].x - scene.gates[0].x;
  for (const [index, gate] of scene.gates.entries()) {
    const delta = gate.center - state.gates[index].center;
    if (gate.x + gate.width < pilotX) {
      offset = delta;
      continue;
    }
    const blend = Math.max(0, 1 - Math.max(0, gate.x - pilotX - hitbox) /
      (spacing - gate.width - hitbox));
    offset += (delta - offset) * blend;
    break;
  }
  return Math.max(0, Math.min(floor - hitbox, state.y + offset));
}

function drawBatch(run) {
  if (run.card !== selectedCard) return;
  drawCourse(run.scene);
  progress.value = String(run.scene.cleared);
  const count = run.playing.size;
  const label = run.failed ? "Interrupted" : !run.games ? "Preparing…" :
    run.scene.cleared === courseTarget ? "Course complete" :
    !run.scene.ticks && run.ready < run.games.length ? `Preparing ${run.ready} / ${run.games.length}` :
    `${count} / ${run.games.length} alive`;
  if (flockCount.value !== label) flockCount.value = label;
  mainContext.globalAlpha = count > 12 ? 0.45 : count > 1 ? 0.78 : 1;
  for (const {state, spread} of run.playing) {
    drawBird(state, projectedHeight(state, run.scene), count === 1 ? 0 : spread);
  }
  mainContext.globalAlpha = 1;
}

async function showBatch(startedAt, card) {
  if (card !== selectedCard) {
    card.pendingBatchPreview = startedAt;
    return;
  }
  if (flight?.alive) {
    runStatus.textContent = "Run stopped";
    runScoreLabel.textContent = "Last run";
  }
  stopEngine();
  flight = null;
  const status = card.panel.querySelector(".experiment-status");
  const run = { card, request: new AbortController(), playing: new Set(), scene: createFlight(courseSeed), ready: 0, done: false };
  batchRun = run;
  updatePreview();
  elapsed = 0;
  lastTime = null;
  updateRunControls();
  try {
    const url = new URL("./api/models/experiment/live", location.href);
    url.searchParams.set("id", card.id);
    if (card.generation !== null) url.searchParams.set("generation", card.generation);
    if (card.candidate !== null) url.searchParams.set("candidate", card.candidate);
    url.searchParams.set("startedAt", startedAt);
    const response = await fetch(url, { signal: run.request.signal });
    await readStream(response, event => {
      if (batchRun !== run) return;
      if (event.type === "courses") {
        run.scene = createFlight(event.seeds[0]);
        run.games = event.seeds.map((seed, index) => ({
          state: createFlight(seed), actions: "",
          spread: 28 * ((index * 0.618034) % 1 - 0.5),
        }));
        run.playing = new Set(run.games);
        drawBatch(run);
      } else if (event.type === "end") {
        run.done = true;
        updateRunControls();
      } else if (event.type === "actions") {
        const game = run.games[event.index];
        if (!game.actions.length) run.ready++;
        game.actions += event.actions;
      }
    });
  } catch (error) {
    if (batchRun !== run) return;
    run.done = true;
    run.failed = true;
    run.playing.clear();
    drawBatch(run);
    status.textContent = error.message;
    updateRunControls();
  }
}

function flap() {
  if (selectedCard) return;
  if (batchRun || !flight?.alive) play();
  else if (!paused) flapPending = true;
}

function animate(time) {
  const delta = lastTime === null ? 0 : Math.min(time - lastTime, 80);
  lastTime = time;
  if (batchRun && !previewPaused) {
    elapsed += delta * previewSpeed;
    const ticks = Math.floor(elapsed / tickDuration);
    if (ticks) {
      elapsed -= ticks * tickDuration;
      if (batchRun.playing.size) {
        advanceBatch(batchRun, ticks);
        drawBatch(batchRun);
        if (!batchRun.playing.size) updatePlaybackControls();
      }
    }
  } else if (flight?.alive && !paused) {
    elapsed += delta;
    while (elapsed >= tickDuration && flight.alive) {
      step(flight, flapPending);
      flapPending = false;
      elapsed -= tickDuration;
      if (flight.cleared === courseTarget) flight.alive = false;
    }
    if (!flight.alive) updateRunControls();
    if (isSelectedFlight()) draw(flight);
    updateScores(flight.cleared);
  }
  requestAnimationFrame(animate);
}

seedInput.addEventListener("input", () => seedInput.setCustomValidity(""));
seedInput.addEventListener("change", () => {
  const seed = readSeedInput();
  if (seed !== null && selectedCard === null) {
    if (!batchRun) flight = null;
    updatePreview();
  }
});
seedInput.addEventListener("keydown", event => {
  if (event.key === "Enter") play();
});
playButton.addEventListener("click", play);
pauseButton.addEventListener("click", () => {
  if (!flight?.alive) return;
  paused = !paused;
  flapPending = false;
  lastTime = null;
  updateRunControls();
  if (!paused) canvas.focus({ preventScroll: true });
});
canvas.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0) return;
  event.preventDefault();
  flap();
});
document.addEventListener("keydown", event => {
  if (canvas.closest("main").hidden || selectedCard || event.code !== "Space" || event.ctrlKey || event.metaKey || event.altKey ||
      event.target.closest?.("button, summary, input, select")) return;
  event.preventDefault();
  if (!event.repeat) flap();
});
document.addEventListener("visibilitychange", () => {
  lastTime = null;
  flapPending = false;
});

const urlSeed = parseSeed(new URL(location.href).searchParams.get("seed"));
const initialSeed = urlSeed ?? crypto.getRandomValues(new Uint32Array(1))[0];
setSeed(initialSeed);
showPreview(initialSeed);
if (document.documentElement.hasAttribute("data-public-archive")) {
  document.getElementById("train-tab").hidden = true;
  document.getElementById("pilot-tabs").querySelector("h2").textContent = "Player";
} else {
  const showSavedEngine = createEngineCards(showBatch, connectPlayback, selectPilot);
  connectTraining(showSavedEngine);
}
requestAnimationFrame(animate);
