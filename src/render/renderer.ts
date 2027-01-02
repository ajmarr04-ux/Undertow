import { MOON_Y, N, NX, NZ, TICKS_PER_SECOND } from '../sim/constants';
import { MOST_BOXES } from '../sim/building-shapes';
import type { GameState } from '../sim/state';
import { boulderCubeCount, boulderCubes, type Held } from './boulder-cubes';
import { BOX_NUMBERS } from './box-writer';
import { BuildingBoxes, buildingBoxCount } from './building-boxes';
import type { Camera } from './camera';
import type { CameraContent, Colour, ViewContent } from './content';
import type { Effects } from './effects';
import { findBoxCount, type Finds } from './finds';
import { kelpCubeCount, kelpCubes, kelpLights } from './kelp-cubes';
import { CUBE_NUMBERS, moonCubes } from './moon-cubes';
import { pathCubeCount, pathCubes, secondCubes, type SecondLook } from './second-cubes';
import type { Pulse } from './pulse';
import { reefCubeCount, reefCubes } from './reef-cubes';
import {
  BOULDER, BOX_FRAGMENT, BOX_VERTEX, COLUMN_FRAGMENT, COLUMN_VERTEX, CUBE_FRAGMENT, CUBE_VERTEX, LAMPS, PLACED, POST, REEF, RUIN,
} from './shaders';
import { CUBE, GOLD, ROCK, SAND, WATER, type Spray } from './spray';
import { StoneCubes, stoneCubeCount } from './stone-cubes';

/** Corners of the four faces of a box that can be seen: top, front, right and left. */
const FACES: readonly (readonly [normal: readonly number[], corners: readonly number[][]])[] = [
  [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]],
  [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]],
  [[1, 0, 0], [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]]],
  [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
];
const BOX_VERTICES = FACES.length * 6;
/** The other two, which a building that turns over shows. */
const HIDDEN_FACES: typeof FACES = [
  [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]],
  [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
];
const WHOLE_BOX_VERTICES = BOX_VERTICES + HIDDEN_FACES.length * 6;
const FLOAT = Float32Array.BYTES_PER_ELEMENT;

const TEXTURES = 3;
/** What the shader reads beside the number of the layer, `hidden`, takes up so much of the way to the next one. */
const FRACTION = 0.4;
/** The surface of a column without water, far below everything. */
const NO_WATER = -9;
/** Less water than this is not drawn. */
const LEAST_WATER = 0.25;

/** What the stencil holds where a placed boulder, a reef, a stone or the ball, or kelp is or will be. */
const BOULDERS = 1;
const REEFS = 2;
const STONES = 3;
const KELP = 4;

const SPRAY_COLOURS: Readonly<Record<number, readonly [number, number, number]>> = {
  [WATER]: [0.9, 0.97, 0.95],
  [SAND]: [0.95, 0.8, 0.55],
  [GOLD]: [1, 0.8, 0.26],
  [ROCK]: [0.8, 0.73, 0.72],
};

const COLUMN_UNIFORMS = [
  'view', 'moon', 'time', 'glow', 'flash', 'offset', 'wide', 'rows', 'pass', 'A', 'B', 'C',
  'rockColour', 'bandColour', 'boulderColour', 'placedColour', 'reefColour', 'ruinColour', 'postColour', 'mud', 'sky', 'pointRock', 'pointSand',
  'pointBoulder', 'pointReef', 'wall', 'wallLight', 'wallStone', 'wallSeam', 'bright', 'seams', 'nodules', 'nodule', 'lamps', 'lampColour', 'lampCount',
  'second', 'secondLight',
] as const;
const CUBE_UNIFORMS = ['view', 'at', 'swell', 'tint', 'pale'] as const;
const BOX_UNIFORMS = ['view', 'moon', 'sky', 'bright'] as const;

type Uniforms<Name extends string> = Record<Name, WebGLUniformLocation | null>;

