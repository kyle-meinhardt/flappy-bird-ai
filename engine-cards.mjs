
const baselineId = "hand_rule.py";
const neuroEvolutionId = "linear.py";
const historicalLabels = new Map([[neuroEvolutionId, "Linear"], ["four_neurons.py", "Four neurons"]]);
const engineTabOrder = new Map([baselineId, neuroEvolutionId, "four_neurons.py"]
  .map((id, index) => [id, index]));
const experimentUrl = "./api/models/experiment";
const panels = document.getElementById("engines");
const pilotTabs = document.getElementById("pilot-tabs");
const playerTab = document.getElementById("player-tab");
const playerPanel = document.getElementById("player-panel");
const tabStrip = document.getElementById("pilot-tab-strip");
const trainTab = document.getElementById("train-tab");
const experimentOverviews = document.querySelectorAll(".experiment-overview");
const overviewContainer = playerPanel.parentElement;
const listStatus = document.getElementById("engine-list-status");
const template = document.getElementById("engine-card");

const validationRunCount = 100;
const statFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function updateTestControls(card) {
  card.button.disabled = card.batchRunning || !card.batchReady;
  card.generationSelect.disabled = Boolean(card.batchRunning || card.previewRunning);
  card.candidateSelect.disabled = card.generationSelect.disabled;
}

function connectTabKeys(tabList, select) {
  tabList.addEventListener("keydown", event => {
    if (event.target.getAttribute("role") !== "tab") return;
    const tabs = [...tabList.querySelectorAll('[role="tab"]')];
    const index = tabs.indexOf(event.target);
    let next;
    const vertical = tabList.getAttribute("aria-orientation") === "vertical";
    if (event.key === (vertical ? "ArrowUp" : "ArrowLeft")) next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === (vertical ? "ArrowDown" : "ArrowRight")) next = (index + 1) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    select(tabs[next]);
    tabs[next].focus({ preventScroll: true });
  });
}

function setTabSelected(tab, panel, selected) {
  tab.setAttribute("aria-selected", String(selected));
  tab.tabIndex = selected ? 0 : -1;
  panel.hidden = !selected;
}

function connectTabs(panel, id, card) {
  const tabList = panel.querySelector(".engine-tabs");
  const train = panel.querySelector(".continue-training");
  if (!train.dataset.engine) tabList.firstElementChild.remove();
  const tabs = [...tabList.children];
  const testing = panel.querySelector(".engine-testing");
  const results = panel.querySelector(".model-results");
  const panes = train.dataset.engine ? [train,testing,results] : [testing,results];

  function select(activeTab) {
    tabs.forEach((tab, i) => setTabSelected(tab, panes[i], tab === activeTab));
    if (!panel.hidden) document.dispatchEvent(new CustomEvent("lab-mode", {
      detail: {card, results:!results.hidden}
    }));
  }

  tabs.forEach((tab, i) => {
    tab.id = `engine-tab-${id}-${i}`;
    panes[i].id = `engine-pane-${id}-${i}`;
    panes[i].setAttribute("role", "tabpanel");
    panes[i].setAttribute("aria-labelledby", tab.id);
    tab.setAttribute("aria-controls", panes[i].id);
    tab.addEventListener("click", () => select(tab));
  });
  connectTabKeys(tabList, select);
  card.showResults = () => select(tabs[panes.indexOf(results)]);
  card.showResults();
  tabList.hidden = false;
}

