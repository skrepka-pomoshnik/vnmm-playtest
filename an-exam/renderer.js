// Exam-specific presentation adapter for the Ludus scene. Gameplay data is
// read-only here; every action still returns to exam-core through app.js.
import { displaySettings } from './graphics/display.mjs';
import { drawCardDesign } from './card_art.js';

const TILE_WIDTH = 192;
const TILE_HEIGHT = 128;
const ATLAS_COLUMNS = 11;
const LANES = ['Left', 'Center', 'Right'];
const RESOLUTION_FONT = [1.4, 0.85, 0.65, 0.5];

// Match the compact HUD's hand grid and two action rows so empty slots do not
// fall through to scene picks. Larger hands use additional hand rows.
export function touchStripContains(column, row, columns, rows, cardCount = 5) {
  if (columns < 8 || rows < 6 || column < 0 || column >= columns || row < 0 || row >= rows) return false;
  const count = Math.max(1, cardCount);
  const maxCardRows = Math.max(1, rows - 3);
  const portraitSlots = columns >= 49 && count >= 7 ? 4 : 3;
  const slots = Math.min(columns, Math.max(rows >= 48 && columns <= 64 ? portraitSlots : 5, Math.ceil(count / maxCardRows)));
  const cardRows = Math.max(1, Math.ceil(count / slots));
  const baseHeight = Math.max(1, Math.min(5, Math.floor(rows / 6), Math.trunc((rows - 9) / 3)));
  const height = Math.min(baseHeight, Math.max(1, Math.trunc((rows - 9) / (cardRows + 2))));
  return row >= rows - height * (cardRows + 2);
}
const COLORS = {
  ink: '#28251d',
  paper: '#e8dfc5',
  edge: '#51432c',
  red: '#8c3027',
  green: '#45523a',
  muted: '#77705d',
};

export function examDisplaySettings(search = '', touch = false) {
  const settings = displaySettings(search);
  const params = new URLSearchParams(search);
  if (!params.has('sharpness')) settings.sharpness = 2;
  if (!params.has('font')) settings.font = touch ? 12 : 14;
  return settings;
}

export function responsiveFontSize(width, height, touch = false, configuredFont = null) {
  if (![width, height].every((value) => Number.isFinite(value) && value > 0)) {
    throw Error('Viewport dimensions must be positive');
  }
  if (configuredFont != null) {
    if (!Number.isFinite(configuredFont) || configuredFont < 5 || configuredFont > 16) {
      throw Error('Configured font must be 5..16');
    }
    return configuredFont;
  }
  const [base, referenceWidth, referenceHeight] = touch ? [12, 390, 844] : [14, 1280, 720];
  const scale = Math.min(width / referenceWidth, height / referenceHeight);
  return Math.max(10, Math.min(16, Math.round(base * scale)));
}

export function renderedFontSize(width, height, touch = false, resolution = 1, configuredFont = null) {
  if (!Number.isInteger(resolution) || resolution < 0 || resolution >= RESOLUTION_FONT.length) {
    throw Error('Resolution level must be 0..3');
  }
  const base = responsiveFontSize(width, height, touch, configuredFont);
  if (configuredFont != null) return base;
  const scaled = Math.max(5, Math.min(24, Math.round(base * RESOLUTION_FONT[resolution])));
  // Dense scenes still need readable text, especially on small screens.
  return Math.max(touch ? (resolution === 3 ? 10 : 12) : resolution === 3 ? 9 : resolution === 2 ? 11 : 12, scaled);
}

// Slow handheld drift. A slight camera translation creates depth parallax while
// every card and room prop stays attached to its world-space surface.
export function examCameraSway(timeSeconds, reducedMotion = false) {
  if (reducedMotion) return { yaw: 0, pitch: 0, x: 0, y: 0, z: 0 };
  const time = Number.isFinite(timeSeconds) ? Math.max(0, timeSeconds) : 0;
  return {
    yaw: 0.0065 * Math.sin(time * 0.31) + 0.0015 * Math.sin(time * 0.13 + 1.1),
    pitch: 0.0032 * Math.sin(time * 0.23 + 0.5) + 0.001 * Math.sin(time * 0.11),
    x: 0.016 * Math.sin(time * 0.19 + 0.2) + 0.004 * Math.sin(time * 0.09),
    y: 0.006 * Math.sin(time * 0.17 + 1.1),
    z: 0.012 * Math.sin(time * 0.14 + 2.4),
  };
}