/** Everything that lives on the graphics chip. All of it is lost with the WebGL context. */
interface Resources {
  readonly columns: WebGLProgram;
  readonly columnUniforms: Uniforms<(typeof COLUMN_UNIFORMS)[number]>;
  readonly cubes: WebGLProgram;
  readonly cubeUniforms: Uniforms<(typeof CUBE_UNIFORMS)[number]>;
  readonly columnBox: WebGLVertexArrayObject;
  readonly moonBoxes: WebGLVertexArrayObject;
  readonly secondBoxes: WebGLVertexArrayObject;
  readonly pathBoxes: WebGLVertexArrayObject;
  readonly pathBuffer: WebGLBuffer;
  readonly sprayBoxes: WebGLVertexArrayObject;
  readonly sprayBuffer: WebGLBuffer;
  readonly boulderBoxes: WebGLVertexArrayObject;
  readonly boulderBuffer: WebGLBuffer;
  readonly reefBoxes: WebGLVertexArrayObject;
  readonly reefBuffer: WebGLBuffer;
  readonly kelpBoxes: WebGLVertexArrayObject;
  readonly kelpBuffer: WebGLBuffer;
  /** Null where there are no stones. */
  readonly stoneBoxes: WebGLVertexArrayObject | null;
  readonly stoneBuffer: WebGLBuffer | null;
  readonly boxes: WebGLProgram;
  readonly boxUniforms: Uniforms<(typeof BOX_UNIFORMS)[number]>;
  readonly buildingBoxes: WebGLVertexArrayObject;
  readonly buildingBuffer: WebGLBuffer;
  readonly textures: readonly WebGLTexture[];
}

function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    // Asking for the result of each shader would make the browser wait for it.
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  return program;
}

function checkProgram(gl: WebGL2RenderingContext, program: WebGLProgram): void {
  if (gl.getProgramParameter(program, gl.LINK_STATUS) || gl.isContextLost()) return;
  const logs = (gl.getAttachedShaders(program) ?? []).map((s) => gl.getShaderInfoLog(s) ?? '');
  throw new Error(`Shader: ${gl.getProgramInfoLog(program) ?? ''} ${logs.join(' ')}`);
}

function findUniforms<Name extends string>(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  names: readonly Name[],
): Uniforms<Name> {
  const found = names.map((name) => [name, gl.getUniformLocation(program, name)]);
  return Object.fromEntries(found) as Uniforms<Name>;
}

/**
 * Draws the whole coast as the prototype draws its bay: one box for each column, its heights in float textures, and
 * the nearest water surface blended once over the sea bed. The sky is the page behind the canvas.
 */