export let catalogReady;
export function createEngineCards(onBatchStart, connectPlayback, onSelect) {
  const cards = new Map();
  let selected = { id: "human", tab: playerTab, panel: playerPanel };
  const player = selected;
  const train = { id: "train", tab: trainTab, panel: document.getElementById("training-form") };

  function select(tab) {
    if (tab === selected.tab) {
      selected.showResults?.();
      return;
    }
    const next = tab === playerTab ? player : tab === trainTab ? train : cards.get(tab.dataset.engine);
    setTabSelected(selected.tab, selected.panel, false);
    setTabSelected(next.tab, next.panel, true);
    selected = next;
    for (const overview of experimentOverviews) {
      overview.hidden = overview.parentElement === overviewContainer && overview.dataset.engine !== selected.id;
    }
    onSelect(selected === player ? null : selected);
    if (selected.showResults) {
      selected.showResults();
      return;
    }
    document.dispatchEvent(new CustomEvent("lab-mode", {
      detail:{card:selected,results:selected.panel.querySelector(".model-results")?.hidden===false}
    }));
  }

  pilotTabs.addEventListener("click", event => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) select(tab);
  });
  connectTabKeys(pilotTabs, select);

  function addEngine(engine) {
    const panel = template.content.firstElementChild.cloneNode(true);
    const tab = document.createElement("button");
    const id = encodeURIComponent(engine.id);
    tab.type = "button";
    tab.id = `model-tab-${id}`;
    tab.dataset.engine = engine.id;
    tab.setAttribute("role", "tab");
    panel.id = `model-panel-${id}`;
    panel.setAttribute("aria-labelledby", tab.id);
    tab.setAttribute("aria-controls", panel.id);
    setTabSelected(tab, panel, false);
    const testForm = panel.querySelector(".test-settings");
    const button = panel.querySelector(".test-engine");
    const generationSelect = panel.querySelector(".engine-generation");
    const candidateSelect = panel.querySelector(".engine-candidate");
    const card = {
      id: engine.id,
      panel,
      tab,
      button,
      generationSelect,
      candidateSelect,
    };
    const overview = [...experimentOverviews].find(item => item.dataset.engine === engine.id)
      ?? document.createElement("details");
    if (!overview.dataset.engine) {
      overview.className = "experiment-overview player-card";
      overview.append(document.createElement("summary"), document.createElement("p"));
      const through = engine.trainedThrough ?? engine.generations?.at(-1)?.generation;
      overview.querySelector("p").textContent = through
        ? `${engine.name} evolved through generation ${through}. Select a generation and candidate to inspect its connections or test it on a course.`
        : engine.name;
    }
    const heading = overview.querySelector("summary");
    if (heading.textContent) tab.title = heading.textContent;
    heading.textContent = "Description";
    overview.hidden = false;
    overview.classList.remove("player-card");
    panel.querySelector(".model-advanced").append(overview);
    const diagram = panel.querySelector(".model-network");
    const body = diagram.querySelector(".network-body");
    let revision = 0;
    async function refreshNetwork() {
      const request = ++revision;
      if (!diagram.open) return;
      if (engine.id === baselineId) {
        body.textContent = "Gap offset > 0.20 → flap. Otherwise coast. This fixed rule has no neural network.";
        return;
      }
      if (card.generation == null) {
        body.textContent = "This controller has no saved network.";
        return;
      }
      body.textContent = "Loading network…";
      try {
        const query = new URLSearchParams({ id: engine.id, generation: card.generation, candidate: card.candidate });
        const response = await fetch("./api/models/network?" + query);
        if (!response.ok) throw new Error();
        const network = await response.json();
        if (revision === request) drawNetwork(body, network, card);
      } catch {
        if (revision === request) body.textContent = "Network unavailable for this candidate.";
      }
    }
    diagram.addEventListener("toggle", refreshNetwork);
    function loadSelection() {
      card.generation = generationSelect.value ? Number(generationSelect.value) : null;
      card.candidate = candidateSelect.value ? Number(candidateSelect.value) : null;
      panel.querySelector(".checkpoint").textContent = card.generation == null
        ? (card.id === baselineId ? "Handwritten flap rule" : "")
        : `Generation ${card.generation} · Candidate ${card.candidate}`;
      refreshNetwork();
      generationSelect.nextElementSibling.textContent = card.generation === null ? "" : `Generation ${card.generation}`;
      candidateSelect.nextElementSibling.textContent = card.candidate === null ? "" : `Candidate ${card.candidate}`;
      card.experiment?.disconnect();
      card.experiment = connectExperiment(card, onBatchStart);
    }
    const generations = engine.generations;
    if (generations?.length) {
      function populateCandidates() {
        const option = generations.find(option => String(option.generation) === generationSelect.value);
        candidateSelect.replaceChildren(...option.candidates.map(candidate =>
          new Option(candidate === option.candidate ? `Candidate ${candidate} · Winner` :
            `Candidate ${candidate}`, candidate)));
        candidateSelect.value = String(option.candidate);
        loadSelection();
      }
      const winningGeneration = engine.winningGeneration ?? engine.defaultGeneration;
      for (const { generation } of generations) {
        const label = `Generation ${generation}`;
        generationSelect.add(new Option(generation === winningGeneration ? `${label} · Winner` : label, generation));
      }
      generationSelect.selectedIndex = generationSelect.length - 1;
      if (generations.some(option => option.generation === engine.defaultGeneration)) {
        generationSelect.value = String(engine.defaultGeneration);
      }
      panel.querySelector(".engine-selection").hidden = false;
      generationSelect.addEventListener("change", populateCandidates);
      candidateSelect.addEventListener("change", loadSelection);
      populateCandidates();
    } else {
      loadSelection();
    }
    testForm.addEventListener("submit", event => {
      event.preventDefault();
      if (!button.disabled) card.experiment.start();
    });
    cards.set(engine.id, card);
    const order = engineTabOrder.get(engine.id) ?? Infinity;
    const nextTab = [...tabStrip.children].find(existing =>
      existing.dataset.engine && (engineTabOrder.get(existing.dataset.engine) ?? Infinity) > order);
    tabStrip.insertBefore(tab, nextTab ?? null);
    panels.append(panel);

    if (historicalLabels.has(engine.id) || engine.id.startsWith("trained_")) {
      const continuation = panel.querySelector(".continue-training");
      continuation.dataset.engine = engine.id;
    }
    connectTabs(panel, id, card);
    connectPlayback(panel);
    return card;
  }

  function ensureEngine(engine) {
    const card = cards.get(engine.id) ?? addEngine(engine);
    const label = historicalLabels.get(engine.id) ?? engine.name.replace(/^Custom (?=\d)/, "");
    const source = card.panel.querySelector(".continuation-source");
    const result = card.panel.querySelector(".trained-result");
    if (result.hidden && Number.isFinite(engine.trainingAverage)) {
      result.textContent = `Best checkpoint · Generation ${engine.defaultGeneration} · ${statFormat.format(engine.trainingAverage)} average training gates`;
      result.hidden = false;
    }
    if (source.textContent === "" && source.closest("form").dataset.engine) {
      const generation = engine.trainedThrough ?? engine.generations?.at(-1)?.generation;
      if (generation != null) {
        source.textContent = engine.checkpointOnly
          ? `Starts from the saved Generation ${generation} checkpoint.`
          : `Starts from the saved Generation ${generation} population.`;
      }
    }
    const heading = card.panel.querySelector(".model-heading h1");
    const custom = engine.id.startsWith("trained_") && engine.inputs;
    const name = custom ? `${engine.inputs.length} inputs · ${engine.layers.join(" × ") || "Linear"}` : label;
    const display = custom ? `${name} · ${engine.id.slice(8,12)}` : name;
    if (card.tab.textContent !== display) card.tab.textContent = display;
    const title = engine.id === "four_neurons.py" ? "Four-neuron network" :
      engine.id === neuroEvolutionId ? "Linear controller" : name;
    if (heading.textContent !== title) heading.textContent = title;
    return card;
  }

  let catalogRevision = 0;
  async function refresh() {
    const revision = catalogRevision;
    try {
      const response = await fetch("./api/models", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const engines = await response.json();
      if (revision !== catalogRevision) return;
      listStatus.hidden = true;
      const currentIds = new Set(engines.map(engine => engine.id));
      for (const [id, card] of cards) {
        if (currentIds.has(id)) continue;
        if (card === selected) {
          const focused = card.tab === document.activeElement || card.panel.contains(document.activeElement);
          select(playerTab);
          if (focused) playerTab.focus();
        }
        card.experiment.disconnect();
        card.tab.remove();
        const overview = card.panel.querySelector(".experiment-overview");
        if (overview?.dataset.engine) {
          overview.hidden = true;
          overviewContainer.prepend(overview);
        }
        card.panel.remove();
        cards.delete(id);
      }
      for (const engine of engines) ensureEngine(engine);
    } catch {
      listStatus.textContent = "Python engines are unavailable. Start the simulator with node serve.mjs.";
      listStatus.hidden = false;
    } finally {
      setTimeout(refresh, 2500);
    }
  }

  catalogReady=refresh();
  return engine => {
    catalogRevision++;
    select(ensureEngine(engine).tab);
  };
}