// A later examination visit holds the same shadow still behind the glass.
export function hallwayPasserbyAge(ticketIndex, movingAge, reducedMotion = false) {
  if (ticketIndex >= 2) return 3.5;
  return reducedMotion ? -1 : movingAge;
}

function boundedText(ctx, text, x, y, width, font, color = COLORS.ink) {
  ctx.font = font;
  ctx.fillStyle = color;
  const value = String(text ?? '');
  if (ctx.measureText(value).width <= width) {
    ctx.fillText(value, x, y);
    return;
  }
  let end = value.length;
  while (end > 1 && ctx.measureText(`${value.slice(0, end - 1)}…`).width > width) end -= 1;
  ctx.fillText(`${value.slice(0, end - 1)}…`, x, y);
}

// Sign lettering: shrinks to fit the width and is thickened with a stroke, so it
// survives the mip levels and the coarse text-cell rendering at a distance.
function signText(ctx, text, x, y, width, size, color, thick) {
  const value = String(text ?? '');
  let px = size;
  ctx.font = `bold ${px}px "Ludus Mono", monospace`;
  while (px > 8 && ctx.measureText(value).width > width) {
    px -= 2;
    ctx.font = `bold ${px}px "Ludus Mono", monospace`;
  }
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = thick;
  ctx.lineJoin = 'round';
  ctx.strokeText(value, x, y);
  ctx.fillText(value, x, y);
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines, font, color = COLORS.ink) {
  ctx.font = font;
  ctx.fillStyle = color;
  const lines = [];
  let line = '';
  for (const word of String(text ?? '').split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, maxLines);
  if (lines.length > maxLines && shown.length) {
    let last = shown[shown.length - 1];
    while (last.length && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    shown[shown.length - 1] = `${last}…`;
  }
  shown.forEach((value, index) => ctx.fillText(value, x, y + index * lineHeight));
}

function tile(ctx, index, paper = COLORS.paper) {
  const left = index * TILE_WIDTH;
  ctx.save();
  ctx.translate(left, 0);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, TILE_WIDTH, TILE_HEIGHT);
  ctx.strokeStyle = COLORS.edge;
  ctx.lineWidth = 3;
  ctx.strokeRect(3, 3, TILE_WIDTH - 6, TILE_HEIGHT - 6);
  return () => ctx.restore();
}

function drawHallSign(ctx, index, title, line, stamp) {
  const finish = tile(ctx, index);
  ctx.fillStyle = '#e8dfc5';
  ctx.fillRect(8, 8, TILE_WIDTH - 16, TILE_HEIGHT - 16);
  ctx.strokeStyle = COLORS.red;
  ctx.lineWidth = 4;
  ctx.strokeRect(13, 13, TILE_WIDTH - 26, TILE_HEIGHT - 26);
  ctx.textAlign = 'center';
  signText(ctx, stamp, TILE_WIDTH / 2, 36, TILE_WIDTH - 40, 16, COLORS.red, 1);
  signText(ctx, title, TILE_WIDTH / 2, 76, TILE_WIDTH - 30, 30, COLORS.ink, 2);
  signText(ctx, line, TILE_WIDTH / 2, 112, TILE_WIDTH - 30, 18, COLORS.green, 1);
  ctx.textAlign = 'left';
  finish();
}

// "Silence, exam in progress": the yellowed plate over the exam-room door. The
// plate is wide and low, so the lettering is squeezed to look natural on it.
// "Silence, exam in progress": the yellowed plate over the exam-room door. The
// plate is wide and low (about 5.4:1 on a 1.5:1 tile), so the lettering is
// squeezed to look natural on it; black on bright yellow, as big as it fits.
function drawSilenceSign(ctx, index, title, line) {
  const left = index * TILE_WIDTH;
  ctx.save();
  ctx.translate(left, 0);
  ctx.fillStyle = '#f2c230';
  ctx.fillRect(0, 0, TILE_WIDTH, TILE_HEIGHT);
  ctx.strokeStyle = '#111008';
  ctx.lineWidth = 8;
  ctx.strokeRect(5, 5, TILE_WIDTH - 10, TILE_HEIGHT - 10);
  ctx.translate(TILE_WIDTH / 2, 0);
  ctx.scale(0.42, 1);
  ctx.textAlign = 'center';
  signText(ctx, title, 0, 84, 400, 96, '#111008', 7);
  signText(ctx, line, 0, 116, 400, 16, '#111008', 1.5);
  ctx.restore();
}

