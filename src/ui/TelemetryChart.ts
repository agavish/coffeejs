export interface TelemetryPoint {
  t: number;
  pressure: number;
  flow: number;
}

/**
 * Lightweight 2D Canvas sparkline rendering real-time espresso Pressure (bar) & Flow (ml/s).
 */
export class TelemetryChart {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private points: TelemetryPoint[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.resize();
    this.render();
  }

  public resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || 320;
    const h = this.canvas.clientHeight || 76;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public reset(): void {
    this.points = [];
    this.render();
  }

  public push(t: number, pressure: number, flow: number): void {
    this.points.push({ t, pressure, flow });
    if (this.points.length > 240) this.points.shift();
    this.render();
  }

  public render(): void {
    const w = this.canvas.clientWidth || 320;
    const h = this.canvas.clientHeight || 76;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);

    // 9-bar sweet spot guide line
    const y9 = h - (9 / 13) * (h - 10) - 5;
    ctx.strokeStyle = 'rgba(235, 157, 80, 0.28)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y9);
    ctx.lineTo(w, y9);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(235, 157, 80, 0.55)';
    ctx.font = '10px monospace';
    ctx.fillText('9 bar', 4, y9 - 3);

    if (this.points.length < 2) return;

    const maxT = Math.max(32, this.points[this.points.length - 1].t);
    const xFor = (t: number) => (t / maxT) * (w - 8) + 4;
    const yP = (p: number) => h - (Math.min(13, p) / 13) * (h - 10) - 5;
    const yF = (f: number) => h - (Math.min(5, f) / 5) * (h - 10) - 5;

    // Pressure curve
    ctx.strokeStyle = '#eb9d50';
    ctx.lineWidth = 2;
    ctx.beginPath();
    this.points.forEach((pt, idx) => {
      const x = xFor(pt.t);
      const y = yP(pt.pressure);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Flow curve
    ctx.strokeStyle = '#77c79c';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    this.points.forEach((pt, idx) => {
      const x = xFor(pt.t);
      const y = yF(pt.flow);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
}
