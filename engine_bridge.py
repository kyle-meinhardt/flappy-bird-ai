"""Discover engine files and exchange observations and actions with the simulator."""

import ast
import contextlib
import json
from itertools import takewhile
from pathlib import Path
import runpy
import sys


MODELS = Path(__file__).resolve().parent / "models"
HISTORY_MARKER = b"# Saved candidate populations"


def catalog_source(path):
    with path.open("rb") as stream:
        if not path.name.startswith("trained_"):
            return stream.read()
        return b"".join(takewhile(lambda line: line.rstrip() != HISTORY_MARKER, stream))



def list_engines():
    engines = []
    for path in sorted(MODELS.glob("*.py")):
        if not path.is_file() or path.is_symlink():
            continue
        engine = {"id": path.name, "name": path.stem}
        try:
            source = ast.parse(catalog_source(path), filename=path.name)
            for statement in source.body:
                if isinstance(statement, ast.Assign):
                    targets = statement.targets
                elif isinstance(statement, ast.AnnAssign):
                    targets = [statement.target]
                else:
                    continue
                if any(isinstance(target, ast.Name) and target.id == "MODEL_NAME"
                       for target in targets):
                    value = statement.value
                    if (isinstance(value, ast.Constant) and isinstance(value.value, str)
                            and value.value.strip()):
                        engine["name"] = value.value.strip()
                value = statement.value
                for name, field in (("INPUTS", "inputs"), ("LAYERS", "layers"), ("MUTATION_SEED", "seed"),
                                    ("GENERATIONS_TRAINED", "originalGenerations")):
                    if any(isinstance(t, ast.Name) and t.id == name for t in targets):
                        engine[field] = ast.literal_eval(value)
                if isinstance(value, ast.Constant) and type(value.value) is int:
                    for name, field in (("DEFAULT_GENERATION", "defaultGeneration"),
                                        ("WINNING_GENERATION", "winningGeneration"),
                                        ("GENERATIONS_TRAINED", "trainedThrough"),
                                        ("FIRST_SAVED_GENERATION", "firstSavedGeneration")):
                        if any(isinstance(target, ast.Name) and target.id == name for target in targets):
                            engine[field] = value.value
                if isinstance(value, ast.Constant):
                    for name, field in (("TRAINING_AVERAGE", "trainingAverage"),
                                        ("SOURCE_ENGINE", "sourceEngine")):
                        if any(isinstance(target, ast.Name) and target.id == name for target in targets):
                            engine[field] = value.value
                if any(isinstance(target, ast.Name) and target.id == "GENERATION_CANDIDATES"
                       for target in targets):
                    generations = ast.literal_eval(statement.value)
                    engine["generations"] = [
                        {"generation": generation, "candidate": winner,
                         "candidates": list(range(first, last + 1))}
                        for generation, (winner, first, last) in sorted(generations.items())
                    ]
            if path.name.startswith("trained_") and "firstSavedGeneration" not in engine and not any(
                isinstance(statement, ast.Assign) and any(
                    isinstance(target, ast.Name) and target.id == "FINAL_POPULATION"
                    for target in statement.targets
                )
                for statement in source.body
            ):
                engine["checkpointOnly"] = True
                if "defaultGeneration" in engine:
                    engine["trainedThrough"] = engine["defaultGeneration"]
        except (OSError, ValueError, SyntaxError) as error:
            engine["error"] = str(error)
        engines.append(engine)
    by_id = {engine["id"]: engine for engine in engines}

    def inherited_generations(engine, seen):
        own = engine.get("generations", [])
        parent = by_id.get(engine.get("sourceEngine"))
        first = engine.get("firstSavedGeneration")
        if parent is None or first is None or parent["id"] in seen:
            return own
        inherited = inherited_generations(parent, seen | {parent["id"]})
        return [row for row in inherited if row["generation"] < first] + own

    catalogs = {engine["id"]: inherited_generations(engine, {engine["id"]})
                for engine in engines if "firstSavedGeneration" in engine}
    for engine_id, generations in catalogs.items():
        by_id[engine_id]["generations"] = generations
    print(json.dumps(engines))