// "Exam in progress" beside the door: two big lines on a yellow plate with the tile's own aspect.
function drawNoticeSign(ctx, index, title, line) {
  const left = index * TILE_WIDTH;
  ctx.save();
  ctx.translate(left, 0);
  ctx.fillStyle = '#f2c230';
  ctx.fillRect(0, 0, TILE_WIDTH, TILE_HEIGHT);
  ctx.strokeStyle = '#111008';
  ctx.lineWidth = 8;
  ctx.strokeRect(5, 5, TILE_WIDTH - 10, TILE_HEIGHT - 10);
  ctx.textAlign = 'center';
  signText(ctx, title, TILE_WIDTH / 2, 56, TILE_WIDTH - 26, 50, '#111008', 4);
  signText(ctx, line, TILE_WIDTH / 2, 108, TILE_WIDTH - 26, 44, '#111008', 4);
  ctx.restore();
}

// The exit light box: one huge white word on strong green, readable from the far end.
function drawExitSign(ctx, index, title, line) {
  const left = index * TILE_WIDTH;
  ctx.save();
  ctx.translate(left, 0);
  ctx.fillStyle = '#05a032';
  ctx.fillRect(0, 0, TILE_WIDTH, TILE_HEIGHT);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 8;
  ctx.strokeRect(5, 5, TILE_WIDTH - 10, TILE_HEIGHT - 10);
  ctx.save();
  ctx.translate(TILE_WIDTH / 2, 0);
  ctx.scale(0.64, 1);
  ctx.textAlign = 'center';
  signText(ctx, title, 0, 88, 270, 90, '#ffffff', 6);
  ctx.restore();
  ctx.textAlign = 'center';
  boundedText(ctx, line, TILE_WIDTH / 2, 118, TILE_WIDTH - 24, 'bold 11px "Ludus Mono", monospace', '#d8ffe2');
  ctx.restore();
}

function drawHallwayParquet(ctx) {
  ctx.save();
  ctx.translate(TILE_WIDTH * 3, 0);
  ctx.fillStyle = '#3a271b';
  ctx.fillRect(0, 0, TILE_WIDTH, TILE_HEIGHT);
  const palette = ['#734930', '#7e5236', '#895b3c'];
  for (let row = 0; row < 36; row++) {
    const y0 = Math.floor(row * TILE_HEIGHT / 36);
    const y1 = Math.floor((row + 1) * TILE_HEIGHT / 36);
    for (let column = 0; column < 16; column++) {
      const x0 = Math.floor(column * TILE_WIDTH / 16);
      const x1 = Math.floor((column + 1) * TILE_WIDTH / 16);
      const vertical = (row + column) % 2 === 0;
      for (let plank = 0; plank < 3; plank++) {
        ctx.fillStyle = palette[(row + column + plank) % palette.length];
        if (vertical) {
          const left = x0 + plank * (x1 - x0) / 3;
          const right = x0 + (plank + 1) * (x1 - x0) / 3;
          ctx.fillRect(left + 1, y0, Math.max(0, right - left - 2), y1 - y0);
        } else {
          const top = y0 + plank * (y1 - y0) / 3;
          const bottom = y0 + (plank + 1) * (y1 - y0) / 3;
          ctx.fillRect(x0 + 1, top, Math.max(0, x1 - x0 - 2), bottom - top);
        }
      }
    }
  }
  ctx.restore();
}

function makeHallwayAtlas(renderer, labels) {
  if (renderer.scene.columns !== 10 || renderer.scene.width !== TILE_WIDTH * 10 || renderer.scene.height !== TILE_HEIGHT) {
    throw Error('The Ludus hallway atlas dimensions do not match this presentation adapter');
  }
  const canvas = document.createElement('canvas');
  canvas.width = renderer.scene.width;
  canvas.height = renderer.scene.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('Canvas 2D is unavailable for Ludus hallway signage');
  ctx.imageSmoothingEnabled = false;
  // Tile 3 is the parquet; the exit sign takes the fifth tile; tiles 5-8 are the hub door plates.
  const signTiles = [0, 1, 2, 4, 5, 6, 7, 8, 9];
  labels.signs.forEach(([title, line, stamp], index) => {
    if (index === 1) drawSilenceSign(ctx, signTiles[index], title, line);
    else if (index === 3) drawExitSign(ctx, signTiles[index], title, line);
    else if (index === 8) drawNoticeSign(ctx, signTiles[index], title, line);
    else drawHallSign(ctx, signTiles[index], title, line, stamp);
  });
  drawHallwayParquet(ctx);
  return ctx.getImageData(0, 0, renderer.scene.width, renderer.scene.height).data;
}

