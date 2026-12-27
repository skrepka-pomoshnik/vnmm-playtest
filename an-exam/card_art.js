// Card faces: every card has its own accent colour and drawn emblem; the
// formula under the text comes from `data/cards.json` (unique per card).
// Presentation only: no rules here.

const box = { x: 128, y: 9, w: 56, h: 36 };

function pen(ctx, color, width = 2.5) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

function path(ctx, points, close = false) {
  ctx.beginPath();
  points.forEach(([x, y], index) => (index ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (close) ctx.closePath();
  ctx.stroke();
}

function dot(ctx, x, y, r = 2.5) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

const cx = box.x + box.w / 2;
const cy = box.y + box.h / 2;

// Emblem painters, drawn inside `box` with the accent colour already set.
const ART = {
  fermat_margin(ctx) {
    ctx.strokeRect(cx - 16, cy - 17, 32, 34);
    path(ctx, [[cx + 6, cy - 17], [cx + 6, cy + 17]]);
    for (const y of [-8, 0, 8]) path(ctx, [[cx - 11, cy + y], [cx + 1, cy + y]]);
    path(ctx, [[cx + 8, cy], [cx + 12, cy + 5], [cx + 22, cy - 10]]);
  },
  riemann_counterexample(ctx) {
    path(ctx, [[cx, cy - 18], [cx, cy + 18]]);
    for (const y of [-14, -5, 10, 16]) dot(ctx, cx, cy + y, 2);
    dot(ctx, cx - 12, cy + 4, 3);
    dot(ctx, cx + 12, cy + 4, 3);
  },
  direct_proof(ctx) {
    path(ctx, [[box.x + 4, cy], [box.x + box.w - 6, cy]]);
    path(ctx, [[box.x + box.w - 16, cy - 9], [box.x + box.w - 5, cy], [box.x + box.w - 16, cy + 9]]);
  },
  defense(ctx) {
    path(ctx, [[cx - 14, cy - 15], [cx + 14, cy - 15], [cx + 14, cy + 2], [cx, cy + 17], [cx - 14, cy + 2]], true);
    path(ctx, [[cx, cy - 15], [cx, cy + 16]], false);
  },
  axiom(ctx) {
    dot(ctx, cx, cy, 5);
    ctx.beginPath();
    ctx.arc(cx, cy, 13, 0, Math.PI * 2);
    ctx.stroke();
  },
  lemma(ctx) {
    path(ctx, [[box.x + 4, cy + 15], [box.x + 4, cy + 5], [box.x + 20, cy + 5], [box.x + 20, cy - 5], [box.x + 36, cy - 5], [box.x + 36, cy - 15], [box.x + 52, cy - 15]]);
  },
  counterexample(ctx) {
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.stroke();
    path(ctx, [[cx - 10, cy + 10], [cx + 10, cy - 10]]);
  },
  theorem(ctx) {
    path(ctx, [[cx, cy - 16], [cx + 18, cy + 14], [cx - 18, cy + 14]], true);
    dot(ctx, cx, cy - 16, 3);
  },
  induction(ctx) {
    for (let i = 0; i < 4; i++) {
      const x = box.x + 6 + i * 13;
      const h = 10 + i * 5;
      ctx.strokeRect(x, cy + 15 - h, 8, h);
    }
  },
  contradiction(ctx) {
    path(ctx, [[cx + 4, cy - 17], [cx - 8, cy + 1], [cx + 5, cy + 1], [cx - 5, cy + 17]]);
  },
  corollary(ctx) {
    path(ctx, [[box.x + 6, cy], [cx, cy], [box.x + box.w - 8, cy - 12]]);
    path(ctx, [[cx, cy], [box.x + box.w - 8, cy + 12]]);
    dot(ctx, box.x + box.w - 8, cy - 12);
    dot(ctx, box.x + box.w - 8, cy + 12);
  },
  calculation(ctx) {
    for (let row = 0; row < 3; row++) {
      const y = cy - 12 + row * 12;
      path(ctx, [[box.x + 4, y], [box.x + box.w - 4, y]], false);
      for (let i = 0; i <= row + 1; i++) dot(ctx, box.x + 12 + i * 11, y, 3);
    }
  },
  inequality(ctx) {
    path(ctx, [[cx + 12, cy - 15], [cx - 10, cy], [cx + 12, cy + 15]]);
    path(ctx, [[cx - 12, cy + 19], [cx + 12, cy + 19]]);
  },
  diagonal(ctx) {
    ctx.strokeRect(cx - 15, cy - 15, 30, 30);
    path(ctx, [[cx - 15, cy - 15], [cx + 15, cy + 15]]);
    for (let i = 0; i < 3; i++) dot(ctx, cx - 10 + i * 10, cy - 10 + i * 10, 2.2);
  },
  pigeonhole(ctx) {
    for (let i = 0; i < 3; i++) ctx.strokeRect(box.x + 4 + i * 18, cy + 2, 14, 14);
    for (const [i, up] of [[0, 0], [1, 0], [1, 1], [2, 0]]) dot(ctx, box.x + 11 + i * 18, cy - 4 - up * 8, 3);
  },
  limit(ctx) {
    ctx.setLineDash([3, 3]);
    path(ctx, [[box.x + 2, cy - 8], [box.x + box.w - 2, cy - 8]]);
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(box.x + 4, cy + 16);
    ctx.quadraticCurveTo(box.x + 20, cy - 14, box.x + box.w - 4, cy - 7);
    ctx.stroke();
  },
  epsilon_delta(ctx) {
    ctx.setLineDash([3, 3]);
    path(ctx, [[box.x + 2, cy - 9], [box.x + box.w - 2, cy - 9]]);
    path(ctx, [[box.x + 2, cy + 9], [box.x + box.w - 2, cy + 9]]);
    ctx.setLineDash([]);
    path(ctx, [[box.x + 6, cy + 3], [cx, cy], [box.x + box.w - 6, cy - 3]]);
  },
  gauss(ctx) {
    for (let row = 0; row < 4; row++) {
      for (let col = row; col < 4; col++) dot(ctx, box.x + 8 + col * 13, cy - 13 + row * 9, 2.6);
    }
    path(ctx, [[box.x + 3, cy - 18], [box.x + 3, cy + 18]]);
  },
  notes(ctx) {
    ctx.strokeRect(cx - 13, cy - 16, 26, 32);
    for (let i = 0; i < 3; i++) path(ctx, [[cx - 8, cy - 7 + i * 8], [cx + 8, cy - 7 + i * 8]]);
    path(ctx, [[cx - 13, cy - 16], [cx - 13, cy + 16]], false);
  },
  cheat_sheet(ctx) {
    ctx.strokeRect(cx - 10, cy - 14, 20, 28);
    path(ctx, [[cx - 6, cy - 6], [cx + 6, cy - 6]]);
    path(ctx, [[cx - 6, cy], [cx + 6, cy]]);
    path(ctx, [[cx - 6, cy + 6], [cx + 2, cy + 6]]);
  },
  lucky_coin(ctx) {
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.stroke();
    dot(ctx, cx, cy, 3);
  },
  consultation(ctx) {
    ctx.strokeRect(cx - 14, cy - 10, 12, 20);
    ctx.strokeRect(cx + 2, cy - 10, 12, 20);
    path(ctx, [[cx - 2, cy], [cx + 2, cy]]);
  },
  monograph(ctx) {
    ctx.strokeRect(cx - 12, cy - 16, 24, 32);
    ctx.fillRect(cx - 12, cy - 16, 5, 32);
    path(ctx, [[cx - 3, cy - 4], [cx + 8, cy - 4]]);
    path(ctx, [[cx - 3, cy + 4], [cx + 8, cy + 4]]);
  },
  russell_paradox(ctx) {
    path(ctx, [[cx - 12, cy - 12], [cx + 12, cy + 12]]);
    path(ctx, [[cx + 12, cy - 12], [cx - 12, cy + 12]]);
    ctx.strokeRect(cx - 14, cy - 14, 28, 28);
  },
  worked_example(ctx) {
    ctx.strokeRect(cx - 14, cy - 16, 28, 32);
    path(ctx, [[cx - 9, cy - 7], [cx + 9, cy - 7]]);
    path(ctx, [[cx - 9, cy], [cx + 3, cy]]);
    path(ctx, [[cx - 9, cy + 7], [cx + 9, cy + 7]]);
  },
  connect_answers(ctx) {
    ctx.strokeRect(cx - 23, cy - 10, 15, 20);
    ctx.strokeRect(cx + 8, cy - 10, 15, 20);
    path(ctx, [[cx - 6, cy], [cx + 6, cy]]);
    path(ctx, [[cx + 2, cy - 4], [cx + 6, cy], [cx + 2, cy + 4]]);
  },
  case_analysis(ctx) {
    path(ctx, [[cx - 22, cy], [cx - 5, cy], [cx + 12, cy - 13]]);
    path(ctx, [[cx - 5, cy], [cx + 12, cy + 13]]);
    dot(ctx, cx + 15, cy - 13, 3);
    dot(ctx, cx + 15, cy + 13, 3);
  },
  construct_example(ctx) {
    ctx.strokeRect(cx - 18, cy - 14, 36, 28);
    dot(ctx, cx - 7, cy, 4);
    path(ctx, [[cx + 1, cy + 1], [cx + 7, cy + 7], [cx + 16, cy - 7]]);
  },
};

// New pages reuse the existing mathematical emblems for their role; their
// individual formula and paper accent remain part of the card definition.
const ART_ALIAS = {
  first_principles: 'axiom', logical_refutation: 'counterexample',
  uniform_estimate: 'inequality', algebraic_reduction: 'gauss',
  formal_definition: 'axiom', substitution: 'calculation',
  explain_aloud: 'defense', careful_step: 'direct_proof',
  pause_at_board: 'defense', compare_questions: 'connect_answers',
  read_margin: 'notes', check_edge_case: 'counterexample',
  contrapositive: 'contradiction', bounded_argument: 'inequality',
  study_group: 'consultation', intermediate_claim: 'lemma',
  common_method: 'connect_answers', quick_consultation: 'consultation',
  borrowed_time: 'cheat_sheet', complete_the_cases: 'case_analysis',
  compact_proof: 'direct_proof', master_estimate: 'inequality',
  cross_discipline: 'diagonal', thesis_outline: 'theorem',
  pavels_notes: 'monograph', window_answer: 'limit',
  remembered_answer: 'worked_example', already_seen: 'induction',
};

const ACCENT = {
  direct_proof: '#8c3027', defense: '#3d5a6c', axiom: '#2f2d28', lemma: '#7a5a22',
  counterexample: '#9b2a2a', theorem: '#4a2f6b', induction: '#2f6b4a', contradiction: '#a33a12',
  corollary: '#5c6b2f', calculation: '#6b5a2f', inequality: '#2f5a6b', diagonal: '#6b2f4a',
  pigeonhole: '#3a4f7a', limit: '#2f6b66', epsilon_delta: '#6b4a2f', gauss: '#5a2f2f',
  notes: '#55503f',
  cheat_sheet: '#8b3a52', lucky_coin: '#b08d32', consultation: '#2d6b4f', monograph: '#2f456b',
  russell_paradox: '#632f6b',
  worked_example: '#70553b', connect_answers: '#655337',
  case_analysis: '#476341', construct_example: '#866041',
};

export function cardAccent(defId, accent) {
  return accent || ACCENT[defId] || '#51432c';
}

// Draws the accent edge, emblem and formula of a card into the tile frame.
export function drawCardDesign(ctx, card, width, height, playable) {
  const accent = playable ? cardAccent(card.def_id, card.accent) : '#8d8670';
  ctx.save();
  ctx.fillStyle = accent;
  ctx.fillRect(6, 6, 5, height - 12);
  pen(ctx, accent);
  const art = ART[card.def_id] ?? ART[ART_ALIAS[card.def_id]];
  if (art) art(ctx);
  ctx.restore();
  if (card.formula) {
    ctx.save();
    ctx.fillStyle = accent;
    ctx.font = 'italic bold 11px "Ludus Mono", monospace';
    ctx.textAlign = 'center';
    let text = card.formula;
    while (text.length > 1 && ctx.measureText(text).width > width - 32) text = text.slice(0, -2) + '…';
    ctx.fillText(text, width / 2 + 3, height - 10);
    ctx.restore();
  }
}