function connectExperiment(card, onBatchStart) {
  const query = new URLSearchParams({ id: card.id });
  if (card.generation !== null) query.set("generation", card.generation);
  if (card.candidate !== null) query.set("candidate", card.candidate);
  const url = `${experimentUrl}?${query}`;
  const status = card.panel.querySelector(".experiment-status");
  let timer;
  let batchRunning = false;
  let awaitingPreview = false;
  let previewedBatch;
  let requestNumber = 0;
  card.batchReady = false;
  updateTestControls(card);
  status.textContent = "Loading experiment…";
  function render(report) {
    const completed = report.runs.length;
    const running = report.status === "running";
    card.batchReady = true;
    if (!running && batchRunning) {
      document.dispatchEvent(new CustomEvent("lab-finished", { detail: card }));
    }
    batchRunning = running;
    card.batchRunning = running;
    const id = report.startedAt ?? "initial";
    if (report.startedAt && (running || awaitingPreview)) {
      if (previewedBatch !== report.startedAt) {
        previewedBatch = report.startedAt;
        onBatchStart(previewedBatch, card);
      }
      awaitingPreview = false;
    }
    const progress = `${completed} of ${report.plannedRuns} runs`;
    status.textContent = report.error ? `${progress} saved. ${report.error}` :
      report.status === "ready" ? "Ready" : `${progress} saved`;
    if (report.backend) status.textContent += ` · ${report.backend}`;
    updateTestControls(card);
    if (running) timer = setTimeout(refresh, 2000);
  }

  async function refresh(options) {
    const request = ++requestNumber;
    clearTimeout(timer);
    try {
      const response = await fetch(url, options);
      const report = await response.json();
      if (!response.ok) throw new Error(report.error);
      if (request === requestNumber) render(report);
    } catch (error) {
      if (request !== requestNumber) return;
      awaitingPreview = false;
      if (options?.method === "POST") {
        status.textContent = error.message;
        batchRunning = false;
        card.batchRunning = false;
        updateTestControls(card);
        return;
      }
      status.textContent = "Experiment unavailable. Reconnecting…";
      timer = setTimeout(refresh, 2000);
    }
  }

  refresh();
  return {
    start() {
      card.batchRunning = true;
      updateTestControls(card);
      awaitingPreview = true;
      status.textContent = `Starting ${validationRunCount} runs…`;
      refresh({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runs: validationRunCount }),
      });
    },
    disconnect() {
      requestNumber++;
      clearTimeout(timer);
    },
  };
}

