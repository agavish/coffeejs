<p align="center">
  <a href="https://coffee.gavish.ai">
    <img src="./docs/cover.jpg" alt="coffee.Gavish.ai — Interactive 3D Espresso & Milk Steaming Simulator" width="100%" />
  </a>
</p>

<h1 align="center">coffee.Gavish.ai</h1>

<p align="center">
  <strong>Interactive 3D espresso &amp; milk steaming simulator built with Three.js, TypeScript, and procedural Web Audio.</strong><br />
  <a href="https://coffee.gavish.ai"><strong>Try it live at coffee.gavish.ai →</strong></a>
</p>

---

Learn how to dial in espresso shots and texture microfoam across 10 real espresso machines and 7 grinders right in your browser on desktop and mobile.

## Highlights

- **10 Authentic Espresso Machines**: Breville Barista Express (default), Breville Bambino Plus, Gaggia Classic Pro, Profitec GO, Lelit Bianca V3 (with E61 group gauge & Walnut Flow Paddle), La Marzocco Linea Micra, Flair 58 Manual Lever, De'Longhi Dedica, Jura E8 Super-Automatic, and Nespresso Essenza Mini.
- **7 Grinders**: Built-In Conical Burr, Niche Zero, DF64 Gen 2, Eureka Mignon Specialita, Baratza Encore ESP, Comandante C40, and Weber EG-1.
- **Capability-Driven Controls & 3D Interaction**: Click physical 3D machine buttons, levers, paddles, and dials directly on the machine, or follow the step-by-step guided workflow (`Grind → Prep → Pull → Steam → Serve`).
- **Realistic Barista Physics & Visuals**:
  - Live extraction physics covering grind setting, dose, basket size, pre-infusion bloom, brew temperature, pressure profiling, choking, channeling, and solenoid drip carryover.
  - Procedural GLSL espresso extraction stream, instanced 3D falling grounds & sculpted puck mound, steam physics with microfoam vs. macro-bubble scoring, and synthesized per-machine Web Audio.
  - Built-in **Fix Shot** Dial-In Coach with 1-tap setting adjustments.
- **Demand-Driven Performance**: 0% idle CPU/GPU rendering loop designed to stay snappy on phones and laptops.

## Local Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm run preview
```
