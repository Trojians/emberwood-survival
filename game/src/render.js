// The renderer: draws the world, the night light, and every HUD element on one canvas.
// All art is drawn in code — no images, no fonts beyond the system stack.
import { BUILDINGS, HOTBAR, OBJECTIVES, PHASES, TILE, WOLF_HP, WORLD_PX, WORLD_TILES } from './config.js';
import { tileHash } from './random.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const GRASS_A = '#5f9c4c';
const GRASS_B = '#5a9448';
const GRASS_C = '#649f50';
const CLEARING = '#7cb45e';
const POND_A = '#3f7fb8';
const POND_B = '#2f6a9e';

// Derived readouts the HUD needs, computed from the raw state so the world never
// has to store display strings.
function phaseLabel(state) {
  for (const p of PHASES) if (state.dayTime < p.until) return p.label;
  return 'Night';
}
function daylightFrom(t) {
  if (t < 135) return 1;
  if (t < 150) return 1 - (t - 135) / 15;
  if (t < 168) return 0;
  return (t - 168) / 12;
}
function scoreOf(state) {
  return state.day * 100 + state.built * 25 + state.kills * 15;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const lightCanvas = document.createElement('canvas');
  const lightCtx = lightCanvas.getContext('2d');
  let viewW = 1280;
  let viewH = 800;

  function resize(w, h) {
    viewW = w;
    viewH = h;
    canvas.width = w;
    canvas.height = h;
    lightCanvas.width = w;
    lightCanvas.height = h;
  }

  function camera(state) {
    const p = state.player;
    return {
      x: clamp(p.x - viewW / 2, 0, Math.max(0, WORLD_PX - viewW)),
      y: clamp(p.y - viewH / 2, 0, Math.max(0, WORLD_PX - viewH)),
    };
  }

  function drawTiles(state, cam, time) {
    const x0 = Math.max(0, Math.floor(cam.x / TILE) - 1);
    const y0 = Math.max(0, Math.floor(cam.y / TILE) - 1);
    const x1 = Math.min(WORLD_TILES - 1, Math.ceil((cam.x + viewW) / TILE) + 1);
    const y1 = Math.min(WORLD_TILES - 1, Math.ceil((cam.y + viewH) / TILE) + 1);
    for (let ty = y0; ty <= y1; ty += 1) {
      for (let tx = x0; tx <= x1; tx += 1) {
        const t = state.tiles[ty * WORLD_TILES + tx];
        const px = tx * TILE - cam.x;
        const py = ty * TILE - cam.y;
        const h = tileHash(tx, ty);
        if (t === 1) {
          ctx.fillStyle = h < 0.5 ? POND_A : POND_B;
          ctx.fillRect(px, py, TILE, TILE);
          // slow ripple rings
          ctx.strokeStyle = 'rgba(255,255,255,0.18)';
          ctx.lineWidth = 1.5;
          const rr = 6 + ((time * 8 + h * 40) % 26);
          ctx.beginPath();
          ctx.arc(px + TILE / 2, py + TILE / 2, rr, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.fillStyle = t === 2 ? CLEARING : (h < 0.4 ? GRASS_A : h < 0.75 ? GRASS_B : GRASS_C);
          ctx.fillRect(px, py, TILE, TILE);
          // grass blades
          const h2 = tileHash(tx, ty, 7);
          if (h2 < 0.45) {
            ctx.strokeStyle = 'rgba(0,0,0,0.10)';
            ctx.lineWidth = 1;
            const gx = px + 8 + h2 * 30;
            const gy = py + 10 + tileHash(tx, ty, 11) * 26;
            ctx.beginPath();
            ctx.moveTo(gx, gy);
            ctx.lineTo(gx + 2, gy - 6);
            ctx.moveTo(gx + 6, gy + 2);
            ctx.lineTo(gx + 8, gy - 5);
            ctx.stroke();
          }
          // wildflowers
          if (h > 0.93) {
            ctx.fillStyle = h > 0.97 ? '#e86a8a' : '#f2e394';
            ctx.beginPath();
            ctx.arc(px + 12 + h * 24, py + 12 + tileHash(tx, ty, 3) * 24, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
  }

  function drawTree(t, cam, time) {
    const x = t.x - cam.x;
    const y = t.y - cam.y;
    if (x < -80 || y < -100 || x > viewW + 80 || y > viewH + 100) return;
    const sway = Math.sin(time * 0.9 + t.sway) * 2.5;
    const s = t.size;
    // trunk
    ctx.fillStyle = '#6b4a2f';
    ctx.fillRect(x - 4 * s, y - 6, 8 * s, 22);
    // canopy: three overlapping crowns
    ctx.fillStyle = '#2e6b34';
    ctx.beginPath(); ctx.arc(x + sway, y - 26 * s, 22 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3a8040';
    ctx.beginPath(); ctx.arc(x - 12 * s + sway, y - 14 * s, 16 * s, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x + 12 * s + sway, y - 14 * s, 16 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#4c9a4e';
    ctx.beginPath(); ctx.arc(x + sway - 4 * s, y - 30 * s, 10 * s, 0, Math.PI * 2); ctx.fill();
    // chop damage shows as a pale notch
    if (t.hp < t.maxHp) {
      ctx.fillStyle = '#d9c08a';
      ctx.fillRect(x - 4 * s, y - 2, 8 * s, 4);
    }
  }

  function drawRock(r, cam) {
    const x = r.x - cam.x;
    const y = r.y - cam.y;
    if (x < -60 || y < -60 || x > viewW + 60 || y > viewH + 60) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(r.rot);
    ctx.fillStyle = '#8d8d94';
    ctx.beginPath();
    ctx.moveTo(-20 * r.size, 8 * r.size);
    ctx.lineTo(-12 * r.size, -12 * r.size);
    ctx.lineTo(8 * r.size, -16 * r.size);
    ctx.lineTo(20 * r.size, 2 * r.size);
    ctx.lineTo(12 * r.size, 12 * r.size);
    ctx.lineTo(-8 * r.size, 14 * r.size);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#a9a9b0';
    ctx.beginPath();
    ctx.moveTo(-12 * r.size, -12 * r.size);
    ctx.lineTo(8 * r.size, -16 * r.size);
    ctx.lineTo(14 * r.size, -4 * r.size);
    ctx.lineTo(-4 * r.size, -2 * r.size);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    if (r.hp < r.maxHp) {
      ctx.fillStyle = '#e8e8e8';
      ctx.fillRect(x - 6, y - 4, 12, 3);
    }
  }

  function drawBush(b, cam, time) {
    const x = b.x - cam.x;
    const y = b.y - cam.y;
    if (x < -60 || y < -60 || x > viewW + 60 || y > viewH + 60) return;
    ctx.fillStyle = '#2f7a33';
    ctx.beginPath(); ctx.arc(x - 10, y, 14, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x + 10, y, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3f9440';
    ctx.beginPath(); ctx.arc(x, y - 8, 15, 0, Math.PI * 2); ctx.fill();
    // berries
    ctx.fillStyle = '#d63d4e';
    for (let i = 0; i < b.berries; i += 1) {
      const a = tileHash(i, 5, 2) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * 11, y - 4 + Math.sin(a) * 8, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (time % 1 < 0.5) { /* subtle shimmer, cheap */ }
  }

  function drawBuilding(b, cam, time, night) {
    const x = b.x - cam.x;
    const y = b.y - cam.y;
    if (x < -90 || y < -90 || x > viewW + 90 || y > viewH + 90) return;
    if (b.kind === 'campfire') {
      // stone ring
      ctx.fillStyle = '#7d7d84';
      for (let i = 0; i < 7; i += 1) {
        const a = (i / 7) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * 20, y + Math.sin(a) * 12, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      // logs
      ctx.strokeStyle = '#5a3d24';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(x - 12, y + 4); ctx.lineTo(x + 12, y - 4); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 12, y + 4); ctx.lineTo(x - 12, y - 4); ctx.stroke();
      // flame, flickering
      const fl = 1 + Math.sin(time * 9 + b.flicker) * 0.18 + Math.sin(time * 23 + b.flicker) * 0.08;
      ctx.fillStyle = '#ff7b2f';
      ctx.beginPath();
      ctx.moveTo(x, y - 30 * fl);
      ctx.quadraticCurveTo(x + 12, y - 8, x + 6, y + 4);
      ctx.quadraticCurveTo(x - 6, y + 4, x - 12, y - 8);
      ctx.quadraticCurveTo(x - 6, y - 16, x, y - 30 * fl);
      ctx.fill();
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath();
      ctx.moveTo(x, y - 18 * fl);
      ctx.quadraticCurveTo(x + 7, y - 4, x, y + 4);
      ctx.quadraticCurveTo(x - 7, y - 4, x, y - 18 * fl);
      ctx.fill();
    } else if (b.kind === 'torch') {
      ctx.fillStyle = '#6b4a2f';
      ctx.fillRect(x - 3, y - 6, 6, 22);
      const fl = 1 + Math.sin(time * 11 + b.flicker) * 0.2;
      ctx.fillStyle = '#ff9a3d';
      ctx.beginPath();
      ctx.moveTo(x, y - 22 * fl);
      ctx.quadraticCurveTo(x + 7, y - 8, x, y - 4);
      ctx.quadraticCurveTo(x - 7, y - 8, x, y - 22 * fl);
      ctx.fill();
    } else if (b.kind === 'wall') {
      ctx.fillStyle = '#7a5a35';
      ctx.fillRect(x - 22, y - 26, 44, 34);
      ctx.fillStyle = '#8f6c42';
      ctx.fillRect(x - 22, y - 26, 44, 8);
      ctx.strokeStyle = '#5a3d24';
      ctx.lineWidth = 2;
      for (let i = -1; i <= 1; i += 1) {
        ctx.beginPath(); ctx.moveTo(x + i * 14, y - 26); ctx.lineTo(x + i * 14, y + 8); ctx.stroke();
      }
      ctx.fillStyle = '#5a3d24';
      ctx.beginPath(); ctx.arc(x - 20, y - 26, 4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 20, y - 26, 4, 0, Math.PI * 2); ctx.fill();
    } else if (b.kind === 'shelter') {
      // a canvas lean-to tent
      ctx.fillStyle = '#b98d5a';
      ctx.beginPath();
      ctx.moveTo(x - 34, y + 12);
      ctx.lineTo(x, y - 30);
      ctx.lineTo(x + 34, y + 12);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#8f6c42';
      ctx.beginPath();
      ctx.moveTo(x - 20, y + 12);
      ctx.lineTo(x, y - 14);
      ctx.lineTo(x + 20, y + 12);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#2b1d12';
      ctx.beginPath();
      ctx.moveTo(x - 9, y + 12);
      ctx.lineTo(x, y - 4);
      ctx.lineTo(x + 9, y + 12);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#5a3d24';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, y - 30); ctx.lineTo(x, y + 12); ctx.stroke();
    } else if (b.kind === 'workbench') {
      ctx.fillStyle = '#7a5a35';
      ctx.fillRect(x - 24, y - 8, 48, 10);
      ctx.fillStyle = '#5a3d24';
      ctx.fillRect(x - 20, y + 2, 6, 14);
      ctx.fillRect(x + 14, y + 2, 6, 14);
      ctx.fillStyle = '#c9a86a';
      ctx.fillRect(x - 14, y - 16, 10, 8);
      ctx.fillStyle = '#8d8d94';
      ctx.fillRect(x + 6, y - 18, 12, 6);
    }
    void night;
  }

  function drawWolf(w, cam, night) {
    const x = w.x - cam.x;
    const y = w.y - cam.y;
    if (x < -70 || y < -70 || x > viewW + 70 || y > viewH + 70) return;
    const a = w.angle;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    // tail
    ctx.strokeStyle = '#5d5d66';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-18, 0); ctx.quadraticCurveTo(-30, 6, -34, -4); ctx.stroke();
    // body
    ctx.fillStyle = '#6e6e78';
    ctx.beginPath(); ctx.ellipse(0, 0, 22, 11, 0, 0, Math.PI * 2); ctx.fill();
    // head
    ctx.fillStyle = '#7d7d88';
    ctx.beginPath(); ctx.arc(20, 0, 11, 0, Math.PI * 2); ctx.fill();
    // ears
    ctx.fillStyle = '#5d5d66';
    ctx.beginPath(); ctx.moveTo(16, -8); ctx.lineTo(20, -18); ctx.lineTo(24, -8); ctx.closePath(); ctx.fill();
    // snout
    ctx.fillStyle = '#5d5d66';
    ctx.beginPath(); ctx.arc(30, 0, 5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // glowing eyes at night, plain eyes by day
    const ex = x + Math.cos(a) * 24;
    const ey = y + Math.sin(a) * 2 - 4;
    const ex2 = x + Math.cos(a) * 24;
    const ey2 = y + Math.sin(a) * 2 + 5;
    ctx.fillStyle = night ? '#ffe14d' : '#1d1d22';
    if (night) {
      ctx.shadowColor = '#ffe14d';
      ctx.shadowBlur = 8;
    }
    ctx.beginPath(); ctx.arc(ex, ey, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(ex2, ey2, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    // hurt flash
    if (w.hp < WOLF_HP) {
      ctx.fillStyle = '#c0392b';
      ctx.fillRect(x - 16, y - 30, 32 * (w.hp / WOLF_HP), 4);
    }
  }

  function drawPlayer(state, cam, time) {
    const p = state.player;
    const x = p.x - cam.x;
    const y = p.y - cam.y;
    const bob = p.moving ? Math.sin(p.walkPhase) * 2 : 0;
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(x, y + 14, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.translate(x, y + bob * 0.4);
    // cloak
    ctx.fillStyle = '#2f6f6a';
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.quadraticCurveTo(13, -8, 12, 12);
    ctx.quadraticCurveTo(0, 16, -12, 12);
    ctx.quadraticCurveTo(-13, -8, 0, -16);
    ctx.fill();
    // belt
    ctx.fillStyle = '#8a6a3d';
    ctx.fillRect(-11, 2, 22, 4);
    // hood
    ctx.fillStyle = '#27605b';
    ctx.beginPath(); ctx.arc(0, -14, 10, 0, Math.PI * 2); ctx.fill();
    // face
    ctx.fillStyle = '#e8c39a';
    ctx.beginPath(); ctx.arc(Math.cos(p.facing) * 3, -14 + Math.sin(p.facing) * 3, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#27605b';
    ctx.beginPath(); ctx.arc(Math.cos(p.facing) * 3, -16 + Math.sin(p.facing) * 3, 6.5, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
    // axe: rests at the side, sweeps when swinging
    const swing = state.swingTimer > 0 ? (0.28 - state.swingTimer) / 0.28 : 0;
    const axeAngle = p.facing + (swing > 0 ? -1.4 + swing * 2.6 : -0.5);
    ctx.save();
    ctx.translate(Math.cos(p.facing) * 12, Math.sin(p.facing) * 8);
    ctx.rotate(axeAngle);
    ctx.strokeStyle = '#6b4a2f';
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(16, 0); ctx.stroke();
    ctx.fillStyle = '#b9c4cc';
    ctx.beginPath(); ctx.moveTo(16, -7); ctx.lineTo(24, 0); ctx.lineTo(16, 7); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  function drawParticles(state, cam) {
    for (const pt of state.particles) {
      const x = pt.x - cam.x;
      const y = pt.y - cam.y;
      if (x < -20 || y < -20 || x > viewW + 20 || y > viewH + 20) continue;
      const alpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      if (pt.kind === 'leaf') {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(pt.life * 3);
        ctx.fillRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size * 0.6);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawStars(nightAlpha) {
    if (nightAlpha <= 0.05) return;
    ctx.save();
    ctx.globalAlpha = nightAlpha;
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 130; i += 1) {
      const sx = tileHash(i, 3, 9) * viewW;
      const sy = tileHash(i, 7, 4) * viewH * 0.6;
      const tw = 0.5 + 0.5 * Math.sin(stateTime * 2 + i);
      ctx.globalAlpha = nightAlpha * (0.35 + 0.65 * tw);
      ctx.fillRect(sx, sy, 1.6, 1.6);
    }
    ctx.restore();
  }
  let stateTime = 0;

  function drawLighting(state, cam, dayLight) {
    const nightAlpha = (1 - dayLight) * 0.62;
    if (nightAlpha <= 0.01) return;
    lightCtx.clearRect(0, 0, viewW, viewH);
    lightCtx.fillStyle = `rgba(6,10,34,${nightAlpha})`;
    lightCtx.fillRect(0, 0, viewW, viewH);
    lightCtx.globalCompositeOperation = 'destination-out';
    function hole(x, y, r) {
      const g = lightCtx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.6, 'rgba(0,0,0,0.75)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lightCtx.fillStyle = g;
      lightCtx.beginPath();
      lightCtx.arc(x, y, r, 0, Math.PI * 2);
      lightCtx.fill();
    }
    const p = state.player;
    hole(p.x - cam.x, p.y - cam.y, 80);
    for (const b of state.buildings) {
      if (b.kind === 'campfire' || b.kind === 'torch') {
        const flick = 1 + Math.sin(stateTime * 7 + b.flicker) * 0.07;
        hole(b.x - cam.x, b.y - cam.y, BUILDINGS[b.kind].light * flick);
      }
    }
    lightCtx.globalCompositeOperation = 'source-over';
    ctx.drawImage(lightCanvas, 0, 0);
  }

  function drawGhost(state, cam, mouse, buildKind, canAfford) {
    if (!buildKind) return;
    const wx = mouse.x + cam.x;
    const wy = mouse.y + cam.y;
    ctx.save();
    ctx.globalAlpha = 0.75;
    const ok = canAfford;
    ctx.strokeStyle = ok ? '#7dff9a' : '#ff6a5e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mouse.x, mouse.y, 30, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = ok ? 'rgba(125,255,154,0.25)' : 'rgba(255,106,94,0.25)';
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const r = BUILDINGS[buildKind];
    const cost = `${r.wood ? r.wood + ' wood ' : ''}${r.stone ? r.stone + ' stone ' : ''}${r.fiber ? r.fiber + ' fiber' : ''}`;
    ctx.fillText(`${r.name} — ${cost || 'free'} · click to place`, mouse.x, mouse.y - 40);
    ctx.textAlign = 'left';
    void wx; void wy;
  }

  // --- HUD -------------------------------------------------------------------

  function bar(x, y, w, h, frac, fill, label) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
    ctx.fillStyle = '#20242c';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, Math.max(0, w * clamp(frac, 0, 1)), h);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 6, y + h - 4);
  }

  function drawHud(state, screen, buildKind, selectedSlot) {
    const p = state.player;
    const ph = phaseLabel(state);
    // top-left: health + hunger
    bar(16, 16, 220, 20, p.hp / 100, '#e0483e', `❤ ${Math.ceil(p.hp)}`);
    bar(16, 42, 220, 20, p.hunger / 100, '#e8a13c', `🍖 ${Math.ceil(p.hunger)}`);
    // objectives
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(14, 70, 250, 24 + OBJECTIVES.length * 22);
    ctx.fillStyle = '#ffd76a';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText('GOALS', 24, 88);
    ctx.font = '13px system-ui, sans-serif';
    OBJECTIVES.forEach((o, i) => {
      const done = state.objectives[o.id];
      ctx.fillStyle = done ? '#7dff9a' : '#fff';
      ctx.fillText(`${done ? '✓' : '○'} ${o.label}`, 24, 108 + i * 22);
    });
    // top-centre: day + phase + sun/moon dial
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    const cx = viewW / 2;
    ctx.fillRect(cx - 150, 12, 300, 44);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Day ${state.day} — ${ph}`, cx, 32);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = '#ffd76a';
    ctx.fillText(`Score ${scoreOf(state)}   ☠ ${state.kills} wolves`, cx, 48);
    ctx.textAlign = 'left';
    // dial
    const dx = cx + 168;
    const dy = 34;
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(dx, dy, 16, 0, Math.PI * 2); ctx.stroke();
    const sunA = -Math.PI / 2 + (state.dayTime / 180) * Math.PI * 2;
    ctx.fillStyle = '#ffd76a';
    ctx.beginPath(); ctx.arc(dx + Math.cos(sunA) * 16, dy + Math.sin(sunA) * 16, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#cfd8ff';
    ctx.beginPath(); ctx.arc(dx - Math.cos(sunA) * 16, dy - Math.sin(sunA) * 16, 4, 0, Math.PI * 2); ctx.fill();
    // banner
    if (state.banner && state.time < state.banner.until) {
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      const bw = 460;
      ctx.fillRect(cx - bw / 2, 70, bw, 58);
      ctx.fillStyle = '#ffd76a';
      ctx.font = 'bold 24px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(state.banner.text, cx, 96);
      if (state.banner.sub) {
        ctx.fillStyle = '#fff';
        ctx.font = '15px system-ui, sans-serif';
        ctx.fillText(state.banner.sub, cx, 118);
      }
      ctx.textAlign = 'left';
    }
    // message toast
    if (state.message && state.time < state.message.until) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.font = '14px system-ui, sans-serif';
      const tw = ctx.measureText(state.message.text).width + 24;
      ctx.fillRect(cx - tw / 2, viewH - 128, tw, 26);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.fillText(state.message.text, cx, viewH - 110);
      ctx.textAlign = 'left';
    }
    // hotbar
    const slotW = 62;
    const totalW = slotW * HOTBAR.length + 8 * (HOTBAR.length - 1);
    let sx = (viewW - totalW) / 2;
    const sy = viewH - 66;
    HOTBAR.forEach((slot, i) => {
      const count = slot.key === 'axe' ? '' : String(state.inv[slot.key] ?? 0);
      const selected = i === selectedSlot;
      ctx.fillStyle = selected ? 'rgba(255,215,106,0.9)' : 'rgba(0,0,0,0.6)';
      ctx.fillRect(sx - 2, sy - 2, slotW + 4, 58);
      ctx.fillStyle = '#20242c';
      ctx.fillRect(sx, sy, slotW, 54);
      ctx.font = '22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(slot.icon, sx + slotW / 2, sy + 26);
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.fillStyle = '#fff';
      ctx.fillText(count, sx + slotW / 2, sy + 46);
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillStyle = selected ? '#20242c' : '#9aa0aa';
      ctx.fillText(`${i + 1} ${slot.label}`, sx + slotW / 2, sy - 6);
      sx += slotW + 8;
    });
    // build hint
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(viewW - 268, viewH - 34, 254, 22);
    ctx.fillStyle = '#fff';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('B build · E eat · P pause · click: chop / attack', viewW - 260, viewH - 19);
    void screen; void buildKind;
  }

  function drawBuildMenu(state) {
    const kinds = ['campfire', 'wall', 'shelter', 'workbench', 'torch'];
    const w = 300;
    const h = 40 + kinds.length * 46;
    const x = viewW - w - 16;
    const y = 80;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#ffd76a';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText('BUILD  (B to close)', x + 14, y + 26);
    kinds.forEach((k, i) => {
      const r = BUILDINGS[k];
      const yy = y + 40 + i * 46;
      const afford = state.inv.wood >= r.wood && state.inv.stone >= r.stone && state.inv.fiber >= r.fiber;
      const locked = k === 'torch' && !state.buildings.some((b) => b.kind === 'workbench');
      ctx.fillStyle = afford && !locked ? '#7dff9a' : '#ff8a7a';
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.fillText(r.name, x + 14, yy + 16);
      ctx.fillStyle = '#fff';
      ctx.font = '12px system-ui, sans-serif';
      const cost = `${r.wood ? r.wood + '🪵 ' : ''}${r.stone ? r.stone + '🪨 ' : ''}${r.fiber ? r.fiber + '🌿' : ''}`;
      ctx.fillText(`${cost} — ${locked ? 'needs workbench' : r.desc}`, x + 14, yy + 34);
    });
  }

  function drawTitle(state) {
    const cx = viewW / 2;
    const cy = viewH / 2;
    ctx.fillStyle = 'rgba(4,10,20,0.72)';
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb347';
    ctx.font = 'bold 64px Georgia, serif';
    ctx.fillText('EMBERWOOD', cx, cy - 110);
    ctx.fillStyle = '#ffd76a';
    ctx.font = 'italic 26px Georgia, serif';
    ctx.fillText('— Survive the Night —', cx, cy - 70);
    ctx.fillStyle = '#fff';
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillText('Gather wood, stone and berries. Build a campfire before dark.', cx, cy - 24);
    ctx.fillText('Wolves hunt at night — the fire keeps them back. Sleep in a shelter to skip the night.', cx, cy + 2);
    ctx.fillStyle = '#c9d4e0';
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText('WASD move · Click chop / attack · E eat · B build · 1–8 hotbar · P pause', cx, cy + 40);
    // start button
    ctx.fillStyle = '#e8a13c';
    ctx.fillRect(cx - 130, cy + 64, 260, 56);
    ctx.fillStyle = '#20242c';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('▶  START SURVIVING', cx, cy + 100);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#9aa0aa';
    ctx.font = '13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('A complete survival game in your browser — no downloads, no account.', cx, cy + 150);
    ctx.textAlign = 'left';
    void state;
  }

  function drawPaused() {
    ctx.fillStyle = 'rgba(4,10,20,0.6)';
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('Paused', viewW / 2, viewH / 2 - 10);
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('Press P or Esc to keep surviving', viewW / 2, viewH / 2 + 26);
    ctx.textAlign = 'left';
  }

  function drawOver(state) {
    ctx.fillStyle = 'rgba(10,4,6,0.78)';
    ctx.fillRect(0, 0, viewW, viewH);
    const cx = viewW / 2;
    const cy = viewH / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff6a5e';
    ctx.font = 'bold 52px Georgia, serif';
    ctx.fillText('The forest claims you', cx, cy - 96);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(`You survived ${state.day} day${state.day === 1 ? '' : 's'} — Score ${scoreOf(state)}`, cx, cy - 48);
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillStyle = '#c9d4e0';
    ctx.fillText(`🌲 ${state.stats.treesChopped} trees chopped · 🪨 ${state.stats.rocksMined} rocks mined · 🫐 ${state.stats.bushesPicked} bushes picked`, cx, cy - 12);
    ctx.fillText(`🏠 ${state.built} buildings raised · ☠ ${state.kills} wolves slain`, cx, cy + 16);
    ctx.fillStyle = '#e8a13c';
    ctx.fillRect(cx - 130, cy + 44, 260, 56);
    ctx.fillStyle = '#20242c';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('↻  TRY AGAIN', cx, cy + 80);
    ctx.textAlign = 'left';
    void state;
  }

  function draw(state, screen, opts) {
    const { buildKind, selectedSlot, mouse, showBuildMenu } = opts;
    stateTime = state.time;
    const cam = camera(state);
    const dayLight = daylightFrom(state.dayTime);
    // sky tint over the whole scene
    const grad = ctx.createLinearGradient(0, 0, 0, viewH);
    const phaseKey = PHASES.find((p) => state.dayTime < p.until)?.key ?? 'night';
    if (phaseKey === 'dawn') {
      grad.addColorStop(0, '#e89a6a');
      grad.addColorStop(1, '#f7d9a0');
    } else if (dayLight > 0.7) {
      grad.addColorStop(0, '#7ec3e8');
      grad.addColorStop(1, '#bfe3f2');
    } else if (dayLight > 0.25) {
      grad.addColorStop(0, '#e8a35c');
      grad.addColorStop(1, '#f2c98a');
    } else {
      grad.addColorStop(0, '#1a2340');
      grad.addColorStop(1, '#2c3a5e');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, viewW, viewH);
    drawTiles(state, cam, state.time);
    drawStars(1 - dayLight);
    // draw order: buildings under objects, then wolves, then player
    for (const b of state.buildings) drawBuilding(b, cam, state.time, dayLight < 0.5);
    for (const t of state.trees) drawTree(t, cam, state.time);
    for (const r of state.rocks) drawRock(r, cam);
    for (const b of state.bushes) drawBush(b, cam, state.time);
    for (const w of state.wolves) drawWolf(w, cam, dayLight < 0.5);
    drawPlayer(state, cam, state.time);
    drawParticles(state, cam);
    drawLighting(state, cam, dayLight);
    // Dawn and dusk warm the whole scene a little, so the hour reads at a glance.
    if (phaseKey === 'dawn') {
      ctx.fillStyle = 'rgba(240,150,80,0.10)';
      ctx.fillRect(0, 0, viewW, viewH);
    } else if (phaseKey === 'dusk') {
      ctx.fillStyle = 'rgba(230,120,60,0.13)';
      ctx.fillRect(0, 0, viewW, viewH);
    }
    if (screen === SCREEN_PLAY) {
      if (buildKind) drawGhost(state, cam, mouse, buildKind, opts.canAfford);
      drawHud(state, screen, buildKind, selectedSlot);
      if (showBuildMenu) drawBuildMenu(state);
    } else if (screen === SCREEN_TITLE) {
      drawTitle(state);
    } else if (screen === SCREEN_PAUSED) {
      drawHud(state, screen, buildKind, selectedSlot);
      drawPaused();
    } else if (screen === SCREEN_OVER) {
      drawOver(state);
    }
  }

  return { resize, draw, camera };
}
