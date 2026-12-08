// Sound is presentation glue: Rust selects speech, the browser plays files. Everything is silent until the first user gesture (browser policy)
// and never throws, so a missing file or a blocked player cannot stop the game.

const LOOPS = { music: './audio/pressure.opus', hum: './audio/hum.opus', walking: './audio/walking.opus' };
const SFX = [
  'sfx_door_open', 'sfx_door_close', 'deadline_tick', 'grade_stamp', 'page_turn',
  'pen_write', 'chalkboard', 'ui_click', 'footstep_corridor', 'sfx_bong',
  'sfx_paper_rustle', 'sfx_glass_clink', 'repair_knock',
];
// Short, low-level loss tails keyed by the failed ticket, in campaign order.
// They are intentionally tonal and quiet so they remain an optional aftersound.
const DEFEAT_TAILS = [
  { frequency: 43, cutoff: 150, type: 'sine', duration: 7.5 },
  { frequency: 37, cutoff: 190, type: 'triangle', duration: 9 },
  { frequency: 51, cutoff: 230, type: 'sawtooth', duration: 8 },
  { frequency: 32, cutoff: 125, type: 'sawtooth', duration: 10 },
];

// Loudness per scene: [exam music, hum, walking music], ducked in menus.
const MIX = { intro: [0, 0, 0], menu: [0, 0, 0], hallway: [0, 0.12, 0], exam: [0.16, 0.07, 0], journey: [0, 0, 0.45] };
const DUCK = 0.35;

// Rust owns the room presets and send levels; this host only plays them.
let acoustics = { rooms: {}, sends: {}, voices: {}, voice_send: 0 };

export function setAcoustics(config) {
  if (config?.rooms && config?.sends && config?.voices && Number.isFinite(config.voice_send)) {
    acoustics = config;
    configureRoom();
  }
}

let unlocked = false;
let muted = false;
const loops = {};
const samples = {};
const activeShots = new Set();
const spatialShots = new Map();
const activeVoice = new Set();
const speechOscillators = new Set();
let voice = null;
let speechClip = null;
let systemSpeech = null;
let speechGeneration = 0;
let voicePackPromise = null;
let voiceBundle = null;
let voiceBundlePromise = null;
let voiceCatalogFactory = null;

// Installed after WASM initialization; the same resolver is usable by native hosts.
export function setVoiceCatalogFactory(factory) {
  voiceCatalogFactory = factory;
  voicePackPromise = null;
  voiceBundle = null;
  voiceBundlePromise = null;
}
let lastScene = null;
let lastMenuOpen = false;
let lastEffectsOnly = false;
let tickTimer = 0;
let room = null;
let listenerPose = null;

// The camera comes from Rust's presentation scene. Keep the audio listener
// at the same eye and orientation so turning changes the apparent direction.
export function setListener(camera) {
  if (!camera || camera.length < 6) return;
  for (let index = 0; index < 6; index++) if (!Number.isFinite(camera[index])) return;
  const eye = [camera[0], camera[1], camera[2]];
  const direction = [camera[3] - eye[0], camera[4] - eye[1], camera[5] - eye[2]];
  const length = Math.hypot(...direction);
  if (length < 0.0001) return;
  const forward = direction.map(value => value / length);
  listenerPose = { eye, forward };
  const listener = voice?.listener;
  if (!listener) return;
  try {
    if (listener.positionX && listener.forwardX) {
      [listener.positionX, listener.positionY, listener.positionZ].forEach((p, i) => { p.value = eye[i]; });
      [listener.forwardX, listener.forwardY, listener.forwardZ].forEach((p, i) => { p.value = forward[i]; });
      listener.upX.value = 0; listener.upY.value = 1; listener.upZ.value = 0;
    } else {
      listener.setPosition(...eye);
      listener.setOrientation(...forward, 0, 1, 0);
    }
  } catch { /* positional playback is optional */ }
}

