import type { NormalizedPoint, Room } from "./floorplan";
import type { WallTextureId } from "./materialCatalog";

export type { BBox, NormalizedPoint } from "./floorplan";

export interface DetectedDoor {
  id: string;
  bbox: import("./floorplan").BBox;
  polygon?: NormalizedPoint[] | null;
  widthPx?: number;
  widthM?: number;
  scgDoorCode?: string;
  doorName?: string;
  doorMaterial?: string;
  doorColor?: string;
  frameColor?: string;
  useBlenderModel?: string;
  /** The wall selected by the user. AI detections may leave this unresolved. */
  wallId?: string;
  /** Cached attachment fractions; never the size source once planSegment exists. */
  wallSpan?: { start: number; end: number };
  /** Independent opening endpoints in normalized plan coordinates. */
  planSegment?: { start: NormalizedPoint; end: NormalizedPoint };
  heightM?: number;
  sillHeightM?: number;
}

export interface DetectedWindow {
  id: string;
  bbox: import("./floorplan").BBox;
  polygon?: NormalizedPoint[] | null;
  widthPx?: number;
  widthM?: number;
  scgWindowCode?: string;
  windowName?: string;
  windowMaterial?: string;
  frameColor?: string;
  glassColor?: string;
  useBlenderModel?: string;
  /** The wall selected by the user. AI detections may leave this unresolved. */
  wallId?: string;
  /** Cached attachment fractions; never the size source once planSegment exists. */
  wallSpan?: { start: number; end: number };
  /** Independent opening endpoints in normalized plan coordinates. */
  planSegment?: { start: NormalizedPoint; end: NormalizedPoint };
  heightM?: number;
  sillHeightM?: number;
}

export interface DetectedWallSegment {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  type: "exterior" | "interior";
  thickness?: number;
  thicknessRatio?: number;
  wallHeight?: number;
  scgPaintCode?: string;
  wallColor?: string;
  wallFinish?: string;
  wallTexture?: WallTextureId;
}

export interface DetectionResult {
  rooms: Room[];
  walls: DetectedWallSegment[];
  doors: DetectedDoor[];
  windows: DetectedWindow[];
  summary?: string;
}

export interface DebugClassData {
  raw: string;
  rawCount: number;
  final: string;
  finalCount: number;
}

export interface DetectFloorPlanResult extends DetectionResult {
  usedModel?: string;
  usedMock?: boolean;
  image?: string;
  cleanImage?: string;
  debugImages?: Record<string, string>;
  debug?: {
    imageAlignment?: Partial<Record<"room" | "wall" | "door" | "window", number | null>>;
    yolo?: {
      room?: DebugClassData;
      wall?: DebugClassData;
      door?: DebugClassData;
      window?: DebugClassData;
    };
  };
}
