import { engineTitles } from "./experiment-titles.mjs";

const readOnly=document.documentElement.hasAttribute("data-public-archive");
const baselineId = "hand_rule.py";
const neuroEvolutionId = "linear.py";
// Keep the experiment chronology consistent across local and archived catalogs.
const engineTabOrder = new Map([
  baselineId,
  neuroEvolutionId,
  "four_neurons.py",
  "trained_6ca71ef6-d1dc-4d6a-a620-0a23e0fc2e1e.py",
  "trained_9a7e0fa5-e797-444e-9bf6-8d04d089345b.py",
  "trained_cb9e4b74-b8ae-416f-9b12-c24cf9609457.py",
  "four_bit.py",
].map((id, index) => [id, index]));
const experimentUrl = "./api/models/experiment";
const panels = document.getElementById("engines");
const pilotTabs = document.getElementById("pilot-tabs");
const playerTab = document.getElementById("player-tab");
const playerPanel = document.getElementById("player-panel");
const tabStrip = document.getElementById("pilot-tab-strip");
const trainTab = document.getElementById("train-tab");
const experimentOverviews = document.querySelectorAll(".experiment-overview");

const listStatus = document.getElementById("engine-list-status");
const template = document.getElementById("engine-card");

const validationRunCount = 100;
const statFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function updateTestControls(card) {
  card.button.disabled = card.batchRunning || !card.batchReady;
  card.generationSelect.disabled = Boolean(card.batchRunning);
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

function setupContinuation(form, engine, id) {
  form.dataset.engine = engine.id;
  const start = engine.trainedThrough ?? engine.generations?.at(-1)?.generation;
  const input = form.elements.generations;
  input.id = "additional-generations-" + id;
  form.querySelector(".additional label").htmlFor = input.id;
  const range = form.querySelector(".generation-range");
  range.htmlFor.add(input.id);
  const minus = form.querySelector('[data-step="-1"]');
  const plus = form.querySelector('[data-step="1"]');
  if (start != null) {
    form.querySelector(".continuation-source").textContent = `Resume from generation ${start}`;
    form.querySelector(".continuation-source").title = engine.checkpointOnly
      ? "Starts from the saved checkpoint." : "Starts from the saved population.";
  }
  function showRange() {
    minus.disabled = input.valueAsNumber <= Number(input.min);
    plus.disabled = input.valueAsNumber >= Number(input.max);
    range.value = start != null && input.validity.valid
      ? `Generation ${start} → ${Number(start) + input.valueAsNumber}` : "";
  }
  input.addEventListener("input", showRange);
  for (const button of [minus, plus]) {
    button.addEventListener("click", () => {
      input.stepUp(Number(button.dataset.step));
      showRange();
    });
  }
  showRange();
}

function connectTabs(panel, id, card) {
  const tabList = panel.querySelector(".engine-tabs");
  const train = panel.querySelector(".continue-training");
  if (!train.dataset.engine) tabList.querySelector("[data-mode=train]").remove();
  const tabs = [...tabList.children];
  const results = panel.querySelector(".model-results");
  if(readOnly){
    panel.querySelector(".test-settings").hidden=true;
    panel.querySelector(".experiment-status").hidden=true;
  }
  const panes = {
    description: panel.querySelector(".model-description"),
    train,
    test: results,
  };

  function select(activeTab, opening=false) {
    tabs.forEach(tab => setTabSelected(tab, panes[tab.dataset.mode], tab === activeTab));
    if(activeTab.dataset.mode==="description"){
      panes.description.querySelector("h2").textContent=card.tab.textContent;
      if(!panel.hidden)document.querySelector(".players").scrollTop=0;
      return;
    }
    if (!panel.hidden) document.dispatchEvent(new CustomEvent("lab-mode", {
      detail: {card, results:!results.hidden,opening}
    }));
  }

  tabs.forEach((tab, i) => {
    tab.id = `engine-tab-${id}-${i}`;
    const pane = panes[tab.dataset.mode];
    pane.id = `engine-pane-${id}-${i}`;
    pane.setAttribute("role", "tabpanel");
    pane.setAttribute("aria-labelledby", tab.id);
    tab.setAttribute("aria-controls", pane.id);
    tab.addEventListener("click", () => select(tab));
  });
  connectTabKeys(tabList, select);
  card.showResults = () => select(tabList.querySelector("[data-mode=test]"),true);
  card.showResults();
  tabList.hidden = false;
}

function showPython(container, source) {
  const tokens = /#[^\n]*|"[^"\n]*"|'[^'\n]*'|\b(?:from|import|def|for|in|return|if|else|and|or|not|True|False|None)\b|\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b/g;
  container.replaceChildren();
  let start = 0;
  for (const match of source.matchAll(tokens)) {
    const token = match[0];
    const kind = token.startsWith("#") ? "comment" : /^["']/.test(token) ? "string" :
      /^\d/.test(token) ? "number" : "keyword";
    container.append(source.slice(start, match.index));
    networkElement(container, "span", "code-" + kind, token);
    start = match.index + token.length;
  }
  container.append(source.slice(start));
}

function connectCode(card) {
  const dialog = card.panel.querySelector(".code-viewer");
  const content = dialog.querySelector("code");
  let revision = 0;
  dialog.addEventListener("close", () => { revision++; });
  card.panel.querySelector(".model-code").addEventListener("click", async () => {
    const request = ++revision;
    const {id, generation, candidate} = card;
    dialog.querySelector(".network-shape").textContent = generation == null
      ? "Python" : "Python · G" + generation + " C" + candidate;
    content.textContent = "Loading code…";
    dialog.showModal();
    dialog.querySelector("pre").scrollTo(0, 0);
    const query = new URLSearchParams({ id });
    if (generation != null) {
      query.set("generation", generation);
      query.set("candidate", candidate);
    }
    const key = [id, generation ?? "default", candidate ?? "default"].join("-");
    try {
      const response = await fetch(readOnly ? "./archive/code/" + encodeURIComponent(key) + ".json"
        : "./api/models/code?" + query);
      if (!response.ok) throw Error();
      const source = await response.json();
      if (revision === request) showPython(content, source);
    } catch {
      if (revision === request) content.textContent = "Code unavailable for this selection.";
    }
  });
}

export let catalogReady;
export function createEngineCards(onBatchStart, onSelect) {
  const cards = new Map();
  let selected = { id: "human", tab: playerTab, panel: playerPanel };
  const player = selected;
  const train = { id: "train", tab: trainTab, panel: document.getElementById("training-form") };

  function select(tab) {
    document.getElementById("experiment-menu").open=false;
    pilotTabs.hidden=tab===playerTab;
    document.getElementById("experiment-name").textContent=tab===trainTab?"Experiments":tab.textContent;
    if (tab === selected.tab) {
      selected.showResults?.();
      return;
    }
    const next = tab === playerTab ? player : tab === trainTab ? train : cards.get(tab.dataset.engine);
    setTabSelected(selected.tab, selected.panel, false);
    setTabSelected(next.tab, next.panel, true);
    selected = next;
    trainTab.tabIndex=0;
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
  tabStrip.addEventListener("keydown",event=>{
    const buttons=[...tabStrip.querySelectorAll("button")];
    const i=buttons.indexOf(event.target);
    const next={ArrowDown:i+1,ArrowUp:i-1,Home:0,End:buttons.length-1}[event.key];
    if(i<0||next==null)return;
    event.preventDefault();
    buttons[(next+buttons.length)%buttons.length].focus();
  });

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
    const story=panel.querySelector(".model-story");
    const overview=[...experimentOverviews].find(item=>item.dataset.engine===engine.id);
    if(overview){
      for(const paragraph of overview.querySelectorAll("p"))story.append(paragraph.cloneNode(true));
    }else{
      const through=engine.trainedThrough ?? engine.generations?.at(-1)?.generation;
      const description=document.createElement("p");
      description.textContent=through
        ? `This controller evolved over ${through} ${through === 1 ? "generation" : "generations"}. It uses flight data to decide when to flap or coast.`
        : "This controller decides whether to flap at each step of the flight.";
      story.append(description);
    }
    connectCode(card);
    const trigger = panel.querySelector(".model-network");
    const diagram = panel.querySelector(".network-viewer");
    const body = diagram.querySelector(".network-body");
    let revision = 0;
    async function refreshNetwork() {
      const request = ++revision;
      if (!diagram.open) return;
      diagram.querySelector(".network-shape").textContent = "";
      if (engine.id === baselineId || engine.id === "four_bit.py") {
        // Show the equivalent threshold unit for each fixed rule.
        drawNetwork(body, engine.id === baselineId ? {
          inputs: ["gapOffset"],
          layers: [[[-0.2, 1]]],
        } : {
          inputs: ["distanceCode", "offsetCode"],
          layers: [[[0, -1, 1]]],
        });
        return;
      }
      if (card.generation == null) {
        body.textContent = "This controller has no saved network.";
        return;
      }
      body.textContent = "Loading network…";
      try {
        const query = new URLSearchParams({ id: engine.id, generation: card.generation, candidate: card.candidate });
        if(readOnly && card.archiveRecord?.weights){
          const w=card.archiveRecord.weights;
          const hidden=[];
          for(let i=1;w.length>5 && i<w.length;i+=6)hidden.push(w.slice(i,i+5));
          const layers=hidden.length?[hidden,[[w[0],...hidden.map((_,i)=>w[6+i*6])]]]:[[w]];
          drawNetwork(body,{inputs:["positionY","velocityY","gateDistance","gapOffset"],layers});
          return;
        }
        if(readOnly && !card.archiveRecord?.network){
          body.textContent="This checkpoint has no archived network.";
          return;
        }
        const response = await fetch(readOnly?"./archive/networks/"+encodeURIComponent(card.archiveRecord.network):"./api/models/network?" + query);
        if (!response.ok) throw new Error();
        const network = await response.json();
        if (revision === request) drawNetwork(body, network);
      } catch {
        if (revision === request) body.textContent = "Network unavailable for this candidate.";
      }
    }
    diagram.addEventListener("close", () => {
      if (diagram.open) return;
      revision++;
      body.replaceChildren();
    });
    trigger.addEventListener("click", () => {
      diagram.showModal();
      refreshNetwork();
    });
    card.refreshNetwork=refreshNetwork;
    function loadSelection() {
      card.generation = generationSelect.value ? Number(generationSelect.value) : null;
      card.candidate = candidateSelect.value ? Number(candidateSelect.value) : null;
      refreshNetwork();
      generationSelect.nextElementSibling.textContent = card.generation === null ? "" : String(card.generation);
      candidateSelect.nextElementSibling.textContent = card.candidate === null ? "" : String(card.candidate);
      card.experiment?.disconnect();
      if(!readOnly)card.experiment = connectExperiment(card, onBatchStart);
      if(!panel.hidden)document.dispatchEvent(new CustomEvent("lab-selection",{detail:card}));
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

    if (!readOnly && (engine.id === neuroEvolutionId || engine.id === "four_neurons.py" || engine.id.startsWith("trained_"))) {
      setupContinuation(panel.querySelector(".continue-training"), engine, id);
    }
    connectTabs(panel, id, card);
    if (engine.id === baselineId || engine.id === "four_bit.py") {
      diagram.querySelector("h2").textContent = "Fixed rule";
      diagram.setAttribute("aria-label", "Fixed rule as a threshold unit");
    }
    return card;
  }

  function ensureEngine(engine) {
    const card = cards.get(engine.id) ?? addEngine(engine);
    const result = card.panel.querySelector(".trained-result");
    if (result.hidden && Number.isFinite(engine.trainingAverage)) {
      result.querySelector(".best-generation").textContent = engine.defaultGeneration;
      result.querySelector(".best-average").textContent = statFormat.format(engine.trainingAverage);
      result.hidden = false;
    }
    const { short, full } = engineTitles(engine);
    card.tab.dataset.label=short;
    if(!card.tab.textContent) card.tab.textContent=short;
    card.tab.title=full;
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

  if(readOnly){
    document.addEventListener("lab-catalog",({detail:engines})=>{
      for(const engine of engines)ensureEngine(engine);
    });
  }else catalogReady=refresh();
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
  status.hidden=false;
  status.textContent = "Loading experiment…";
  function render(report) {
    const completed = report.runs.length;
    const running = report.status === "running";
    card.batchReady = true;
    const finished=!running && (batchRunning||awaitingPreview);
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
    status.hidden=!running&&!report.error&&report.status!=="interrupted";
    if(finished)document.dispatchEvent(new CustomEvent("lab-finished",{detail:card}));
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
      status.hidden=false;
      if (options?.method === "POST") {
        status.textContent = error.message;
        document.dispatchEvent(new CustomEvent("lab-finished",{detail:card}));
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
      if(card.batchRunning||!card.batchReady)return;
      card.batchRunning = true;
      status.hidden=false;
      document.dispatchEvent(new CustomEvent("lab-testing",{detail:card}));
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

const inputDefinitions = {
  distanceCode: ["Distance", "count of thresholds reached (17, 25 px)", "Two bits encode horizontal distance to the gate’s leading edge. The code ranges from 0 to 2."],
  offsetCode: ["Gap offset", "count of thresholds reached (10, 29, 37 px)", "Two bits encode how far the bird is below the gap center. The code ranges from 0 to 3."],
  positionY: ["Height", "(bird center − 200) / 200", "Vertical position relative to the middle of the flight area. Positive means below center."],
  velocityY: ["Velocity", "vertical speed / 8", "Negative means rising and positive means falling."],
  gateDistance: ["Distance", "(gate left − bird left) / 288", "Distance to the leading edge of the current gate in screen widths."],
  gapOffset: ["Gap offset", "(bird center − gap center) / 48", "Vertical offset from the opening’s center. A value of +1 is at the bottom edge."],
  nextGapDelta: ["Gap change", "(next gap center − current gap center) / 48", "The shift to the following opening. Positive means lower. Zero if the next gate is unavailable."],
};

function networkElement(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

function diagramElement(parent, tag, attributes, text) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

function shortNumber(value) {
  return Number(value.toPrecision(5));
}

function signedNumber(value) {
  if (!value) return "0";
  return (value < 0 ? "−" : "+") + shortNumber(Math.abs(value));
}

function subscript(index) {
  return String(index).replace(/\d/g, digit => "₀₁₂₃₄₅₆₇₈₉"[digit]);
}

function equationFor(node, compact) {
  if (node.input) return node.symbol + " = " + node.input[1];
  const display = compact ? shortNumber : Number;
  const rounded = compact && node.parameters.some(value => shortNumber(value) !== value);
  const terms = [];
  node.parameters.forEach((value, index) => {
    if (compact && value === 0) return;
    const sign = value < 0 ? (terms.length ? " − " : "−") : (terms.length ? " + " : "");
    const variable = index ? " × " + node.sources[index - 1].name : "";
    terms.push(sign + display(Math.abs(value)) + variable);
  });
  const sum = terms.join("") || "0";
  return node.symbol + (rounded ? " ≈ " : " = ") + (node.output ? sum : "tanh(" + sum + ")");
}

function drawNetwork(body, { inputs, layers }, activeIndex) {
  const shape = [inputs.length, ...layers.map(layer => layer.length)];
  if (!inputs.length || !layers.length || shape.at(-1) !== 1 ||
      layers.some((layer, i) => !layer.length || layer.some(row =>
        row.length !== shape[i] + 1 || !row.every(Number.isFinite)))) {
    throw new Error("Invalid network dimensions");
  }
  const dialog = body.closest("dialog");
  dialog.querySelector(".network-shape").textContent = shape.join(" → ");
  body.replaceChildren();
  dialog.scrollTop = 0;
  const viewport = networkElement(body, "div", "network-scroll");
  const compact = dialog.clientWidth > 0 && dialog.clientWidth < 750;
  const left = compact ? 128 : 318;
  const width = compact ? 256 + 308 * layers.length : Math.max(1536, 592 + 444 * layers.length);
  const count = Math.max(3, ...shape);
  const pitch = Math.max(132, 700 / count);
  const radius = Math.min(76, Math.floor(pitch * 0.32));
  const height = 138 + count * pitch;
  const largeNodes = !compact && count === 3;
  const spacing = (width - left - (compact ? 128 : 274)) / layers.length;
  const svg = diagramElement(viewport, "svg", {
    class: "network-diagram", viewBox: `0 0 ${width} ${height}`,
    role: "group", "aria-label": "Select a neuron to inspect its connections and equation"
  });
  svg.style.minWidth = Math.round(width * (compact ? 0.34 : 0.46)) + "px";
  const wires = diagramElement(svg, "g", {class: "network-wires", "aria-hidden": "true"});
  const highlights = diagramElement(svg, "g", {"aria-hidden": "true"});
  const nodes = [];
  const edges = [];
  shape.forEach((size, column) => {
    const output = column === layers.length;
    const x = left + column * spacing + (largeNodes && column > 0 && !output ? 6 : 0);
    const title = column === 0 ? "Inputs" : output ? (compact ? "Score" : "Output") :
      layers.length === 2 ? "Hidden layer" : "Hidden layer " + column;
    diagramElement(svg, "text", {x, y: largeNodes ? 65 : 61, class: "layer-name"}, compact && column && !output ? (layers.length === 2 ? "Hidden" : "Hidden " + column) : title);
    const layer = [];
    for (let row = 0; row < size; row++) {
      const input = column === 0 ? inputDefinitions[inputs[row]] ?? [inputs[row], inputs[row], "Simulator input"] : null;
      const y = 72 + (count - size + 1) * pitch / 2 + row * pitch;
      const index = subscript(row + 1);
      const symbol = input ? "x" + index : output ? "y" :
        "h" + (layers.length === 2 ? index : subscript(column) + "," + index);
      const name = input ? input[0] : symbol;
      const parameters = input ? [] : layers[column - 1][row];
      const node = { x, y, symbol, input, name, parameters, output, sources: nodes[column - 1] };
      layer.push(node);
      const caption = input ? input[0] : output ? "Score" : title + ", neuron " + (row + 1);
      const button = diagramElement(svg, "g", {
        class: output ? "network-node output-node" : "network-node",
        transform: `translate(${x} ${y})`, role: "button", tabindex: 0,
        "aria-label": input ? caption : caption + ", bias " + parameters[0]
      });
      node.button = button;
      // Make the space between each label and its circle part of the same target.
      const side = compact ? radius + 12 : input ? 312 : output ? 260 : radius + 12;
      diagramElement(button, "rect", {
        x: input ? -side : -radius - 12, y: -radius - 8,
        width: side + radius + 12, height: radius * 2 + 16, fill: "transparent"
      });
      diagramElement(button, "circle", {r: radius + (largeNodes ? 16 : 12), class: "node-ring"});
      diagramElement(button, "circle", {r: radius, class: "node-disc"});
      const fontSize = radius * (symbol.length > 3 ? 0.56 : 0.75);
      const letter = diagramElement(button, "text", {
        class: "node-symbol", y: fontSize * 0.22, "font-size": fontSize
      }, symbol[0]);
      if (!output) {
        const suffix = input || layers.length === 2 ? row + 1 : column + "," + (row + 1);
        diagramElement(letter, "tspan", {dy: fontSize * 0.18, "font-size": fontSize * 0.6}, suffix);
      }
      if (input || (output && !compact)) {
        diagramElement(button, "text", {
          class: "node-name", x: compact ? 0 : (radius + (largeNodes ? 26 : 22)) * (input ? -1 : 1),
          y: compact ? radius + 34 : 11, "text-anchor": compact ? "middle" : input ? "end" : "start"
        }, caption);
      }
      if (!input) {
        const bias = diagramElement(button, "text", {
          class: "node-bias", y: radius + (largeNodes ? 41 : 34), "font-size": compact || count > 5 ? 25 : 32
        });
        diagramElement(bias, "tspan", {}, "b");
        bias.append(" = " + signedNumber(parameters[0]));
        diagramElement(bias, "title", {}, "Bias " + parameters[0]);
        node.sources.forEach((source, i) => {
          const weight = parameters[i + 1];
          const points = {x1: source.x, y1: source.y, x2: x, y2: y};
          const wire = diagramElement(wires, "line", points);
          edges.push({source, target: node, weight, points, wire});
        });
      }
      button.addEventListener("click", () => select(node));
      button.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          select(node);
          return;
        }
        const direction = {ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0]}[event.key];
        if (!direction) return;
        event.preventDefault();
        const next = nodes[column + direction[0]];
        if (!next) return;
        const neighbor = next[Math.min(row + direction[1], next.length - 1)];
        if (neighbor) {
          neighbor.button.focus();
          select(neighbor);
        }
      });
    }
    nodes.push(layer);
  });

  const footer = networkElement(body, "div", "network-footer");
  const selectedEquation = networkElement(footer, "div", "selected-equation");
  selectedEquation.setAttribute("aria-live", "polite");
  const full = networkElement(footer, "details", "network-equations");
  networkElement(full, "summary", null, "Full equations");
  const list = networkElement(full, "div", "equation-list");
  full.addEventListener("toggle", () => {
    if (full.open) {
      dialog.scrollTop = footer.offsetTop - dialog.querySelector(".network-header").offsetHeight;
    } else {
      dialog.scrollTop = 0;
    }
  });
  nodes.slice(1).flat().forEach(node => {
    networkElement(list, "p", "network-equation", equationFor(node, false));
  });
  const decisionRule = "Flap when y > 0. Otherwise coast.";
  networkElement(list, "p", "flap-rule", decisionRule);
  networkElement(list, "h3", null, "Input definitions");
  for (const node of nodes[0]) {
    const definition = networkElement(list, "p", "input-definition");
    networkElement(definition, "strong", null, node.name + " · " + equationFor(node, false));
    networkElement(definition, "span", null, node.input[2]);
  }

  function select(selected) {
    for (const layer of nodes) {
      for (const node of layer) {
        node.button.setAttribute("aria-pressed", String(node === selected));
        if (largeNodes) node.button.querySelector(".node-disc").setAttribute("r", radius + (node === selected ? 3 : 0));
      }
    }
    highlights.replaceChildren();
    const labels = document.createDocumentFragment();
    const connections = [];
    for (const edge of edges) {
      const {source, target, weight, points, wire} = edge;
      const active = source === selected || target === selected;
      wire.style.display = active ? "none" : "";
      if (!active) continue;
      const tone = weight < 0 ? "negative" : weight > 0 ? "positive" : "zero";
      diagramElement(highlights, "line", {...points, class: "wire-" + tone});
      // Keep the labels evenly separated along the fan of selected connections.
      const fraction = largeNodes && target === selected && !target.output ? 0.45 : 0.5;
      const x = source.x + (target.x - source.x) * fraction;
      const y = source.y + (target.y - source.y) * fraction;
      const value = signedNumber(weight);
      const label = diagramElement(labels, "g", {
        class: "connection-weight weight-" + tone, transform: `translate(${x} ${y})`,
        "font-size": largeNodes ? 30 : 26
      });
      const description = source.name + " → " + target.name + "  " + weight;
      connections.push(description);
      diagramElement(label, "title", {}, description);
      const labelWidth = Math.max(44, largeNodes ? value.length * 18 + 26 : value.length * 16 + 20);
      diagramElement(label, "rect", {x: -labelWidth / 2, y: -20, width: labelWidth, height: 40, rx: 8});
      diagramElement(label, "text", {y: 10}, value);
    }
    // Paint all labels above every highlighted line.
    highlights.append(labels);
    const equation = equationFor(selected, true);
    selectedEquation.replaceChildren();
    const parts = equation.split(/(Height|Velocity|Distance|Gap offset|Gap change|[hx][₀-₉,]+|^y)/);
    parts.forEach((part, i) => {
      if (i % 2) networkElement(selectedEquation, "var", null, part);
      else selectedEquation.append(part);
    });
    selectedEquation.classList.toggle("long-formula", equation.length > 64);
    selectedEquation.title = equationFor(selected, false);
    if (selected.input) {
      networkElement(selectedEquation, "small", null, selected.input[2] + " Inputs have no bias.");
    } else if (selected.output) {
      networkElement(selectedEquation, "small", null, decisionRule);
    }
    selectedEquation.setAttribute("aria-label", [equationFor(selected, false), ...connections].join(". "));
  }
  select(nodes.flat()[activeIndex] ?? nodes[1][Math.floor(shape[1] / 2)]);
  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(() => {
      if (!svg.isConnected || !dialog.open) {
        observer.disconnect();
        return;
      }
      if ((dialog.clientWidth < 750) !== compact) {
        observer.disconnect();
        const selected = nodes.flat().findIndex(node => node.button.getAttribute("aria-pressed") === "true");
        drawNetwork(body, { inputs, layers }, selected);
      }
    });
    observer.observe(dialog);
    dialog.addEventListener("close", () => observer.disconnect(), {once: true});
  }
  viewport.scrollTop = Math.max(0, (viewport.scrollHeight - viewport.clientHeight) / 2);
  viewport.scrollLeft = Math.max(0, (viewport.scrollWidth - viewport.clientWidth) / 2);
}