function behindPosition() {
  if (!listenerPose) return [0, 0, 2];
  return listenerPose.eye.map((value, index) => value - 2 * listenerPose.forward[index]);
}

function positioned(context, position, nodes) {
  if (!position || !listenerPose || typeof context.createPanner !== 'function') return null;
  const panner = context.createPanner();
  nodes.push(panner);
  panner.panningModel = 'HRTF';
  panner.distanceModel = 'inverse';
  panner.refDistance = 8;
  panner.maxDistance = 30;
  panner.rolloffFactor = 0.4;
  [panner.positionX, panner.positionY, panner.positionZ].forEach((p, i) => { p.value = position[i]; });
  return panner;
}

// Shared by speech and one-shots so reflections can finish after their source
// has ended. This is presentation-only and uses a fixed-size graph.
export function createRoomAcoustics(context) {
  const input = context.createGain();
  const filter = context.createBiquadFilter();
  const output = context.createGain();
  filter.type = 'lowpass';
  input.connect(filter);
  const taps = [0, 1].map(() => {
    const delay = context.createDelay(0.2);
    const gain = context.createGain();
    filter.connect(delay).connect(gain).connect(output);
    return { delay, gain };
  });
  output.connect(context.destination);
  return { input, filter, output, taps };
}

export function configureRoomAcoustics(graph, mode, silent = false) {
  const profile = acoustics.rooms[mode];
  graph.output.gain.value = silent || !profile ? 0 : 1;
  if (!profile) return;
  graph.filter.frequency.value = profile.cutoff;
  graph.taps.forEach((tap, index) => {
    tap.delay.delayTime.value = profile.delays[index];
    tap.gain.gain.value = profile.gains[index];
  });
}

function configureRoom() {
  if (room) configureRoomAcoustics(room, lastScene, muted);
}

function roomSend(source, level, nodes) {
  if (!acoustics.rooms[lastScene] || !level) return;
  room ??= createRoomAcoustics(voice);
  configureRoom();
  const send = voice.createGain();
  send.gain.value = level;
  source.connect(send).connect(room.input);
  nodes.push(send);
}

export function cancelSpeech() {
  speechGeneration++;
  if (systemSpeech) {
    globalThis.speechSynthesis?.cancel();
    systemSpeech = null;
  }
  if (speechClip) {
    const { audio, nodes, objectUrl } = speechClip;
    speechClip = null;
    audio.pause();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    for (const node of nodes) { try { node.disconnect(); } catch { /* already disconnected */ } }
  }
  for (const osc of speechOscillators) {
    try { osc.stop(); } catch { /* already stopped */ }
    activeVoice.delete(osc);
  }
  speechOscillators.clear();
}

// Presentation may animate a speaker for the actual recorded-voice duration.
export function speechPlaying() {
  return !!speechClip || !!systemSpeech;
}

// Some lines contain live question names or numbers and cannot be prerecorded.
// Use a matching system voice when one is installed; never select an English
// voice for Russian text. The older wordless voice remains the last fallback.
function speakSystem(text, speaker, language) {
  const synth = globalThis.speechSynthesis;
  const Utterance = globalThis.SpeechSynthesisUtterance;
  if (!synth || !Utterance) return false;
  try {
    const selected = synth.getVoices().find(item => item.localService !== false
      && item.lang?.toLowerCase().split(/[-_]/)[0] === language);
    if (!selected) return false;
    const utterance = new Utterance(text);
    utterance.lang = selected.lang;
    utterance.voice = selected;
    utterance.rate = speaker === 'pavel' ? 1.08 : speaker === '0' ? 0.98 : 0.88;
    utterance.pitch = speaker === 'pavel' ? 1.3 : speaker === '0' ? 1 : 0.78;
    utterance.onend = utterance.onerror = () => { if (systemSpeech === utterance) systemSpeech = null; };
    systemSpeech = utterance;
    synth.speak(utterance);
    return true;
  } catch { systemSpeech = null; return false; }
}

