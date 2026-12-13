import { courseTarget } from "./flight.mjs";

const baselineId = "hand_rule.py";
const neuroEvolutionId = "linear.py";
const historicalLabels = new Map([[neuroEvolutionId, "4–1 · LCN"], ["four_neurons.py", "4–4–1 · FHNCN"]]);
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

const statFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

function showBatchStats(section, counts, target = courseTarget) {
  const sorted = [...counts].sort((a, b) => a - b);
  const size = sorted.length;
  const average = sorted.reduce((total, value) => total + value, 0) / size;
  const middle = Math.floor(size / 2);
  const variance = sorted.reduce((total, value) => total + (value - average) ** 2, 0) / size;
  const stats = size ? {
    highest: sorted.at(-1),
    lowest: sorted[0],
    average,
    median: size % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
    deviation: Math.sqrt(variance),
    completions: sorted.filter(gates => gates === target).length,
  } : {};
  section.querySelector(".statistics-scope").textContent =
    size ? `${size} runs · gates cleared` : "Gates cleared";
  for (const field of section.querySelectorAll("[data-stat]")) {
    const value = stats[field.dataset.stat];
    field.textContent = value === undefined ? "—" : statFormat.format(value);
  }
}

function showSingleStats(card) {
  card.runScore.textContent = card.stats.last ?? "—";
  card.highScore.textContent = card.stats.best ?? "—";
}

export function setSingleRunning(card, running) {
  card.singleRunning = running;
  const testing = running || card.batchRunning;
  card.runCount.disabled = testing;
  card.button.disabled = testing || (card.runCount.valueAsNumber > 1 && !card.batchReady);
  card.generationSelect.disabled = testing || card.previewRunning;
  card.candidateSelect.disabled = card.generationSelect.disabled;
}

