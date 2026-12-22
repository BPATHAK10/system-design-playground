/**
 * The landing page's scene: a small system in 3D that tells the app's story
 * in four beats, with requests flowing through it as dots. Drawn on a 2D
 * canvas with its own projection, so there's no 3D library to load.
 */

export interface Point3 {
  x: number;
  /** Up. */
  y: number;
  /** Towards the viewer. */
  z: number;
}

export interface Camera {
  /** Turn around the vertical axis, in radians. */
  yaw: number;
  /** Tilt down towards the ground, in radians. */
  pitch: number;
  /** Pixels per unit, and where the origin lands on screen. */
  scale: number;
  cx: number;
  cy: number;
}

/**
 * Where a point lands on screen (an orthographic view: no perspective), and
 * how near it is: nearer things are drawn last, over farther ones.
 */
export function project(
  point: Point3,
  camera: Camera,
): { x: number; y: number; depth: number } {
  const [cosYaw, sinYaw] = [Math.cos(camera.yaw), Math.sin(camera.yaw)];
  const x = point.x * cosYaw - point.z * sinYaw;
  const z = point.x * sinYaw + point.z * cosYaw;
  const [cosPitch, sinPitch] = [Math.cos(camera.pitch), Math.sin(camera.pitch)];
  const up = point.y * cosPitch - z * sinPitch;
  return {
    x: camera.cx + x * camera.scale,
    y: camera.cy - up * camera.scale,
    depth: point.y * sinPitch + z * cosPitch,
  };
}

export const STAGES = [
  'A thousand people and one server: every request gets a quick answer.',
  "A million people: the one server can't keep up. Requests wait in line, and some fail.",
  'A load balancer shares them across three servers, and every answer is quick again.',
  'A cache answers most reads, so the database has room to spare.',
];
export const STAGE_SECONDS = 4.5;

/** Which beat of the story is playing, and how far into it (0 to 1). */
export function stageAt(seconds: number): { index: number; progress: number } {
  const loop = STAGES.length * STAGE_SECONDS;
  const time = ((seconds % loop) + loop) % loop;
  const index = Math.floor(time / STAGE_SECONDS);
  return { index, progress: (time - index * STAGE_SECONDS) / STAGE_SECONDS };
}

interface Part {
  id: string;
  label: string;
  color: string;
  x: number;
  z: number;
  size: number;
  height: number;
  /** The first beat it's part of. */
  from: number;
}

const BLUE = '#5eb1ff';
const PURPLE = '#b48cff';
const GREEN = '#4fd1a5';
const AMBER = '#ffb454';
const RED = '#ff7a90';

const PARTS: Part[] = [
  {
    id: 'users',
    label: 'Users',
    color: BLUE,
    x: -3.3,
    z: 0,
    size: 1.1,
    height: 0.25,
    from: 0,
  },
  {
    id: 'lb',
    label: 'Load balancer',
    color: PURPLE,
    x: -1.2,
    z: 0,
    size: 0.85,
    height: 0.4,
    from: 2,
  },
  {
    id: 's1',
    label: 'Server',
    color: GREEN,
    x: 0.9,
    z: 0,
    size: 0.85,
    height: 0.85,
    from: 0,
  },
  {
    id: 's2',
    label: 'Server',
    color: GREEN,
    x: 0.9,
    z: -1.7,
    size: 0.85,
    height: 0.85,
    from: 2,
  },
  {
    id: 's3',
    label: 'Server',
    color: GREEN,
    x: 0.9,
    z: 1.7,
    size: 0.85,
    height: 0.85,
    from: 2,
  },
  {
    id: 'cache',
    label: 'Cache',
    color: AMBER,
    x: 3.1,
    z: -1,
    size: 0.8,
    height: 0.45,
    from: 3,
  },
  {
    id: 'db',
    label: 'Database',
    color: AMBER,
    x: 3.1,
    z: 1,
    size: 0.9,
    height: 0.7,
    from: 0,
  },
];
const partById = new Map(PARTS.map((part) => [part.id, part]));

/** The cables of each beat, as pairs of parts. */
function cablesAt(stage: number): [string, string][] {
  if (stage < 2) {
    return [
      ['users', 's1'],
      ['s1', 'db'],
    ];
  }
  const servers = ['s1', 's2', 's3'];
  return [
    ['users', 'lb'],
    ...servers.map((s): [string, string] => ['lb', s]),
    ...servers.map((s): [string, string] => [s, 'db']),
    ...(stage === 3 ? servers.map((s): [string, string] => [s, 'cache']) : []),
  ];
}