function drawNetwork(body, { inputs, layers }, card) {
  const labels = { positionY: "Height", velocityY: "Velocity", gateDistance: "Distance",
    gapOffset: "Gap offset", nextGapDelta: "Gap change" };
  const sizes = [inputs.length, ...layers.map(layer => layer.length)];
  const height = Math.max(130, Math.max(...sizes) * 19 + 6);
  function element(tag, attrs, parent) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    parent?.append(node);
    return node;
  }
  const svg = element("svg", { viewBox: `0 0 330 ${height}`, role: "img",
    "aria-label": `${inputs.map(input => labels[input] ?? input).join(", ")} to flap. Layer sizes ${sizes.join(", ")}.` });
  const nodes = sizes.map((size, column) => Array.from({length: size}, (_, row) => ({
    x: 87 + column * 194 / layers.length,
    y: height * (row + 0.5) / size,
  })));
  const peak = Math.max(0.001, ...layers.flatMap(layer => layer.flatMap(n => n.slice(1).map(Math.abs))));
  layers.forEach((layer, col) => layer.forEach(([bias, ...weights], row) => {
    const end = nodes[col + 1][row];
    weights.forEach((weight, i) => {
      const start = nodes[col][i];
      const strength = Math.abs(weight) / peak;
      const line = element("line", { x1: start.x, y1: start.y, x2: end.x, y2: end.y,
        stroke: weight < 0 ? "#55447f" : "#d36a1a", "stroke-width": 0.65 + 3 * strength,
        opacity: 0.24 + 0.76 * strength }, svg);
      element("title", {}, line).textContent = "Weight " + weight.toFixed(4);
    });
  }));
  nodes.forEach((column, col) => column.forEach(({x, y}, row) => {
    const output = col === layers.length;
    const circle = element("circle", { cx: x, cy: y, r: 6, stroke: "#291d27",
      "stroke-width": 2, fill: output ? "#ffad50" : "#fffaf1" }, svg);
    if (col) element("title", {}, circle).textContent = "Bias " + layers[col-1][row][0].toFixed(4);
    if (!col || output) element("text", { x: x + (output ? 12 : -12), y: y + 4,
      "text-anchor": output ? "start" : "end", "font-size": 12, fill: "#291d27" }, svg)
      .textContent = output ? "Flap" : labels[inputs[row]] ?? inputs[row];
  }));
  const legend = document.createElement("small");
  legend.textContent = "Orange + · Purple − · Thicker lines mean stronger weights";
  body.replaceChildren(`Generation ${card.generation} · Candidate ${card.candidate}`, svg, legend);
}
