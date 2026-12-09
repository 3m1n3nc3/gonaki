import type { Map as MapLibre, MapMouseEvent, MapTouchEvent } from "maplibre-gl";

// Desktop Firefox and Safari have no TouchEvent class, so check the shape instead.
const isTouch = (event: Event): event is TouchEvent => "touches" in event;

type Move = (index: number, lngLat: [number, number]) => void;

/** Lets a finger or the mouse drag one point of the shape being drawn, following one touch and stopping cleanly. */
export class PointDrag {
  private index: number | null = null;
  private touchId: number | null = null;
  private frame = 0;
  private droppedAt = 0;
  private last: { x: number; y: number } | null = null;

  constructor(private map: MapLibre, private onMove: () => Move | undefined) {}

  get active() {
    return this.index !== null;
  }

  /** True just after a drop, so the click the browser sends next is not taken as a new tap. */
  get justDropped() {
    return Date.now() - this.droppedAt < 400;
  }

  start(event: MapMouseEvent | MapTouchEvent, index: number) {
    const touch = isTouch(event.originalEvent) ? event.originalEvent : null;
    if (!this.onMove() || this.active) return;
    if (touch && touch.touches.length !== 1) return;
    if (!touch && (event.originalEvent as MouseEvent).button !== 0) return;

    event.preventDefault();
    this.index = index;
    this.touchId = touch ? touch.changedTouches[0].identifier : null;
    this.map.getCanvas().style.cursor = "grabbing";

    window.addEventListener(touch ? "touchmove" : "mousemove", this.follow);
    for (const type of touch ? ["touchstart", "touchend", "touchcancel"] : ["mouseup"]) window.addEventListener(type, this.end);
    window.addEventListener("blur", this.stop);
  }

  stop = () => {
    if (!this.active) return;

    for (const type of ["mousemove", "touchmove"]) window.removeEventListener(type, this.follow);
    for (const type of ["mouseup", "touchstart", "touchend", "touchcancel"]) window.removeEventListener(type, this.end);
    window.removeEventListener("blur", this.stop);
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.last = null;
    this.index = null;
    this.touchId = null;
    this.map.getCanvas().style.cursor = "";
    this.droppedAt = Date.now();
  };

  private end = (event: Event) => {
    // The touchstart that began the drag also reaches here; only a second finger ends it.
    if (isTouch(event) && (event.type === "touchstart" ? event.touches.length < 2 : !this.ownTouch(event.changedTouches))) return;

    if (this.frame) this.apply();
    this.stop();
  };

  private follow = (event: Event) => {
    const at = isTouch(event) ? this.ownTouch(event.touches) : (event as MouseEvent);
    if (!at) return;

    this.last = { x: at.clientX, y: at.clientY };
    this.frame ||= requestAnimationFrame(this.apply);
  };

  private apply = () => {
    this.frame = 0;
    if (!this.last || this.index === null) return;

    const rect = this.map.getCanvas().getBoundingClientRect();
    const { lng, lat } = this.map.unproject([this.last.x - rect.left, this.last.y - rect.top]);
    this.onMove()?.(this.index, [lng, lat]);
  };

  private ownTouch(list: TouchList) {
    return Array.from(list).find((t) => t.identifier === this.touchId);
  }
}