/** A request's trip: the parts it visits, out and back. */
interface Request {
  stops: string[];
  bornAt: number;
  /** Dropped at the last stop instead of coming back. */
  dropped: boolean;
  /** Seconds spent waiting in line at the overloaded server. */
  wait: number;
}

const LEG_SECONDS = 0.45;

function planRequest(stage: number, now: number): Request {
  const server =
    stage >= 2 ? ['s1', 's2', 's3'][Math.floor(Math.random() * 3)] : 's1';
  const front = stage >= 2 ? ['users', 'lb', server] : ['users', server];
  if (stage === 1 && Math.random() < 0.4) {
    return { stops: front, bornAt: now, dropped: true, wait: 0.9 };
  }
  // Most reads are answered by the cache; the rest go on to the database.
  const data =
    stage === 3 && Math.random() < 0.72
      ? ['cache', server]
      : stage === 3
        ? ['cache', server, 'db', server]
        : ['db', server];
  const back = [...front].reverse().slice(1);
  return {
    stops: [...front, ...data, ...back],
    bornAt: now,
    dropped: false,
    wait: stage === 1 ? 1.1 : 0,
  };
}

/** Where a request is, and whether it's waiting, coming back or failing. */
type Place =
  | { kind: 'moving'; from: string; to: string; t: number; back: boolean }
  | { kind: 'waiting'; at: string }
  | { kind: 'dropped'; at: string; fade: number };

function placeOf(request: Request, now: number): Place | null {
  let time = now - request.bornAt;
  const { stops } = request;
  for (let i = 1; i < stops.length; i++) {
    const waitHere =
      request.wait && stops[i] === 's1' && i <= 2 ? request.wait : 0;
    if (time < LEG_SECONDS) {
      // Going back to a part it has already passed carries the answer.
      const back = stops.indexOf(stops[i]) < i;
      return {
        kind: 'moving',
        from: stops[i - 1],
        to: stops[i],
        t: time / LEG_SECONDS,
        back,
      };
    }
    time -= LEG_SECONDS;
    if (waitHere) {
      if (time < waitHere) return { kind: 'waiting', at: stops[i] };
      time -= waitHere;
    }
  }
  if (request.dropped && time < 0.8)
    return { kind: 'dropped', at: stops.at(-1)!, fade: time / 0.8 };
  return null;
}

/**
 * A camera at this angle that fits every part (and its label) in the canvas,
 * centred, with a margin: nothing is cut off as the camera turns.
 */
export function fitCamera(
  yaw: number,
  pitch: number,
  width: number,
  height: number,
): Camera {
  const unit: Camera = { yaw, pitch, scale: 1, cx: 0, cy: 0 };
  const xs: number[] = [];
  const ys: number[] = [];
  for (const part of PARTS) {
    const half = part.size / 2;
    for (const dx of [-half, half]) {
      for (const dz of [-half, half]) {
        // The label sits a little above the top.
        for (const y of [0, part.height + 0.45]) {
          const point = project({ x: part.x + dx, y, z: part.z + dz }, unit);
          xs.push(point.x);
          ys.push(point.y);
        }
      }
    }
  }
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  const scale = Math.min(
    (width * 0.88) / (right - left),
    (height * 0.84) / (bottom - top),
  );
  return {
    yaw,
    pitch,
    scale,
    cx: width / 2 - ((left + right) / 2) * scale,
    cy: height / 2 - ((top + bottom) / 2) * scale,
  };
}

const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

/**
 * Plays the scene on a canvas, captioning each beat. With reduced motion it
 * shows the last beat, still. Returns a function that stops it.
 */
