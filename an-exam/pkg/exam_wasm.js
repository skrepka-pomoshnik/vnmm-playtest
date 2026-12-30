/* @ts-self-types="./exam_wasm.d.ts" */

/**
 * Presentation-only walker for the optional foyer study.
 */
export class InteriorWalk {
    static __wrap(ptr) {
        const obj = Object.create(InteriorWalk.prototype);
        obj.__wbg_ptr = ptr;
        InteriorWalkFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        InteriorWalkFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_interiorwalk_free(ptr, 0);
    }
    /**
     * @param {number} forward
     * @param {number} sideways
     * @param {number} dt
     */
    advance(forward, sideways, dt) {
        wasm.interiorwalk_advance(this.__wbg_ptr, forward, sideways, dt);
    }
    /**
     * @returns {Float32Array}
     */
    camera() {
        const ret = wasm.interiorwalk_camera(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @returns {InteriorWalk}
     */
    static doorstep() {
        const ret = wasm.interiorwalk_doorstep();
        return InteriorWalk.__wrap(ret);
    }
    /**
     * @returns {InteriorWalk}
     */
    static entrance() {
        const ret = wasm.interiorwalk_entrance();
        return InteriorWalk.__wrap(ret);
    }
    /**
     * @param {boolean} side
     * @returns {InteriorWalk}
     */
    static landing(side) {
        const ret = wasm.interiorwalk_landing(side);
        return InteriorWalk.__wrap(ret);
    }
    /**
     * @param {number} yaw
     * @param {number} pitch
     */
    look(yaw, pitch) {
        wasm.interiorwalk_look(this.__wbg_ptr, yaw, pitch);
    }
    /**
     * @returns {boolean}
     */
    near_exit() {
        const ret = wasm.interiorwalk_near_exit(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * The note is tucked into the east planter at the foot of the stairs.
     * @returns {boolean}
     */
    near_fern() {
        const ret = wasm.interiorwalk_near_fern(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @returns {boolean}
     */
    near_forward_exit() {
        const ret = wasm.interiorwalk_near_forward_exit(this.__wbg_ptr);
        return ret !== 0;
    }
    constructor() {
        const ret = wasm.interiorwalk_new();
        this.__wbg_ptr = ret;
        InteriorWalkFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * The prompt and the interaction must resolve the same physical door.
     * @param {boolean} branch_open
     * @returns {string}
     */
    route(branch_open) {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.interiorwalk_route(this.__wbg_ptr, branch_open);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * One-shot location cues, selected by the Rust presentation walker.
     * @returns {number}
     */
    take_sounds() {
        const ret = wasm.interiorwalk_take_sounds(this.__wbg_ptr);
        return ret;
    }
}
if (Symbol.dispose) InteriorWalk.prototype[Symbol.dispose] = InteriorWalk.prototype.free;

/**
 * The title, pause and settings menus. State lives here; the host forwards
 * input and carries out the returned effect.
 */
export class MenuSession {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        MenuSessionFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_menusession_free(ptr, 0);
    }
    /**
     * @returns {string}
     */
    back() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.menusession_back(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @param {number} column
     * @param {number} row
     * @param {number} columns
     * @param {number} rows
     * @returns {string}
     */
    click(column, row, columns, rows) {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.menusession_click(this.__wbg_ptr, column, row, columns, rows);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @param {string} code
     * @returns {boolean}
     */
    handles(code) {
        const ptr0 = passStringToWasm0(code, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.menusession_handles(this.__wbg_ptr, ptr0, len0);
        return ret !== 0;
    }
    /**
     * @param {number} column
     * @param {number} row
     * @param {number} columns
     * @param {number} rows
     * @returns {boolean}
     */
    hover(column, row, columns, rows) {
        const ret = wasm.menusession_hover(this.__wbg_ptr, column, row, columns, rows);
        return ret !== 0;
    }
    /**
     * @param {number} columns
     * @param {number} rows
     * @returns {Uint32Array}
     */
    hud(columns, rows) {
        const ret = wasm.menusession_hud(this.__wbg_ptr, columns, rows);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {string} code
     * @returns {string}
     */
    key(code) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ptr0 = passStringToWasm0(code, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            const ret = wasm.menusession_key(this.__wbg_ptr, ptr0, len0);
            deferred2_0 = ret[0];
            deferred2_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * @param {string} lang
     * @param {boolean} braille
     */
    constructor(lang, braille) {
        const ptr0 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.menusession_new(ptr0, len0, braille);
        this.__wbg_ptr = ret;
        MenuSessionFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * `"main"`, `"pause"`, `"settings"`; opens that screen.
     * @param {string} screen
     */
    open(screen) {
        const ptr0 = passStringToWasm0(screen, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.menusession_open(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * Whether the pointer is over an item (for the hand cursor).
     * @param {number} column
     * @param {number} row
     * @param {number} columns
     * @param {number} rows
     * @returns {boolean}
     */
    over_item(column, row, columns, rows) {
        const ret = wasm.menusession_over_item(this.__wbg_ptr, column, row, columns, rows);
        return ret !== 0;
    }
    /**
     * Whether a game runs behind the menu (it then draws centered, with a backdrop).
     * @param {boolean} paused
     */
    set_paused(paused) {
        wasm.menusession_set_paused(this.__wbg_ptr, paused);
    }
    /**
     * Keeps the menu's idea of language and display in step with the host.
     * Host boundary mirrors the eight synced settings fields one-to-one.
     * @param {string} lang
     * @param {boolean} braille
     * @param {boolean} sound
     * @param {number} resolution
     * @param {number} quality
     * @param {boolean} reduced_motion
     * @param {number} speech_volume
     * @param {number} voice_pack_state
     */
    sync(lang, braille, sound, resolution, quality, reduced_motion, speech_volume, voice_pack_state) {
        const ptr0 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.menusession_sync(this.__wbg_ptr, ptr0, len0, braille, sound, resolution, quality, reduced_motion, speech_volume, voice_pack_state);
    }
}
if (Symbol.dispose) MenuSession.prototype[Symbol.dispose] = MenuSession.prototype.free;

/**
 * Holds presentation reactions while accepted game actions continue normally.
 */
export class ReactionSession {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        ReactionSessionFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_reactionsession_free(ptr, 0);
    }
    advance() {
        wasm.reactionsession_advance(this.__wbg_ptr);
    }
    clear() {
        wasm.reactionsession_clear(this.__wbg_ptr);
    }
    /**
     * @returns {string}
     */
    current() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.reactionsession_current(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {number}
     */
    len() {
        const ret = wasm.reactionsession_len(this.__wbg_ptr);
        return ret >>> 0;
    }
    constructor() {
        const ret = wasm.reactionsession_new();
        this.__wbg_ptr = ret;
        ReactionSessionFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @param {string} events_json
     * @param {number} ticket
     * @returns {boolean}
     */
    push(events_json, ticket) {
        const ptr0 = passStringToWasm0(events_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.reactionsession_push(this.__wbg_ptr, ptr0, len0, ticket);
        return ret !== 0;
    }
}
if (Symbol.dispose) ReactionSession.prototype[Symbol.dispose] = ReactionSession.prototype.free;

/**
 * The open aisle runs around the candidate end of the table, with a row of desks on each side.
 */
export class RoomWalk {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        RoomWalkFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_roomwalk_free(ptr, 0);
    }
    /**
     * @param {number} side
     * @param {number} forward
     * @param {number} dt
     */
    advance(side, forward, dt) {
        wasm.roomwalk_advance(this.__wbg_ptr, side, forward, dt);
    }
    /**
     * @returns {Float32Array}
     */
    camera() {
        const ret = wasm.roomwalk_camera(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    constructor() {
        const ret = wasm.roomwalk_new();
        this.__wbg_ptr = ret;
        RoomWalkFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @returns {number}
     */
    spot() {
        const ret = wasm.roomwalk_spot(this.__wbg_ptr);
        return ret >>> 0;
    }
}
if (Symbol.dispose) RoomWalk.prototype[Symbol.dispose] = RoomWalk.prototype.free;

/**
 * Parsed once by the host; native and browser use the same Rust voice plan.
 */
export class VoiceCatalog {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        VoiceCatalogFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_voicecatalog_free(ptr, 0);
    }
    /**
     * @param {string} manifest
     */
    constructor(manifest) {
        const ptr0 = passStringToWasm0(manifest, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.voicecatalog_new(ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        this.__wbg_ptr = ret[0];
        VoiceCatalogFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @param {string} text
     * @param {string} speaker
     * @returns {string}
     */
    resolve(text, speaker) {
        let deferred3_0;
        let deferred3_1;
        try {
            const ptr0 = passStringToWasm0(text, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            const ptr1 = passStringToWasm0(speaker, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len1 = WASM_VECTOR_LEN;
            const ret = wasm.voicecatalog_resolve(this.__wbg_ptr, ptr0, len0, ptr1, len1);
            deferred3_0 = ret[0];
            deferred3_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
        }
    }
}
if (Symbol.dispose) VoiceCatalog.prototype[Symbol.dispose] = VoiceCatalog.prototype.free;

/**
 * First-person hallway walk. Held in WASM memory across frames (opaque to
 * JS): Rust steps the fixed walker; the browser reads its pose for Ludus
 * rendering. `step` also retains the terminal text preview. The walk is
 * presentation, not rules — it is restartable and never persisted.
 */
export class WalkSession {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        WalkSessionFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_walksession_free(ptr, 0);
    }
    /**
     * Move without producing the legacy terminal frame. The browser renders
     * the resulting pose through Ludus's 3D scene instead.
     * @param {number} advance
     * @param {number} turn
     * @param {number} dt
     * @returns {string}
     */
    advance(advance, turn, dt) {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.walksession_advance(this.__wbg_ptr, advance, turn, dt);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {boolean}
     */
    done() {
        const ret = wasm.walksession_done(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Follow the authored hallway route at a fixed simulation speed.
     * @param {number} dt
     * @returns {string}
     */
    guided_step(dt) {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.walksession_guided_step(this.__wbg_ptr, dt);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Rotate the first-person view without moving, for pointer look input.
     * @param {number} radians
     * @returns {string}
     */
    look(radians) {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.walksession_look(this.__wbg_ptr, radians);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    constructor() {
        const ret = wasm.walksession_new();
        this.__wbg_ptr = ret;
        WalkSessionFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Stand at scene (`x`, `z`) facing `heading`.
     * @param {number} x
     * @param {number} z
     * @param {number} heading
     */
    place(x, z, heading) {
        wasm.walksession_place(this.__wbg_ptr, x, z, heading);
    }
    /**
     * Current pose in scene coordinates (the walk grid starts `EXTRA`
     * behind the exam-room frame): `[x, z, heading]`.
     * @returns {string}
     */
    pose() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.walksession_pose(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @param {string} code
     */
    set_lang(code) {
        const ptr0 = passStringToWasm0(code, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.walksession_set_lang(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * Advance the walk and return the new frame. dt is clamped: hitches
     * must not tunnel through walls.
     * @param {number} advance
     * @param {number} turn
     * @param {number} dt
     * @param {number} width
     * @param {number} height
     * @returns {string}
     */
    step(advance, turn, dt, width, height) {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.walksession_step(this.__wbg_ptr, advance, turn, dt, width, height);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Drain accumulated walk events as a JSON array; empty array when quiet.
     * @returns {string}
     */
    take_events() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.walksession_take_events(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Opens the exam corridor and seals the hallway's own door (after exam I).
     */
    unlock_branch() {
        wasm.walksession_unlock_branch(this.__wbg_ptr);
    }
}
if (Symbol.dispose) WalkSession.prototype[Symbol.dispose] = WalkSession.prototype.free;

/**
 * Shared native/browser room-acoustics description; no audio is rendered here.
 * @returns {string}
 */
export function acoustic_config() {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.acoustic_config();
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * Pure presentation schedule; the browser only timestamps these Rust cues.
 * @param {string} events_json
 * @param {number} turns_left
 * @param {boolean} rejected
 * @param {boolean} reduced_motion
 * @returns {string}
 */
export function ambient_cues(events_json, turns_left, rejected, reduced_motion) {
    let deferred2_0;
    let deferred2_1;
    try {
        const ptr0 = passStringToWasm0(events_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.ambient_cues(ptr0, len0, turns_left, rejected, reduced_motion);
        deferred2_0 = ret[0];
        deferred2_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
    }
}

/**
 * @param {number} columns
 * @param {number} rows
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
export function archive_choice(columns, rows, x, y) {
    const ret = wasm.archive_choice(columns, rows, x, y);
    return ret;
}

/**
 * The same numbered derivation shown by the terminal.
 * @param {string} lang
 * @returns {string}
 */
export function blackboard_lines(lang) {
    let deferred2_0;
    let deferred2_1;
    try {
        const ptr0 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.blackboard_lines(ptr0, len0);
        deferred2_0 = ret[0];
        deferred2_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
    }
}

/**
 * Write and erase a regressed proof note; the last pass remains as faint chalk.
 * @param {number} remaining
 * @param {number} required
 * @param {number} lane
 * @param {number} write_progress
 * @param {number} erase_progress
 * @returns {Float32Array}
 */
export function board_chalk_erase_poses(remaining, required, lane, write_progress, erase_progress) {
    const ret = wasm.board_chalk_erase_poses(remaining, required, lane, write_progress, erase_progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Stroke the lane's current `remaining/required` Rigor on the blackboard.
 * @param {number} remaining
 * @param {number} required
 * @param {number} lane
 * @param {number} progress
 * @returns {Float32Array}
 */
export function board_chalk_poses(remaining, required, lane, progress) {
    const ret = wasm.board_chalk_poses(remaining, required, lane, progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * The chalk of this ticket sliding back into the board as it is wiped
 * (`wipe` 0..=1).
 * @param {number} ticket
 * @param {number} wipe
 * @returns {Float32Array}
 */
export function chalk_wipe_poses(ticket, wipe) {
    const ret = wasm.chalk_wipe_poses(ticket, wipe);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Wall-clock hands for the game time in minutes since midnight.
 * @param {number} minutes
 * @returns {Float32Array}
 */
export function clock_poses(minutes) {
    const ret = wasm.clock_poses(minutes);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Hallway HUD cells.
 * @returns {string}
 */
export function coin_speech() {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.coin_speech();
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * @param {number} stage
 * @returns {string}
 */
export function coin_speech_step(stage) {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.coin_speech_step(stage);
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * Four shadow silhouettes from the three State Commission professors during Examination IV's lighting change.
 * @param {number} age
 * @returns {Float32Array}
 */
export function commission_shadow_poses(age) {
    const ret = wasm.commission_shadow_poses(age);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Lower the existing seated camera as the floor drops away.
 * @param {Float32Array} camera
 * @param {number} progress
 * @returns {Float32Array}
 */
export function defeat_camera(camera, progress) {
    const ptr0 = passArrayF32ToWasm0(camera, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.defeat_camera(ptr0, len0, progress);
    var v2 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * During the formalist's defeat the falling view turns toward the repeated doorway.
 * @param {Float32Array} camera
 * @param {number} progress
 * @param {number} ticket
 * @returns {Float32Array}
 */
export function defeat_camera_for_ticket(camera, progress, ticket) {
    const ptr0 = passArrayF32ToWasm0(camera, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.defeat_camera_for_ticket(ptr0, len0, progress, ticket);
    var v2 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * Examiner idle motion and stamp gesture poses (`t` seconds, `stamp` 0..=1).
 * Floor pieces in the presentation-only defeat sequence.
 * @param {number} progress
 * @returns {Float32Array}
 */
export function defeat_floor_poses(progress) {
    const ret = wasm.defeat_floor_poses(progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @param {number} progress
 * @returns {Float32Array}
 */
export function defeat_furniture_poses(progress) {
    const ret = wasm.defeat_furniture_poses(progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * The player's silent final appeal, before the defeat presentation.
 * @param {string} save_json
 * @param {string} lang
 * @param {number} columns
 * @param {number} rows
 * @returns {Uint32Array}
 */
export function defeat_hud(save_json, lang, columns, rows) {
    const ptr0 = passStringToWasm0(save_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ret = wasm.defeat_hud(ptr0, len0, ptr1, len1, columns, rows);
    var v3 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v3;
}

/**
 * @param {number} ticket
 * @param {number} progress
 * @returns {Float32Array}
 */
export function defeat_scene_poses(ticket, progress) {
    const ret = wasm.defeat_scene_poses(ticket, progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @param {Float32Array} poses
 * @param {number} progress
 * @returns {Float32Array}
 */
export function defeat_shift_poses(poses, progress) {
    const ptr0 = passArrayF32ToWasm0(poses, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.defeat_shift_poses(ptr0, len0, progress);
    var v2 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * @param {number} ticket
 * @param {number} progress
 * @returns {Float32Array}
 */
export function defeat_table_poses(ticket, progress) {
    const ret = wasm.defeat_table_poses(ticket, progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @param {number} ticket
 * @param {number} progress
 * @returns {Float32Array}
 */
export function defeat_trace_poses(ticket, progress) {
    const ret = wasm.defeat_trace_poses(ticket, progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @param {string} save_json
 * @param {string} action_json
 * @returns {string}
 */
export function dispatch(save_json, action_json) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(save_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(action_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.dispatch(ptr0, len0, ptr1, len1);
        deferred3_0 = ret[0];
        deferred3_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * Display-only increase in fatigue; the underlying game keeps its exact units.
 * @param {number} before
 * @param {number} after
 * @param {number} maximum
 * @returns {number}
 */
export function displayed_fatigue_increase(before, after, maximum) {
    const ret = wasm.displayed_fatigue_increase(before, after, maximum);
    return ret;
}

/**
 * Project a physical sheet into the text grid.
 * @param {Float32Array} camera
 * @param {number} aspect
 * @param {string} surface
 * @param {number} columns
 * @param {number} rows
 * @returns {Int32Array}
 */
export function document_sheet_cells(camera, aspect, surface, columns, rows) {
    const ptr0 = passArrayF32ToWasm0(camera, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(surface, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ret = wasm.document_sheet_cells(ptr0, len0, aspect, ptr1, len1, columns, rows);
    var v3 = getArrayI32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v3;
}

/**
 * Door choreography at `elapsed` seconds: JSON `{back, angle, done}`.
 * @param {number} elapsed
 * @returns {string}
 */
export function door_beat(elapsed) {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.door_beat(elapsed);
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * Leaf poses for the opening angle: flat `[id, x, y, z, yaw]` per part.
 * @param {number} angle
 * @returns {Float32Array}
 */
export function door_poses(angle) {
    const ret = wasm.door_poses(angle);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * The ticket whose door is in front of a walker at scene (`x`, `z`), or -1.
 * 0 is the hallway's own exam door, 1.. the corridor doors.
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
export function door_ticket_at(x, z) {
    const ret = wasm.door_ticket_at(x, z);
    return ret;
}

/**
 * Duel v2 argument slips + clash card poses (D101/D102). `mask` bit per
 * lane marks a standing argument; clash progress <0 hides the response card.
 * @param {number} mask
 * @param {number} clash_lane
 * @param {number} clash_progress
 * @param {number} place_lane
 * @param {number} place_progress
 * @param {number} branches_mask
 * @returns {Float32Array}
 */
export function duel_poses(mask, clash_lane, clash_progress, place_lane, place_progress, branches_mask) {
    const ret = wasm.duel_poses(mask, clash_lane, clash_progress, place_lane, place_progress, branches_mask);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Chalk dust over board `lane` at `progress` 0..=1 (outside that range: hidden).
 * @param {number} progress
 * @param {number} lane
 * @returns {Float32Array}
 */
export function dust_poses(progress, lane) {
    const ret = wasm.dust_poses(progress, lane);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Subject or skip line on the corridor elective slip.
 * @param {number} columns
 * @param {number} rows
 * @param {number} column
 * @param {number} row
 * @returns {number}
 */
export function elective_target(columns, rows, column, row) {
    const ret = wasm.elective_target(columns, rows, column, row);
    return ret;
}

/**
 * @param {string} view_json
 * @param {string} lang
 * @returns {string}
 */
export function ending_json(view_json, lang) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(view_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.ending_json(ptr0, len0, ptr1, len1);
        deferred3_0 = ret[0];
        deferred3_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * The glazed entrance leaves swung open by `angle` radians.
 * @param {number} angle
 * @returns {Float32Array}
 */
export function entrance_door_poses(angle) {
    const ret = wasm.entrance_door_poses(angle);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @returns {Uint8Array}
 */
export function entrance_scene_packet() {
    const ret = wasm.entrance_scene_packet();
    if (ret[3]) {
        throw takeFromExternrefTable0(ret[2]);
    }
    var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
    return v1;
}

/**
 * Presentation poses for the breeze over the entrance: swaying foliage and drifting leaves.
 * @param {number} seconds
 * @param {boolean} reduced_motion
 * @returns {Float32Array}
 */
export function entrance_wind_poses(seconds, reduced_motion) {
    const ret = wasm.entrance_wind_poses(seconds, reduced_motion);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Seated exam camera (`entry` < 0 means no door-to-seat blend): `[eye3, target3, fov]`.
 * @param {number} aspect
 * @param {number} yaw
 * @param {number} pitch
 * @param {number} entry
 * @param {number} glance
 * @param {number} lane
 * @returns {Float32Array}
 */
export function exam_camera(aspect, yaw, pitch, entry, glance, lane) {
    const ret = wasm.exam_camera(aspect, yaw, pitch, entry, glance, lane);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Seated exam camera with a bounded presentation-only translation vector.
 * @param {number} aspect
 * @param {number} yaw
 * @param {number} pitch
 * @param {number} entry
 * @param {number} glance
 * @param {number} lane
 * @param {Float32Array} sway
 * @returns {Float32Array}
 */
export function exam_camera_with_sway(aspect, yaw, pitch, entry, glance, lane, sway) {
    const ptr0 = passArrayF32ToWasm0(sway, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.exam_camera_with_sway(aspect, yaw, pitch, entry, glance, lane, ptr0, len0);
    var v2 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * Exam HUD cells, `columns * rows * 3` values.
 * @param {string} view_json
 * @param {string} input_json
 * @returns {Uint32Array}
 */
export function exam_hud(view_json, input_json) {
    const ptr0 = passStringToWasm0(view_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(input_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ret = wasm.exam_hud(ptr0, len0, ptr1, len1);
    var v3 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v3;
}

/**
 * Short inspect detail for the HUD cell `(column, row)` (W015): Rust
 * computes the text from the view; the host only displays it.
 * @param {string} view_json
 * @param {string} input_json
 * @param {number} column
 * @param {number} row
 * @returns {string}
 */
export function exam_inspect(view_json, input_json, column, row) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(view_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(input_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.exam_inspect(ptr0, len0, ptr1, len1, column, row);
        deferred3_0 = ret[0];
        deferred3_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * Object poses for the exam room: `[selected_object, 22-float record ...]`.
 * Empty on bad input (the host keeps the previous frame).
 * @param {string} view_json
 * @param {string} input_json
 * @returns {Float32Array}
 */
export function exam_poses(view_json, input_json) {
    const ptr0 = passStringToWasm0(view_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(input_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ret = wasm.exam_poses(ptr0, len0, ptr1, len1);
    var v3 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v3;
}

/**
 * Subtle room changes derived from saved state, without advancing game RNG.
 * @param {string} save_json
 * @returns {Float32Array}
 */
export function exam_reality_poses(save_json) {
    const ptr0 = passStringToWasm0(save_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.exam_reality_poses(ptr0, len0);
    if (ret[3]) {
        throw takeFromExternrefTable0(ret[2]);
    }
    var v2 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * What HUD cell `(column, row)` is over: `{kind, index|id}` or `null`.
 * @param {string} view_json
 * @param {string} input_json
 * @param {number} column
 * @param {number} row
 * @returns {string}
 */
export function exam_target(view_json, input_json, column, row) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(view_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(input_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.exam_target(ptr0, len0, ptr1, len1, column, row);
        deferred3_0 = ret[0];
        deferred3_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * Animate existing examiner forearms over a previously computed pose packet.
 * @param {Float32Array} base
 * @param {number} ticket
 * @param {number} progress
 * @returns {Float32Array}
 */
export function examiner_intervention_poses(base, ticket, progress) {
    const ptr0 = passArrayF32ToWasm0(base, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.examiner_intervention_poses(ptr0, len0, ticket, progress);
    var v2 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * 0 stern .. 1 kind for a ticket's examiner (face and voice).
 * @param {number} ticket_index
 * @returns {number}
 */
export function examiner_kindness(ticket_index) {
    const ret = wasm.examiner_kindness(ticket_index);
    return ret;
}

/**
 * What the examiner says now (tutor line or reaction), `""` for silence.
 * @param {string} view_json
 * @param {string} input_json
 * @returns {string}
 */
export function examiner_line(view_json, input_json) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(view_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(input_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.examiner_line(ptr0, len0, ptr1, len1);
        deferred3_0 = ret[0];
        deferred3_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * `turn` runs 0..=1 as the examiner turns from the board to the candidate;
 * `glance` runs 0..=1 as they check the clock; `write` runs 0..=1 as their
 * hand writes the answer into the record.
 * @param {number} t
 * @param {number} stamp
 * @param {number} kindness
 * @param {number} ticket
 * @param {number} turn
 * @param {number} glance
 * @param {number} write
 * @returns {Float32Array}
 */
export function examiner_poses(t, stamp, kindness, ticket, turn, glance, write) {
    const ret = wasm.examiner_poses(t, stamp, kindness, ticket, turn, glance, write);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Examiner pose including speech articulation. `controls` contains stamp,
 * kindness, turn, glance, writing and speech intensity, in that order.
 * @param {number} t
 * @param {number} ticket
 * @param {Float32Array} controls
 * @returns {Float32Array}
 */
export function examiner_talking_poses(t, ticket, controls) {
    const ptr0 = passArrayF32ToWasm0(controls, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.examiner_talking_poses(t, ticket, ptr0, len0);
    var v2 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * Whether the camera faces the nearby night presence.
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @returns {boolean}
 */
export function facing_night_presence(x, z, heading) {
    const ret = wasm.facing_night_presence(x, z, heading);
    return ret !== 0;
}

/**
 * Whether the night presence can see a camera facing it after the last bell.
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @param {boolean} advanced
 * @returns {boolean}
 */
export function facing_night_presence_advanced(x, z, heading, advanced) {
    const ret = wasm.facing_night_presence_advanced(x, z, heading, advanced);
    return ret !== 0;
}

/**
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @param {boolean} advanced
 * @param {boolean} approached
 * @returns {boolean}
 */
export function facing_night_presence_at(x, z, heading, advanced, approached) {
    const ret = wasm.facing_night_presence_at(x, z, heading, advanced, approached);
    return ret !== 0;
}

/**
 * Presentation timing and speech priority for accepted events.
 * @param {string} events_json
 * @returns {string}
 */
export function feedback_schedule(events_json) {
    let deferred2_0;
    let deferred2_1;
    try {
        const ptr0 = passStringToWasm0(events_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.feedback_schedule(ptr0, len0);
        deferred2_0 = ret[0];
        deferred2_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
    }
}

/**
 * @param {string} json
 * @param {number} cols
 * @param {number} rows
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
export function field_hit(json, cols, rows, x, y) {
    const ptr0 = passStringToWasm0(json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.field_hit(ptr0, len0, cols, rows, x, y);
    return ret;
}

/**
 * @param {string} json
 * @param {number} cols
 * @param {number} rows
 * @returns {Uint32Array}
 */
export function field_hud(json, cols, rows) {
    const ptr0 = passStringToWasm0(json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.field_hud(ptr0, len0, cols, rows);
    var v2 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * Presentation-only exam-room fluorescent flicker (`cue_age` < 0 disables event cue).
 * @param {number} time_seconds
 * @param {number} cue_age
 * @param {number} cue_strength
 * @returns {Float32Array}
 */
export function fluorescent_poses(time_seconds, cue_age, cue_strength) {
    const ret = wasm.fluorescent_poses(time_seconds, cue_age, cue_strength);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * The gradebook camera starts at the actual seated camera and moves continuously.
 * @param {Float32Array} base
 * @param {number} aspect
 * @param {number} progress
 * @returns {Float32Array}
 */
export function gradebook_camera(base, aspect, progress) {
    const ptr0 = passArrayF32ToWasm0(base, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.gradebook_camera(ptr0, len0, aspect, progress);
    var v2 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * Project the actual recorded grade onto the open book, with no interactive controls.
 * @param {Float32Array} camera
 * @param {number} aspect
 * @param {number} grade
 * @param {string} lang
 * @param {number} progress
 * @param {number} columns
 * @param {number} rows
 * @returns {Uint32Array}
 */
export function gradebook_hud(camera, aspect, grade, lang, progress, columns, rows) {
    const ptr0 = passArrayF32ToWasm0(camera, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ret = wasm.gradebook_hud(ptr0, len0, aspect, grade, ptr1, len1, progress, columns, rows);
    var v3 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v3;
}

/**
 * Presentation-only cover motion for the result gradebook.
 * @param {number} progress
 * @returns {Float32Array}
 */
export function gradebook_poses(progress) {
    const ret = wasm.gradebook_poses(progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @param {number} seconds
 * @returns {Float32Array}
 */
export function graduation_poses(seconds) {
    const ret = wasm.graduation_poses(seconds);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Optional visual study of the institute foyer. The campaign uses its
 * existing scenes and rules; this packet is a menu-only experiment.
 * @returns {Uint8Array}
 */
export function graduation_scene_packet() {
    const ret = wasm.graduation_scene_packet();
    if (ret[3]) {
        throw takeFromExternrefTable0(ret[2]);
    }
    var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
    return v1;
}

/**
 * Versioned renderer scene packet for the default browser graphics view,
 * lit for the local `hour` (0..24).
 * The packet contains presentation geometry only; live card state is applied
 * by the browser from `view_json` and still dispatches through `step`.
 * @param {number} hour
 * @param {number} ticket
 * @returns {Uint8Array}
 */
export function graphics_scene_packet(hour, ticket) {
    const ret = wasm.graphics_scene_packet(hour, ticket);
    if (ret[3]) {
        throw takeFromExternrefTable0(ret[2]);
    }
    var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
    return v1;
}

/**
 * First-person hallway camera from a walker pose: `[eye3, target3, fov]`.
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @param {number} pitch
 * @param {number} prep
 * @returns {Float32Array}
 */
export function hallway_camera(x, z, heading, pitch, prep) {
    const ret = wasm.hallway_camera(x, z, heading, pitch, prep);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * A presentation-only dialogue node; the authoritative choice remains in core.
 * @param {string} kind
 * @param {number} stage
 * @param {string} lang
 * @param {boolean} touch
 * @returns {string}
 */
export function hallway_conversation(kind, stage, lang, touch) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(kind, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.hallway_conversation(ptr0, len0, stage, ptr1, len1, touch);
        deferred3_0 = ret[0];
        deferred3_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * @param {string} kind
 * @param {number} stage
 * @param {string} lang
 * @param {boolean} touch
 * @param {number} prior_failures
 * @returns {string}
 */
export function hallway_conversation_for_attempt(kind, stage, lang, touch, prior_failures) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(kind, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.hallway_conversation_for_attempt(ptr0, len0, stage, ptr1, len1, touch, prior_failures);
        deferred3_0 = ret[0];
        deferred3_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * Hallway HUD cells.
 * @param {string} input_json
 * @returns {Uint32Array}
 */
export function hallway_hud(input_json) {
    const ptr0 = passStringToWasm0(input_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.hallway_hud(ptr0, len0);
    var v2 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * @param {number} id
 * @returns {string}
 */
export function hallway_object_target(id) {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.hallway_object_target(id);
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * Deterministic distant passerby at the far wired-glass pane on return visits.
 * Negative age hides the figure; host timing does not affect game rules or RNG.
 * @param {number} age
 * @returns {Float32Array}
 */
export function hallway_passerby_poses(age) {
    const ret = wasm.hallway_passerby_poses(age);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @param {number} progress
 * @returns {Float32Array}
 */
export function hallway_reveal_poses(x, z, heading, progress) {
    const ret = wasm.hallway_reveal_poses(x, z, heading, progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Versioned Ludus scene packet for the opening hallway sequence.
 * @param {number} hour
 * @param {number} ticket
 * @returns {Uint8Array}
 */
export function hallway_scene_packet(hour, ticket) {
    const ret = wasm.hallway_scene_packet(hour, ticket);
    if (ret[3]) {
        throw takeFromExternrefTable0(ret[2]);
    }
    var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
    return v1;
}

/**
 * @param {number} hour
 * @param {number} ticket
 * @param {number} variation
 * @returns {Uint8Array}
 */
export function hallway_scene_packet_varied(hour, ticket, variation) {
    const ret = wasm.hallway_scene_packet_varied(hour, ticket, variation);
    if (ret[3]) {
        throw takeFromExternrefTable0(ret[2]);
    }
    var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
    return v1;
}

/**
 * Stable visual variation derived from the saved run seed, without drawing RNG.
 * @param {string} save_json
 * @returns {number}
 */
export function hallway_variation_key(save_json) {
    const ptr0 = passStringToWasm0(save_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.hallway_variation_key(ptr0, len0);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return ret[0] >>> 0;
}

/**
 * @param {number} progress
 * @returns {Float32Array}
 */
export function helper_door_poses(progress) {
    const ret = wasm.helper_door_poses(progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @returns {string}
 */
export function helper_speech() {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.helper_speech();
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * The leaf of a hub door (one per later ticket) swinging open by `angle`.
 * @param {number} door
 * @param {number} angle
 * @returns {Float32Array}
 */
export function hub_door_poses(door, angle) {
    const ret = wasm.hub_door_poses(door, angle);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Whether the walker is inside the repaired chalk circle.
 * @param {number} x
 * @param {number} z
 * @returns {boolean}
 */
export function inside_night_circle(x, z) {
    const ret = wasm.inside_night_circle(x, z);
    return ret !== 0;
}

/**
 * @param {number} seconds
 * @param {boolean} reduced_motion
 * @returns {string}
 */
export function interior_camera_at(seconds, reduced_motion) {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.interior_camera_at(seconds, reduced_motion);
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * The corridor door at the top of the foyer swung open by `angle` radians.
 * @param {number} angle
 * @returns {Float32Array}
 */
export function interior_door_poses(angle) {
    const ret = wasm.interior_door_poses(angle);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @param {string} lang
 * @param {number} columns
 * @param {number} rows
 * @param {boolean} touch
 * @returns {Uint32Array}
 */
export function interior_hud(lang, columns, rows, touch) {
    const ptr0 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.interior_hud(ptr0, len0, columns, rows, touch);
    var v2 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * @param {string} lang
 * @param {number} columns
 * @param {number} rows
 * @param {boolean} touch
 * @param {boolean} connected
 * @param {boolean} near_exit
 * @returns {Uint32Array}
 */
export function interior_hud_connected(lang, columns, rows, touch, connected, near_exit) {
    const ptr0 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.interior_hud_connected(ptr0, len0, columns, rows, touch, connected, near_exit);
    var v2 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * @returns {Uint8Array}
 */
export function interior_scene_packet() {
    const ret = wasm.interior_scene_packet();
    if (ret[3]) {
        throw takeFromExternrefTable0(ret[2]);
    }
    var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
    return v1;
}

/**
 * @param {number} lane
 * @param {number} progress
 * @returns {Float32Array}
 */
export function intervention_sleeve_poses(lane, progress) {
    const ret = wasm.intervention_sleeve_poses(lane, progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Opening-titles camera at `t` seconds: `[eye3, target3, fov, fade, done]`.
 * @param {number} t
 * @returns {Float32Array}
 */
export function intro_camera(t) {
    const ret = wasm.intro_camera(t);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Opening-titles caption cells.
 * @param {number} t
 * @param {number} columns
 * @param {number} rows
 * @param {string} lang
 * @returns {Uint32Array}
 */
export function intro_hud(t, columns, rows, lang) {
    const ptr0 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.intro_hud(t, columns, rows, ptr0, len0);
    var v2 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * Building poses of the opening titles at `t` seconds.
 * @param {number} t
 * @returns {Float32Array}
 */
export function intro_poses(t) {
    const ret = wasm.intro_poses(t);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Versioned Ludus scene packet for the opening titles.
 * @returns {Uint8Array}
 */
export function intro_scene_packet() {
    const ret = wasm.intro_scene_packet();
    if (ret[3]) {
        throw takeFromExternrefTable0(ret[2]);
    }
    var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
    return v1;
}

/**
 * @param {string} lang
 * @param {number} columns
 * @param {number} rows
 * @param {boolean} touch
 * @param {boolean} outside
 * @param {boolean} near_door
 * @param {boolean} show_controls
 * @returns {Uint32Array}
 */
export function journey_hud(lang, columns, rows, touch, outside, near_door, show_controls) {
    const ptr0 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.journey_hud(ptr0, len0, columns, rows, touch, outside, near_door, show_controls);
    var v2 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * @param {string} lang
 * @param {number} columns
 * @param {number} rows
 * @param {boolean} touch
 * @param {boolean} outside
 * @param {string} route
 * @param {boolean} show_controls
 * @returns {Uint32Array}
 */
export function journey_route_hud(lang, columns, rows, touch, outside, route, show_controls) {
    const ptr0 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(route, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ret = wasm.journey_route_hud(ptr0, len0, columns, rows, touch, outside, ptr1, len1, show_controls);
    var v3 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v3;
}

/**
 * Two enamel signs hung on rods at the current landing. The host retains
 * this pose during a turn so the signs leave the camera with the corridor.
 * @param {number} x
 * @param {number} z
 * @param {number} yaw
 * @param {number} aspect
 * @param {number} cols
 * @param {number} rows
 * @returns {Float32Array}
 */
export function landing_poses(x, z, yaw, aspect, cols, rows) {
    const ret = wasm.landing_poses(x, z, yaw, aspect, cols, rows);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @param {number} columns
 * @param {number} rows
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
export function leaf_target(columns, rows, x, y) {
    const ret = wasm.leaf_target(columns, rows, x, y);
    return ret;
}

/**
 * The menu camera, as JSON `{eye, target, fovY}` for the browser renderer.
 * @returns {string}
 */
export function menu_camera() {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.menu_camera();
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * The authored menu camera with optional, presentation-only handheld motion.
 * @param {number} seconds
 * @param {boolean} reduced_motion
 * @returns {string}
 */
export function menu_camera_at(seconds, reduced_motion) {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.menu_camera_at(seconds, reduced_motion);
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * The main-menu backdrop: a limestone institute, its terrace and two sphinxes.
 * @returns {Uint8Array}
 */
export function menu_scene_packet() {
    const ret = wasm.menu_scene_packet();
    if (ret[3]) {
        throw takeFromExternrefTable0(ret[2]);
    }
    var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
    return v1;
}

/**
 * Presentation poses for the Rust menu's eight wind-moved leaves.
 * @param {number} seconds
 * @param {boolean} reduced_motion
 * @returns {Float32Array}
 */
export function menu_wind_poses(seconds, reduced_motion) {
    const ret = wasm.menu_wind_poses(seconds, reduced_motion);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Is the walker close enough to read the timetable at the baobab?
 * @param {number} x
 * @param {number} z
 * @returns {boolean}
 */
export function near_baobab(x, z) {
    const ret = wasm.near_baobab(x, z);
    return ret !== 0;
}

/**
 * Closest unrepaired marked segment, or -1 when none is reachable.
 * @param {number} x
 * @param {number} z
 * @param {number} repaired
 * @returns {number}
 */
export function near_circle_segment(x, z, repaired) {
    const ret = wasm.near_circle_segment(x, z, repaired);
    return ret;
}

/**
 * @param {number} x
 * @param {number} z
 * @returns {boolean}
 */
export function near_foyer_door(x, z) {
    const ret = wasm.near_foyer_door(x, z);
    return ret !== 0;
}

/**
 * @param {number} x
 * @param {number} z
 * @returns {boolean}
 */
export function near_helper_door(x, z) {
    const ret = wasm.near_helper_door(x, z);
    return ret !== 0;
}

/**
 * @param {number} x
 * @param {number} z
 * @returns {boolean}
 */
export function near_honour_board(x, z) {
    const ret = wasm.near_honour_board(x, z);
    return ret !== 0;
}

/**
 * Whether the walker can reach the chalk beside the register cabinet.
 * @param {number} x
 * @param {number} z
 * @returns {boolean}
 */
export function near_night_chalk(x, z) {
    const ret = wasm.near_night_chalk(x, z);
    return ret !== 0;
}

/**
 * @param {number} x
 * @param {number} z
 * @returns {boolean}
 */
export function near_reading_notebook(x, z) {
    const ret = wasm.near_reading_notebook(x, z);
    return ret !== 0;
}

/**
 * Is the walker close enough to inspect the corridor register cabinet?
 * @param {number} x
 * @param {number} z
 * @returns {boolean}
 */
export function near_register_cabinet(x, z) {
    const ret = wasm.near_register_cabinet(x, z);
    return ret !== 0;
}

/**
 * @param {number} x
 * @param {number} z
 * @returns {boolean}
 */
export function near_waiting_student(x, z) {
    const ret = wasm.near_waiting_student(x, z);
    return ret !== 0;
}

/**
 * Is the walker near the recessed corridor window?
 * @param {number} x
 * @param {number} z
 * @returns {boolean}
 */
export function near_window_alcove(x, z) {
    const ret = wasm.near_window_alcove(x, z);
    return ret !== 0;
}

/**
 * @param {bigint} seed
 * @returns {string}
 */
export function new_game(seed) {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.new_game(seed);
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * A run that opens with the exam preparation (reading conspects).
 * @param {bigint} seed
 * @returns {string}
 */
export function new_prepared_game(seed) {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.new_prepared_game(seed);
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * @returns {number}
 */
export function night_circle_center_x() {
    const ret = wasm.night_circle_center_x();
    return ret;
}

/**
 * Current readable instruction for the night examination approach.
 * @param {string} lang
 * @param {boolean} touch
 * @param {number} bell
 * @param {boolean} inside
 * @param {boolean} lowered
 * @param {boolean} at_door
 * @param {boolean} ward_available
 * @returns {string}
 */
export function night_exam_instruction(lang, touch, bell, inside, lowered, at_door, ward_available) {
    let deferred2_0;
    let deferred2_1;
    try {
        const ptr0 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.night_exam_instruction(ptr0, len0, touch, bell, inside, lowered, at_door, ward_available);
        deferred2_0 = ret[0];
        deferred2_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
    }
}

/**
 * Presentation-only occupancy cue; `seen` is local to this corridor visit.
 * @param {number} ticket
 * @param {number} x
 * @param {number} z
 * @param {number} seen
 * @returns {number}
 */
export function night_occupancy_cue(ticket, x, z, seen) {
    const ret = wasm.night_occupancy_cue(ticket, x, z, seen);
    return ret;
}

/**
 * @param {boolean} advanced
 * @param {number} progress
 * @returns {Float32Array}
 */
export function night_presence_motion_poses(advanced, progress) {
    const ret = wasm.night_presence_motion_poses(advanced, progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Event-timed silhouette motion; callers may omit it for reduced motion.
 * @param {boolean} advanced
 * @param {number} progress
 * @param {boolean} approached
 * @returns {Float32Array}
 */
export function night_presence_motion_poses_at(advanced, progress, approached) {
    const ret = wasm.night_presence_motion_poses_at(advanced, progress, approached);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Presentation-only shadow size at the final bell.
 * @param {boolean} advanced
 * @returns {Float32Array}
 */
export function night_presence_poses(advanced) {
    const ret = wasm.night_presence_poses(advanced);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
export function night_scraping_level(x, z) {
    const ret = wasm.night_scraping_level(x, z);
    return ret;
}

/**
 * Presentation-only warning band by the Analysis door.
 * @param {number} x
 * @param {number} z
 * @param {boolean} approached
 * @returns {number}
 */
export function night_scraping_level_at(x, z, approached) {
    const ret = wasm.night_scraping_level_at(x, z, approached);
    return ret;
}

/**
 * Returns the selected card and move, -2 for empty notebook space, or -1 outside.
 * @param {number} columns
 * @param {number} rows
 * @param {string} cards_json
 * @param {number} selected
 * @param {boolean} editable
 * @param {number} column
 * @param {number} row
 * @returns {number}
 */
export function notebook_card_target(columns, rows, cards_json, selected, editable, column, row) {
    const ptr0 = passStringToWasm0(cards_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.notebook_card_target(columns, rows, ptr0, len0, selected, editable, column, row);
    return ret;
}

/**
 * @param {number} columns
 * @param {number} rows
 * @param {number} x
 * @param {number} y
 * @param {boolean} readings
 * @returns {number}
 */
export function notebook_surface(columns, rows, x, y, readings) {
    const ret = wasm.notebook_surface(columns, rows, x, y, readings);
    return ret;
}

/**
 * One drag, two ordinary replay actions. Only publish the completed branch.
 * @param {string} save_json
 * @param {string} take
 * @param {string} file
 * @returns {string}
 */
export function notebook_swap(save_json, take, file) {
    let deferred4_0;
    let deferred4_1;
    try {
        const ptr0 = passStringToWasm0(save_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(take, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passStringToWasm0(file, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.notebook_swap(ptr0, len0, ptr1, len1, ptr2, len2);
        deferred4_0 = ret[0];
        deferred4_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
    }
}

/**
 * Returns index * 3 + direction + 1, or -1 for empty space.
 * @param {number} columns
 * @param {number} rows
 * @param {number} count
 * @param {number} selected
 * @param {number} column
 * @param {number} row
 * @returns {number}
 */
export function notebook_target(columns, rows, count, selected, column, row) {
    const ret = wasm.notebook_target(columns, rows, count, selected, column, row);
    return ret;
}

/**
 * Stable paper material, generated once and cached by the browser adapter.
 * @returns {Uint8Array}
 */
export function paper_texture() {
    const ret = wasm.paper_texture();
    var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
    return v1;
}

/**
 * @returns {string}
 */
export function pavel_speech() {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.pavel_speech();
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * The Russian spoken line for a particular turn; the player's turn is silent.
 * @param {number} stage
 * @returns {string}
 */
export function pavel_speech_step(stage) {
    let deferred1_0;
    let deferred1_1;
    try {
        const ret = wasm.pavel_speech_step(stage);
        deferred1_0 = ret[0];
        deferred1_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
    }
}

/**
 * Red-pencil strike over answer sheet `lane` after a rejected exam action
 * (`progress` 0..=1; lanes above 2 use the last sheet).
 * @param {number} progress
 * @param {number} lane
 * @returns {Float32Array}
 */
export function pencil_strike_poses(progress, lane) {
    const ret = wasm.pencil_strike_poses(progress, lane);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * The conspect's turning page (`turn` 0..=1) in the hallway scene.
 * @param {number} turn
 * @returns {Float32Array}
 */
export function prep_page_poses(turn) {
    const ret = wasm.prep_page_poses(turn);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Which preparation page (`0..count`) or the skip button (`count`) is at a
 * HUD cell, or -1.
 * @param {number} columns
 * @param {number} rows
 * @param {number} count
 * @param {number} column
 * @param {number} row
 * @returns {number}
 */
export function prep_target(columns, rows, count, column, row) {
    const ret = wasm.prep_target(columns, rows, count, column, row);
    return ret;
}

/**
 * Hit-test the projected preparation book using the actual view aspect.
 * @param {number} columns
 * @param {number} rows
 * @param {number} count
 * @param {number} aspect
 * @param {number} column
 * @param {number} row
 * @returns {number}
 */
export function prep_target_aspect(columns, rows, count, aspect, column, row) {
    const ret = wasm.prep_target_aspect(columns, rows, count, aspect, column, row);
    return ret;
}

/**
 * Dry run of playing a hand card: JSON `CardPreview`, or `null`.
 * @param {string} save_json
 * @param {bigint} instance_id
 * @returns {string}
 */
export function preview_card(save_json, instance_id) {
    let deferred2_0;
    let deferred2_1;
    try {
        const ptr0 = passStringToWasm0(save_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.preview_card(ptr0, len0, instance_id);
        deferred2_0 = ret[0];
        deferred2_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
    }
}

/**
 * Dry-run the reply buttons together, loading the run only once.
 * @param {string} save_json
 * @param {string} actions_json
 * @returns {string}
 */
export function preview_replies(save_json, actions_json) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(save_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(actions_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.preview_replies(ptr0, len0, ptr1, len1);
        deferred3_0 = ret[0];
        deferred3_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * The examiner's one-line reaction to an accepted action's events.
 * `ticket_index` picks the examiner's voice.
 * @param {string} events_json
 * @param {string} lang
 * @param {number} ticket_index
 * @returns {string}
 */
export function reaction_text(events_json, lang, ticket_index) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(events_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.reaction_text(ptr0, len0, ptr1, len1, ticket_index);
        deferred3_0 = ret[0];
        deferred3_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * Visual-only zoom toward a real corridor reading surface.
 * @param {Float32Array} base
 * @param {number} aspect
 * @param {string} surface
 * @param {number} progress
 * @returns {Float32Array}
 */
export function reading_camera(base, aspect, surface, progress) {
    const ptr0 = passArrayF32ToWasm0(base, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passStringToWasm0(surface, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len1 = WASM_VECTOR_LEN;
    const ret = wasm.reading_camera(ptr0, len0, aspect, ptr1, len1, progress);
    var v3 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v3;
}

/**
 * @param {number} lane
 * @param {number} progress
 * @returns {Float32Array}
 */
export function red_ink_flecks(lane, progress) {
    const ret = wasm.red_ink_flecks(lane, progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Write an event-driven red mark on the selected answer sheet.
 * @param {number} lane
 * @param {number} kind
 * @param {number} progress
 * @returns {Float32Array}
 */
export function red_mark_poses(lane, kind, progress) {
    const ret = wasm.red_mark_poses(lane, kind, progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @param {number} t
 * @param {number} age
 * @returns {Float32Array}
 */
export function register_hand_poses(t, age) {
    const ret = wasm.register_hand_poses(t, age);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Present the returned register's inspection independently of game state.
 * @param {number} progress
 * @param {number} age
 * @returns {Float32Array}
 */
export function register_interaction_poses(progress, age) {
    const ret = wasm.register_interaction_poses(progress, age);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @param {number} progress
 * @param {number} flip
 * @returns {Float32Array}
 */
export function register_page_poses(progress, flip) {
    const ret = wasm.register_page_poses(progress, flip);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * A returned register slides onto the desk; negative progress hides it.
 * @param {number} progress
 * @returns {Float32Array}
 */
export function register_paper_poses(progress) {
    const ret = wasm.register_paper_poses(progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @param {number} progress
 * @param {number} age
 * @returns {Float32Array}
 */
export function register_portrait_poses(progress, age) {
    const ret = wasm.register_portrait_poses(progress, age);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * @param {number} age
 * @returns {Float32Array}
 */
export function register_review_cues(age) {
    const ret = wasm.register_review_cues(age);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Rise from the actual seated camera before the register excursion.
 * @param {Float32Array} base
 * @param {number} aspect
 * @param {number} progress
 * @returns {Float32Array}
 */
export function register_stand_camera(base, aspect, progress) {
    const ptr0 = passArrayF32ToWasm0(base, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.register_stand_camera(ptr0, len0, aspect, progress);
    var v2 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v2;
}

/**
 * The player-facing reading of a rejected action, in the UI language.
 * @param {string} reason
 * @param {string} lang
 * @returns {string}
 */
export function rejection_text(reason, lang) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(reason, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.rejection_text(ptr0, len0, ptr1, len1);
        deferred3_0 = ret[0];
        deferred3_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * Pre-rendered canonical table frame. The browser displays this text as-is;
 * all layout happens in Rust. Sizes are clamped to keep frames sane.
 * @param {string} save_json
 * @param {number} width
 * @param {number} height
 * @returns {string}
 */
export function render_frame(save_json, width, height) {
    let deferred2_0;
    let deferred2_1;
    try {
        const ptr0 = passStringToWasm0(save_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.render_frame(ptr0, len0, width, height);
        deferred2_0 = ret[0];
        deferred2_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
    }
}

/**
 * A non-blocking ambient event selected from the saved retry context.
 * @param {number} variation
 * @param {number} failures
 * @param {number} ticket
 * @param {number} x
 * @param {number} z
 * @param {boolean} seen
 * @returns {number}
 */
export function retry_ambient_cue(variation, failures, ticket, x, z, seen) {
    const ret = wasm.retry_ambient_cue(variation, failures, ticket, x, z, seen);
    return ret;
}

/**
 * Start the next attempt from a saved failure, preserving only its history.
 * @param {string} save_json
 * @param {bigint} seed
 * @returns {string}
 */
export function retry_failed_game(save_json, seed) {
    let deferred2_0;
    let deferred2_1;
    try {
        const ptr0 = passStringToWasm0(save_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.retry_failed_game(ptr0, len0, seed);
        deferred2_0 = ret[0];
        deferred2_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
    }
}

/**
 * Switch a save's display locale (`"en"`/`"ru"`). Presentation only.
 * @param {string} save_json
 * @param {string} code
 * @returns {string}
 */
export function set_lang(save_json, code) {
    let deferred3_0;
    let deferred3_1;
    try {
        const ptr0 = passStringToWasm0(save_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(code, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.set_lang(ptr0, len0, ptr1, len1);
        deferred3_0 = ret[0];
        deferred3_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
    }
}

/**
 * Passersby and the matching table shadow at an objection or final turn.
 * `kind`: 0 hidden, 1 objection, 2 final turn, 3 State Commission; negative age hides the cue.
 * @param {number} age
 * @param {number} kind
 * @returns {Float32Array}
 */
export function silhouette_poses(age, kind) {
    const ret = wasm.silhouette_poses(age, kind);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Move the examiner's ticket sheet into place as the pass/fail stamp lands.
 * @param {number} progress
 * @returns {Float32Array}
 */
export function ticket_paper_poses(progress) {
    const ret = wasm.ticket_paper_poses(progress);
    var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
    return v1;
}

/**
 * Every HUD and status string for a language, as JSON (`{}` marks host fills).
 * @param {string} lang
 * @returns {string}
 */
export function ui_labels(lang) {
    let deferred2_0;
    let deferred2_1;
    try {
        const ptr0 = passStringToWasm0(lang, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.ui_labels(ptr0, len0);
        deferred2_0 = ret[0];
        deferred2_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
    }
}

/**
 * @param {string} save_json
 * @returns {string}
 */
export function view_json(save_json) {
    let deferred2_0;
    let deferred2_1;
    try {
        const ptr0 = passStringToWasm0(save_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.view_json(ptr0, len0);
        deferred2_0 = ret[0];
        deferred2_1 = ret[1];
        return getStringFromWasm0(ret[0], ret[1]);
    } finally {
        wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
    }
}

/**
 * @returns {number}
 */
export function walk_pitch_limit() {
    const ret = wasm.walk_pitch_limit();
    return ret;
}
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg___wbindgen_throw_41e9ee4f547fc59a: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbindgen_generic_0000000000000001: function(arg0, arg1) {
            // Cast intrinsic for `Ref(String) -> Externref`.
            const ret = getStringFromWasm0(arg0, arg1);
            return ret;
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            const offset = table.grow(4);
            table.set(0, undefined);
            table.set(offset + 0, undefined);
            table.set(offset + 1, null);
            table.set(offset + 2, true);
            table.set(offset + 3, false);
        },
    };
    return {
        __proto__: null,
        "./exam_wasm_bg.js": import0,
    };
}

const InteriorWalkFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_interiorwalk_free(ptr, 1));
const MenuSessionFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_menusession_free(ptr, 1));
const ReactionSessionFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_reactionsession_free(ptr, 1));
const RoomWalkFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_roomwalk_free(ptr, 1));
const VoiceCatalogFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_voicecatalog_free(ptr, 1));
const WalkSessionFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_walksession_free(ptr, 1));

function getArrayF32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayI32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getInt32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayU32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedFloat32ArrayMemory0 = null;
function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

let cachedInt32ArrayMemory0 = null;
function getInt32ArrayMemory0() {
    if (cachedInt32ArrayMemory0 === null || cachedInt32ArrayMemory0.byteLength === 0) {
        cachedInt32ArrayMemory0 = new Int32Array(wasm.memory.buffer);
    }
    return cachedInt32ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    return decodeText(ptr >>> 0, len);
}

let cachedUint32ArrayMemory0 = null;
function getUint32ArrayMemory0() {
    if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
        cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
    }
    return cachedUint32ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function passArrayF32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getFloat32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

function takeFromExternrefTable0(idx) {
    const value = wasm.__wbindgen_externrefs.get(idx);
    wasm.__externref_table_dealloc(idx);
    return value;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(ptr, len) {
    numBytesDecoded += len;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
        cachedTextDecoder.decode();
        numBytesDecoded = len;
    }
    return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    };
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedFloat32ArrayMemory0 = null;
    cachedInt32ArrayMemory0 = null;
    cachedUint32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;


    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('exam_wasm_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