function drawQuestion(ctx, question, index, label, selected, paper, threat = null) {
  const finish = tile(ctx, index, paper);
  const lane = question.lane_name || label.lane[index];
  boundedText(ctx, `${['Q', 'W', 'E'][index]} / ${lane.toUpperCase()}`, 12, 21, 168, 'bold 13px "Ludus Mono", monospace', COLORS.red);
  wrapText(ctx, question.title, 12, 41, 128, 17, 2, 'bold 15px "Ludus Mono", monospace');
  // The key that answers on this sheet, stamped large in the corner.
  ctx.save();
  ctx.globalAlpha = 0.8;
  ctx.fillStyle = COLORS.red;
  ctx.font = 'bold 46px "Ludus Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(['Q', 'W', 'E'][index], 182, 62);
  ctx.restore();
  // Ruled lines hold the current, localized proof tally below the title.
  ctx.strokeStyle = '#b8b29c';
  ctx.lineWidth = 1;
  for (let y = 80; y < 124; y += 14) {
    ctx.beginPath();
    ctx.moveTo(12, y);
    ctx.lineTo(180, y);
    ctx.stroke();
  }
  const required = Math.max(0, question.rigor_required);
  const remaining = Math.max(0, Math.min(required, question.rigor_remaining));
  const proved = required - remaining;
  const hasProofPaths = Array.isArray(question.proof_paths) && question.proof_paths.length > 0;
  // Keep the answer sheet's handwriting tied to the authoritative question
  // state. Random example equations looked like claims the player had proved.
  boundedText(
    ctx,
    `${label.rigor_short} ${proved}/${required}`,
    14,
    77,
    164,
    'italic 11px "Ludus Mono", monospace',
    '#3d3f52',
  );
  if (hasProofPaths) {
    ctx.fillStyle = '#eadfbe';
    ctx.fillRect(8, 98, 176, 28);
    question.proof_paths.slice(0, 2).forEach((path, row) => {
      const steps = Array.isArray(path.steps) ? path.steps.join('>') : '';
      const total = Array.isArray(path.steps) ? path.steps.length : 0;
      const mark = path.complete ? '✓' : `${path.progress}/${total}`;
      const text = `${steps} ${mark} +${path.bonus_proof}`;
      boundedText(ctx, text, 12, 108 + row * 12, 168, 'bold 7px "Ludus Mono", monospace', path.complete ? COLORS.green : '#3d3f52');
    });
  }
  if (question.solved) {
    ctx.fillStyle = '#f0dfc888';
    ctx.fillRect(8, 56, 176, 30);
    boundedText(ctx, label.solved, 18, 78, 156, 'bold 18px "Ludus Mono", monospace', COLORS.red);
  } else if (selected) {
    ctx.strokeStyle = COLORS.red;
    ctx.lineWidth = 5;
    ctx.strokeRect(6, 6, TILE_WIDTH - 12, TILE_HEIGHT - 12);
    boundedText(ctx, label.target_tag, 120, 21, 58, 'bold 10px "Ludus Mono", monospace', COLORS.red);
  }
  // The examiner's intention is stamped on the threatened sheet itself, so
  // it reads without looking at the clock or the log (Fights Back 06).
  if (threat && !question.solved) {
    ctx.fillStyle = COLORS.red;
    ctx.fillRect(8, 104, TILE_WIDTH - 16, 18);
    boundedText(ctx, threat, 12, 117, TILE_WIDTH - 24, 'bold 11px "Ludus Mono", monospace', COLORS.paper);
  }
  finish();
}