def engine_path(filename):
    path = MODELS / filename
    if filename != path.name or path.suffix != ".py" or path.is_symlink():
        raise ValueError("Invalid engine file.")
    return path


def training_state(filename):
    with contextlib.redirect_stdout(sys.stderr):
        model = runpy.run_path(str(engine_path(filename)))
    inputs = ["positionY", "velocityY", "gateDistance", "gapOffset"]
    if filename == "linear.py":
        generation = max(model["GENERATION_CANDIDATES"])
        config = {"inputs": inputs, "layers": [], "seed": 42}
        population = model["population_for_generation"](generation)
    elif filename == "four_neurons.py":
        generation = max(model["GENERATION_CANDIDATES"])
        config = {"inputs": inputs, "layers": [4], "seed": 2718}
        saved = model["saved_population"]()
        _, first, last = model["GENERATION_CANDIDATES"][generation]
        population = []
        for candidate in range(first, last + 1):
            weights = saved[generation, candidate]
            hidden = [weights[offset:offset + 6] for offset in range(1, len(weights), 6)]
            population.append([
                *(weight for neuron in hidden for weight in neuron[:-1]),
                weights[0], *(neuron[-1] for neuron in hidden),
            ])
    else:
        config = {**model.get("TRAINING_OPTIONS", {}), "inputs": model["INPUTS"], "layers": model["LAYERS"], "seed": model["MUTATION_SEED"]}
        if "FIRST_SAVED_GENERATION" in model:
            generation = model["GENERATIONS_TRAINED"]
            population = model["population_for_generation"](generation)
        else:
            population = model.get("FINAL_POPULATION")
            generation = model["GENERATIONS_TRAINED"] if population else model["DEFAULT_GENERATION"]
        if not population:
            population = [[weight for layer in model["WEIGHTS"] for neuron in layer for weight in neuron]]
    print(json.dumps({
        "config": config, "startGeneration": generation, "population": population,
        "rngState": model.get("MUTATION_STATE"),
    }))


def controller_code(filename, generation, candidate):
    """Show the decision code with the selected parameters, without population history."""
    path = engine_path(filename)
    source = catalog_source(path).decode("utf-8")
    functions = {node.name: node for node in ast.parse(source).body
                 if isinstance(node, ast.FunctionDef)}
    if filename in ("hand_rule.py", "four_bit.py"):
        return ast.get_source_segment(source, functions["choose_action"])
    if generation == "default":
        return source.rstrip()

    with contextlib.redirect_stdout(sys.stderr):
        model = runpy.run_path(str(path))
        policy = model["policy_for_generation"](int(generation), int(candidate))
    function = getattr(policy, "func", policy)
    # Earlier generations of a continued experiment can use a different architecture.
    parent = Path(function.__code__.co_filename).resolve()
    if parent != path.resolve():
        if parent.parent != MODELS:
            raise ValueError("Invalid parent controller")
        return controller_code(parent.name, generation, candidate)

    options = getattr(policy, "keywords", {})
    parts = []
    if filename in ("linear.py", "four_neurons.py"):
        key = "BASELINE_PARAMETERS" if filename == "linear.py" else "PARAMETERS"
        if filename == "four_neurons.py":
            parts.append("from math import tanh")
        params = options["parameters"]
        rows = [params[:1]] + [params[i:i + 3] for i in range(1, len(params), 3)]
        parts.append(key + " = (\n" + "".join("    " + ", ".join(map(repr, row)) + ",\n" for row in rows) + ")")
    elif filename.startswith("trained_"):
        parts.append("from math import tanh")
        parts.append("INPUTS = " + repr(model["INPUTS"]))
        network = options.get("network", model["WEIGHTS"])
        layers = ["    [\n" + "".join(f"        {list(row)!r},\n" for row in layer) + "    ]," for layer in network]
        parts.append("WEIGHTS = [\n" + "\n".join(layers) + "\n]")
    else:
        return source.rstrip()

    for name in ("choose_action", "weighted_sum"):
        if name in functions:
            parts.append(ast.get_source_segment(source, functions[name]))
    return "\n\n".join(parts)


