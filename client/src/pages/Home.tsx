import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { useRef, useState, useEffect } from "react";
import { trpc } from "@/lib/trpc";
import { Loader2, Upload, Camera, Trash2, History } from "lucide-react";
import { APP_LOGO, APP_TITLE } from "@/const";
import { storagePut } from "@/lib/storage";

interface UploadResponse {
  insertId?: number;
  id?: number;
  [key: string]: any;
}

interface DetectedObject {
  label: string;
  confidence: number;
  bbox: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export default function Home() {
  const { user, loading: authLoading, isAuthenticated, logout } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [confidenceThreshold, setConfidenceThreshold] = useState(50);
  const [detectedObjects, setDetectedObjects] = useState<DetectedObject[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentDetectionId, setCurrentDetectionId] = useState<number | null>(null);
  const [imageWidth, setImageWidth] = useState(0);
  const [imageHeight, setImageHeight] = useState(0);
  const [showHistory, setShowHistory] = useState(false);

  const uploadMutation = trpc.detection.upload.useMutation();
  const detectMutation = trpc.detection.detect.useMutation();
  const historyQuery = trpc.detection.getHistory.useQuery({ limit: 50, offset: 0 }, { enabled: showHistory });
  const settingsQuery = trpc.settings.get.useQuery();

  useEffect(() => {
    if (settingsQuery.data) {
      setConfidenceThreshold(settingsQuery.data.defaultConfidenceThreshold || 50);
    }
  }, [settingsQuery.data]);

  const handleImageSelect = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      alert("Please select a valid image file");
      return;
    }