function drawHandCard(ctx, card, index, label, selected, reward, paper) {
  const finish = tile(ctx, 3 + index, paper);
  // Hand art has a portrait aspect in the 3D card face. Its source tile is
  // wider, so keep the complete design in the centered sampling band.
  ctx.translate(TILE_WIDTH / 2, 0);
  ctx.scale(selected ? 0.48 : 0.4533333333, 1);
  ctx.translate(-TILE_WIDTH / 2, 0);
  ctx.strokeStyle = COLORS.edge;
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, TILE_WIDTH - 12, TILE_HEIGHT - 12);
  const playable = reward || card.playable;
  ctx.fillStyle = playable ? COLORS.green : COLORS.muted;
  ctx.fillRect(8, 8, 25, 25);
  ctx.fillStyle = '#f5ecd6';
  ctx.font = 'bold 16px "Ludus Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(String(index + 1), 20.5, 26);
  ctx.textAlign = 'left';
  boundedText(ctx, `${label.cost} ${card.cost}`, 42, 25, 80, 'bold 12px "Ludus Mono", monospace', COLORS.red);
  drawCardDesign(ctx, card, TILE_WIDTH, TILE_HEIGHT, playable);
  wrapText(ctx, card.name, 14, 56, 164, 16, 2, 'bold 14px "Ludus Mono", monospace');
  wrapText(ctx, card.description, 14, 90, 164, 12, 2, '10px "Ludus Mono", monospace', COLORS.muted);
  if (!playable) {
    ctx.fillStyle = '#28251d22';
    ctx.fillRect(4, 4, TILE_WIDTH - 8, TILE_HEIGHT - 8);
  }
  if (selected) {
    ctx.strokeStyle = COLORS.red;
    ctx.lineWidth = 5;
    ctx.strokeRect(6, 6, TILE_WIDTH - 12, TILE_HEIGHT - 12);
  }
  finish();
}

function drawAction(ctx, index, key, label, detail, color, enabled) {
  const finish = tile(ctx, 8 + index);
  ctx.fillStyle = color;
  ctx.fillRect(7, 8, TILE_WIDTH - 14, TILE_HEIGHT - 16);
  ctx.strokeStyle = enabled ? COLORS.paper : COLORS.muted;
  ctx.lineWidth = 2;
  ctx.strokeRect(11, 12, TILE_WIDTH - 22, TILE_HEIGHT - 24);
  ctx.fillStyle = enabled ? COLORS.paper : COLORS.muted;
  ctx.font = 'bold 11px "Ludus Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(key, TILE_WIDTH / 2, detail.length ? 40 : 52);
  ctx.font = 'bold 14px "Ludus Mono", monospace';
  ctx.fillText(label, TILE_WIDTH / 2, detail.length ? 65 : 80, TILE_WIDTH - 24);
  ctx.font = 'bold 10px "Ludus Mono", monospace';
  detail.forEach((line, row) => ctx.fillText(line, TILE_WIDTH / 2, 88 + row * 15, TILE_WIDTH - 24));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  finish();
}

// Presentation mapping for the three physical buttons. Availability comes
// from the core's legal actions; app.js uses the same mapping for clicks.
export function examSceneButtons(view, label) {
  const legal = view.legal ?? [];
  const has = (name) => legal.includes(name);
  const end = has('AskForFifth')
    ? { kind: 'end', key: 'SPACE', text: label.ask_fifth, enabled: true }
    : { kind: 'end', key: 'SPACE', text: view.phase === 'Reward' ? label.skip : label.end,
      enabled: view.phase === 'Reward' ? legal.some(action => action?.TakeReward?.card_def_id === null) : has('EndTurn') };
  const submit = { kind: 'submit', key: 'S', text: label.submit, enabled: has('SubmitTicket') };
  if (view.phase === 'Play' && has('AcceptAlternative')) {
    const ru = view.locale === 'Ru';
    return [submit, { kind: 'accept', key: '1', text: ru ? 'ПРИНЯТЬ' : 'ACCEPT',
      detail: [ru ? '+1 ВНИМАНИЯ СЕЙЧАС' : '+1 ATTENTION NOW', ru ? '+2 СТРОГОСТИ · 3/3' : '+2 RIGOR · 3/3'], enabled: true },
    { kind: 'decline', key: '2', text: ru ? 'ОТКЛОНИТЬ' : 'DECLINE', enabled: has('DeclineAlternative') }];
  }
  const cancel = { kind: 'cancel', key: 'ESC', text: label.cancel, enabled: true };
  const justify = { kind: 'justify', key: 'J', text: label.touch_justify,
    detail: [label.touch_justify_cost], enabled: has('JustifyObjection') };
  const retract = { kind: 'retract', key: 'R', text: label.touch_retract,
    detail: [label.touch_retract_loss, label.touch_retract_cost],
    enabled: legal.some(action => action && typeof action === 'object' && action.RetractObjection) };
  if (view.phase === 'Play' && view.pending_objection) return [justify, retract, end];
  const formalist = view.phase === 'Play' && view.formalist_response_enabled && view.ticket_index === 1 && view.objection
    && view.questions.some(question => question.lane === view.objection.lane && !question.solved);
  return formalist ? [justify, end, submit] : [end, submit, cancel];
}