export function playScene(
  canvas: HTMLCanvasElement,
  caption: HTMLElement,
  { still = false } = {},
): () => void {
  const ctx = canvas.getContext('2d')!;
  let requests: Request[] = [];
  let owed = 0;
  let last = 0;
  let shownStage = -1;
  let frame = 0;
  let visible = true;

  const draw = (seconds: number) => {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (canvas.width !== Math.round(width * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const { index: stage, progress } = still
      ? { index: STAGES.length - 1, progress: 1 }
      : stageAt(seconds);
    if (stage !== shownStage) {
      shownStage = stage;
      caption.textContent = STAGES[stage];
      // A new beat starts clean: no queue or failure left from the last one.
      requests =
        stage === 0 ? [] : requests.filter((r) => !r.wait && !r.dropped);
    }
    const camera = fitCamera(
      -0.62 + (still ? 0 : 0.14 * Math.sin(seconds * 0.22)),
      0.6,
      width,
      height,
    );

    drawGround(ctx, camera);
    drawCables(ctx, camera, cablesAt(stage));
    // A beat's new parts rise out of the ground as it starts.
    const grown = (part: Part) =>
      stage < part.from
        ? 0
        : stage === part.from && !still
          ? ease(progress * 6)
          : 1;

    // Requests: spawned at the beat's pace, moved on, finished ones dropped.
    if (!still) {
      const pace = stage === 0 ? 1.2 : 5;
      // A long gap (the tab hidden, the scene scrolled away) owes nothing:
      // otherwise its requests would all burst out at once on return.
      owed += pace * Math.min(0.1, Math.max(0, seconds - last));
      while (owed >= 1) {
        owed -= 1;
        requests.push(planRequest(stage, seconds));
      }
    }
    last = seconds;
    const dots = requests.flatMap((request) => {
      const place = placeOf(request, seconds);
      return place ? [{ request, place }] : [];
    });
    requests = dots.map(({ request }) => request);

    type Drawable = { depth: number; draw: () => void };
    const drawables: Drawable[] = [];
    for (const part of PARTS) {
      const grow = grown(part);
      if (grow <= 0) continue;
      const overloaded = part.id === 's1' && stage === 1;
      const centre = project({ x: part.x, y: 0, z: part.z }, camera);
      drawables.push({
        depth: centre.depth,
        draw: () =>
          drawBox(
            ctx,
            camera,
            part,
            part.height * grow,
            overloaded ? RED : part.color,
            grow,
          ),
      });
    }
    const waiting = new Map<string, number>();
    for (const { place } of dots) {
      if (place.kind === 'moving') {
        const a = partById.get(place.from)!;
        const b = partById.get(place.to)!;
        const point = {
          x: a.x + (b.x - a.x) * place.t,
          y: 0.12,
          z: a.z + (b.z - a.z) * place.t,
        };
        const screen = project(point, camera);
        drawables.push({
          depth: screen.depth + 0.01,
          draw: () =>
            drawDot(ctx, screen, place.back ? GREEN : BLUE, camera.scale),
        });
      } else {
        const part = partById.get(place.at)!;
        if (place.kind === 'waiting') {
          const n = waiting.get(part.id) ?? 0;
          waiting.set(part.id, n + 1);
          const point = {
            x: part.x - part.size / 2 - 0.18 - Math.floor(n / 3) * 0.17,
            y: 0.12,
            z: part.z - 0.17 + (n % 3) * 0.17,
          };
          const screen = project(point, camera);
          drawables.push({
            depth: screen.depth,
            draw: () => drawDot(ctx, screen, BLUE, camera.scale),
          });
        } else {
          const top = project(
            {
              x: part.x,
              y: part.height + 0.35 + place.fade * 0.4,
              z: part.z,
            },
            camera,
          );
          drawables.push({
            depth: Infinity,
            draw: () => {
              ctx.globalAlpha = 1 - place.fade;
              ctx.fillStyle = RED;
              ctx.font = `700 ${Math.round(camera.scale * 0.32)}px system-ui, sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('✕', top.x, top.y);
              ctx.globalAlpha = 1;
            },
          });
        }
      }
    }
    drawables.sort((a, b) => a.depth - b.depth);
    for (const drawable of drawables) drawable.draw();
    for (const part of PARTS) {
      if (grown(part) >= 1) drawLabel(ctx, camera, part);
    }
  };

  const tick = (now: number) => {
    if (visible && !document.hidden) draw(now / 1000);
    frame = requestAnimationFrame(tick);
  };
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  });
  observer.observe(canvas);
  const resize = new ResizeObserver(() => draw(last));
  resize.observe(canvas);

  if (still) {
    draw(0);
    caption.textContent =
      'One server is plenty for a thousand people. A million need a load balancer, more servers and a cache: you build each step and watch it work.';
  } else {
    frame = requestAnimationFrame(tick);
  }
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    resize.disconnect();
  };
}

function drawGround(ctx: CanvasRenderingContext2D, camera: Camera): void {
  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
  for (let x = -5; x <= 5; x += 0.5) {
    for (let z = -3; z <= 3; z += 0.5) {
      const point = project({ x, y: 0, z }, camera);
      ctx.fillRect(point.x - 0.75, point.y - 0.75, 1.5, 1.5);
    }
  }
}

/** Cables along the ground, under the parts and the requests. */
function drawCables(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  cables: [string, string][],
): void {
  ctx.lineWidth = Math.max(1.2, camera.scale * 0.018);
  ctx.strokeStyle = 'rgba(160, 200, 220, 0.28)';
  for (const [from, to] of cables) {
    const a = partById.get(from)!;
    const b = partById.get(to)!;
    const start = project({ x: a.x, y: 0.12, z: a.z }, camera);
    const end = project({ x: b.x, y: 0.12, z: b.z }, camera);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  }
}

/** A box on the ground: its top and the sides that face the viewer. */
function drawBox(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  part: Part,
  height: number,
  color: string,
  opacity: number,
): void {
  const half = part.size / 2;
  const corner = (dx: number, y: number, dz: number) =>
    project({ x: part.x + dx * half, y, z: part.z + dz * half }, camera);
  const faces: {
    points: ReturnType<typeof corner>[];
    normal: Point3;
    shade: number;
  }[] = [
    {
      points: [
        corner(-1, height, -1),
        corner(1, height, -1),
        corner(1, height, 1),
        corner(-1, height, 1),
      ],
      normal: { x: 0, y: 1, z: 0 },
      shade: 0.34,
    },
    {
      points: [
        corner(-1, 0, 1),
        corner(1, 0, 1),
        corner(1, height, 1),
        corner(-1, height, 1),
      ],
      normal: { x: 0, y: 0, z: 1 },
      shade: 0.2,
    },
    {
      points: [
        corner(-1, 0, -1),
        corner(1, 0, -1),
        corner(1, height, -1),
        corner(-1, height, -1),
      ],
      normal: { x: 0, y: 0, z: -1 },
      shade: 0.2,
    },
    {
      points: [
        corner(1, 0, -1),
        corner(1, 0, 1),
        corner(1, height, 1),
        corner(1, height, -1),
      ],
      normal: { x: 1, y: 0, z: 0 },
      shade: 0.12,
    },
    {
      points: [
        corner(-1, 0, -1),
        corner(-1, 0, 1),
        corner(-1, height, 1),
        corner(-1, height, -1),
      ],
      normal: { x: -1, y: 0, z: 0 },
      shade: 0.12,
    },
  ];
  ctx.globalAlpha = opacity;
  for (const face of faces) {
    // Only faces turned towards the viewer: their normal comes nearer.
    const facing = project(face.normal, {
      ...camera,
      cx: 0,
      cy: 0,
      scale: 1,
    }).depth;
    if (facing <= 0) continue;
    ctx.beginPath();
    face.points.forEach((point, i) =>
      i === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y),
    );
    ctx.closePath();
    ctx.fillStyle = '#1b1b1b';
    ctx.fill();
    ctx.fillStyle = withAlpha(color, face.shade);
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = withAlpha(color, 0.85);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawDot(
  ctx: CanvasRenderingContext2D,
  point: { x: number; y: number },
  color: string,
  scale: number,
): void {
  const radius = Math.max(2.5, scale * 0.055);
  ctx.beginPath();
  ctx.arc(point.x, point.y, radius * 2.2, 0, Math.PI * 2);
  ctx.fillStyle = withAlpha(color, 0.18);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawLabel(
  ctx: CanvasRenderingContext2D,
  camera: Camera,
  part: Part,
): void {
  const top = project({ x: part.x, y: part.height + 0.22, z: part.z }, camera);
  ctx.font = `600 ${Math.max(10, Math.round(camera.scale * 0.17))}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = 'rgba(224, 224, 224, 0.9)';
  ctx.fillText(part.label, top.x, top.y);
}

/** "#4fd1a5" at an opacity, as rgba(). */
function withAlpha(hex: string, alpha: number): string {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}
