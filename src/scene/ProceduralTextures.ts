import * as THREE from 'three';

/**
 * Generates lightweight procedural CanvasTextures so the app loads instantly
 * with tactile walnut wood, ceramic tiles, pressure dials, PID readouts, and latte art.
 */

export function createWalnutTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#5c3b24';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle wood grain bands
  for (let i = 0; i < 140; i++) {
    const y = (i / 140) * 512;
    const h = 2 + Math.random() * 6;
    const shade = 65 + Math.floor(Math.random() * 34);
    ctx.fillStyle = `rgba(${shade + 22}, ${shade - 4}, ${shade - 24}, ${0.22 + Math.random() * 0.25})`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) {
      const wave = Math.sin(x * 0.015 + i * 0.4) * 5;
      ctx.lineTo(x, y + wave);
    }
    ctx.lineTo(512, y + h);
    ctx.lineTo(0, y + h);
    ctx.closePath();
    ctx.fill();
  }

  // Butcher-block faint horizontal plank seams
  ctx.strokeStyle = 'rgba(28, 16, 8, 0.28)';
  ctx.lineWidth = 2;
  for (let y = 64; y < 512; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTileBacksplashTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ddd3c4'; // warm grout
  ctx.fillRect(0, 0, 512, 512);

  const rows = 8;
  const cols = 4;
  const tileW = 512 / cols;
  const tileH = 512 / rows;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (tileW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * tileW + offset + 2.5;
      const y = r * tileH + 2.5;
      const w = tileW - 5;
      const h = tileH - 5;

      const v = 238 + Math.floor(Math.random() * 10);
      const grad = ctx.createLinearGradient(x, y, x, y + h);
      grad.addColorStop(0, `rgb(${v}, ${v - 7}, ${v - 18})`);
      grad.addColorStop(1, `rgb(${v - 6}, ${v - 13}, ${v - 24})`);
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1.8);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPressureGaugeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const cx = 128;
  const cy = 128;

  // Cream vintage instrument dial
  const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, 124);
  bg.addColorStop(0, '#fcfaf5');
  bg.addColorStop(1, '#e8dfd0');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(cx, cy, 124, 0, Math.PI * 2);
  ctx.fill();

  // Sweet-spot Espresso Range arc (approx 7 to 11 bar)
  const startAngle = Math.PI * 0.78;
  const endAngle = Math.PI * 2.22;
  const barToAngle = (b: number) => startAngle + (b / 16) * (endAngle - startAngle);

  ctx.strokeStyle = 'rgba(184, 107, 53, 0.45)';
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(cx, cy, 88, barToAngle(7), barToAngle(11));
  ctx.stroke();

  // Red over-pressure arc
  ctx.strokeStyle = 'rgba(196, 77, 52, 0.45)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(cx, cy, 88, barToAngle(12), barToAngle(16));
  ctx.stroke();

  // Ticks
  ctx.strokeStyle = '#2a2420';
  for (let b = 0; b <= 16; b++) {
    const a = barToAngle(b);
    const isMajor = b % 3 === 0 || b === 16;
    ctx.lineWidth = isMajor ? 3.5 : 1.8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (isMajor ? 74 : 84), cy + Math.sin(a) * (isMajor ? 74 : 84));
    ctx.lineTo(cx + Math.cos(a) * 102, cy + Math.sin(a) * 102);
    ctx.stroke();
  }

  ctx.fillStyle = '#2a2420';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ESPRESSO', cx, cy + 44);
  ctx.font = '600 13px sans-serif';
  ctx.fillStyle = '#6c5f55';
  ctx.fillText('BAR', cx, cy + 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCoffeeGroundsTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#331c0f';
  ctx.fillRect(0, 0, 256, 256);

  // Organic coarse shadow mottling so the mound has depth and fluffy clumps
  for (let i = 0; i < 160; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 4 + Math.random() * 14;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(24, 11, 5, 0.28)' : 'rgba(96, 56, 30, 0.22)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dense multi-tone fine coffee particles
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 0.65 + Math.random() * 1.9;
    const lum = 32 + Math.floor(Math.random() * 58);
    ctx.fillStyle = `rgb(${lum + 26}, ${lum + 2}, ${Math.max(8, lum - 16)})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Authentic tiny golden-tan silver-skin chaff flecks (hallmark of freshly ground specialty coffee!)
  for (let i = 0; i < 190; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const a = Math.random() * Math.PI;
    ctx.fillStyle = 'rgba(202, 160, 110, 0.72)';
    ctx.beginPath();
    ctx.ellipse(x, y, 1.8 + Math.random() * 1.6, 0.65 + Math.random() * 0.5, a, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createWholeBeansTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#241209';
  ctx.fillRect(0, 0, 256, 256);

  // Layered glossy roasted coffee beans with center crease
  for (let i = 0; i < 240; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const rx = 7 + Math.random() * 4.5;
    const ry = 4.6 + Math.random() * 2.8;
    const rot = Math.random() * Math.PI * 2;
    const shade = 48 + Math.floor(Math.random() * 34);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);

    // Bean shadow
    ctx.fillStyle = 'rgba(12, 5, 2, 0.65)';
    ctx.beginPath();
    ctx.ellipse(1.2, 1.5, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Bean body
    ctx.fillStyle = `rgb(${shade + 22}, ${shade - 4}, ${Math.max(10, shade - 22)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Specular roast highlight
    ctx.fillStyle = 'rgba(175, 125, 85, 0.25)';
    ctx.beginPath();
    ctx.ellipse(-rx * 0.2, -ry * 0.35, rx * 0.45, ry * 0.25, 0, 0, Math.PI * 2);
    ctx.fill();

    // Iconic center crease
    ctx.strokeStyle = 'rgba(26, 12, 6, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-rx * 0.72, 0);
    ctx.quadraticCurveTo(0, ry * 0.28, rx * 0.72, 0);
    ctx.stroke();

    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1.5);
  return tex;
}

export function createDrinkTopTexture(
  style: 'crema' | 'heart' | 'rosetta' | 'layered-ice' | 'milk-vortex' | 'flat-milk' | 'bubbly-foam',
  cremaHex = '#b97435'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const cx = 128;
  const cy = 128;

  if (style === 'milk-vortex') {
    const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, 128);
    g.addColorStop(0, '#fffdf9');
    g.addColorStop(0.7, '#f7f1e6');
    g.addColorStop(1, '#ede4d5');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle silky spiral lines for vortex feedback
    ctx.strokeStyle = 'rgba(220, 206, 186, 0.55)';
    ctx.lineWidth = 4;
    for (let s = 0; s < 3; s++) {
      ctx.beginPath();
      for (let t = 0; t < Math.PI * 3.5; t += 0.15) {
        const r = 8 + t * 9.5;
        const a = t + (s * Math.PI * 2) / 3;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (t === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (style === 'flat-milk') {
    // Unstretched / scorched milk: flat washed-out cafe-au-lait with zero crisp art
    const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 128);
    g.addColorStop(0, '#d7be9e');
    g.addColorStop(0.75, '#bfa07d');
    g.addColorStop(1, '#9f7f5c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = 'rgba(255, 248, 238, 0.25)';
    ctx.beginPath();
    ctx.ellipse(cx + 8, cy - 6, 44, 32, 0.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (style === 'bubbly-foam') {
    // Late-stretched (>37C) coarse macro-bubbles
    const g = ctx.createRadialGradient(cx, cy, 18, cx, cy, 128);
    g.addColorStop(0, '#f4ecdf');
    g.addColorStop(0.78, '#c9935a');
    g.addColorStop(1, '#7b4722');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 65; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 102;
      const br = 4 + Math.random() * 9;
      ctx.fillStyle = 'rgba(255, 252, 246, 0.65)';
      ctx.strokeStyle = 'rgba(150, 105, 65, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (style === 'crema') {
    const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 128);
    g.addColorStop(0, '#d89b56');
    g.addColorStop(0.55, cremaHex);
    g.addColorStop(1, '#6d3b1b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    // Tiger striping flecks
    for (let i = 0; i < 120; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 110;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(65, 29, 10, 0.25)' : 'rgba(240, 190, 120, 0.22)';
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 4 + Math.random() * 12, 2 + Math.random() * 4, a, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (style === 'heart') {
    // Rich crema ring + velvety white heart
    const g = ctx.createRadialGradient(cx, cy, 20, cx, cy, 128);
    g.addColorStop(0, '#c68242');
    g.addColorStop(0.85, '#8f4f22');
    g.addColorStop(1, '#683615');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = '#fcf8f2';
    ctx.beginPath();
    ctx.moveTo(cx, cy + 56);
    ctx.bezierCurveTo(cx - 75, cy + 8, cx - 68, cy - 68, cx, cy - 28);
    ctx.bezierCurveTo(cx + 68, cy - 68, cx + 75, cy + 8, cx, cy + 56);
    ctx.fill();

    // Inner subtle crema ring
    ctx.strokeStyle = 'rgba(182, 118, 62, 0.35)';
    ctx.lineWidth = 5;
    ctx.stroke();
  } else if (style === 'rosetta') {
    const g = ctx.createRadialGradient(cx, cy, 20, cx, cy, 128);
    g.addColorStop(0, '#c27c3d');
    g.addColorStop(0.85, '#84461d');
    g.addColorStop(1, '#5d2e11');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = '#fdf9f3';
    // Rosetta leaves
    for (let i = 0; i < 6; i++) {
      const y = cy + 48 - i * 16;
      const spread = 52 - i * 5;
      ctx.beginPath();
      ctx.ellipse(cx - spread * 0.55, y, spread * 0.55, 8, -0.35, 0, Math.PI * 2);
      ctx.ellipse(cx + spread * 0.55, y, spread * 0.55, 8, 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
    // Top heart bud
    ctx.beginPath();
    ctx.arc(cx - 12, cy - 48, 15, 0, Math.PI * 2);
    ctx.arc(cx + 12, cy - 48, 15, 0, Math.PI * 2);
    ctx.moveTo(cx - 25, cy - 42);
    ctx.lineTo(cx, cy - 16);
    ctx.lineTo(cx + 25, cy - 42);
    ctx.fill();
    // Stem strike-through
    ctx.strokeStyle = '#9a5827';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 68);
    ctx.lineTo(cx, cy - 42);
    ctx.stroke();
  } else {
    // Iced latte marbling
    const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 128);
    g.addColorStop(0, '#c28b59');
    g.addColorStop(0.6, '#e3c8aa');
    g.addColorStop(1, '#f4ebd9');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createButtonIconTexture(
  symbol: string,
  bgHex = '#d5d8dc',
  fgHex = '#23201d'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.beginPath();
  ctx.arc(48, 48, 46, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(0,0,0,0.2)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = fgHex;
  ctx.font = symbol.length > 2 ? '700 28px sans-serif' : '700 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(symbol, 48, 50);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSoftParticleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.55)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class DynamicDisplayTexture {
  public canvas: HTMLCanvasElement;
  public ctx: CanvasRenderingContext2D;
  public texture: THREE.CanvasTexture;

  constructor(width = 192, height = 96) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.update('93°C', 'READY');
  }

  public update(primary: string, secondary = '', accent = '#f6a74a'): void {
    const { ctx, canvas } = this;
    ctx.fillStyle = '#141211';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#332d29';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

    ctx.fillStyle = accent;
    ctx.font = 'bold 38px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(primary, canvas.width / 2, secondary ? canvas.height * 0.42 : canvas.height * 0.52);

    if (secondary) {
      ctx.fillStyle = '#b9afa5';
      ctx.font = '600 18px sans-serif';
      ctx.fillText(secondary, canvas.width / 2, canvas.height * 0.78);
    }

    this.texture.needsUpdate = true;
  }
}
