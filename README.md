# 🛣️ Highway Flow Lab

An interactive highway traffic simulator that runs in the browser. You can build a highway, pour traffic into it, and watch jams form and dissolve.

Change the number of **lanes**, **entrances** and **exits**, the **demand**, and how drivers behave. Then see whether adding a lane or another ramp actually fixes a jam, or makes it worse.

It runs entirely in the browser with plain HTML, CSS and JavaScript. There's no build step and no dependencies, so GitHub Pages can host it as-is. The layout is responsive for phones, tablets and desktops.

## Things to try

| Scenario | What it shows |
|---|---|
| **Busy but flowing** | Dense traffic that still flows. Move *Want to exit* from 10% to 30%: the number of cars stays the same, but there are more lane changes, and the flow breaks down. |
| **Lane-change chaos** | Same demand, with many late exit decisions. Find out which setting brings the flow back. |
| **Merge bottleneck** | A busy on-ramp jams a 2-lane road. Record a result, add a lane, and compare. |
| **Exit rush** | Half the drivers want to leave, and the right lane clogs before every exit. |
| **Phantom jam** | One lane, no ramps, no crash, and jams still appear and travel backwards. |
| **Rush hour** | Demand is higher than capacity, and the entry queues keep growing. |

**Tap a lane** to cause a crash that blocks it for 2 minutes. **Record result** in the *Experiments* panel lets you compare designs side by side. **Share setup** copies a link that opens with the same settings.

## What you see

- **Road view.** Cars are coloured by speed or by destination. Brake lights and indicators are drawn too, and the red badges show cars waiting to enter.
- **Space–time diagram.** This is the standard traffic-engineering chart. Congestion shows up as red bands that move upstream.
- **Throughput vs demand** and **average speed** over time.
- **Fundamental diagram.** This plots flow against density. Past the peak, adding cars *reduces* flow.
- **Section analysis.** For every stretch between ramps it compares expected demand with theoretical capacity (v/c), next to the measured flow, speed, density and a Level of Service (LOS A–F, banded like the HCM).

## The model

- **Car following: IDM+** (Schakel et al., 2010), a variant of the Intelligent Driver Model. Each driver has their own desired speed, time gap, acceleration and reaction time (0.3–0.8 s), plus a random "wobble" in acceleration. The reaction time and the wobble are what let phantom jams grow.
- **Lane changes: MOBIL** (Kesting, Treiber, Helbing, 2007). A driver changes lane when the advantage outweighs the disadvantage they force on others, as weighted by politeness, and only if no one has to brake harder than a safe limit. Aggressive drivers accept shorter gaps and force harder braking.
- **A lane change takes 2 s.** During that time the car occupies both lanes.
- **Mandatory lane changes** cover drivers heading for an exit, merging from an on-ramp, or avoiding a crash. Their urgency grows as they get closer. They accept shorter gaps, and the driver behind lets them in by temporarily keeping a shorter gap, which recovers over about 12 s. Near the exit they slow down and fall in behind the car blocking them. *That* is what disturbs the flow. A driver who can't make it misses the exit and takes the next one.
- **Late deciders** drive like through traffic until a few hundred metres before their exit.
- **Trucks** are longer and slower (at most 90 km/h), and they stay out of the leftmost lane on roads with 3 or more lanes.
- **Inflow** follows a Poisson process. Vehicles enter at equilibrium spacing, so the start of the road is never an artificial bottleneck. Cars that can't enter wait in a queue, which the app reports.

With the default parameters, lane capacity comes out at about 2,100 veh/h and queue discharge at about 1,900–2,000 veh/h. This is a teaching and exploration tool, not a calibrated design method.

## 🏜️ Ghost Town: the game

Open `index.html` (the site root). It's an isometric city builder about reviving an abandoned desert town. Traffic flows on the roads, visitors stop at your shops, and the money pays for better roads, bigger shops and power plants. The goal is to grow from *Hayalet Kasaba* (ghost town) to *Metropol*. The code is in `js/town/`.

## Development

```bash
# any static server works (ES modules need http://, not file://)
python3 -m http.server 8000      # then open http://localhost:8000

# headless checks of the model (Node 18+)
node tools/headless-test.js                 # a few built-in scenarios
node tools/presets-test.js 900              # every preset, 2 seeds
node tools/town-test.js 20                   # play Ghost Town headlessly for 20 days (balance check)
node tools/scan.js '{"mainDemand":4400}' exitShare 0.1,0.2,0.3   # sweep a parameter
```

| File | Purpose |
|---|---|
| `js/model.js` | Simulation: geometry, IDM+, MOBIL, spawning, statistics (no DOM) |
| `js/render.js` | Canvas road view (the road wraps into rows) |
| `js/charts.js` | Space–time, line and fundamental-diagram charts |
| `js/app.js` | UI, presets, experiments, URL sharing |

## Deploying to GitHub Pages

The workflow in `.github/workflows/pages.yml` deploys on every push to `main`.
Turn it on once under **Settings → Pages → Build and deployment → Source: GitHub Actions**.
You can instead choose *Deploy from a branch* and pick `main` / root: the site is just static files.
