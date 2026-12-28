# Tiny Flight Lab

How small can a controller get and still fly an original glider through a procedural canyon? This experiment compares a hand rule, a linear classifier, and three small neural networks. All controllers choose between boosting and coasting at each simulation tick.

The [public Flight Lab](https://meinhardts.com/projects/flappy-bird-ai/) includes the playable simulator, saved results, and checkpoint replays. Run the local server to train controllers and record new tests. The project is available under the [MIT License](LICENSE).

To build the public version, run `node build-public.mjs <empty-output-directory>` with Node.js 22.13+ and Python 3. Serve the output as static files at the project path with a trailing slash. The export includes the saved reports and browser replay data.

Pushes to `main` run the test suite and publish the static build to GitHub Pages. The portfolio's Cloudflare Worker serves that build at the public URL above. Check the [deployment workflow](https://github.com/kyle-meinhardt/flappy-bird-ai/actions/workflows/deploy.yml) for build status or read [deployment.json](https://meinhardts.com/projects/flappy-bird-ai/deployment.json) for the live commit.

## Flight Lab registry

Start with Node.js 22.13+ (built-in SQLite) and Python 3.

In **Experiments**, choose a controller and use **Description**, **Train**, or **Test** beside the game. The fixed baseline skips training. Open **Neural network** in Test to inspect the selected controller’s inputs and weights. Each experiment opens its best saved validation batch. Select a different generation and candidate to see their results, or browse the saved records in **Test**. **New experiment** creates a controller. The registry indexes JSON reports and saved model files locally. The SQLite file is a disposable index. Keep the original reports, Python models, and seed files together. The reconstructed opening report reruns the first two original linear populations on training seeds. The final-test list is never loaded by the dashboard.

Open a result, select a heatmap cell, and replay the full course or last five seconds. Replay checks the final tick, outcome and score before displaying a run. New experiment opens a fresh population with editable inputs, layers, seed, generation budget, mutation range, elite count and fitness. Historical selection methods and RNGs may differ. Continue starts at the model's last saved population or checkpoint. Finishes first breaks ties by average gates. Completed training saves per-generation candidate scores, configuration, provenance and a separate Python model with populations. Single simulator tests and validation batches are recorded separately. Notes stay in browser storage. Run `node --test *.test.mjs` to check physics and the registry.

## Watch the experiment

From this folder, run `node serve.mjs` and open [Tiny Flight Lab](http://127.0.0.1:8017/). Open **Play** and select **Start flight**, then press Space or tap the playfield to flap. The number is the count of fully cleared gate pairs. A course ends after a collision or once you clear 1,000 gates. Enter a whole number from 0 to 4294967295 in **Course seed**, or open a link with `?seed=42` to select course 42. The game chooses a seed when opened without one and puts it in the URL. Every retry with that seed recreates the same course. Training and evaluation use the headless benchmark below.

## Add a Python engine

Save each engine as its own `.py` file directly in `models/`. Give it a top-level string, for example `MODEL_NAME = "My baseline"`, to name it in the experiment dropdown. Its `choose_action(observation)` function receives the dictionary described below and returns `True` to flap or `False` to coast. Keep any standalone practice calls inside an `if __name__ == "__main__":` block so they only run when you invoke your file directly.

The simulator looks for new engines automatically while the page is open. Test a controller on the 100 validation courses, or replay a saved course from Test & Results. Human play has its own high score.

Start the server with Node.js and Python 3 on your PATH. Tests run your local Python files, so put code you trust in `models/`. The server listens on the loopback address.

## Train a controller in the browser

Open **Experiments** and select **+ New experiment**, select the observations, and choose zero to three hidden layers with 1–16 neurons per layer. Zero hidden layers gives a linear controller. With gap offset selected, the starting policy reproduces the hand-written flap rule. Otherwise it starts from seeded random weights.

**Train model** evaluates 21 candidates per generation on the 100 training courses. When training finishes, the simulator saves the highest-scoring checkpoint as a new Python file in `models/` and opens its results. Select **Train** inside a saved experiment to continue from its most recent saved population or checkpoint. Continued training saves a new experiment.

## Review results

**Experiments** opens the best saved validation batch. The experiment dropdown lists each controller and its best completion count. Select a square in the run map to replay a course. A crash replay starts five seconds before the collision. **Description** includes a browser-local experiment name and notes.

## Test a controller

In the experiment’s **Test** tab, select a generation and a candidate. Every saved generation and candidate is available, and each candidate dropdown defaults to its selected generation’s training winner. The continuation from Generation 20 follows the mean-gates branch. Validation reports are tracked separately for each candidate.

Select **Run 100 tests** to evaluate the controller on the full validation course list. The preview displays a synchronized flock projected onto common openings. The speed menu and **Pause** control playback while the server continues calculating and saving results.

The panel shows the completion count, average gates, worst run, and failed runs. Select any run in the map to see its seed and replay it. Each new batch updates its own `*-test.json` report in `experiments/` and archives the previous report. Existing `*-100.json` reports are still readable.

## Course seed lists

`seeds/training.json`, `seeds/validation.json`, and `seeds/final-test.json` each contain 100 distinct course seeds. The validation list is the set used by the batch tests and CLI benchmark. The training list includes the six prototype training seeds. Reserve the final-test list until the models are frozen.

## Check the simulator

Run `node --test flight.test.mjs` before training. The tests cover fixed-tick flap motion, collision boundaries, scoring, and seed replay.

The browser bird uses the [Android v1.3 mechanics in Flappy Bird Restored](https://github.com/FlappyBirdRestored/flappybird-restored) as its reference. A clean run always opens with a flap and the same first-gate timing. Each course seed drives its own obstacle generator. The simulation awards arcade points at the leading edge and counts a gate cleared after the bird survives past its trailing edge. The game display and the benchmark use fully cleared gates. Bird pitch follows the reference angular velocity and acceleration and the hitbox stays axis-aligned.

## Run the benchmark

Run `node benchmark.mjs` to attempt 1,000 gates on each of 20 courses. Run `node benchmark.mjs --full` to use all 100 courses.

## Change the experiment

The simulator exposes `observe(flight)` for AI inputs before each step. It returns four scaled numbers. Positive vertical values point down, and a gate remains the current one until its trailing edge passes the bird.

| Input | Meaning |
| --- | --- |
| `positionY` | Bird center relative to mid-height of the playable area, scaled by half its height. |
| `velocityY` | Vertical speed divided by the fall speed cap. Positive means falling. |
| `gateDistance` | Distance from the bird's left edge to the current gate's leading edge, divided by screen width. It can be negative while crossing. |
| `gapOffset` | Bird center minus gap center, divided by half the gap height. Positive means below the opening's center. |

A policy chooses flap (`true`) or coast (`false`) each tick. It reads simulator state directly and can see the current gate before it renders onscreen. Keep that observation rule fixed when comparing models.

Use `runEpisode(pilot, courseSeed, target)` for one run's seed, gate target, ticks survived, fully cleared gates, arcade points and outcome. For an experiment, record the controller or model version and the training seed alongside those run results. Keep separate course sets for training, tuning and the final test.

The hand rule boosts whenever the bird is below the center of the gap. The linear controller uses four weights and one bias. The neural networks use one, two, or four hidden units, with 7, 13, or 25 trainable scalar values including biases.

Each generation keeps six of 48 candidates and fills the remaining slots with mutated copies. Fitness rewards survival across six seeded training courses, with extra weight on the shortest flight. Evaluation uses different course seeds generated by the same rules. The course generator, fitness, and mutation settings are in `flight.mjs`. Before tuning on the reported benchmark scores, reserve a fresh set of test seeds for the next comparison.

The first full run used the prototype physics and one evolution seed per architecture. The linear controller cleared 90 courses, and the networks with 1, 2, and 4 hidden units cleared 93, 1, and 27 respectively. These results predate the Android-reference simulation. To study architecture effects, repeat evolution with several seeds per size.
