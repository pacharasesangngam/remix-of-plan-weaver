import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { X, ZoomIn } from "lucide-react";
import type { DetectFloorPlanResult } from "@/types/detection";

type ClassType = "room" | "wall" | "door" | "window";

interface DebugImagesViewerProps {
  debugData: DetectFloorPlanResult["debug"];
  open: boolean;
  onClose: () => void;
}

const CLASS_LABELS: Record<ClassType, string> = {
  room: "Room",
  wall: "Wall",
  door: "Door",
  window: "Window",
};


const DebugImagesViewer = ({ debugData, open, onClose }: DebugImagesViewerProps) => {
  const [selectedClass, setSelectedClass] = useState<ClassType>("room");
  const [zoomed, setZoomed] = useState<{ image: string; label: string } | null>(null);

  const yoloData = debugData?.yolo || {};
  const currentData = yoloData[selectedClass];
  const alignment = debugData?.imageAlignment?.[selectedClass];

  if (!currentData) {
    return (
      <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
        <DialogContent className="max-w-6xl w-full">
          <DialogHeader>
            <DialogTitle>Debug Images - YOLO Detection Comparison</DialogTitle>
          </DialogHeader>
          <div className="text-center py-8 text-muted-foreground">
            No debug data available
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-6xl w-full max-h-[90vh] overflow-hidden flex flex-col">
        {zoomed ? (
          <>
            <DialogHeader>
              <div className="flex items-center justify-between">
                <div>
                  <DialogTitle className="text-sm">{zoomed.label}</DialogTitle>
                </div>
                <button
                  onClick={() => setZoomed(null)}
                  className="p-1 hover:bg-secondary rounded"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </DialogHeader>
            <div className="flex-1 flex items-center justify-center overflow-auto">
              <img
                src={zoomed.image}
                alt={zoomed.label}
                className="max-h-full w-full object-contain"
              />
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Debug Images - YOLO Detection Comparison</DialogTitle>
              <p className="text-xs text-muted-foreground mt-2">
                Compare raw model predictions with final post-processing results
              </p>
            </DialogHeader>

            {/* Class Tabs */}
            <div className="flex gap-2 border-b">
              {(Object.keys(CLASS_LABELS) as ClassType[]).map((classType) => (
                <button
                  key={classType}
                  onClick={() => setSelectedClass(classType)}
                  className={`px-4 py-2 text-sm font-medium transition-colors ${
                    selectedClass === classType
                      ? "border-b-2 border-primary text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {CLASS_LABELS[classType]}
                </button>
              ))}
            </div>

            {/* Content */}
            <div className="flex-1 overflow-auto">
              <div className="p-4 space-y-6">
                {/* Detection Title */}
                <div>
                  <h3 className="text-base font-semibold mb-4">
                    {CLASS_LABELS[selectedClass]} Detection
                  </h3>

                  <div className="mb-4 rounded-lg border border-border bg-secondary/40 px-4 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium">Image alignment</span>
                      <span className="font-mono text-lg font-semibold">{alignment == null ? "N/A" : `${alignment}%`}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Share of final geometry boundary within 4 px of an image edge. Approximate image support, not ground-truth accuracy.
                    </p>
                  </div>

                  {/* Before/After Grid */}
                  <div className="grid grid-cols-2 gap-4">
                    {/* Before Section */}
                    <div className="space-y-3">
                      <div>
                        <h4 className="text-sm font-semibold text-foreground mb-1">
                          Before
                        </h4>
                        <p className="text-xs text-muted-foreground">
                          Raw YOLO Output
                        </p>
                      </div>

                      {currentData.raw ? (
                        <button
                          onClick={() =>
                            setZoomed({
                              image: currentData.raw,
                              label: `${CLASS_LABELS[selectedClass]} - Raw YOLO`,
                            })
                          }
                          className="group relative w-full overflow-hidden rounded-lg border border-border bg-background aspect-video"
                        >
                          <img
                            src={currentData.raw}
                            alt="Raw detection"
                            className="w-full h-full object-contain"
                          />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/30">
                            <ZoomIn className="h-6 w-6 text-white opacity-0 drop-shadow transition-opacity group-hover:opacity-100" />
                          </div>
                        </button>
                      ) : (
                        <div className="w-full aspect-video rounded-lg border border-border bg-secondary flex items-center justify-center text-muted-foreground text-xs">
                          No image
                        </div>
                      )}

                      <div className="bg-secondary/50 rounded px-3 py-2 text-xs">
                        <span className="font-semibold">Detections:</span>
                        <span className="ml-2 font-mono">{currentData.rawCount}</span>
                      </div>
                    </div>

                    {/* After Section */}
                    <div className="space-y-3">
                      <div>
                        <h4 className="text-sm font-semibold text-foreground mb-1">
                          After
                        </h4>
                        <p className="text-xs text-muted-foreground">
                          Final Post-processing
                        </p>
                      </div>

                      {currentData.final ? (
                        <button
                          onClick={() =>
                            setZoomed({
                              image: currentData.final,
                              label: `${CLASS_LABELS[selectedClass]} - Final`,
                            })
                          }
                          className="group relative w-full overflow-hidden rounded-lg border border-border bg-background aspect-video"
                        >
                          <img
                            src={currentData.final}
                            alt="Final detection"
                            className="w-full h-full object-contain"
                          />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/30">
                            <ZoomIn className="h-6 w-6 text-white opacity-0 drop-shadow transition-opacity group-hover:opacity-100" />
                          </div>
                        </button>
                      ) : (
                        <div className="w-full aspect-video rounded-lg border border-border bg-secondary flex items-center justify-center text-muted-foreground text-xs">
                          No image
                        </div>
                      )}

                      <div className="bg-secondary/50 rounded px-3 py-2 text-xs">
                        <span className="font-semibold">Results:</span>
                        <span className="ml-2 font-mono">{currentData.finalCount}</span>
                      </div>
                    </div>
                  </div>

                  {/* Processing Summary */}
                  <div className="mt-6 pt-6 border-t">
                    <h4 className="text-sm font-semibold mb-3">Processing Summary</h4>
                    <div className="grid grid-cols-3 gap-4">
                      <div className="rounded-lg bg-secondary/50 px-4 py-3">
                        <p className="text-xs text-muted-foreground mb-1">Raw</p>
                        <p className="text-lg font-semibold font-mono">
                          {currentData.rawCount}
                        </p>
                        <p className="text-xs text-muted-foreground">Detections</p>
                      </div>

                      <div className="rounded-lg bg-secondary/50 px-4 py-3">
                        <p className="text-xs text-muted-foreground mb-1">Final</p>
                        <p className="text-lg font-semibold font-mono">
                          {currentData.finalCount}
                        </p>
                        <p className="text-xs text-muted-foreground">Results</p>
                      </div>

                      <div className="rounded-lg bg-secondary/50 px-4 py-3">
                        <p className="text-xs text-muted-foreground mb-1">Changes</p>
                        <p className="text-lg font-semibold font-mono text-orange-500">
                          {currentData.rawCount - currentData.finalCount}
                        </p>
                        <p className="text-xs text-muted-foreground">Filtered out</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default DebugImagesViewer;