function makeAtlas(renderer, view, selectedUid, label) {
  const { width, height, columns } = renderer.scene;
  if (columns !== ATLAS_COLUMNS || width !== TILE_WIDTH * ATLAS_COLUMNS || height !== TILE_HEIGHT) {
    throw Error('The Ludus exam scene atlas dimensions do not match this presentation adapter');
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('Canvas 2D is unavailable for Ludus card faces');
  ctx.imageSmoothingEnabled = false;
  const paper = renderer.paperSurface ? ctx.createPattern(renderer.paperSurface, 'repeat') : COLORS.paper;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, height);
  for (let index = 0; index < LANES.length; index++) {
    const question = view.questions.find((entry) => entry.lane === LANES[index]);
    if (!question) continue;
    let threat = null;
    if (!question.solved && view.objection && view.objection.lane === question.lane) {
      threat = `${label.objection} −${view.objection.regress}`;
    } else if (!question.solved && view.pending_objection && view.pending_objection.lane === question.lane) {
      threat = `${label.objection} −${view.pending_objection.rigor_loss} · T${view.pending_objection.due_turn}`;
    }
    drawQuestion(ctx, question, index, label, selectedUid != null && !question.solved, paper, threat);
  }

  const reward = view.phase === 'Reward';
  const cards = reward ? view.reward_choices : view.hand;
  for (let index = 0; index < 5; index++) {
    const card = cards[index];
    if (card) drawHandCard(ctx, card, index, label, !reward && card.instance_id === selectedUid, reward, paper);
    else {
      const finish = tile(ctx, 3 + index);
      ctx.strokeStyle = '#aaa18b';
      ctx.setLineDash([5, 5]);
      ctx.strokeRect(12, 12, TILE_WIDTH - 24, TILE_HEIGHT - 24);
      ctx.setLineDash([]);
      finish();
    }
  }

  const colors = { accept: '#805438', decline: '#43483c', end: '#68552f', submit: '#71332c', cancel: '#43483c', justify: '#45523a', retract: '#805438' };
  examSceneButtons(view, label).forEach((button, index) => {
    drawAction(ctx, index, button.key, button.text, button.detail ?? [], button.enabled ? colors[button.kind] : '#292b27', button.enabled);
  });
  return ctx.getImageData(0, 0, width, height).data;
}

// Signed camera intent: horizontal -1/+1 means look left/right; vertical
// -1/+1 means look up/down. WASD remains reserved for movement and game actions.
export function keyboardLookDirection(code) {
  if (code === 'ArrowLeft') return { yaw: -1, pitch: 0 };
  if (code === 'ArrowRight') return { yaw: 1, pitch: 0 };
  if (code === 'ArrowUp') return { yaw: 0, pitch: -1 };
  if (code === 'ArrowDown') return { yaw: 0, pitch: 1 };
  return null;
}

// The glass and its wires are separate scene objects on the same door leaf.
export function isExamDoorPart(id) {
  return (id >= 50 && id <= 56) || (id >= 60 && id <= 64);
}

