const scoreFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const legacyKey = "tiny-flight-lab.trained-controller.v1";
const legacyImportedKey = "tiny-flight-lab.trained-controller-migrated.v1";
const pendingKey = "tiny-flight-lab.pending-training-save.v1";

export function connectTraining(showSavedEngine) {
  const form = document.getElementById("training-form");
  const layers = document.getElementById("training-layers");
  const depth = form.elements.depth;
  const workspace = document.getElementById("engine-workspace");
  let job, pending;

  function setBusy(active) {
    for (const control of workspace.querySelectorAll('#training-form button[type="submit"], .continue-training button[type="submit"]')) {
      control.disabled = active;
    }
    job.cancel.hidden = !job.worker && !job.loading;
    job.progress.hidden = !job.worker;
  }

  function openJob(activeForm) {
    job = {
      cancel: activeForm.querySelector(".cancel-training"),
      retry: activeForm.querySelector(".retry-training-save"),
      progress: activeForm.querySelector(".training-progress"),
      status: activeForm.querySelector(".training-status"),
    };
    return job;
  }

  function drawLayers() {
    const current = [...layers.querySelectorAll("input")].map(input => input.value);
    layers.replaceChildren();
    layers.hidden = Number(depth.value) === 0;
    for (let i = 0; i < Number(depth.value); i++) {
      const label = document.createElement("label");
      label.textContent = `Neurons in layer ${i + 1}`;
      const input = document.createElement("input");
      Object.assign(input, {
        type: "number", name: "neurons", min: "1", max: "16", value: current[i] ?? "4", required: true,
      });
      label.append(input);
      layers.append(label);
    }
  }

  async function save() {
    const active = job;
    active.retry.hidden = true;
    setBusy(true);
    active.status.textContent = "Saving experiment…";
    try {
      const response = await fetch("./api/models/trained", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pending),
      });
      const engine = await response.json();
      if (!response.ok) throw new Error(engine.error ?? "Save failed.");
      const { model } = pending;
      pending = undefined;
      try {
        localStorage.removeItem(pendingKey);
        if (localStorage.getItem(legacyKey)) localStorage.setItem(legacyImportedKey, "true");
      } catch {
        // The server already saved the model.
      }
      showSavedEngine(engine);
      if (model.config.duplicateOf) {
        parent=undefined;
        duplicate.hidden=true;
      }
      active.status.textContent = `Saved Generation ${model.generation}, candidate ${model.candidate} · ${scoreFormat.format(model.mean)} average training gates`;
    } catch (error) {
      active.status.textContent = error.message;
      active.retry.hidden = false;
    } finally {
      setBusy(Boolean(pending));
      if (!pending) job = undefined;
    }
  }

  function queueSave(model) {
    pending = { model, token: crypto.randomUUID() };
    try {
      localStorage.setItem(pendingKey, JSON.stringify(pending));
    } catch {
      // The page can still retry the server save.
    }
    save();
  }

  function stop(message) {
    job.worker?.terminate();
    job.worker = undefined;
    job.loading = false;
    setBusy(false);
    job.status.textContent = message;
    job = undefined;
  }

  function startWorker(config, continuation, sourceEngine) {
    const active = job;
    const worker = new Worker(new URL("./training-worker.mjs", import.meta.url), { type: "module" });
    active.worker = worker;
    const startGeneration = continuation?.startGeneration ?? 0;
    const lastGeneration = startGeneration + config.generations;
    worker.onerror = () => {
      if (job === active) stop("Could not load the training worker.");
    };
    worker.onmessage = ({ data }) => {
      if (job !== active) return;
      if (data.type === "progress") {
        active.progress.value = data.generation - startGeneration;
        active.status.textContent = `${data.backend} · Generation ${data.generation} of ${lastGeneration} · Best average ${scoreFormat.format(data.mean)} gates`;
      } else if (data.type === "trained") {
        worker.terminate();
        active.worker = undefined;
        queueSave({ ...data, sourceEngine });
      } else if (data.type === "error") {
        stop(data.message);
      }
    };
    setBusy(true);
    active.progress.max = config.generations;
    active.progress.value = 0;
    active.status.textContent = "Loading training courses…";
    worker.postMessage({ config, continuation });
  }

  async function continueTraining(activeForm, generations) {
    const active = openJob(activeForm);
    const { engine } = activeForm.dataset;
    active.loading = true;
    active.status.textContent = "Loading saved training state…";
    setBusy(true);
    try {
      const response = await fetch(`./api/models/training-state?id=${encodeURIComponent(engine)}`);
      const continuation = await response.json();
      if (!response.ok) throw new Error(continuation.error ?? "Could not load saved training state.");
      if (job !== active) return;
      active.loading = false;
      startWorker({ ...continuation.config, generations }, continuation, engine);
    } catch (error) {
      if (job === active) stop(error.message);
    }
  }

  const duplicate = document.getElementById("duplicate");
  let parent;
  duplicate.querySelector("button").addEventListener("click",()=>{
    parent=undefined;
    duplicate.hidden=true;
    form.reset();
    drawLayers();
  });
  document.addEventListener("lab-duplicate", ({detail})=>{
    const {config,name,id}=detail;
    parent=id;
    duplicate.hidden=false;
    duplicate.querySelector("span").textContent="New run from "+name+" settings · fresh population";
    for(const box of form.querySelectorAll("[name=feature]")) box.checked=config.inputs.includes(box.value);
    depth.value=config.layers.length;
    drawLayers();
    layers.querySelectorAll("input").forEach((input,i)=>input.value=config.layers[i]);
    for(const key of ["seed","generations","fitness","mutation","elites","hypothesis"]){
      form.elements[key].value=config[key]??({mutation:0.03,fitness:"mean",elites:0,hypothesis:""}[key]??"");
    }
  });
  depth.addEventListener("change", drawLayers);
  drawLayers();
  workspace.addEventListener("submit", event => {
    const activeForm = event.target;
    if (activeForm !== form && !activeForm.matches(".continue-training")) return;
    event.preventDefault();
    if (job) {
      activeForm.querySelector(".training-status").textContent = "A training run is already in progress or awaiting save.";
      return;
    }
    const fields = new FormData(activeForm);
    const generations = Number(fields.get("generations"));
    if (activeForm !== form) {
      continueTraining(activeForm, generations);
      return;
    }
    const inputs = fields.getAll("feature");
    if (!inputs.length) {
      form.querySelector(".training-status").textContent = "Choose at least one input.";
      return;
    }
    openJob(form);
    startWorker({
      inputs,
      layers: fields.getAll("neurons").map(Number),
      generations,
      seed: Number(fields.get("seed")),
      fitness: fields.get("fitness"), mutation:Number(fields.get("mutation")), elites:Number(fields.get("elites")),
      hypothesis: fields.get("hypothesis"), duplicateOf:parent,
    });
  });
  workspace.addEventListener("click", event => {
    if (job?.cancel === event.target) stop("Training canceled.");
    else if (job?.retry === event.target) save();
  });
  let legacy;
  try {
    pending = JSON.parse(localStorage.getItem(pendingKey));
    if (!localStorage.getItem(legacyImportedKey)) legacy = JSON.parse(localStorage.getItem(legacyKey));
  } catch {
    // Start with an empty training form if browser storage is unavailable.
  }
  if (pending || legacy?.model) {
    openJob(form);
    if (pending) save();
    else queueSave(legacy.model);
  }
}