    setImageFile(file);

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        setImageWidth(img.width);
        setImageHeight(img.height);
        setSelectedImage(e.target?.result as string);
        setDetectedObjects([]);
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleImageSelect(file);
    }
  };

  const handleCameraCapture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleImageSelect(file);
    }
  };

  const handleDetect = async () => {
    if (!selectedImage || !imageFile) {
      alert("Please select an image first");
      return;
    }

    setIsProcessing(true);
    try {
      const fileBuffer = await imageFile.arrayBuffer();
      const fileKey = `detections/${user?.id}/${Date.now()}-${imageFile.name}`;
      
      const { url } = await storagePut(fileKey, new Uint8Array(fileBuffer), imageFile.type);

      const uploadResult: UploadResponse = await uploadMutation.mutateAsync({
        fileName: imageFile.name,
        mimeType: imageFile.type,
        imageWidth,
        imageHeight,
        imageUrl: url,
        imageKey: fileKey,
      });

      const detectionId = (uploadResult as any)?.insertId || (uploadResult as any)?.[0]?.id || Date.now();
      setCurrentDetectionId(detectionId);

      const detectionResult = await detectMutation.mutateAsync({
        detectionId,
        confidenceThreshold,
      });

      if (detectionResult.success && detectionResult.data?.objects) {
        setDetectedObjects(detectionResult.data.objects);
        drawBoundingBoxes(detectionResult.data.objects);
      }
    } catch (error) {
      console.error("Detection error:", error);
      alert("Failed to detect objects. Please try again.");
    } finally {
      setIsProcessing(false);
    }
  };

  const drawBoundingBoxes = (objects: DetectedObject[]) => {
    if (!canvasRef.current || !selectedImage) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);

      const colors = [
        "#FF6B6B",
        "#4ECDC4",
        "#45B7D1",
        "#FFA07A",
        "#98D8C8",
        "#F7DC6F",
        "#BB8FCE",
        "#85C1E2",
      ];

      objects.forEach((obj, idx) => {
        const color = colors[idx % colors.length];
        const x = obj.bbox.x * img.width;
        const y = obj.bbox.y * img.height;
        const width = obj.bbox.width * img.width;
        const height = obj.bbox.height * img.height;

        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.strokeRect(x, y, width, height);

        ctx.fillStyle = color;
        ctx.font = "14px Arial";
        ctx.fillText(
          `${obj.label} (${(obj.confidence * 100).toFixed(1)}%)`,
          x,
          y - 5
        );
      });
    };
    img.src = selectedImage;
  };

  const handleClearImage = () => {
    setSelectedImage(null);
    setImageFile(null);
    setDetectedObjects([]);
    setCurrentDetectionId(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (cameraInputRef.current) cameraInputRef.current.value = "";
  };

  if (authLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="animate-spin w-8 h-8" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <CardTitle className="text-3xl font-bold">ObjectSpotter</CardTitle>
            <CardDescription>
              Detect and identify objects in your images using AI
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-gray-600">
              Sign in to start detecting objects in your photos. Upload images
              from your device or capture them with your camera.
            </p>
            <Button
              className="w-full"
              onClick={() => {
                window.location.href = (window as any).__LOGIN_URL__;
              }}
            >
              Sign In
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-4">
      <div className="max-w-6xl mx-auto">
        <div className="flex justify-between items-center mb-8">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-indigo-600 rounded-lg flex items-center justify-center text-white font-bold">
              OS
            </div>
            <h1 className="text-3xl font-bold text-gray-800">ObjectSpotter</h1>
          </div>
          <div className="flex items-center gap-4">
            <Button variant="outline" onClick={() => setShowHistory(!showHistory)}>
              <History className="w-4 h-4 mr-2" />
              History
            </Button>
            <Button variant="outline" onClick={logout}>
              Sign Out
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <Card>
              <CardHeader>
                <CardTitle>Upload or Capture Image</CardTitle>
                <CardDescription>
                  Select an image to detect objects
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {!selectedImage ? (
                  <div className="space-y-3">
                    <div className="flex gap-3">
                      <Button
                        className="flex-1"
                        onClick={() => fileInputRef.current?.click()}
                        variant="outline"
                      >
                        <Upload className="w-4 h-4 mr-2" />
                        Upload Photo
                      </Button>
                      <Button
                        className="flex-1"
                        onClick={() => cameraInputRef.current?.click()}
                        variant="outline"
                      >
                        <Camera className="w-4 h-4 mr-2" />
                        Take Photo
                      </Button>
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleFileInputChange}
                      className="hidden"
                    />
                    <input
                      ref={cameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleCameraCapture}
                      className="hidden"
                    />
                    <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center">
                      <p className="text-gray-500">
                        Click the buttons above to upload or capture an image
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="relative bg-gray-100 rounded-lg overflow-hidden">
                      <canvas
                        ref={canvasRef}
                        className="w-full max-h-96 object-contain mx-auto"
                      />
                      {!detectedObjects.length && (
                        <img
                          src={selectedImage}
                          alt="Selected"
                          className="w-full max-h-96 object-contain mx-auto"
                        />
                      )}
                    </div>

                    <div className="space-y-2">
                      <label className="text-sm font-medium text-gray-700">
                        Confidence Threshold: {confidenceThreshold}%
                      </label>
                      <Slider
                        value={[confidenceThreshold]}
                        onValueChange={(value) =>
                          setConfidenceThreshold(value[0])
                        }
                        min={0}
                        max={100}
                        step={5}
                        className="w-full"
                      />
                    </div>

                    <div className="flex gap-3">
                      <Button
                        className="flex-1"
                        onClick={handleDetect}
                        disabled={isProcessing}
                      >
                        {isProcessing ? (
                          <>
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                            Detecting...
                          </>
                        ) : (
                          "Detect Objects"
                        )}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={handleClearImage}
                        disabled={isProcessing}
                      >
                        <Trash2 className="w-4 h-4 mr-2" />
                        Clear
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <div>
            <Card>
              <CardHeader>
                <CardTitle>Detected Objects</CardTitle>
                <CardDescription>
                  {detectedObjects.length} objects found
                </CardDescription>
              </CardHeader>
              <CardContent>
                {detectedObjects.length > 0 ? (
                  <div className="space-y-2 max-h-96 overflow-y-auto">
                    {detectedObjects.map((obj, idx) => (
                      <div
                        key={idx}
                        className="p-3 bg-gray-50 rounded-lg border border-gray-200"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-gray-800">
                            {obj.label}
                          </span>
                          <span className="text-sm text-gray-600">
                            {(obj.confidence * 100).toFixed(1)}%
                          </span>
                        </div>
                        <div className="w-full bg-gray-200 rounded-full h-2 mt-2">
                          <div
                            className="bg-indigo-600 h-2 rounded-full"
                            style={{
                              width: `${obj.confidence * 100}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-gray-500 text-sm">
                    {selectedImage
                      ? "Click 'Detect Objects' to analyze the image"
                      : "No objects detected yet"}
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        {showHistory && (
          <Card className="mt-6">
            <CardHeader>
              <CardTitle>Detection History</CardTitle>
              <CardDescription>
                Your recent object detections
              </CardDescription>
            </CardHeader>
            <CardContent>
              {historyQuery.isLoading ? (
                <div className="flex justify-center">
                  <Loader2 className="animate-spin w-6 h-6" />
                </div>
              ) : historyQuery.data && historyQuery.data.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  {historyQuery.data.map((detection) => (
                    <div
                      key={detection.id}
                      className="border rounded-lg overflow-hidden hover:shadow-lg transition-shadow cursor-pointer"
                      onClick={() => {
                        setSelectedImage(detection.imageUrl);
                        setImageWidth(detection.imageWidth || 0);
                        setImageHeight(detection.imageHeight || 0);
                        if (detection.detectionData) {
                          const data = JSON.parse(detection.detectionData);
                          setDetectedObjects(data.objects || []);
                        }
                      }}
                    >
                      <img
                        src={detection.imageUrl}
                        alt="Detection"
                        className="w-full h-32 object-cover"
                      />
                      <div className="p-2 bg-white">
                        <p className="text-xs text-gray-600">
                          {new Date(detection.createdAt).toLocaleDateString()}
                        </p>
                        <p className="text-xs font-medium text-gray-800">
                          {detection.fileName}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-gray-500 text-sm">No detection history yet</p>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
