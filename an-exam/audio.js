// Sound is presentation glue: Rust selects speech, the browser plays files. Everything is silent until the first user gesture (browser policy)
// and never throws, so a missing file or a blocked player cannot stop the game.

const LOOPS = {
  wind: './audio/forest_wind.opus', courtyard: './audio/courtyard.opus',
  hall: './audio/hum.opus', desk: './audio/lecture_room.opus',
  walking: './audio/walking.opus', examMusic: './audio/pressure.opus',
};
const THEMES = ['labyrinth', 'win', 'lose-time', 'lose-pressure', 'lose-enrolled'];

export function endingTheme(view) {
  if (view.victory) return 'win';
  if (view.failure_reason === 'the student remains enrolled') return 'lose-enrolled';
  return view.composure <= 0 ? 'lose-pressure' : 'lose-time';
}

const SFX = [
  'sfx_door_open', 'sfx_door_close', 'deadline_tick', 'grade_stamp', 'page_turn',
  'pen_write', 'chalkboard', 'ui_click', 'footstep_corridor', 'footstep_left', 'sfx_bong',
  'sfx_paper_rustle', 'sfx_glass_clink', 'repair_knock', 'card_play', 'floor_fall',
];
const MIX = {
  intro: { courtyard: 0.42 }, menu: { courtyard: 0.4 }, entrance: { wind: 0.36, walking: 0.34 },
  interior: { hall: 0.38, walking: 0.34 }, hallway: { hall: 0.42 }, exam: { desk: 0.28, examMusic: 0.16 },
  ending: { hall: 0.22 }, outside: { courtyard: 0.48 },
};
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
let voice = null;
let speechClip = null;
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
let speechVolume = (() => {
  try {
    const raw = globalThis.localStorage?.getItem('an-exam-speech-volume');
    const stored = raw == null ? NaN : Number(raw);
    return Number.isFinite(stored) && stored >= 0 && stored <= 1 ? stored : 1;
  } catch { return 1; }
})();
export function setSpeechVolume(value) {
  speechVolume = Math.max(0, Math.min(1, Number(value) || 0));
  try { globalThis.localStorage?.setItem('an-exam-speech-volume', String(speechVolume)); } catch { /* optional */ }
}
export function getSpeechVolume() { return speechVolume; }
let speechQueue = [];
let activeSpeechPriority = 0;
let voicePackState = 'idle';
let voicePackInfo = { lines: 0, bytes: null };
export function voicePackStatus() {
  return { state: voicePackState, ...voicePackInfo };
}
let lastScene = null;
let lastMenuOpen = false;
let lastEffectsOnly = false;
let lastTheme = null;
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

function stopCurrentSpeech() {
  speechGeneration++;
  if (speechClip) {
    const { audio, nodes, objectUrl } = speechClip;
    speechClip = null;
    audio.pause();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    for (const node of nodes) { try { node.disconnect(); } catch { /* already disconnected */ } }
  }
  activeSpeechPriority = 0;
  duckLoops(false);
}

export function cancelSpeech() {
  speechQueue = [];
  stopCurrentSpeech();
}

function drainSpeechQueue() {
  const next = speechQueue.shift();
  if (next) void speakLine(...next);
}

// Presentation may animate a speaker for the actual recorded-voice duration.
export function speechPlaying() {
  return !!speechClip;
}

function voicePack() {
  if (!voicePackPromise) {
    voicePackState = 'loading';
    voicePackPromise = Promise.resolve().then(() => fetch('./voice-pack/manifest.json'))
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (data?.version !== 1 || !Array.isArray(data.lines) || !voiceCatalogFactory) return null;
        voiceBundle = data.bundle ?? null;
        const bundledBytes = voiceBundle?.entries
          ? Object.values(voiceBundle.entries).reduce((sum, bounds) => sum + (bounds?.[1] ?? 0), 0)
          : null;
        voicePackInfo = { lines: data.lines.length + (data.fragments?.length ?? 0), bytes: bundledBytes || null };
        return voiceCatalogFactory(data);
      })
      .then(catalog => {
        voicePackState = catalog ? 'ready' : 'unavailable';
            return catalog;
      })
      .catch(() => { voicePackState = 'unavailable'; return null; });
  }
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
// V013: priority 2 (objection/verdict) preempts; priority 1 lines queue
// (max 2 pending) behind a playing line and are dropped when the queue is
// full or on any cancel/scene change.
export async function speakLine(text, speaker, language, kindness = 0, enabled = true, lowFallback = false, priority = 1) {
  // Lower-priority commentary queues (bounded) behind a playing
  // objection/verdict; equal-or-higher priority preempts as before.
  if (speechClip && priority < activeSpeechPriority) {
    if (speechQueue.length < 2) {
      speechQueue.push([text, speaker, language, kindness, enabled, lowFallback, priority]);
      return true;
    }
    return false;
  }
  pendingSpeechPriority = priority;
  return speakLineNow(text, speaker, language, kindness, enabled, lowFallback);
}