export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly canvas: HTMLCanvasElement;
  private readonly content: CameraContent;
  private readonly moonSwell: number;
  /** For each sea the colours of the layers one after another, and of its mud. */
  private readonly rockColours: readonly Float32Array[];
  private readonly bandColours: readonly Float32Array[];
  private readonly mud: readonly Float32Array[];
  private readonly wall: ViewContent['wall'];
  private readonly moonLook: ViewContent['effects']['moon'];
  private readonly boulderColour: Float32Array;
  private readonly placedColour: Colour;
  private readonly boulderLook: ViewContent['effects']['boulders'];
  private readonly reef: ViewContent['reef'];
  private readonly reefLook: ViewContent['effects']['reefs'];
  private readonly kelp: ViewContent['kelp'];
  private readonly kelpLook: ViewContent['effects']['kelp'];
  private readonly lamps = new Float32Array(LAMPS * 4);
  private readonly ruinColour: Colour;
  private readonly postColour: Colour;
  private readonly buildings: BuildingBoxes;
  private resources: Resources | null = null;

  /** What the textures hold, four numbers for each column. See the shader for which. */
  private readonly texels: readonly Float32Array[];
  /** The rows of each texture that changed since it was last sent. */
  private readonly firstChanged = new Int32Array(TEXTURES);
  private readonly lastChanged = new Int32Array(TEXTURES);
  /** Nothing has been sent since the textures were made. */
  private fresh = true;
  private readonly sprayNumbers: Float32Array;
  private readonly boulderNumbers: Float32Array;
  private readonly reefNumbers: Float32Array;
  private readonly kelpNumbers: Float32Array;
  private readonly buildingNumbers: Float32Array;
  /** What stones and the ball look like. */
  private readonly abrasives: ViewContent['abrasives'];
  private readonly stones: StoneCubes;
  private readonly stoneNumbers: Float32Array;
  /** For each layer of each sea, how far veins decide where its stones are. */
  private readonly veined: readonly (readonly number[])[];
  /** The colour of the stones in the rock. */
  private readonly nodule: Colour;
  /** 1 for each column where one of the player's boulders lies. */
  private readonly own = new Uint8Array(N);
  private readonly moonNumbers = moonCubes();
  private readonly second: SecondLook;
  private readonly secondNumbers: Float32Array;
  private readonly pathNumbers: Float32Array;

  /** `placed` is the most boulders a player can place. Returns null where there is no WebGL 2. */
  static create(canvas: HTMLCanvasElement, view: ViewContent, placed: number): Renderer | null {
    const gl = canvas.getContext('webgl2', {
      antialias: true, alpha: true, premultipliedAlpha: true, stencil: true,
    });
    return gl && new Renderer(gl, canvas, view, placed);
  }

  private constructor(
    gl: WebGL2RenderingContext,
    canvas: HTMLCanvasElement,
    view: ViewContent,
    placed: number,
  ) {
    this.gl = gl;
    this.canvas = canvas;
    this.content = view.camera;
    this.moonSwell = view.effects.pulse.moonSwell;
    this.rockColours = view.seas.map(({ layers }) => new Float32Array(layers.flatMap(({ colour }) => [...colour])));
    this.bandColours = view.seas.map(({ layers }) => new Float32Array(layers.flatMap(({ band }) => [...band])));
    this.mud = view.seas.map(({ cloud }) => new Float32Array(cloud));
    this.wall = view.wall;
    this.moonLook = view.effects.moon;
    this.boulderColour = new Float32Array(view.boulder);
    this.placedColour = view.placedBoulder;
    this.boulderLook = view.effects.boulders;
    this.reef = view.reef;
    this.reefLook = view.effects.reefs;
    this.kelp = view.kelp;
    this.kelpLook = view.effects.kelp;
    this.second = view.second;
    this.secondNumbers = secondCubes(view.second);
    this.pathNumbers = new Float32Array(pathCubeCount(view.second) * CUBE_NUMBERS);
    this.ruinColour = view.buildings.look.ruin;
    this.postColour = view.hamlets.look.post;
    this.buildings = new BuildingBoxes(view.buildings, view.buildings, view.hamlets, view.wall);
    this.texels = Array.from({ length: TEXTURES }, () => new Float32Array(N * 4));
    this.sprayNumbers = new Float32Array(view.spray.max * CUBE_NUMBERS);
    this.boulderNumbers = new Float32Array(boulderCubeCount(placed) * CUBE_NUMBERS);
    this.reefNumbers = new Float32Array(reefCubeCount(view.reef) * CUBE_NUMBERS);
    this.kelpNumbers = new Float32Array(kelpCubeCount(view.kelp) * CUBE_NUMBERS);
    const boxes = buildingBoxCount(view.buildings, view.buildings.look, MOST_BOXES) + findBoxCount(view.keepsakes);
    this.buildingNumbers = new Float32Array(boxes * BOX_NUMBERS);
    const { abrasives } = view;
    this.abrasives = abrasives;
    this.stones = new StoneCubes(abrasives);
    this.stoneNumbers = new Float32Array(stoneCubeCount(abrasives) * CUBE_NUMBERS);
    this.veined = view.seas.map(({ layers }) => layers.map(({ id }) => abrasives.rocks[id]?.vein ?? 0));
    this.nodule = abrasives.kinds[0]!.colour;
    this.start();
  }

  /** Call when the browser says that the context is lost. */
  stop(): void {
    this.resources = null;
  }

  /** Makes everything on the graphics chip, at first and again after a lost context. */
  start(): void {
    const { gl } = this;
    if (gl.isContextLost()) return;
    const columns = createProgram(gl, COLUMN_VERTEX, COLUMN_FRAGMENT);
    const cubes = createProgram(gl, CUBE_VERTEX, CUBE_FRAGMENT);
    checkProgram(gl, columns);
    const boxes = createProgram(gl, BOX_VERTEX, BOX_FRAGMENT);
    checkProgram(gl, cubes);
    checkProgram(gl, boxes);

    const cornersOf = (faces: typeof FACES): number[] =>
      faces.flatMap(([normal, at]) => [0, 1, 2, 0, 2, 3].flatMap((k) => [...at[k]!, ...normal]));
    const box = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, box);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(cornersOf([...FACES, ...HIDDEN_FACES])), gl.STATIC_DRAW);
    const moonBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, moonBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.moonNumbers, gl.STATIC_DRAW);
    const secondBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, secondBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.secondNumbers, gl.STATIC_DRAW);
    const pathBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pathBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.pathNumbers.byteLength, gl.DYNAMIC_DRAW);
    const sprayBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, sprayBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.sprayNumbers.byteLength, gl.DYNAMIC_DRAW);
    const boulderBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, boulderBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.boulderNumbers.byteLength, gl.DYNAMIC_DRAW);
    const reefBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, reefBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.reefNumbers.byteLength, gl.DYNAMIC_DRAW);
    const kelpBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, kelpBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.kelpNumbers.byteLength, gl.DYNAMIC_DRAW);
    const stoneBuffer = this.stones && gl.createBuffer();
    if (stoneBuffer) {
      gl.bindBuffer(gl.ARRAY_BUFFER, stoneBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.stoneNumbers.byteLength, gl.DYNAMIC_DRAW);
    }
    const buildingBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buildingBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.buildingNumbers.byteLength, gl.DYNAMIC_DRAW);

    this.resources = {
      columns,
      columnUniforms: findUniforms(gl, columns, COLUMN_UNIFORMS),
      cubes,
      cubeUniforms: findUniforms(gl, cubes, CUBE_UNIFORMS),
      columnBox: this.createBox(box, null),
      moonBoxes: this.createBox(box, moonBuffer),
      secondBoxes: this.createBox(box, secondBuffer),
      pathBoxes: this.createBox(box, pathBuffer),
      pathBuffer,
      sprayBoxes: this.createBox(box, sprayBuffer),
      sprayBuffer,
      boulderBoxes: this.createBox(box, boulderBuffer),
      boulderBuffer,
      reefBoxes: this.createBox(box, reefBuffer),
      reefBuffer,
      kelpBoxes: this.createBox(box, kelpBuffer),
      kelpBuffer,
      stoneBoxes: stoneBuffer && this.createBox(box, stoneBuffer),
      stoneBuffer,
      boxes,
      boxUniforms: findUniforms(gl, boxes, BOX_UNIFORMS),
      buildingBoxes: this.createBox(box, buildingBuffer, [3, 3, 4, 4]),
      buildingBuffer,
      textures: Array.from({ length: TEXTURES }, (_, k) => this.createTexture(k)),
    };
    this.fresh = true;
  }

  /** `sizes` says how the numbers of each cube or box are split up. */
  private createBox(
    box: WebGLBuffer, cubes: WebGLBuffer | null, sizes: readonly number[] = [4, 3],
  ): WebGLVertexArrayObject {
    const { gl } = this;
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    const read = (k: number, size: number, numbers: number, from: number): void => {
      gl.enableVertexAttribArray(k);
      gl.vertexAttribPointer(k, size, gl.FLOAT, false, numbers * FLOAT, from * FLOAT);
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, box);
    read(0, 3, 6, 0);
    read(1, 3, 6, 3);
    if (cubes) {
      gl.bindBuffer(gl.ARRAY_BUFFER, cubes);
      const all = sizes.reduce((sum, size) => sum + size, 0);
      let from = 0;
      sizes.forEach((size, n) => {
        read(2 + n, size, all, from);
        gl.vertexAttribDivisor(2 + n, 1);
        from += size;
      });
    }
    return array;
  }

  private createTexture(unit: number): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, NX, NZ);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  /** Fits the picture to the canvas on the page. */
  resize(camera: Camera): void {
    const { canvas } = this;
    const { clientWidth, clientHeight } = canvas;
    const ratio = Math.min(this.content.maxPixelRatio, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(clientWidth * ratio));
    const height = Math.max(1, Math.round(clientHeight * ratio));
    // Setting a size clears the picture, even when it is the same size.
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    camera.fit(clientWidth, clientHeight);
  }

  /** Copies the coast into `texels`, and notes what changed. */
  private read({ world, placed, abrasives, sea }: GameState): void {
    const { rock, sand, gold, capBottom, capTop, health, floor, ore, bed, water, foam } = world;
    const { cloud, rockType, boulder, coral, ruin, post } = world;
    const { firstChanged, lastChanged } = this;
    const [a, b, c] = this.texels as [Float32Array, Float32Array, Float32Array];
    const { own } = this;
    const veined = this.veined[sea]!;
    own.fill(0);
    for (let k = 0; k < placed.count; k++) {
      for (let row = placed.z[k]! - 1; row <= placed.z[k]! + 1; row++) {
        own.fill(1, row * NX + placed.x[k]! - 1, row * NX + placed.x[k]! + 2);
      }
    }
    firstChanged.fill(NZ);
    lastChanged.fill(-1);
    for (let z = 0; z < NZ; z++) {
      let changedA = false;
      let changedB = false;
      let changedC = false;
      for (let x = 0; x < NX; x++) {
        const i = z * NX + x;
        const k = i * 4;
        const rockTop = rock[i]!;
        const pile = Math.round(sand[i]! * 2) / 2;
        const surface = water[i]! > LEAST_WATER ? Math.fround(bed[i]! + water[i]!) : NO_WATER;
        const white = foam[i]!;
        if (a[k] !== rockTop || a[k + 1] !== pile || a[k + 2] !== surface || a[k + 3] !== white) {
          a[k] = rockTop;
          a[k + 1] = pile;
          a[k + 2] = surface;
          a[k + 3] = white;
          changedA = true;
        }
        const mud = cloud[i]!;
        if (
          b[k] !== capBottom[i] || b[k + 1] !== capTop[i] || b[k + 2] !== gold[i] ||
          b[k + 3] !== mud
        ) {
          b[k] = capBottom[i]!;
          b[k + 1] = capTop[i]!;
          b[k + 2] = gold[i]!;
          b[k + 3] = mud;
          changedB = true;
        }
        const layer = rockType[i]! + (boulder[i]! > 0 ? (own[i] === 1 ? PLACED : BOULDER) : coral[i]! > 0 ? REEF : post[i]! > 0 ? POST : ruin[i]! > 0 ? RUIN : 0)
          + FRACTION * this.hidden(abrasives, world, veined, i);
        if (
          c[k] !== floor[i] || c[k + 1] !== ore[i] || c[k + 2] !== health[i] || c[k + 3] !== layer
        ) {
          c[k] = floor[i]!;
          c[k + 1] = ore[i]!;
          c[k + 2] = health[i]!;
          c[k + 3] = layer;
          changedC = true;
        }
      }
      if (changedA) this.noteRow(0, z);
      if (changedB) this.noteRow(1, z);
      if (changedC) this.noteRow(2, z);
    }
  }

  /** How rich in stones the rock of a column is, from 0 to 1. What is broken through shows none. */
  private hidden(
    { veins }: GameState['abrasives'], { health, capTop, rockType }: GameState['world'],
    veined: readonly number[], i: number,
  ): number {
    if (health[i] === 0 && capTop[i] === 0) return 0;
    const vein = veined[rockType[i]!]!;
    return vein === 0 ? 0 : vein + veins[i]! - 1;
  }

  private noteRow(texture: number, z: number): void {
    if (this.firstChanged[texture]! > z) this.firstChanged[texture] = z;
    this.lastChanged[texture] = z;
  }

  /** Sends the rows that changed. */
  private send({ textures }: Resources): void {
    const { gl, fresh } = this;
    for (let k = 0; k < TEXTURES; k++) {
      const start = fresh ? 0 : this.firstChanged[k]!;
      const count = fresh ? NZ : this.lastChanged[k]! + 1 - start;
      if (count <= 0) continue;
      gl.activeTexture(gl.TEXTURE0 + k);
      gl.bindTexture(gl.TEXTURE_2D, textures[k]!);
      gl.texSubImage2D(
        gl.TEXTURE_2D, 0, 0, start, NX, count, gl.RGBA, gl.FLOAT, this.texels[k]!,
        start * NX * 4,
      );
    }
    this.fresh = false;
  }

  /** Writes the spray for WebGL. Water turns to the colour of the glow. */
  private readSpray(spray: Spray, glow: number): void {
    const { sprayNumbers: out } = this;
    const { cubes, kinds, count } = spray;
    for (let k = 0; k < count; k++) {
      const from = k * CUBE;
      const at = k * CUBE_NUMBERS;
      const kind = kinds[k]!;
      const glows = kind === WATER && glow > 0.1;
      const colour = SPRAY_COLOURS[kind]!;
      out[at] = cubes[from]!;
      out[at + 1] = cubes[from + 1]!;
      out[at + 2] = -cubes[from + 2]!;
      out[at + 3] = cubes[from + 6]!;
      out[at + 4] = glows ? 0.9 - 0.4 * glow : colour[0];
      out[at + 5] = glows ? 0.98 : colour[1];
      out[at + 6] = glows ? 0.95 - 0.1 * glow : colour[2];
    }
  }

  /**
   * Draws the state as it is now. It never changes it. With `still`, light on water stands still. `held` is
   * the boulder or the reef seed that is carried. `circle` is that of the second moon while the player edits it: column,
   * row and how wide.
   */
  draw(
    state: GameState, camera: Camera, effects: Effects, spray: Spray, pulse: Pulse, still: boolean,
    held: Held | null, finds?: Finds, circle: Float64Array | null = null,
  ): void {
    const { gl, canvas, resources } = this;
    if (!resources || gl.isContextLost()) return;
    const { columnUniforms: column, cubeUniforms: cube } = resources;
    const { moon } = state;
    this.read(state);
    this.send(resources);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);

    gl.useProgram(resources.columns);
    gl.bindVertexArray(resources.columnBox);
    gl.uniformMatrix4fv(column.view, false, camera.matrix);
    gl.uniform3f(column.moon, moon.x, MOON_Y, -moon.z);
    const { second } = state;
    gl.uniform4f(column.second, second.x, MOON_Y + this.second.above, -second.z, this.second.light * second.rise * second.out);
    gl.uniform3fv(column.secondLight, this.second.lightColour);
    gl.uniform1f(column.time, still ? 0 : (state.tick / TICKS_PER_SECOND) % 1000);
    // Resonance is pointed out as the glow of the sea.
    gl.uniform1f(column.glow, Math.max(effects.glow, pulse.of('resonance', still)));
    gl.uniform1f(column.pointRock, pulse.of('cliff', still));
    gl.uniform1f(column.pointSand, pulse.of('sand', still));
    gl.uniform1f(column.pointBoulder, pulse.of('boulders', still));
    gl.uniform1f(column.pointReef, pulse.of('reef', still));
    gl.uniform1f(column.flash, effects.flash);
    gl.uniform1f(column.offset, state.offset);
    gl.uniform3fv(column.rockColour, this.rockColours[state.sea]!);
    gl.uniform3fv(column.bandColour, this.bandColours[state.sea]!);
    const { crossing } = state;
    // While it falls it is still where it stood. Without one it is far behind all that is drawn.
    gl.uniform3f(column.wall, crossing.wall === 0 ? 1000 : crossing.wall - state.offset, this.wall.rows, effects.wall);
    gl.uniform3fv(column.wallLight, this.wall.look.light);
    gl.uniform3fv(column.wallStone, this.wall.look.stone);
    gl.uniform3fv(column.wallSeam, this.wall.look.seam);
    const bright = 1 + effects.moon * this.moonLook.light;
    gl.uniform1f(column.bright, bright);
    gl.uniform1fv(column.seams, effects.seams);
    gl.uniform3fv(column.boulderColour, this.boulderColour);
    gl.uniform3fv(column.placedColour, this.placedColour);
    gl.uniform3fv(column.reefColour, this.reef.colour);
    gl.uniform3fv(column.ruinColour, this.ruinColour);
    gl.uniform3fv(column.postColour, this.postColour);
    gl.uniform3fv(column.mud, this.mud[state.sea]!);
    gl.uniform3fv(column.sky, effects.light);
    gl.uniform1i(column.wide, NX);
    gl.uniform1i(column.rows, NZ);
    gl.uniform1i(column.A, 0);
    gl.uniform1i(column.B, 1);
    gl.uniform1i(column.C, 2);
    gl.uniform1f(column.nodules, this.abrasives.look.nodules);
    gl.uniform3fv(column.nodule, this.nodule);
    gl.uniform1i(column.lampCount, kelpLights(state, this.kelpLook, this.lamps) ? state.kelp.count : 0);
    gl.uniform4fv(column.lamps, this.lamps);
    gl.uniform3fv(column.lampColour, this.kelp.lightColour);
    this.drawColumns(column.pass, 0);
    this.drawColumns(column.pass, 1);
    this.drawBuildings(resources, state, camera, effects, still, finds);

    gl.useProgram(resources.cubes);
    gl.uniformMatrix4fv(cube.view, false, camera.matrix);
    gl.bindVertexArray(resources.moonBoxes);
    gl.uniform3f(cube.at, moon.x, MOON_Y, -moon.z);
    const point = pulse.of('moon', still);
    gl.uniform1f(cube.swell, still ? 0 : point * this.moonSwell);
    gl.uniform1f(cube.tint, Math.max(point, effects.repeat));
    gl.uniform1f(cube.pale, Math.min(1, effects.moon * this.moonLook.pale));
    const moonSize = this.moonNumbers.length / CUBE_NUMBERS;
    gl.drawArraysInstanced(gl.TRIANGLES, 0, BOX_VERTICES, moonSize);
    gl.uniform1f(cube.pale, 0);
    if (second.out === 1) {
      gl.bindVertexArray(resources.secondBoxes);
      gl.uniform3f(cube.at, second.x, MOON_Y + this.second.above, -second.z);
      // She grows to her size as she comes up.
      gl.uniform1f(cube.swell, second.rise - 1 + (still ? 0 : point * this.moonSwell));
      gl.uniform1f(cube.tint, point);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, BOX_VERTICES, this.secondNumbers.length / CUBE_NUMBERS);
    }
    // From here on each cube says itself where it is.
    gl.uniform3f(cube.at, 0, 0, 0);
    gl.uniform1f(cube.swell, 0);
    if (second.out === 1) {
      const [x, z, radius] = circle ?? [second.orbitX, second.orbitZ, second.radius];
      const count = pathCubes(
        this.second, x!, MOON_Y + this.second.above, z!, radius!, circle !== null, this.pathNumbers,
      );
      gl.bindVertexArray(resources.pathBoxes);
      gl.bindBuffer(gl.ARRAY_BUFFER, resources.pathBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.pathNumbers, 0, count * CUBE_NUMBERS);
      gl.uniform1f(cube.tint, 0);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, BOX_VERTICES, count);
    }
    const boulderHeld = held && !held.seed && !held.ball && !held.kelp ? held : null;
    let onBed = 0;
    const litBoulders = pulse.of('boulders', still);
    if (boulderHeld || state.placed.count > 0) {
      const cubes = boulderCubes(
        state, boulderHeld, this.boulderLook.above, this.placedColour, this.boulderNumbers,
      );
      onBed = cubes.onBed;
      const { boulderBoxes, boulderBuffer } = resources;
      this.drawLying(resources, boulderBoxes, boulderBuffer, this.boulderNumbers, cubes, litBoulders, BOULDERS);
    }
    const seedHeld = held?.seed ? held : null;
    let reefCount = 0;
    const litReefs = pulse.of('reef', still);
    if (seedHeld || state.reefs.count > 0) {
      const cubes = reefCubes(state, seedHeld, this.reefLook.above, this.reef, this.reef, this.reefNumbers);
      reefCount = cubes.onBed;
      const { reefBoxes, reefBuffer } = resources;
      this.drawLying(resources, reefBoxes, reefBuffer, this.reefNumbers, cubes, litReefs, REEFS);
    }
    const kelpHeld = held?.kelp ? held : null;
    let kelpCount = 0;
    const litKelp = pulse.of('kelp', still);
    if (kelpHeld || state.kelp.count > 0) {
      const cubes = kelpCubes(state, kelpHeld, this.kelpLook.above, this.kelp, this.kelp, still, this.kelpNumbers);
      kelpCount = cubes.onBed;
      this.drawLying(resources, resources.kelpBoxes, resources.kelpBuffer, this.kelpNumbers, cubes, litKelp, KELP);
    }
    let stoneCount = 0;
    const { stoneBoxes, stoneBuffer } = resources;
    if (stoneBoxes && stoneBuffer) {
      const cubes = this.stones.write(state, held, this.stoneNumbers);
      stoneCount = cubes.onBed;
      this.drawLying(resources, stoneBoxes, stoneBuffer, this.stoneNumbers, cubes, litBoulders, STONES);
    }
    if (spray.count > 0) {
      this.readSpray(spray, effects.glow);
      gl.bindVertexArray(resources.sprayBoxes);
      gl.uniform1f(cube.tint, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, resources.sprayBuffer);
      const numbers = spray.count * CUBE_NUMBERS;
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.sprayNumbers, 0, numbers);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, BOX_VERTICES, spray.count);
    }

    gl.disable(gl.STENCIL_TEST);

    // Water: depth first, then only the nearest surface is blended over the sea bed.
    gl.useProgram(resources.columns);
    gl.bindVertexArray(resources.columnBox);
    gl.colorMask(false, false, false, false);
    this.drawColumns(column.pass, 2);
    gl.colorMask(true, true, true, true);
    gl.depthFunc(gl.EQUAL);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawColumns(column.pass, 2);
    if (onBed > 0) {
      this.drawAgain(
        resources, resources.boulderBoxes, onBed, litBoulders, BOULDERS, this.boulderLook.throughWater,
      );
    }
    if (reefCount > 0) {
      this.drawAgain(resources, resources.reefBoxes, reefCount, litReefs, REEFS, this.reefLook.throughWater);
    }
    if (kelpCount > 0) {
      this.drawAgain(resources, resources.kelpBoxes, kelpCount, litKelp, KELP, this.kelpLook.throughWater);
    }
    if (stoneCount > 0) {
      this.drawAgain(resources, stoneBoxes!, stoneCount, litBoulders, STONES, this.abrasives.look.throughWater);
    }
  }

  /** Draws the buildings and what is left of them. Before all that leaves a mark, so that they can hide it. */
  private drawBuildings(
    { boxes, boxUniforms: box, buildingBoxes, buildingBuffer }: Resources, state: GameState, camera: Camera,
    effects: Effects, still: boolean, finds: Finds | undefined,
  ): void {
    const { gl, buildingNumbers } = this;
    const count = this.buildings.write(state, still, buildingNumbers, finds);
    if (count === 0) return;
    gl.useProgram(boxes);
    gl.uniformMatrix4fv(box.view, false, camera.matrix);
    gl.uniform3f(box.moon, state.moon.x, MOON_Y, -state.moon.z);
    gl.uniform3fv(box.sky, effects.light);
    gl.uniform1f(box.bright, 1 + effects.moon * this.moonLook.light);
    gl.bindVertexArray(buildingBoxes);
    gl.bindBuffer(gl.ARRAY_BUFFER, buildingBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, buildingNumbers, 0, count * BOX_NUMBERS);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, WHOLE_BOX_VERTICES, count);
  }

  /**
   * Draws what the player has put on the bed, and what is carried over it. The stencil keeps `mark` where
   * those on the bed can be seen, and not where the carried one hides them.
   */
  private drawLying(
    { cubeUniforms: cube }: Resources, boxes: WebGLVertexArrayObject, buffer: WebGLBuffer, numbers: Float32Array,
    { onBed, carried }: { readonly onBed: number; readonly carried: number }, lit: number, mark: number,
  ): void {
    const { gl } = this;
    gl.bindVertexArray(boxes);
    gl.uniform1f(cube.tint, lit);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, numbers, 0, (onBed + carried) * CUBE_NUMBERS);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.stencilFunc(gl.ALWAYS, mark, 255);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, BOX_VERTICES, onBed);
    gl.stencilFunc(gl.ALWAYS, 0, 255);
    if (carried > 0) this.drawFrom(buffer, onBed, carried);
  }

  /** Draws `count` cubes of a buffer from number `first` on. */
  private drawFrom(buffer: WebGLBuffer, first: number, count: number): void {
    const { gl } = this;
    const point = (from: number): void => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, CUBE_NUMBERS * FLOAT, from * CUBE_NUMBERS * FLOAT);
      gl.vertexAttribPointer(3, 3, gl.FLOAT, false, CUBE_NUMBERS * FLOAT, (from * CUBE_NUMBERS + 4) * FLOAT);
    };
    point(first);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, BOX_VERTICES, count);
    point(0);
  }

  /**
   * What is on the bed would hardly be seen. So stones, reefs and the player's boulders are drawn over the water
   * too, as clearly as `through`, where the stencil holds `mark`.
   */
  private drawAgain(
    { cubes, cubeUniforms: cube }: Resources, boxes: WebGLVertexArrayObject, count: number, lit: number,
    mark: number, through: number,
  ): void {
    const { gl } = this;
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.EQUAL, mark, 255);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(cubes);
    gl.uniform1f(cube.tint, lit);
    gl.bindVertexArray(boxes);
    // Depth first here too, so that only the nearest of its cubes is blended.
    gl.depthFunc(gl.LEQUAL);
    gl.colorMask(false, false, false, false);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, BOX_VERTICES, count);
    gl.colorMask(true, true, true, true);
    gl.depthFunc(gl.EQUAL);
    gl.blendColor(0, 0, 0, through);
    gl.blendFuncSeparate(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA, gl.ZERO, gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, BOX_VERTICES, count);
    gl.disable(gl.STENCIL_TEST);
  }

  private drawColumns(at: WebGLUniformLocation | null, pass: number): void {
    const { gl } = this;
    gl.uniform1i(at, pass);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, BOX_VERTICES, N);
  }
}