function connectTabKeys(tabList, select) {
  tabList.addEventListener("keydown", event => {
    if (event.target.getAttribute("role") !== "tab") return;
    const tabs = [...tabList.querySelectorAll('[role="tab"]')];
    const index = tabs.indexOf(event.target);
    let next;
    if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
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

function connectTabs(panel, id) {
  const tabList = panel.querySelector(".engine-tabs");
  const tabs = Array.from(tabList.querySelectorAll('[role="tab"]'));
  const panes = [panel.querySelector(".continue-training"), panel.querySelector(".engine-testing")];

  function select(activeTab) {
    tabs.forEach((tab, i) => setTabSelected(tab, panes[i], tab === activeTab));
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
  select(tabs[1]);
  tabList.hidden = false;
}

export function createEngineCards(onTest, onBatchStart, connectPlayback, onSelect) {
  const cards = new Map();
  let selected = { id: "human", tab: playerTab, panel: playerPanel };
  const player = selected;
  const train = { id: "train", tab: trainTab, panel: document.getElementById("training-form") };

  function select(tab) {
    if (tab === selected.tab) return;
    const next = tab === playerTab ? player : tab === trainTab ? train : cards.get(tab.dataset.engine);
    setTabSelected(selected.tab, selected.panel, false);
    setTabSelected(next.tab, next.panel, true);
    selected = next;
    for (const overview of experimentOverviews) {
      overview.hidden = overview.parentElement === overviewContainer && overview.dataset.engine !== selected.id;
    }
    onSelect(selected === player ? null : selected);

    if (tabStrip.contains(tab)) {
      const strip = tabStrip.getBoundingClientRect();
      const bounds = tab.getBoundingClientRect();
      if (bounds.left < strip.left) tabStrip.scrollLeft += bounds.left - strip.left;
      else if (bounds.right > strip.right) tabStrip.scrollLeft += bounds.right - strip.right;
    }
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
    const runCount = testForm.elements.runs;
    const single = panel.querySelector(".single-test");
    const batch = panel.querySelector(".batch-experiment");
    const generationSelect = panel.querySelector(".engine-generation");
    const candidateSelect = panel.querySelector(".engine-candidate");
    const card = {
      id: engine.id,
      panel,
      tab,
      status: panel.querySelector(".single-test-status"),
      runScore: panel.querySelector(".single-run-score"),
      highScore: panel.querySelector(".single-high-score"),
      button,
      runCount,
      generationSelect,
      candidateSelect,
      stats: { runs: 0 },
      baseStorageKey: engine.id === baselineId
        ? "tiny-flight-lab.engine-stats.hand_rule.py.v2"
        : `tiny-flight-lab.engine-stats.${engine.id}`,
    };
    function loadSelection() {
      card.generation = generationSelect.value ? Number(generationSelect.value) : null;
      card.candidate = candidateSelect.value ? Number(candidateSelect.value) : null;
      generationSelect.nextElementSibling.textContent = card.generation === null ? "" : `Generation ${card.generation}`;
      candidateSelect.nextElementSibling.textContent = card.candidate === null ? "" : `Candidate ${card.candidate}`;
      const winner = engine.generations?.find(option => option.generation === card.generation)?.candidate;
      card.storageKey = card.generation === null ? card.baseStorageKey :
        `${card.baseStorageKey}.gen-${card.generation}${card.candidate === winner ? "" : `.candidate-${card.candidate}`}`;
      card.stats = { runs: 0 };
      try {
        if (engine.id === baselineId) {
          localStorage.removeItem("tiny-flight-lab.engine-stats.hand_rule.py");
        }
        const saved = JSON.parse(localStorage.getItem(card.storageKey));
        if (saved && Number.isSafeInteger(saved.runs)) card.stats = saved;
      } catch {
        // Keep statistics in memory if browser storage is unavailable.
      }
      card.status.textContent = "Ready";
      showSingleStats(card);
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
    runCount.addEventListener("input", () => {
      const multiple = runCount.valueAsNumber > 1;
      single.hidden = multiple;
      batch.hidden = !multiple;
      setSingleRunning(card, card.singleRunning ?? false);
    });
    testForm.addEventListener("submit", event => {
      event.preventDefault();
      if (button.disabled || !testForm.reportValidity()) return;
      const runs = runCount.valueAsNumber;
      if (runs === 1) onTest(engine.id, card);
      else card.experiment.start(runs);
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
      connectTabs(panel, id);
    }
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
    if (card.tab.textContent !== label) card.tab.textContent = label;
    const overview = [...experimentOverviews].find(item => item.dataset.engine === engine.id);
    if (historicalLabels.has(engine.id) && overview) {
      const title = overview.querySelector("summary").textContent;
      card.tab.setAttribute("aria-label", `${label} · ${title}`);
      card.tab.title = title;
      if (overview.parentElement !== card.panel) {
        overview.hidden = false;
        card.panel.prepend(overview);
      }
    }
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
        if (overview) {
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

  refresh();
  return engine => {
    catalogRevision++;
    select(ensureEngine(engine).tab);
  };
}

export function recordTest(card, cleared, seed) {
  card.stats = {
    last: cleared,
    best: Math.max(cleared, card.stats.best ?? 0),
    runs: card.stats.runs + 1,
    seed,
  };
  showSingleStats(card);
  try {
    localStorage.setItem(card.storageKey, JSON.stringify(card.stats));
  } catch {
    // The panel retains its in-memory statistics.
  }
}

function connectExperiment(card, onBatchStart) {
  const section = card.panel.querySelector(".batch-experiment");
  const query = new URLSearchParams({ id: card.id });
  if (card.generation !== null) query.set("generation", card.generation);
  if (card.candidate !== null) query.set("candidate", card.candidate);
  const url = `${experimentUrl}?${query}`;
  const status = section.querySelector(".experiment-status");
  const details = section.querySelector("details");
  const count = section.querySelector(".experiment-count");
  const rows = section.querySelector("tbody");
  const outcomes = {
    gate_collision: "Pipe hit",
    ground_collision: "Ground hit",
    target_reached: "Finished",
  };
  let timer;
  let displayedReport;
  let batchRunning = false;
  let awaitingPreview = false;
  let previewedBatch;
  let requestNumber = 0;
  card.batchReady = false;
  setSingleRunning(card, card.singleRunning ?? false);
  status.textContent = "Loading experiment…";
  showBatchStats(section, []);
  details.hidden = true;
  details.open = false;
  rows.replaceChildren();

  function beginBatch() {
    batchRunning = true;
    card.batchRunning = true;
    setSingleRunning(card, card.singleRunning ?? false);
    card.stats = { runs: 0 };
    try {
      localStorage.removeItem(card.storageKey);
    } catch {
      // The current card still starts with empty statistics.
    }
    showSingleStats(card);
    showBatchStats(section, []);
    displayedReport = undefined;
    rows.replaceChildren();
    details.open = false;
    details.hidden = true;
    count.textContent = "";
  }

  function render(report) {
    const completed = report.runs.length;
    const running = report.status === "running";
    card.batchReady = true;
    if (running && !batchRunning) beginBatch();
    if (running || awaitingPreview) {
      card.runCount.value = String(report.plannedRuns);
      card.runCount.dispatchEvent(new Event("input"));
    }
    if (!running && batchRunning) {
      batchRunning = false;
      card.batchRunning = false;
      setSingleRunning(card, card.singleRunning ?? false);
    }
    const id = report.startedAt ?? "initial";
    if (report.startedAt && (running || awaitingPreview)) {
      if (previewedBatch !== report.startedAt) {
        previewedBatch = report.startedAt;
        onBatchStart(previewedBatch, card);
      }
      awaitingPreview = false;
    }
    if (report.status === "complete" && completed === report.plannedRuns && displayedReport !== id) {
      showBatchStats(section, report.runs.map(run => run.gatesCleared), report.target);
      const metadata = {
        suite: report.seedSuite,
        model: report.model,
        generation: report.generation ? `${report.generation} / ${report.candidate}` : undefined,
        "model-version": report.modelSha256,
        "simulator-version": report.simulatorSha256,
        target: Number.isInteger(report.target) ? `${statFormat.format(report.target)} gates` : undefined,
      };
      for (const field of details.querySelectorAll("[data-metadata]")) {
        field.textContent = metadata[field.dataset.metadata] ?? "Not recorded";
      }
      displayedReport = id;
      details.querySelector(".generation-metadata").hidden = report.generation == null;
      rows.replaceChildren();
      for (const run of report.runs) {
        const row = rows.insertRow();
        const values = [
          rows.rows.length,
          run.seed,
          run.gatesCleared,
          run.ticksSurvived,
          run.secondsSurvived.toFixed(2),
          outcomes[run.outcome] ?? run.outcome,
        ];
        for (const value of values) row.insertCell().textContent = value;
      }
      count.textContent = `(${completed})`;
      details.hidden = false;
    }
    const progress = `${completed} of ${report.plannedRuns} runs`;
    status.textContent = report.error ? `${progress} saved. ${report.error}` : `${progress} saved`;
    setSingleRunning(card, card.singleRunning ?? false);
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
        setSingleRunning(card, card.singleRunning ?? false);
        return;
      }
      status.textContent = "Experiment unavailable. Reconnecting…";
      timer = setTimeout(refresh, 2000);
    }
  }

  refresh();
  return {
    start(runs) {
      card.batchRunning = true;
      setSingleRunning(card, card.singleRunning ?? false);
      awaitingPreview = true;
      status.textContent = `Starting ${runs} runs…`;
      refresh({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runs }),
      });
    },
    disconnect() {
      requestNumber++;
      clearTimeout(timer);
    },
  };
}
