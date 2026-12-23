import { polylineLength } from '../board/flow.ts';
import type { Scene } from '../board/render.ts';
import {
  STEP_SECONDS,
  TrafficRun,
  travelSecondsFor,
  type TrafficWorld,
} from '../board/traffic.ts';
import type { Design } from '../model/design.ts';
import { computeLatency } from '../simulation/latency.ts';
import {
  formatRequests,
  requestRoutes,
  requestsFrom,
  type Scenario,
} from '../simulation/load.ts';
import { dotsPerSecond, tripReport } from '../simulation/requests.ts';
import { setText } from '../ui/dom.ts';
import { renderTrace, renderWaiting } from '../ui/trafficTrace.ts';

/**
 * Traffic as moving dots: play, pause, step and speed, how many requests a
 * dot stands for, and following one request along its way.
 */
const trafficPanel = document.querySelector<HTMLElement>('#traffic-panel')!;
const trafficPlay = document.querySelector<HTMLElement>('#traffic-play')!;
const trafficStep = document.querySelector<HTMLElement>('#traffic-step')!;
const trafficSpeed =
  document.querySelector<HTMLSelectElement>('#traffic-speed')!;
const trafficFollow = document.querySelector<HTMLElement>('#traffic-follow')!;
const trafficScale = document.querySelector<HTMLElement>('#traffic-scale')!;
const trafficTrace = document.querySelector<HTMLElement>('#traffic-trace')!;

export function createTrafficPanel({
  design,
  scene,
  down,
  scenario,
}: {
  design: Design;
  scene: Scene;
  /** Components taken down. */
  down: ReadonlySet<string>;
  /** The day being simulated, as the sidebar's toggles set it. */
  scenario: () => Scenario;
}): { sync(seconds: number): void } {
  // Requests as dots, while traffic is shown. Still, for those who ask for
  // less motion, until they press play.
  const traffic = new TrafficRun();
  traffic.playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  // What the follow panel shows, so it's only redrawn when that changes.
  let traceShowing = '';

  /** What the dots need: the routes, the load and how long each cable takes. */
  function trafficWorld(load: NonNullable<typeof scene.load>): TrafficWorld {
    return {
      design,
      routes: requestRoutes(design),
      live: requestRoutes(design, down),
      load,
      scenario: scenario(),
      travelSeconds: (from, to) => {
        const cable = design.cables.find(
          (c) =>
            (c.from.nodeId === from && c.to.nodeId === to) ||
            (c.from.nodeId === to && c.to.nodeId === from),
        );
        return travelSecondsFor(
          cable ? polylineLength(cable.rope.points) : 200,
        );
      },
    };
  }

  /** Moves the dots on, and keeps the play, scale and follow panel current. */
  function syncTraffic(seconds: number): void {
    const clients = design.nodes.filter((node) => node.kind === 'client');
    trafficPanel.hidden = scene.load === null || design.nodes.length === 0;
    if (!scene.load || clients.length === 0) {
      scene.traffic = null;
      if (traffic.count > 0 || traffic.followed) traffic.clear();
      return;
    }
    const world = trafficWorld(scene.load);
    traffic.tick(seconds, world);
    if (traffic.playing) scene.trafficTime += seconds * traffic.speed;
    scene.traffic = traffic.dots(world);

    const busiest = Math.max(
      ...clients.map((c) => requestsFrom(c, world.scenario)),
    );
    const perDot = busiest / dotsPerSecond(busiest);
    setText(
      trafficScale,
      perDot < 1
        ? 'Light traffic: dots come more often than requests really do.'
        : perDot < 1.5
          ? 'Each dot is about one request.'
          : `Each dot stands for about ${formatRequests(perDot)} requests.`,
    );
    syncTrace(world);
  }

  function syncTrace(world: TrafficWorld): void {
    const followed = traffic.followed;
    const key = !followed ? '' : `${followed.trip.from}:${followed.ended}`;
    const following = key !== '' || traceShowing === 'asked';
    trafficTrace.hidden = !following;
    trafficFollow.ariaPressed = String(following);
    if (key === traceShowing || (!followed && traceShowing === 'asked')) return;
    traceShowing = key;
    if (!followed) return;
    const nameOf = (id: string) =>
      design.hasNode(id) ? design.nameOf(id) : 'a removed part';
    if (!followed.ended) {
      renderWaiting(trafficTrace, nameOf(followed.trip.from), stopFollowing);
      return;
    }
    const latency = computeLatency(design, world.load, world.scenario).get(
      followed.trip.from,
    );
    renderTrace(trafficTrace, {
      trip: followed.trip,
      report: tripReport(world, followed.trip),
      nameOf,
      p50Ms: latency?.p50Ms ?? null,
      p99Ms: latency?.p99Ms ?? null,
      onAnother: followOne,
      onStop: stopFollowing,
    });
  }

  function followOne(): void {
    traffic.follow();
    traceShowing = 'asked';
    trafficTrace.hidden = false;
    renderWaiting(trafficTrace, 'the busiest users', stopFollowing);
  }

  function stopFollowing(): void {
    traffic.stopFollowing();
    traceShowing = '';
    trafficTrace.hidden = true;
  }

  function showPlaying(): void {
    setText(trafficPlay, traffic.playing ? '⏸' : '▶');
    trafficPlay.ariaLabel = traffic.playing ? 'Pause' : 'Play';
    trafficStep.toggleAttribute('disabled', traffic.playing);
  }
  trafficPlay.addEventListener('click', () => {
    traffic.playing = !traffic.playing;
    showPlaying();
  });
  trafficStep.addEventListener('click', () => {
    if (!scene.load) return;
    traffic.step(trafficWorld(scene.load));
    scene.trafficTime += STEP_SECONDS;
  });
  trafficSpeed.addEventListener('change', () => {
    traffic.speed = Number(trafficSpeed.value);
  });
  trafficFollow.addEventListener('click', () =>
    traffic.followed || traceShowing === 'asked'
      ? stopFollowing()
      : followOne(),
  );
  showPlaying();

  return { sync: syncTraffic };
}