// Applies Rust-computed poses: `[selected, (id, mask, centre3, half3, basis9, colour3, art, pattern) ...]`.
// Returns the selected object id for the renderer's outline.
export function applyPoses(renderer, poses) {
  if (!poses || poses.length < 1) return 0;
  const updates = [];
  for (let at = 1; at + 22 <= poses.length; at += 22) {
    const mask = poses[at + 1];
    const update = {};
    if (mask & 1) update.center = [poses[at + 2], poses[at + 3], poses[at + 4]];
    if (mask & 2) {
      // The engine rejects zero-size objects: a collapsed pose means hidden.
      const half = [poses[at + 5], poses[at + 6], poses[at + 7]];
      if (half.some((value) => !(value > 0.00001))) {
        updates.push({ id: poses[at], visible: false });
        continue;
      }
      update.halfSize = half;
      update.visible = true;
    }
    if (mask & 4) {
      update.basis = {
        right: [poses[at + 8], poses[at + 9], poses[at + 10]],
        up: [poses[at + 11], poses[at + 12], poses[at + 13]],
        forward: [poses[at + 14], poses[at + 15], poses[at + 16]],
      };
    }
    if (mask & 8) update.color = [poses[at + 17], poses[at + 18], poses[at + 19]];
    if (mask & 16) {
      update.art = poses[at + 20];
      update.pattern = poses[at + 21];
    }
    updates.push({ id: poses[at], ...update });
  }
  // Poses are presentation-only. A cue left over from another ticket must not
  // disable the renderer: skip objects the installed scene does not contain,
  // and say so once instead of throwing on the first missing id.
  if (typeof renderer.hasObject === 'function') {
    const missing = updates.filter(({ id }) => !renderer.hasObject(id)).length;
    if (missing) {
      console.warn(`applyPoses: skipped ${missing} update(s) for objects absent from the installed scene`);
      for (let i = updates.length - 1; i >= 0; i--) {
        if (!renderer.hasObject(updates[i].id)) updates.splice(i, 1);
      }
    }
  }
  if (typeof renderer.updateObjects === 'function') renderer.updateObjects(updates);
  else for (const { id, ...update } of updates) renderer.updateObject(id, update);
  return poses[0];
}

// Keep the waiting student's motion relative to the scene packet so a redraw
// or a new ticket never accumulates offsets or animates the paper on his seat.
export function animateWaitingStudent(renderer, time, reducedMotion) {
  if (!renderer.waitingStudentBase) {
    renderer.waitingStudentBase = [];
    for (const id of [9400, 9401, 9402, 9408, 9409, 9410, 9411,
      9420, 9421, 9422, 9423, 9424, 9425, 9426, 9427, 9428, 9429, 9430, 9431, 9442, 9443, 9444, 9445, 9446]) {
      const index = renderer.objectIndices.get(id);
      if (index === undefined) continue;
      const at = index * 24, data = renderer.objectData;
      renderer.waitingStudentBase.push({ id, center: Array.from(data.subarray(at, at + 3)),
        halfSize: [data[at + 7], data[at + 11], data[at + 15]] });
    }
  }
  const t = reducedMotion ? 0 : time;
  const breath = Math.sin(t * 1.15) * 0.004;
  const headSway = Math.sin(t * 0.38) * 0.004;
  const phase = ((t % 7.0) + 7.0) % 7.0;
  const blink = reducedMotion ? 1 : Math.max(0.08, Math.min(1, Math.abs(phase - 3.5) / 0.12));
  const updates = renderer.waitingStudentBase.map(({ id, center, halfSize }) => {
    const head = id === 9400 || id === 9401 || id === 9408 || id === 9409 || (id >= 9420 && id <= 9428) || (id >= 9442 && id <= 9446);
    const eye = id === 9408 || id === 9409 || id === 9420 || id === 9421;
    return { id, center: [center[0], center[1] + breath, center[2] + (head ? headSway : 0)],
      ...(eye ? { halfSize: [halfSize[0], halfSize[1] * blink, halfSize[2]] } : {}) };
  });
  if (updates.length) renderer.updateObjects(updates);
  // Dialogue looks at the face from the authored packet, even on narrow screens.
  return updates[0]?.id === 9400 ? updates[0].center : null;
}

// Rust camera floats `[eye3, target3, fov]` to the renderer's camera.
export function setCameraFrom(renderer, camera) {
  renderer.setCamera({ eye: [camera[0], camera[1], camera[2]], target: [camera[3], camera[4], camera[5]], fovY: camera[6] });
}

// Presents HUD cells that Rust drew. A cell with codepoint 0 is untouched
// and keeps the scene text underneath.
function mergeHud(cells, hud) {
  if (!hud) return;
  for (let at = 0; at + 2 < hud.length && at + 2 < cells.length; at += 3) {
    if (hud[at] === 0) continue;
    cells[at] = hud[at];
    cells[at + 1] = hud[at + 1];
    if (hud[at + 2] !== 0xffffffff) cells[at + 2] = hud[at + 2];
  }
}

