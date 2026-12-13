# Tiny Flight Lab

How small can a controller get and still fly an original glider through a procedural canyon? This experiment compares a hand rule, a linear classifier, and three small neural networks. All controllers choose between boosting and coasting at each simulation tick.

## Watch the experiment

From this folder, run `node serve.mjs` and open [Tiny Flight Lab](http://127.0.0.1:8017/). Select **Play**, then press Space or tap the playfield to flap. The number is the count of fully cleared gate pairs. A course ends after a collision or once you clear 1,000 gates. Enter a whole number from 0 to 4294967295 in **Course seed**, or open a link with `?seed=42` to select course 42. The game chooses a seed when opened without one and puts it in the URL. Every retry with that seed recreates the same course. Training and evaluation use the headless benchmark below.

## Add a Python engine

Save each engine as its own `.py` file directly in `models/`. Give it a top-level string, for example `MODEL_NAME = "My baseline"`, to name its tab. Its `choose_action(observation)` function receives the dictionary described below and returns `True` to flap or `False` to coast. Keep any standalone practice calls inside an `if __name__ == "__main__":` block so they only run when you invoke your file directly.

The simulator looks for new engines automatically while the page is open. Set the course seed on the **Player** tab, then select an engine’s tab and choose **Test One Run**. The server starts a fresh Python process and streams its decisions to the game preview. Tests end at a collision or after 1,000 cleared gates. The Baseline’s **Single Run** tab shows the run score and the best completed single-run score. Human play has its own high score.

Start the server with Node.js and Python 3 on your PATH. Tests run your local Python files, so put code you trust in `models/`. The server listens on the loopback address.

## Train a controller in the browser

Open **Train** in the header, select the observations, and choose zero to three hidden layers with 1–16 neurons per layer. Zero hidden layers gives a linear controller. With gap offset selected, the starting policy reproduces the hand-written flap rule. Otherwise it starts from seeded random weights.

**Train model** evaluates 21 candidates per generation on the 100 training courses. When training finishes, the simulator saves the highest-scoring checkpoint as a new Python file in `models/` and opens its tab in the header. Select **Train** inside a saved experiment to continue from its most recent saved population or checkpoint. Continued training saves a new experiment.

## Test a controller

In the experiment’s **Test** tab, select a generation and a candidate. Every saved generation and candidate is available, and each candidate dropdown defaults to its selected generation’s training winner. The continuation from Generation 20 follows the mean-gates branch. Single-run scores and batch reports are tracked separately for each candidate.

Enter a **Number of runs** from 1 to 100, then select **Run tests**. One run uses the current course seed and the full-size preview. A batch uses the first requested courses from the fixed validation list and shows them in a live grid. Use the speed menu and **Pause** next to the test button to control playback. The server continues calculating and saving batch results while playback is paused.

The batch panel shows the highest and lowest gate counts, average, median, and population standard deviation when the batch finishes. **Run details** includes each course seed, survival time, gates cleared, and outcome, along with the seed suite, model file, SHA-256 hashes, and course endpoint. Each new batch updates its own `*-test.json` report in `experiments/` and archives the previous report. Existing `*-100.json` reports are still readable.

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