def network_state(filename, generation, candidate):
    """Expose the selected policy as layers of bias-first neurons."""
    with contextlib.redirect_stdout(sys.stderr):
        model = runpy.run_path(str(engine_path(filename)))
        policy = (model["choose_action"] if generation == "default" else
                  model["policy_for_generation"](int(generation), int(candidate)))
    # A continued model can return a partial of its parent's decision function.
    function = getattr(policy, "func", policy)
    source = getattr(function, "__globals__", model)
    inputs = source.get("INPUTS", ["positionY", "velocityY", "gateDistance", "gapOffset"])
    options = getattr(policy, "keywords", {})
    weights = options.get("parameters")
    if generation == "default" and filename in ("linear.py", "four_neurons.py"):
        weights = policy.__defaults__[0]
    if weights is None:
        layers = options.get("network", source.get("WEIGHTS"))
    elif len(weights) == 5:
        layers = [[weights]]
    elif len(weights) == 25:
        hidden = [weights[i:i + 5] for i in range(1, 25, 6)]
        layers = [hidden, [[weights[0], *weights[6::6]]]]
    else:
        raise ValueError("Unsupported controller architecture.")
    print(json.dumps({"inputs": inputs, "layers": layers}))


def check_decisions(filename, generation, candidate):
    with contextlib.redirect_stdout(sys.stderr):
        model = runpy.run_path(str(engine_path(filename)))
        policy = (model["choose_action"] if filename == "hand_rule.py" or generation == "default" else
                  model["policy_for_generation"](int(generation), int(candidate)))

    def matches(row):
        y, velocity, x, center, following, action = row
        observation = {"positionY": (y - 190) / 200, "velocityY": velocity / 8,
                       "gateDistance": (x - 80) / 288, "gapOffset": (y + 10 - center) / 48,
                       "nextGapDelta": (following - center) / 48}
        return policy(observation) == bool(action)

    print(json.dumps([all(map(matches, checks)) for checks in json.load(sys.stdin)]))


def run_engine(filename, generation=None, candidate=None):
    path = engine_path(filename)
    output = sys.stdout
    with contextlib.redirect_stdout(sys.stderr):
        model = runpy.run_path(str(path))
        choose_action = (model["policy_for_generation"](int(generation), int(candidate) if candidate is not None else None)
                         if generation is not None else model.get("choose_action"))
        if not callable(choose_action):
            raise TypeError("Define choose_action(observation) in the engine file.")
        print("ready", file=output, flush=True)
        for line in sys.stdin:
            action = choose_action(json.loads(line))
            if type(action) is not bool:
                raise TypeError("choose_action must return True to flap or False to coast.")
            print("1" if action else "0", file=output, flush=True)


if __name__ == "__main__":
    if len(sys.argv) == 1:
        list_engines()
    else:
        try:
            if len(sys.argv) == 5 and sys.argv[1] == "--check":
                check_decisions(*sys.argv[2:])
            elif len(sys.argv) == 5 and sys.argv[1] == "--code":
                print(json.dumps(controller_code(*sys.argv[2:])))
            elif len(sys.argv) == 5 and sys.argv[1] == "--network":
                network_state(*sys.argv[2:])
            elif len(sys.argv) == 3 and sys.argv[1] == "--training-state":
                training_state(sys.argv[2])
            else:
                run_engine(*sys.argv[1:])
        except Exception as error:
            print(json.dumps({"error": f"{type(error).__name__}: {error}"}), flush=True)
            sys.exit(1)