function voicePack() {
  voicePackPromise ??= Promise.resolve().then(() => fetch('./voice-pack/manifest.json'))
    .then(response => response.ok ? response.json() : null)
    .then(data => {
      if (data?.version !== 1 || !Array.isArray(data.lines) || !voiceCatalogFactory) return null;
      voiceBundle = data.bundle ?? null;
      return voiceCatalogFactory(data);
    })
    .catch(() => null);
  return voicePackPromise;
}

// Release packages may combine the unchanged Opus clips into one binary file.
// Rust still selects the same clip names; this host only obtains their bytes.
async function voiceSource(name, stillCurrent) {
  if (!voiceBundle) return { url: `./voice-pack/${name}`, objectUrl: null };
  const bounds = voiceBundle.entries?.[name];
  if (voiceBundle.file !== 'clips.bin' || !Array.isArray(bounds) || bounds.length !== 2
      || !bounds.every(Number.isSafeInteger) || bounds[0] < 0 || bounds[1] <= 0
      || !Number.isSafeInteger(bounds[0] + bounds[1] - 1)) {
    throw new Error('invalid bundled voice entry');
  }
  const [offset, length] = bounds;
  let clip;
  if (!voiceBundlePromise) {
    const response = await fetch('./voice-pack/clips.bin', {
      headers: { Range: `bytes=${offset}-${offset + length - 1}` },
    });
    if (!response.ok) throw new Error('voice bundle unavailable');
    if (response.status === 206) {
      const range = response.headers?.get('Content-Range');
      if (range && !range.startsWith(`bytes ${offset}-${offset + length - 1}/`)) {
        throw new Error('incorrect voice range');
      }
      clip = await response.arrayBuffer();
      if (clip.byteLength !== length) throw new Error('truncated voice clip');
    } else if (response.status === 200 || response.status === undefined) {
      // Some static servers ignore Range; fetch and cache their complete file.
      voiceBundlePromise = response.arrayBuffer();
    } else {
      throw new Error('unsupported voice response');
    }
  }
  if (!clip) {
    const bytes = await voiceBundlePromise;
    if (offset > bytes.byteLength || length > bytes.byteLength - offset) throw new Error('truncated voice bundle');
    clip = bytes.slice(offset, offset + length);
  }
  if (!stillCurrent()) return null;
  const objectUrl = URL.createObjectURL(new Blob([clip], { type: 'audio/ogg' }));
  return { url: objectUrl, objectUrl };
}