export function installExamHud(renderer, paperPixels) {
  if (renderer.examHudInstalled) return;
  if (paperPixels) {
    const surface = document.createElement('canvas');
    surface.width = TILE_WIDTH;
    surface.height = TILE_HEIGHT;
    const context = surface.getContext('2d');
    if (!context) throw Error('Canvas 2D is unavailable for Ludus paper material');
    context.putImageData(new ImageData(new Uint8ClampedArray(paperPixels), TILE_WIDTH, TILE_HEIGHT), 0, 0);
    renderer.paperSurface = surface;
  }
  const applyHud = (cells, columns, rows) => {
    if (typeof renderer.hudSource === 'function') mergeHud(cells, renderer.hudSource(columns, rows));
  };
  const present = renderer.presentSurfaceCells.bind(renderer);
  renderer.presentSurfaceCells = async (cells, columns, rows) => {
    applyHud(cells, columns, rows);
    await present(cells, columns, rows);
  };
  renderer.presentHudCells = async (cells, columns, rows) => {
    applyHud(cells, columns, rows);
    // The HUD goes to its own buffer: the mapper keeps the previous scene cells
    // for temporal stability, and HUD text written there would linger as ghosts
    // after a menu or language change.
    if (!renderer.hudCellBuffer || renderer.hudCellBuffer.size !== cells.byteLength) {
      renderer.hudCellBuffer?.destroy();
      renderer.hudCellBuffer = renderer.device.createBuffer({
        size: cells.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    }
    renderer.device.queue.writeBuffer(renderer.hudCellBuffer, 0, cells);
    const encoder = renderer.device.createCommandEncoder();
    renderer.glyphs.encode(
      encoder,
      renderer.context.getCurrentTexture().createView(),
      renderer.hudCellBuffer,
      columns,
      rows,
    );
    renderer.device.queue.submit([encoder.finish()]);
  };
  renderer.examHudInstalled = true;
}

// Uploads a redrawn atlas to every mip level: the sampler blends mips, so writing
// only the base level leaves the old (blank) art on anything seen from a distance.
function writeAtlas(renderer, pixels) {
  let level = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  let [width, height] = [renderer.scene.width, renderer.scene.height];
  for (let mipLevel = 0; mipLevel < renderer.scene.levels.length; mipLevel++) {
    renderer.device.queue.writeTexture(
      { texture: renderer.atlas, mipLevel },
      level,
      { bytesPerRow: width * 4 },
      [width, height],
    );
    const next = [Math.max(1, width >> 1), Math.max(1, height >> 1)];
    const reduced = new Uint8Array(next[0] * next[1] * 4);
    for (let y = 0; y < next[1]; y++) {
      for (let x = 0; x < next[0]; x++) {
        for (let c = 0; c < 4; c++) {
          let sum = 0;
          for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            sum += level[((Math.min(height - 1, y * 2 + dy)) * width + Math.min(width - 1, x * 2 + dx)) * 4 + c];
          }
          reduced[(y * next[0] + x) * 4 + c] = sum >> 2;
        }
      }
    }
    level = reduced;
    [width, height] = next;
  }
}

// Door poses and the hallway sign atlas; the camera is set by the host from Rust.
export function updateHallwayScene(renderer, { doorPoses, lang, labels, alteredRooms = false }) {
  applyPoses(renderer, doorPoses);
  const atlasKey = `${lang}:${alteredRooms}`;
  if (renderer.hallwayAtlasLang !== atlasKey) {
    const signs = labels.signs.map((sign, index) => {
      if (!alteredRooms) return sign;
      if (index === 6) return [sign[0], sign[1], labels.altered_analysis_room];
      if (index === 7) return [sign[0], sign[1], labels.altered_algebra_room];
      return sign;
    });
    const pixels = makeHallwayAtlas(renderer, { ...labels, signs });
    writeAtlas(renderer, pixels);
    renderer.invalidateHistory();
    renderer.hallwayAtlasLang = atlasKey;
  }
}

// Applies the Rust exam poses and refreshes the card/lane atlas when the view changed.
export function updateExamScene(renderer, view, selectedUid, lang, labels, poses) {
  const selected = applyPoses(renderer, poses);
  const key = JSON.stringify([view, selectedUid, lang]);
  if (renderer.examAtlasKey !== key) {
    const pixels = makeAtlas(renderer, view, selectedUid, labels);
    writeAtlas(renderer, pixels);
    renderer.invalidateHistory();
    renderer.examAtlasKey = key;
  }
  return selected;
}
