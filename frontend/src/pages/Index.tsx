import { notify, notificationText as nt } from "@/lib/notify";
import LanguageSwitcher, { type Language } from "@/components/LanguageSwitcher";
import { withDefaultWallHeight } from "@/lib/wallMetrics";
import { rehostOpening, type OpeningKind } from "@/lib/openingModel";
import { setRoomWallHeight } from "@/lib/roomWallHeight";
import { isCalibrationDimension, preservesConfirmedDimensions, rebindConfirmedDimensions, type ConfirmedDimension } from "@/lib/confirmedDimensions";
import { proposeWallBody, proposeWallEndpoint, proposeWallLength, type LengthRequest, type GeometrySnapshot } from "@/lib/wallLengthEdit";
import { useState, useCallback, useEffect, useReducer, useMemo } from "react";
import { ChevronLeft, Loader2, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import Sidebar from "@/components/Sidebar";
import RightPanel from "@/components/RightPanel";
import WallReview from "@/components/WallReview";
import SplashScreen from "@/components/SplashScreen";
import { LogoutButton } from "@/components/AuthGate";
import StartScreen from "@/components/StartScreen";
import DrawPlan from "@/components/DrawPlan";
import FurniturePlanner from "@/components/FurniturePlanner";
import { DRAW_PLAN_SIZE } from "@/lib/manualPlan";
import { detectFloorPlan } from "@/services/floorplanAI";
import type { FloorPlanProject } from "@/lib/projectIO";
import { createFloorPlanProject, downloadProjectJson, savedCalibrationStatus } from "@/lib/projectIO";
import { initialHistory, projectHistoryReducer, emptyProject, type ProjectState, type ActionInfo } from "@/lib/projectHistory";
import { ProjectActionContext, ProjectInputActions, isNativeUndoTarget } from "@/components/ProjectActionContext";
import { toast } from "@/hooks/use-toast";
import { geometryChanged, validWall } from "@/lib/wallGeometry";
import { hasCalibration, rescalePlanDimensions } from "@/lib/wallMetrics";
import { initializeDetectedWalls } from "@/lib/wallMetrics";
import type { DetectedWallSegment, DetectedDoor, DetectedWindow, DetectFloorPlanResult } from "@/types/detection";
import type { Room, FloorPlanData, AppMode, DimensionUnit } from "@/types/floorplan";

const Index = () => {
  const [language, setLanguage] = useState<Language>(() => {
    try { return (localStorage.getItem("app-language") ?? localStorage.getItem("login-language")) === "th" ? "th" : "en"; }
    catch { return "en"; }
  });
  const changeLanguage = (next: Language) => {
    setLanguage(next);
    try { localStorage.setItem("app-language", next); } catch { /* Optional preference. */ }
  };
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted]           = useState(false);
  const [showSplash, setShowSplash]   = useState(true);
  const [workflow, setWorkflow] = useState<"upload" | "draw" | null>(null);
  const [showStart, setShowStart] = useState(true);
  const [placingFurniture, setPlacingFurniture] = useState(false);
  const [mode, setMode]               = useState<AppMode>("simple");
  const [imageUrl, setImageUrl]       = useState<string | null>(null);
  useEffect(() => setPlacingFurniture(false), [imageUrl, workflow, showStart]);
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageName, setImageName]     = useState<string | null>(null);
  const [originalImageUrl, setOriginalImageUrl] = useState<string | null>(null);
  const [fileType, setFileType]       = useState<string | null>(null);
  const [imageFile, setImageFile]     = useState<File | null>(null);
  const [detected, setDetected]       = useState(false);
  const [detecting, setDetecting]     = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [generated, setGenerated]     = useState(false);
  // FIX: เริ่มต้น scale = 0 เพื่อให้ WallReview รู้ว่ายังไม่ calibrate
  // scale จะถูก set จริงเมื่อผู้ใช้กด Apply ใน calibration flow เท่านั้น
  const [debugMode, setDebugMode]     = useState(true);
  const [debugData, setDebugData] = useState<DetectFloorPlanResult["debug"] | null>(null);
  const [cleanImageUrl, setCleanImageUrl] = useState<string | null>(null);
  const [editorHistory, dispatch] = useReducer(projectHistoryReducer, undefined, () => initialHistory());
  const { rooms, walls, doors, windows, calibrationStatus, scale, unit, planW, planH, screenPpm, wallHeightMeter } = editorHistory.present;
  const editProject = useCallback((update: (project: ProjectState) => ProjectState, info: ActionInfo) => dispatch({ type: "edit", update, info }), []);
  const actions = useMemo(() => ({
    active: !!editorHistory.pending,
    begin: (info?: ActionInfo) => dispatch({ type: "begin", info }),
    commit: () => dispatch({ type: "commit" }),
    cancel: () => dispatch({ type: "cancel" }),
    run: (info: ActionInfo, update: () => void) => {
      dispatch({ type: "begin", info });
      try { update(); dispatch({ type: "commit" }); }
      catch (error) { dispatch({ type: "cancel" }); throw error; }
    },
  }), [editorHistory.pending]);
  const undoEditorAction = useCallback((source: "review" | "3d" = "3d") => {
    const entry = editorHistory.past.at(-1);
    if (source === "review" && entry?.threeOnly) toast({ description: `Undid ${entry.label}` });
    dispatch({ type: "undo" });
  }, [editorHistory.past]);
  const redoEditorAction = useCallback((source: "review" | "3d" = "3d") => {
    const entry = editorHistory.future[0];
    if (source === "review" && entry?.threeOnly) toast({ description: `Redid ${entry.label}` });
    dispatch({ type: "redo" });
  }, [editorHistory.future]);
  const setScale = useCallback((nextScale: number) => editProject(p => {
    const dimensions = rescalePlanDimensions(p.planW, p.planH, p.scale, nextScale);
    return { ...p, confirmedDimensions: [], calibrationStatus: hasCalibration(p.calibrationStatus, nextScale, dimensions.planWidth, dimensions.planHeight) ? "calibrated" : "uncalibrated", scale: nextScale, planW: dimensions.planWidth, planH: dimensions.planHeight };
  }, { label: "calibration change" }), [editProject]);
  const setUnit = useCallback((unit: DimensionUnit) => editProject(p => ({ ...p, unit }), { label: "unit change" }), [editProject]);
  const setConfirmedCalibration = useCallback((confirmedDimensions: ConfirmedDimension[]) => editProject(p => ({ ...p, confirmedDimensions }), { label: "calibration change" }), [editProject]);
  const setPlanSize = useCallback((planW: number, planH: number) => editProject(p => ({ ...p, planW, planH, calibrationStatus: hasCalibration("calibrated", p.scale, planW, planH) ? "calibrated" : "uncalibrated" }), { label: "calibration change" }), [editProject]);
  const setScreenPpm = useCallback((screenPpm: number) => editProject(p => ({ ...p, screenPpm }), { label: "calibration change" }), [editProject]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z" || isNativeUndoTarget(event.target)) return;
      event.preventDefault();
      const source = generated ? "3d" : "review";
      if (event.shiftKey) redoEditorAction(source); else undoEditorAction(source);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undoEditorAction, redoEditorAction, generated]);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleImageUpload = useCallback((file: File) => {
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    setOriginalImageUrl(url);
    setFileType(file.type || null);
    setImageFile(file);
    setImageName(file.name || null);
    setImageDataUrl(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setImageDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
    setDetected(false);
    setGenerated(false);
    setDetectError(null);
    dispatch({ type: "reset", project: { ...emptyProject(), unit, wallHeightMeter } });
    setDebugData(null);
    setCleanImageUrl(null);

  }, [unit, wallHeightMeter]);

  const handleClear = useCallback(() => {
    setImageUrl(null);
    setImageDataUrl(null);
    setImageName(null);
    setFileType(null);
    setImageFile(null);
    setOriginalImageUrl(null);
    dispatch({ type: "reset", project: { ...emptyProject(), unit, wallHeightMeter } });
    setDetected(false);
    setDetecting(false);
    setDetectError(null);
    setGenerated(false);
    setDebugData(null);
    setCleanImageUrl(null);

  }, [unit, wallHeightMeter]);

  const handleWallHeightChange = useCallback((height: number) => {
    editProject(p => withDefaultWallHeight(p, height), { label: "default wall height change" });
  }, [editProject]);

  const handleDetect = useCallback(async () => {
    if (!imageFile) return;
    setDetecting(true);
    setDetectError(null);
    try {
      const result = await detectFloorPlan(imageFile, debugMode, undefined, wallHeightMeter);
      console.log("[DEBUG] detectFloorPlan result.debug:", result.debug);
      if (result.cleanImage) {
        setCleanImageUrl(result.cleanImage);
      }
      dispatch({ type: "reset", project: { ...editorHistory.present, confirmedDimensions: [], rooms: result.rooms.map((room, index) => ({ ...room, name: `Room ${index + 1}` })),
        walls: initializeDetectedWalls(result.walls),
        doors: result.doors, windows: result.windows } });
      setDebugData(result.debug ?? null);
      console.log("[DEBUG] setDebugData called with:", result.debug ?? null);
      setDetected(true);
      setGenerated(false);
    } catch (err: unknown) {
      setDetectError(err instanceof Error ? err.message : String(err));
      notify("destructive", nt("Could not process this plan", "วิเคราะห์แปลนไม่สำเร็จ"), nt("Check the file and your connection, then try again.", "กรุณาตรวจสอบไฟล์และการเชื่อมต่อ แล้วลองอีกครั้ง"));
    } finally {
      setDetecting(false);
    }
  }, [imageFile, debugMode, wallHeightMeter, editorHistory.present]);

  const fieldInfo = (kind: string, field: string): ActionInfo => {
    const names: Record<string, string> = { wallColor: "color", floorColor: "floor color", wallHeight: "height", wallTexture: "texture", scgPaintCode: "paint", wallFinish: "finish", tileCode: "tile", frameColor: "frame color", glassColor: "glass color", doorColor: "color", useBlenderModel: "model" };
    const threeOnly = /Color|Texture|Paint|Finish|tile|material|Material|scg|Name|Blender/.test(field);
    return { label: `${kind} ${names[field] ?? field} change`, threeOnly };
  };
  const handleRoomUpdate = useCallback((id: string, field: keyof Room, value: number | string) => {
    if (field === "wallHeight") {
      editProject(p => setRoomWallHeight(p, id, Number(value)), fieldInfo("room", field));
      return;
    }
    editProject(p => ({ ...p, rooms: p.rooms.map(r => r.id === id ? { ...r, [field]: value,
      confidence: field === "width" || field === "height" ? "manual" : r.confidence,
      ...(field === "width" || field === "height" ? { areaSqm: undefined } : {}),
    } : r) }), fieldInfo("room", field));
  }, [editProject]);
  const handleRoomPatch = useCallback((id: string, patch: Partial<Room>) => {
    editProject(p => ({ ...p, rooms: p.rooms.map(r => r.id === id ? { ...r, ...patch } : r) }), { label: "room material change", threeOnly: true });
  }, [editProject]);
  const handleWallLengthCommit = useCallback((request: LengthRequest, base: GeometrySnapshot, width: number, height: number) => {
    // Evaluated eagerly so a refused length can say why. Dropping the reason
    // made every rejection look identical to "the field did nothing".
    const p = editorHistory.present;
    if (!hasCalibration(p.calibrationStatus, p.scale, p.planW, p.planH) || p.planW !== width || p.planH !== height
      || p.walls !== base.walls || p.doors !== base.doors || p.windows !== base.windows || p.rooms !== base.rooms
      || p.confirmedDimensions !== base.confirmedDimensions) return;
    const candidate = proposeWallLength(p, request, p.planW, p.planH);
    if ("reason" in candidate) {
      toast({ description: candidate.reason });
      return;
    }
    editProject(current => current.walls === p.walls ? { ...current, ...candidate.geometry } : current, { label: "wall length change" });
  }, [editProject, editorHistory.present]);
  const handleWallGeometryCommit = useCallback((updatedWalls: DetectedWallSegment[], options?: { exact?: boolean }) => {
    // Evaluated eagerly so a rejection can be reported. Returning the previous
    // project made every refusal look identical to "the drag did nothing".
    const p = editorHistory.present;
    const reject = (description: string) => toast({ description });
    if (updatedWalls.length !== p.walls.length || updatedWalls.some((wall, index) => wall.id !== p.walls[index].id)) {
      reject("That wall change no longer matches the plan, so nothing was moved.");
      return;
    }
    if (updatedWalls.some((wall, index) => geometryChanged(p.walls[index], wall) && !validWall(wall))) {
      reject("That would collapse a wall, so nothing was moved.");
      return;
    }
    const endpointCandidate = proposeWallEndpoint(p, updatedWalls, p.planW, p.planH, options);
    if (endpointCandidate) {
      if ("reason" in endpointCandidate) {
        reject(endpointCandidate.reason);
      } else {
        editProject(current => current.walls === p.walls ? { ...current, ...endpointCandidate.geometry } : current, { label: "wall geometry change" });
      }
      return;
    }
    const bodyCandidate = proposeWallBody(p, updatedWalls, p.planW, p.planH);
    if (bodyCandidate) {
      if ("reason" in bodyCandidate) reject(bodyCandidate.reason);
      else editProject(current => current.walls === p.walls ? { ...current, ...bodyCandidate.geometry } : current, { label: "wall body change" });
      return;
    }
    if (!preservesConfirmedDimensions(updatedWalls, p.confirmedDimensions?.filter(isCalibrationDimension), p.planW, p.planH)) {
      reject("That would stretch a confirmed calibration span. Try editing the other end or the overall span.");
      return;
    }
    editProject(current => current.walls === p.walls ? { ...current, walls: updatedWalls } : current, { label: "wall geometry change" });
  }, [editProject, editorHistory.present]);
  const handleWallUpdate = useCallback((id: string, field: keyof DetectedWallSegment, value: number | string) => {
    editProject(p => {
      const walls = p.walls.map(item => item.id === id ? { ...item, [field]: value } : item);
      return preservesConfirmedDimensions(walls, p.confirmedDimensions?.filter(isCalibrationDimension), p.planW, p.planH) ? { ...p, walls } : p;
    }, fieldInfo("wall", field));
  }, [editProject]);
  const handleWallAdd = useCallback((item: DetectedWallSegment) => {
    editProject(p => ({ ...p, walls: [...p.walls, item] }), { label: "wall creation" });
  }, [editProject]);
  const handleOpeningRehost = useCallback((kind: OpeningKind, id: string, wallId: string, point: { x: number; y: number }) => {
    editProject(p => {
      const items = kind === "door" ? p.doors : p.windows;
      const original = items.find(item => item.id === id);
      if (!original) return p;
      const updated = rehostOpening(original, kind, wallId, point, p.walls, p.doors, p.windows, p.planW || 20, p.planH || 20, p.wallHeightMeter);
      return updated ? { ...p, [kind === "door" ? "doors" : "windows"]: items.map(item => item.id === id ? updated : item) } : p;
    }, { label: "opening wall change" });
  }, [editProject]);
  const handleDoorUpdate = useCallback((id: string, field: keyof DetectedDoor, value: DetectedDoor[keyof DetectedDoor]) => {
    editProject(p => ({ ...p, doors: p.doors.map(item => item.id === id ? { ...item, [field]: value } : item) }), fieldInfo("door", field));
  }, [editProject]);
  const handleDoorAdd = useCallback((item: DetectedDoor) => {
    editProject(p => ({ ...p, doors: [...p.doors, item] }), { label: "door creation" });
  }, [editProject]);
  const handleWindowUpdate = useCallback((id: string, field: keyof DetectedWindow, value: DetectedWindow[keyof DetectedWindow]) => {
    editProject(p => ({ ...p, windows: p.windows.map(item => item.id === id ? { ...item, [field]: value } : item) }), fieldInfo("window", field));
  }, [editProject]);
  const handleWindowAdd = useCallback((item: DetectedWindow) => {
    editProject(p => ({ ...p, windows: [...p.windows, item] }), { label: "window creation" });
  }, [editProject]);
  const handleRoomDelete = useCallback((id: string) => {
    editProject(p => ({ ...p, rooms: p.rooms.filter(item => item.id !== id) }), { label: "room deletion" });
  }, [editProject]);
  const handleWallDelete = useCallback((id: string) => {
    editProject(p => {
      const walls = p.walls.filter(item => item.id !== id);
      return { ...p, walls, confirmedDimensions: rebindConfirmedDimensions(p.confirmedDimensions, walls) };
    }, { label: "wall deletion" });
  }, [editProject]);
  const handleDoorDelete = useCallback((id: string) => {
    editProject(p => ({ ...p, doors: p.doors.filter(item => item.id !== id) }), { label: "door deletion" });
  }, [editProject]);
  const handleWindowDelete = useCallback((id: string) => {
    editProject(p => ({ ...p, windows: p.windows.filter(item => item.id !== id) }), { label: "window deletion" });
  }, [editProject]);

  const handleGenerate = useCallback(() => { dispatch({ type: "commit" }); setGenerated(true); }, []);

  const handleProjectImport = useCallback((project: FloorPlanProject) => {
    setWorkflow(project.meta.editorMode ?? "upload");
    setShowStart(false);
    const importedImageUrl = project.image?.dataUrl ?? null;
    setImageUrl(importedImageUrl);
    setImageDataUrl(importedImageUrl);
    setImageName(project.image?.name ?? null);
    setOriginalImageUrl(importedImageUrl);
    setFileType(project.image?.fileType ?? null);
    setImageFile(null);
    dispatch({ type: "reset", project: { ...emptyProject(), furniture: project.furniture ?? [], rooms: project.rooms, walls: project.walls,
      doors: project.doors, windows: project.windows, wallHeightMeter: project.meta.wallHeightMeter ?? 2.8, unit: project.meta.unit, scale: project.meta.scale,
      confirmedDimensions: project.meta.confirmedDimensions ?? [], calibrationStatus: savedCalibrationStatus(project.meta), planW: project.meta.planWidth, planH: project.meta.planHeight } });
    setDetected(true);
    setDetecting(false);
    setDetectError(null);
    setDebugData(null);
    setCleanImageUrl(project.image?.cleanDataUrl ?? null);
    setGenerated(true);
  }, []);

  const floorPlanData: FloorPlanData = { meta: { unit, scale }, rooms };
  const projectData = createFloorPlanProject({
    furniture: editorHistory.present.furniture,
    confirmedDimensions: editorHistory.present.confirmedDimensions,
    calibrationStatus,
    editorMode: workflow ?? "upload",
    unit,
    scale,
    planWidth: planW,
    planHeight: planH,
    wallHeightMeter,
    rooms,
    walls,
    doors,
    windows,
    image: imageDataUrl
      ? {
          dataUrl: imageDataUrl,
          cleanDataUrl: cleanImageUrl,
          fileType,
          name: imageName ?? undefined,
        }
      : null,
  });
  // Use the clean preprocessed image (same coordinate space as detected walls/rooms).
  // Falls back to the annotated preview, then the original uploaded image.
  const wallReviewBackgroundUrl = cleanImageUrl ?? imageUrl;
  const chooseWorkflow = (next: "upload" | "draw") => {
    if (workflow === next) { setShowStart(false); return; }
    if (workflow && (imageUrl || walls.length || rooms.length) && !window.confirm("เริ่มโหมดใหม่จะล้างงานปัจจุบัน กรุณาบันทึกโปรเจกต์ก่อน ต้องการเริ่มใหม่หรือไม่?")) return;
    handleClear();
    setWorkflow(next);
    setShowStart(false);
    if (next === "draw") dispatch({ type: "reset", project: { ...emptyProject(), calibrationStatus: "calibrated", planW: DRAW_PLAN_SIZE, planH: DRAW_PLAN_SIZE, scale: DRAW_PLAN_SIZE / 1000, screenPpm: 1000 / DRAW_PLAN_SIZE } });
  };
  return (
    <ProjectActionContext.Provider value={actions}><ProjectInputActions>
      {showSplash && <SplashScreen onComplete={() => setShowSplash(false)} />}
      <div className="h-screen flex flex-col bg-background overflow-hidden">
        <header className="shrink-0 border-b border-border bg-card/50 backdrop-blur-sm">
          <div className="px-4 py-3 flex flex-wrap gap-3 items-center justify-between">
            <div className="flex items-center gap-3">
              {generated && !showStart && (
                <button
                  onClick={() => { dispatch({ type: "cancel" }); setGenerated(false); }}
                  className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors group mr-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
                  {workflow === "draw" ? "Back to Review" : "Back to Review"}
                </button>
              )}
              <h1 className="text-sm font-semibold text-foreground tracking-tight font-sans">
                <button type="button" onClick={() => { dispatch({ type: "cancel" }); setShowStart(true); }}
                  className="rounded-sm transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  Sketch to Spec
                </button>
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
            <LanguageSwitcher language={language} onChange={changeLanguage} />
            
            {/* Temporarily hidden: Furniture Layout action. Implementation stays intact in FurniturePlanner + placingFurniture below.
            {!showStart && workflow === "upload" && detected && <button disabled={detecting} className="rounded-xl border px-3 py-2 text-xs hover:bg-accent disabled:opacity-50" onClick={() => { dispatch({ type: "cancel" }); setGenerated(false); setPlacingFurniture(value => !value); }}>{placingFurniture ? "กลับไปตรวจแปลน" : "จัดวางเฟอร์นิเจอร์"}</button>} */}
            {!showStart && !detecting && (detected || workflow === "draw") && <button className="rounded-xl border px-3 py-2 text-xs hover:bg-accent" onClick={() => downloadProjectJson(projectData)}>Download Project</button>}
            <button
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs text-muted-foreground transition-colors hover:text-foreground"
              aria-label="Toggle theme"
            >
              {mounted && theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {mounted && theme === "dark" ? "Light" : "Dark"}
            </button>
            <LogoutButton />
            </div>
          </div>
        </header>

        {showStart ? <StartScreen language={language} onChoose={chooseWorkflow} onImport={project => {
          if (workflow && (imageUrl || rooms.length || walls.length) && !window.confirm("เปิดโปรเจกต์นี้แทนงานปัจจุบัน? กรุณาบันทึกงานเดิมก่อน")) return;
          handleProjectImport(project);
        }} /> : <div className="flex-1 flex min-h-0">
          {workflow !== "draw" && !placingFurniture && <Sidebar
            mode={mode}
            unit={unit}
            imageUrl={imageUrl}
            fileType={fileType}
            fileName={imageName}
            fileSize={imageFile?.size ?? null}
            rooms={rooms}
            detected={detected}
            detecting={detecting}
            scale={scale}
            debugMode={debugMode}
            debugData={debugData}
            onImageUpload={handleImageUpload}
            onClear={handleClear}
            onDetect={handleDetect}
            onRoomUpdate={handleRoomUpdate}
            onScaleChange={setScale}
            onUnitChange={setUnit}
            onGenerate={handleGenerate}
            onDebugToggle={() => setDebugMode((value) => !value)}
            floorPlanData={floorPlanData}
            projectData={projectData}
            onProjectImport={handleProjectImport}
          />}

          {workflow === "draw" && !generated ? <DrawPlan project={editorHistory.present} onEdit={editProject} onGenerate={handleGenerate}
            canUndo={editorHistory.past.length > 0 || !!editorHistory.pending} canRedo={editorHistory.future.length > 0 && !editorHistory.pending}
            onUndo={() => undoEditorAction("review")} onRedo={() => redoEditorAction("review")} /> : detecting ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-5">
              <Loader2 className="w-10 h-10 text-primary animate-spin" />
              <p className="text-sm text-muted-foreground">AI กำลังวิเคราะห์แปลนผัง…</p>
            </div>
          ) : detectError ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8">
              <p className="text-sm font-semibold text-foreground">Failed Detection</p>
              <p className="text-xs text-muted-foreground">{detectError}</p>
              <button onClick={() => setDetectError(null)} className="text-xs text-primary hover:underline">
                Try again
              </button>
            </div>
          ) : workflow === "upload" && detected && placingFurniture && !generated ? (
            <FurniturePlanner project={editorHistory.present} imageUrl={wallReviewBackgroundUrl}
              onEdit={editProject} onBack={() => setPlacingFurniture(false)}
              onGenerate={() => { setPlacingFurniture(false); handleGenerate(); }}
              canUndo={editorHistory.past.length > 0 || !!editorHistory.pending}
              canRedo={editorHistory.future.length > 0 && !editorHistory.pending}
              onUndo={() => undoEditorAction("review")} onRedo={() => redoEditorAction("review")} />
          ) : detected && !generated ? (
            <WallReview
              rooms={rooms}
              unit={unit}
              imageUrl={imageUrl}
              backgroundImageUrl={wallReviewBackgroundUrl}
              walls={walls}
              doors={doors}
              windows={windows}
              calibrationStatus={calibrationStatus}
              scale={scale}
              planWidth={planW}
              planHeight={planH}
              onScaleChange={setScale}
              onPlanSizeChange={setPlanSize}
              onPpmChange={setScreenPpm}
              confirmedDimensions={editorHistory.present.confirmedDimensions}
              onConfirmedCalibration={setConfirmedCalibration}
              wallHeightMeter={wallHeightMeter}
              onWallHeightChange={handleWallHeightChange}
              onRoomUpdate={handleRoomUpdate}
              onRoomDelete={handleRoomDelete}
              onWallUpdate={handleWallUpdate}
              onWallGeometryCommit={handleWallGeometryCommit}
              onWallLengthCommit={handleWallLengthCommit}
              onWallAdd={handleWallAdd}
              onWallDelete={handleWallDelete}
              onDoorDelete={handleDoorDelete}
              onDoorAdd={handleDoorAdd}
              onOpeningRehost={handleOpeningRehost}
              onDoorUpdate={handleDoorUpdate}
              onWindowDelete={handleWindowDelete}
              onWindowAdd={handleWindowAdd}
              onWindowUpdate={handleWindowUpdate}
              canUndo={editorHistory.past.length > 0 || !!editorHistory.pending}
              canRedo={editorHistory.future.length > 0 && !editorHistory.pending}
              onUndo={() => undoEditorAction("review")}
              onRedo={() => redoEditorAction("review")}
              onGenerate={handleGenerate}            />
          ) : imageUrl && !generated ? (
            <div className="flex-1 flex flex-col items-center justify-center bg-background relative overflow-hidden p-6 gap-4">
              {fileType === "application/pdf" ? (
                <iframe src={imageUrl} title="Floor plan PDF preview" className="h-full w-full rounded-2xl border border-border bg-card" />
              ) : (
                <img src={imageUrl} alt="Floor plan preview" className="max-w-full max-h-full object-contain" />
              )}
            </div>
          ) : (
            <RightPanel
              wallHeightMeter={wallHeightMeter}
              onWallHeightChange={handleWallHeightChange}
              furniture={editorHistory.present.furniture}
              calibrationStatus={calibrationStatus}
              scale={scale}
              rooms={rooms}
              generated={generated}
              walls={walls}
              doors={doors}
              windows={windows}
              planWidth={planW}
              planHeight={planH}
              originalPlanUrl={originalImageUrl}
              originalPlanName={imageName}
              originalPlanIsPdf={fileType === "application/pdf"}
              onRoomUpdate={handleRoomUpdate}
              onRoomPatch={handleRoomPatch}
              onRoomDelete={handleRoomDelete}
              onWallUpdate={handleWallUpdate}
              onWallAdd={handleWallAdd}
              onWallGeometryCommit={handleWallGeometryCommit}
              onOpeningRehost={handleOpeningRehost}
              onWallDelete={handleWallDelete}
              onDoorAdd={handleDoorAdd}
              onDoorUpdate={handleDoorUpdate}
              onDoorDelete={handleDoorDelete}
              onWindowAdd={handleWindowAdd}
              onWindowUpdate={handleWindowUpdate}
              onWindowDelete={handleWindowDelete}
              onBack={() => { dispatch({ type: "cancel" }); setGenerated(false); }}
              canUndo={editorHistory.past.length > 0 || !!editorHistory.pending}
              canRedo={editorHistory.future.length > 0 && !editorHistory.pending}
              onUndo={() => undoEditorAction("3d")}
              onRedo={() => redoEditorAction("3d")}
            />
          )}
        </div>}
      </div>
    </ProjectInputActions></ProjectActionContext.Provider>
  );
};

export default Index;