// Exact recordings take priority; parameterised lines can use recorded pieces.
// A newer line, mute or scene change cancels pending work.
export async function speakLine(text, speaker, language, kindness = 0, enabled = true, lowFallback = false) {
  cancelSpeech();
  if (!unlocked || muted || !text || !enabled) return false;
  const generation = speechGeneration;
  const fallback = () => {
    if (generation === speechGeneration && !muted) {
      if (speakSystem(text, String(speaker), language)) return;
      if (lowFallback) lowVoiceMumble(text);
      else mumble(text, kindness);
    }
  };
  if (language !== 'ru') { fallback(); return false; }
  const pack = await voicePack();
  if (generation !== speechGeneration || muted) return false;
  let files = null;
  try { files = pack ? JSON.parse(pack.resolve(text, String(speaker))) : null; }
  catch { /* Invalid catalog or missing adapter falls back to system speech. */ }
  if (!files) { fallback(); return false; }
  const profile = acoustics.voices[speaker];
  if (!profile) { fallback(); return false; }
  const playPart = async (index) => {
    let audio;
    let objectUrl = null;
    const nodes = [];
    try {
      if (generation !== speechGeneration || muted) return false;
      voice ??= new AudioContext();
      if (voice.state === 'suspended') await voice.resume();
      if (generation !== speechGeneration || muted) return false;
      const sourceFile = await voiceSource(files[index], () => generation === speechGeneration && !muted);
      if (!sourceFile) return false;
      objectUrl = sourceFile.objectUrl;
      if (generation !== speechGeneration || muted) {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        return false;
      }
      audio = new Audio(sourceFile.url);
      // Disabling pitch preservation makes Pavel's faster voice sound younger.
      audio.preservesPitch = false;
      audio.playbackRate = profile.rate ?? 1;
      const source = voice.createMediaElementSource(audio);
      const high = voice.createBiquadFilter(); high.type = 'highpass'; high.frequency.value = profile.high;
      const low = voice.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = profile.low;
      const dry = voice.createGain(); dry.gain.value = profile.gain;
      nodes.push(source, high, low, dry);
      source.connect(high).connect(low);
      const position = lowFallback ? behindPosition() : profile.position;
      const panner = positioned(voice, position, nodes);
      if (panner) low.connect(panner).connect(dry).connect(voice.destination);
      else low.connect(dry).connect(voice.destination);
      roomSend(low, acoustics.voice_send * profile.gain, nodes);
      if (profile.echo > 0) {
        const delay = voice.createDelay(0.2); delay.delayTime.value = profile.delay;
        const wet = voice.createGain(); wet.gain.value = profile.gain * profile.echo;
        nodes.push(delay, wet); low.connect(delay).connect(wet).connect(voice.destination);
      }
      speechClip = { audio, nodes, objectUrl };
      audio.onended = () => {
        if (speechClip?.audio !== audio) return;
        speechClip = null;
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        for (const node of nodes) { try { node.disconnect(); } catch { /* already disconnected */ } }
        if (index + 1 < files.length) void playPart(index + 1);
        else cancelSpeech();
      };
      await audio.play();
      if (generation !== speechGeneration || muted) { audio.pause(); return false; }
      return true;
    } catch {
      if (speechClip?.audio === audio) speechClip = null;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      for (const node of nodes) { try { node.disconnect(); } catch { /* optional audio */ } }
      fallback();
      return false;
    }
  };
  return playPart(0);
}

function element(src, loop) {
  const audio = new Audio(src);
  audio.loop = loop;
  audio.preload = 'auto';
  return audio;
}

export function unlock() {
  if (unlocked) return;
  unlocked = true;
  // Open the shared context during the gesture; a later local clip lookup is
  // asynchronous and some mobile browsers otherwise keep its audio suspended.
  if (!muted) {
    try {
      voice ??= new AudioContext();
      if (voice.state === 'suspended') void voice.resume().catch(() => {});
    } catch { /* audio is optional */ }
  }
  for (const [name, src] of Object.entries(LOOPS)) loops[name] = element(src, true);
  for (const name of SFX) samples[name] = element(`./audio/${name}.opus`, false);
  if (lastScene !== null) scene(lastScene, lastMenuOpen, lastEffectsOnly);
}

export function setMuted(value) {
  muted = value;
  configureRoom();
  if (!muted && unlocked) {
    try {
      voice ??= new AudioContext();
      if (voice.state === 'suspended') void voice.resume().catch(() => {});
    } catch { /* audio is optional */ }
  }
  if (muted) {
    cancelSpeech();
    ticking(false);
    for (const audio of Object.values(loops)) audio.pause();
    for (const shot of activeShots) {
      shot.pause();
      const nodes = spatialShots.get(shot);
      if (nodes) for (const node of nodes) {
        try { node.disconnect(); } catch { /* audio cleanup is optional */ }
      }
    }
    activeShots.clear();
    spatialShots.clear();
    for (const osc of activeVoice) {
      try { osc.stop(); } catch { /* the oscillator may already have ended */ }
    }
    activeVoice.clear();
  }
}