let pendingSpeechPriority = 1;
async function speakLineNow(text, speaker, language, kindness = 0, enabled = true, lowFallback = false) {
  stopCurrentSpeech();
  activeSpeechPriority = pendingSpeechPriority;
  if (!unlocked || muted || !text || !enabled) return false;
  const generation = speechGeneration;
  const fallback = () => {
    // Never fall back to the OS default voice (macOS speechSynthesis); use
    // quiet in-game pen foley when a recording is unavailable.
    if (generation === speechGeneration && !muted && speechVolume > 0) {
      sfx('pen_write', 0.14 * speechVolume);
    }
  };
  if (language !== 'ru') { fallback(); return false; }
  const pack = await voicePack();
  if (generation !== speechGeneration || muted) return false;
  let files = null;
  try {
    files = pack ? JSON.parse(pack.resolve(text, String(speaker))) : null;
  }
  catch { /* Invalid catalog or missing adapter falls back to pen foley. */ }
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
      const dry = voice.createGain(); dry.gain.value = profile.gain * speechVolume;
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
        else { stopCurrentSpeech(); drainSpeechQueue(); }
      };
      await audio.play();
      if (generation !== speechGeneration || muted) { audio.pause(); return false; }
      duckLoops(true);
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
  for (const name of THEMES) loops[name] = element(`./audio/${name}.opus`, name === 'labyrinth');
  for (const name of SFX) samples[name] = element(`./audio/${name}.opus`, false);
  if (lastScene !== null) scene(lastScene, lastMenuOpen, lastEffectsOnly, lastTheme);
  // V012: warm the pack cache during the gesture; startup already happened.
  void voicePack();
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
  } else applyLoops();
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

export function scene(mode, menuOpen, effectsOnly = false, theme = null) {
  lastTheme = theme;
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
  lastMixLevels = MIX[mode] ?? {};
  applyLoops();
}

// Keep music and ambience below speech.
let lastMixLevels = null;
let speechDucked = false;
function applyLoops() {
  if (!lastMixLevels) return;
  const duck = lastMenuOpen && lastScene !== 'menu' ? DUCK : 1;
  for (const [name, audio] of Object.entries(loops)) {
    const level = name === lastTheme ? (name === 'labyrinth' ? 0.26 : 0.4) : (lastMixLevels[name] ?? 0);
    audio.volume = level * duck * (speechDucked ? DUCK : 1);
    if (muted || lastEffectsOnly || !level) {
      if (!audio.paused) audio.pause();
    } else if (audio.paused && (audio.loop || !audio.ended)) audio.play().catch(() => {});
    if (!level && (name === 'walking' || THEMES.includes(name)) && audio.currentTime) audio.currentTime = 0;
  }
}
function duckLoops(on) {
  if (speechDucked === on) return;
  speechDucked = on;
  applyLoops();
}

export function defeatTail(ticketIndex) {
  const rate = [1, 0.94, 0.88, 0.82][ticketIndex];
  if (rate) sfx('floor_fall', 0.52, rate);
}

// A clock tick once a second while the last turn runs (loud, heavy mechanical tick).
export function ticking(on) {
  if (on && !muted && !tickTimer) tickTimer = setInterval(() => sfx('deadline_tick', 0.38), 1000);
  else if (!on && tickTimer) {
    clearInterval(tickTimer);
    tickTimer = 0;
  }
}