export function sfx(name, volume = 0.6, rate = 1) {
  if (muted) return;
  const base = samples[name];
  if (!base) return;
  const shot = base.cloneNode();
  shot.volume = volume;
  shot.playbackRate = rate;
  const nodes = [];
  try {
    if (unlocked && acoustics.sends[name] && acoustics.rooms[lastScene]) {
      voice ??= new AudioContext();
      const source = voice.createMediaElementSource(shot);
      nodes.push(source);
      source.connect(voice.destination);
      roomSend(source, acoustics.sends[name], nodes);
      spatialShots.set(shot, nodes);
    }
  } catch { /* direct playback remains available */ }
  activeShots.add(shot);
  const cleanup = () => {
    activeShots.delete(shot);
    spatialShots.delete(shot);
    for (const node of nodes) { try { node.disconnect(); } catch { /* optional audio */ } }
  };
  shot.onended = cleanup;
  shot.play().catch(cleanup);
}

// The keepsake warns of an observed presence without affecting game state.
// Return whether a cue applies even while muted, so the host can show text.
export function coinWarning(coinTaken) {
  if (!coinTaken) return false;
  sfx('sfx_glass_clink', 0.12);
  return true;
}

// A short sound positioned behind the listener. If spatial audio is not
// available, retain the ordinary sound; gameplay never depends on it.
export function sfxBehind(name, volume = 0.3, rate = 1) {
  if (muted || !samples[name]) return;
  let shot;
  let source;
  let panner;
  const nodes = [];
  const cleanup = () => {
    if (shot) {
      activeShots.delete(shot);
      spatialShots.delete(shot);
    }
    for (const node of nodes) {
      try { node?.disconnect(); } catch { /* audio cleanup is optional */ }
    }
  };
  try {
    voice ??= new AudioContext();
    shot = samples[name].cloneNode();
    shot.volume = volume;
    shot.playbackRate = rate;
    source = voice.createMediaElementSource(shot);
    panner = voice.createPanner();
    nodes.push(source, panner);
    panner.panningModel = 'HRTF';
    const position = behindPosition();
    panner.positionX.value = position[0];
    panner.positionY.value = position[1];
    panner.positionZ.value = position[2];
    source.connect(panner);
    panner.connect(voice.destination);
    roomSend(panner, acoustics.sends[name] ?? 0, nodes);
    activeShots.add(shot);
    spatialShots.set(shot, nodes);
    shot.onended = cleanup;
    shot.play().catch(cleanup);
  } catch {
    cleanup();
    sfx(name, volume, rate);
  }
}

export function scene(mode, menuOpen, effectsOnly = false) {
  if (!unlocked) {
    lastScene = mode;
    lastMenuOpen = menuOpen;
    lastEffectsOnly = effectsOnly;
    return;
  }
  if (mode !== lastScene || (menuOpen && !lastMenuOpen)) cancelSpeech();
  lastScene = mode;
  lastMenuOpen = menuOpen;
  lastEffectsOnly = effectsOnly;
  configureRoom();
  const [music, hum, walking] = MIX[mode] ?? [0, 0, 0];
  const duck = muted || effectsOnly ? 0 : menuOpen ? DUCK : 1;
  for (const [name, level] of [['music', music], ['hum', hum], ['walking', walking]]) {
    const audio = loops[name];
    if (!audio) continue;
    audio.volume = level * duck;
    if (muted || effectsOnly) audio.pause();
    else if (level > 0 && audio.paused) audio.play().catch(() => {});
    else if (level === 0 && !audio.paused) audio.pause();
    if (name === 'walking' && mode !== 'journey') audio.currentTime = 0;
  }
}

// The examiner's voice: no words, just a typed-speech mumble. Kind voices are
// higher and softer, stern ones low and gruff. One blip per two letters,
// timed to the typing speed of the speech box.
export function mumble(text, kindness = 0) {
  if (!unlocked || muted || !text) return;
  try {
    voice ??= new AudioContext();
    const start = voice.currentTime + 0.03;
    const base = 95 + 85 * kindness;
    const letters = [...text];
    for (let at = 0; at < letters.length && at < 140; at += 2) {
      const letter = letters[at];
      const when = start + at / 34;
      if (/[\s.,!?:;—-]/.test(letter)) continue;
      const pitch = base * (0.8 + (letter.codePointAt(0) % 9) / 14);
      const osc = voice.createOscillator();
      const filter = voice.createBiquadFilter();
      const gain = voice.createGain();
      osc.type = kindness > 0.5 ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(pitch, when);
      osc.frequency.linearRampToValueAtTime(pitch * (kindness > 0.5 ? 1.12 : 0.9), when + 0.05);
      filter.type = 'lowpass';
      filter.frequency.value = kindness > 0.5 ? 900 : 520;
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.linearRampToValueAtTime(0.07, when + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.055);
      osc.connect(filter).connect(gain).connect(voice.destination);
      activeVoice.add(osc);
      speechOscillators.add(osc);
      osc.onended = () => { activeVoice.delete(osc); speechOscillators.delete(osc); };
      osc.start(when);
      osc.stop(when + 0.06);
    }
  } catch {
    // Audio is optional.
  }
}

// A low, hollow voice answering from behind the player (T065).
export function lowVoiceMumble(text) {
  if (!unlocked || muted || !text) return;
  try {
    voice ??= new AudioContext();
    const start = voice.currentTime + 0.05;
    const base = 58;
    const letters = [...text];
    for (let at = 0; at < letters.length && at < 90; at += 2) {
      const letter = letters[at];
      const when = start + at / 28;
      if (/[\s.,!?:;—-]/.test(letter)) continue;
      const pitch = base * (0.85 + (letter.codePointAt(0) % 7) / 20);
      const osc = voice.createOscillator();
      const filter = voice.createBiquadFilter();
      const gain = voice.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(pitch, when);
      osc.frequency.linearRampToValueAtTime(pitch * 0.95, when + 0.07);
      filter.type = 'lowpass';
      filter.frequency.value = 260;
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.linearRampToValueAtTime(0.08, when + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.075);
      osc.connect(filter).connect(gain).connect(voice.destination);
      activeVoice.add(osc);
      speechOscillators.add(osc);
      osc.onended = () => { activeVoice.delete(osc); speechOscillators.delete(osc); };
      osc.start(when);
      osc.stop(when + 0.08);
    }
  } catch {
    // Audio is optional.
  }
}

// A quiet, filtered tail follows the locking door after a failed ticket. Each
// examiner has a distinct low register; this is presentation only and never
// feeds back into the rules or progression.
export function defeatTail(ticketIndex) {
  if (!unlocked || muted) return;
  const profile = DEFEAT_TAILS[ticketIndex];
  if (!profile) return;
  try {
    voice ??= new AudioContext();
    const start = voice.currentTime + 0.04;
    const end = start + profile.duration;
    const osc = voice.createOscillator();
    const filter = voice.createBiquadFilter();
    const gain = voice.createGain();
    osc.type = profile.type;
    osc.frequency.setValueAtTime(profile.frequency, start);
    osc.frequency.linearRampToValueAtTime(profile.frequency * 0.985, end);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(profile.cutoff, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(0.024, start + 0.35);
    gain.gain.setValueAtTime(0.024, end - 1.4);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(filter).connect(gain).connect(voice.destination);
    activeVoice.add(osc);
    osc.onended = () => {
      activeVoice.delete(osc);
      for (const node of [osc, filter, gain]) {
        try { node.disconnect(); } catch { /* audio cleanup is optional */ }
      }
    };
    osc.start(start);
    osc.stop(end + 0.02);
  } catch {
    // Audio is optional.
  }
}

// A clock tick once a second while the last turn runs (loud, heavy mechanical tick).
export function ticking(on) {
  if (on && !muted && !tickTimer) tickTimer = setInterval(() => sfx('deadline_tick', 0.8), 1000);
  else if (!on && tickTimer) {
    clearInterval(tickTimer);
    tickTimer = 0;
  }
}
