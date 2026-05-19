import React, { useEffect, useRef, useState, useCallback } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

interface Room {
  x: number; y: number;
  width: number; height: number;
  floor: number; name: string; zone: string; type: string;
}

interface ThreeViewerProps {
  spatialJson: {
    rooms: Room[];
    buildableZone: { x: number; y: number; width: number; height: number };
    plot: { width: number; depth: number };
    floors: number;
  };
}

const ZONE_COLORS: Record<string, number> = {
  porch:    0xd4edda,
  parking:  0xe5e7eb,
  public:   0xfef9c3,
  service:  0xf3e8ff,
  private:  0xdbeafe,
  stair:    0xffedd5,
  corridor: 0xf1f5f9,
};

const ZONE_LABELS: Record<string, string> = {
  porch:    "Terrace / Entry",
  parking:  "Parking",
  public:   "Living / Dining",
  service:  "Kitchen / Bath",
  private:  "Bedrooms",
  stair:    "Staircase",
  corridor: "Circulation",
};

const FLOOR_H = 3.0;
const WALL_T  = 0.23;
const WALL_H  = FLOOR_H - 0.15;
const SLAB_T  = 0.15;

export function ThreeViewer({ spatialJson }: ThreeViewerProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const floorGroupsRef = useRef<Map<number, THREE.Group>>(new Map());
  const [activeFloor, setActiveFloor] = useState<number | null>(null);
  const [isReady, setIsReady] = useState(false);

  const totalFloors = spatialJson.floors;
  const { plot, buildableZone: bz } = spatialJson;

  const applyFloorVisibility = useCallback((floor: number | null) => {
    floorGroupsRef.current.forEach((group, f) => {
      group.visible = floor === null || f === floor;
    });
  }, []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !spatialJson.rooms.length) return;

    const W = mount.clientWidth  || 800;
    const H = mount.clientHeight || 500;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf5f3ef);
    scene.fog = new THREE.FogExp2(0xf5f3ef, 0.005);
    sceneRef.current = scene;

    const cx = plot.width  / 2;
    const cz = plot.depth  / 2;
    const diagDist = Math.sqrt(plot.width ** 2 + plot.depth ** 2);
    const camDist  = Math.max(diagDist * 1.2, 15);

    const camera = new THREE.PerspectiveCamera(45, W / H, 0.1, 300);
    camera.position.set(cx - camDist * 0.6, totalFloors * FLOOR_H * 1.8 + 4, cz + camDist * 0.8);
    camera.lookAt(cx, totalFloors * FLOOR_H * 0.4, cz);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(W, H);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(cx, totalFloors * FLOOR_H * 0.3, cz);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI * 0.80;
    controls.minDistance   = 4;
    controls.maxDistance   = Math.max(80, camDist * 2);

    scene.add(new THREE.AmbientLight(0xffffff, 1.20));
    scene.add(new THREE.AmbientLight(0xfff4e0, 0.40));

    const sun = new THREE.DirectionalLight(0xfff8e0, 1.4);
    sun.position.set(plot.width * 1.5, totalFloors * FLOOR_H * 3, plot.depth * 1.5);
    sun.castShadow = true;
    sun.shadow.camera.near   = 0.5;
    sun.shadow.camera.far    = 200;
    const sc = Math.max(plot.width, plot.depth) * 2;
    sun.shadow.camera.left   = -sc;
    sun.shadow.camera.right  =  sc;
    sun.shadow.camera.top    =  sc;
    sun.shadow.camera.bottom = -sc;
    sun.shadow.mapSize.setScalar(2048);
    scene.add(sun);
    scene.add(new THREE.DirectionalLight(0x8899ff, 0.30).translateX(-10).translateY(10));

    const groundGeo = new THREE.PlaneGeometry(plot.width * 4, plot.depth * 4);
    const ground    = new THREE.Mesh(groundGeo, new THREE.MeshLambertMaterial({ color: 0xe2ddd8 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cx, -0.01, cz);
    ground.receiveShadow = true;
    scene.add(ground);

    const grid = new THREE.GridHelper(
      Math.max(plot.width, plot.depth) * 3,
      Math.ceil(Math.max(plot.width, plot.depth) * 3),
      0xc8c4be, 0xdedad5,
    );
    grid.position.set(cx, 0.01, cz);
    scene.add(grid);

    scene.add(new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0,           0.03, 0),
        new THREE.Vector3(plot.width,  0.03, 0),
        new THREE.Vector3(plot.width,  0.03, plot.depth),
        new THREE.Vector3(0,           0.03, plot.depth),
      ]),
      new THREE.LineBasicMaterial({ color: 0x9ca3af, transparent: true, opacity: 0.8 }),
    ));

    scene.add(new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(bz.x,           0.05, bz.y),
        new THREE.Vector3(bz.x + bz.width, 0.05, bz.y),
        new THREE.Vector3(bz.x + bz.width, 0.05, bz.y + bz.height),
        new THREE.Vector3(bz.x,            0.05, bz.y + bz.height),
      ]),
      new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.4 }),
    ));

    for (let f = 0; f <= totalFloors; f++) {
      const slabGeo = new THREE.BoxGeometry(bz.width, SLAB_T, bz.height);
      const slab    = new THREE.Mesh(slabGeo,
        new THREE.MeshLambertMaterial({ color: f === 0 ? 0xdedad5 : 0xd0ccc7 }));
      slab.position.set(bz.x + bz.width / 2, f * FLOOR_H, bz.y + bz.height / 2);
      slab.receiveShadow = true;
      scene.add(slab);

      const slabEdges = new THREE.LineSegments(
        new THREE.EdgesGeometry(slabGeo),
        new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.28 }),
      );
      slabEdges.position.copy(slab.position);
      scene.add(slabEdges);
    }

    floorGroupsRef.current.clear();
    for (let f = 1; f <= totalFloors; f++) {
      const group = new THREE.Group();
      group.name  = `floor-${f}`;
      floorGroupsRef.current.set(f, group);
      scene.add(group);
    }

    const wallMat  = new THREE.MeshLambertMaterial({ color: 0xc5c1ba });
    const wallMatE = new THREE.MeshLambertMaterial({ color: 0xb8b4ac });

    for (const room of spatialJson.rooms) {
      const group  = floorGroupsRef.current.get(room.floor);
      if (!group) continue;
      const baseY  = (room.floor - 1) * FLOOR_H;
      const color  = ZONE_COLORS[room.zone] ?? 0xd4870a;
      const floorY = baseY + SLAB_T;

      const fGeo  = new THREE.BoxGeometry(
        Math.max(0.1, room.width  - WALL_T * 2),
        0.05,
        Math.max(0.1, room.height - WALL_T * 2),
      );
      const fMesh = new THREE.Mesh(fGeo,
        new THREE.MeshLambertMaterial({ color, transparent: true, opacity: room.zone === "corridor" ? 0.15 : 0.72 }));
      fMesh.position.set(
        room.x + room.width  / 2,
        floorY + 0.025,
        room.y + room.height / 2,
      );
      group.add(fMesh);

      if (room.zone === "stair") {
        const STEPS = 12;
        const pts: THREE.Vector3[] = [];
        for (let s = 0; s <= STEPS; s++) {
          pts.push(new THREE.Vector3(
            room.x + room.width / 2,
            baseY + (s / STEPS) * FLOOR_H,
            room.y + (s / STEPS) * room.height,
          ));
        }
        const stairLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: 0xa78bfa }),
        );
        group.add(stairLine);
        continue;
      }

      if (room.zone === "corridor") continue;

      const W2 = room.width;
      const D2 = room.height;
      const wDefs = [
        { w: W2,     h: WALL_H, d: WALL_T, ox: 0,                 oz: -D2 / 2 + WALL_T / 2, ext: true  },
        { w: W2,     h: WALL_H, d: WALL_T, ox: 0,                 oz:  D2 / 2 - WALL_T / 2, ext: false },
        { w: WALL_T, h: WALL_H, d: D2,     ox: -W2 / 2 + WALL_T / 2, oz: 0,                ext: true  },
        { w: WALL_T, h: WALL_H, d: D2,     ox:  W2 / 2 - WALL_T / 2, oz: 0,                ext: false },
      ];
      for (const wd of wDefs) {
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(wd.w, wd.h, wd.d),
          wd.ext ? wallMatE : wallMat,
        );
        mesh.position.set(
          room.x + W2 / 2 + wd.ox,
          floorY + wd.h / 2,
          room.y + D2 / 2 + wd.oz,
        );
        mesh.castShadow    = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }

      if (["public", "private", "porch"].includes(room.zone)) {
        const winGeo  = new THREE.BoxGeometry(W2 * 0.45, 0.08, 0.06);
        const winMesh = new THREE.Mesh(winGeo,
          new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.82 }));
        winMesh.position.set(
          room.x + W2 / 2,
          floorY + WALL_H * 0.64,
          room.y,
        );
        group.add(winMesh);
      }
    }

    applyFloorVisibility(null);
    setIsReady(true);

    let animId: number;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const ro = new ResizeObserver(() => {
      if (!mount) return;
      const w2 = mount.clientWidth;
      const h2 = mount.clientHeight;
      camera.aspect = w2 / h2;
      camera.updateProjectionMatrix();
      renderer.setSize(w2, h2);
    });
    ro.observe(mount);

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      floorGroupsRef.current.clear();
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement);
      setIsReady(false);
    };
  }, [spatialJson, plot.width, plot.depth, totalFloors, applyFloorVisibility]);

  useEffect(() => {
    applyFloorVisibility(activeFloor);
  }, [activeFloor, applyFloorVisibility]);

  const floorLabel = (f: number) => f === 1 ? "G" : `F${f - 1}`;

  return (
    <div className="relative w-full h-full" style={{ background: "#f5f3ef" }}>
      <div ref={mountRef} className="absolute inset-0" />

      {isReady && (
        <>
          {/* Floor switcher */}
          <div style={{
            position: "absolute", bottom: 16, left: "50%", transform: "translateX(-50%)",
            display: "flex", gap: 4, background: "rgba(255,255,255,0.85)", backdropFilter: "blur(8px)",
            padding: 5, border: "1px solid #e5e2de", borderRadius: 6,
          }}>
            <button
              onClick={() => setActiveFloor(null)}
              style={{
                padding: "3px 10px", fontFamily: "monospace", fontSize: 10, textTransform: "uppercase",
                letterSpacing: "0.1em", border: "none", borderRadius: 4, cursor: "pointer",
                background: activeFloor === null ? "#1f1f1f" : "transparent",
                color: activeFloor === null ? "#ffffff" : "#9ca3af",
                transition: "all 0.15s",
              }}>
              All
            </button>
            {Array.from({ length: totalFloors }, (_, i) => i + 1).map((f) => (
              <button key={f}
                onClick={() => setActiveFloor(f)}
                style={{
                  padding: "3px 10px", fontFamily: "monospace", fontSize: 10, textTransform: "uppercase",
                  letterSpacing: "0.1em", border: "none", borderRadius: 4, cursor: "pointer",
                  background: activeFloor === f ? "#1f1f1f" : "transparent",
                  color: activeFloor === f ? "#ffffff" : "#9ca3af",
                  transition: "all 0.15s",
                }}>
                {floorLabel(f)}
              </button>
            ))}
          </div>

          {/* Legend */}
          <div style={{
            position: "absolute", top: 12, right: 12, background: "rgba(255,255,255,0.88)",
            backdropFilter: "blur(8px)", border: "1px solid #e5e2de", padding: "10px 12px",
            borderRadius: 6, display: "flex", flexDirection: "column", gap: 6,
          }}>
            {Object.entries(ZONE_LABELS).filter(([z]) => z !== "corridor").map(([zone, label]) => (
              <div key={zone} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{
                  width: 10, height: 10, borderRadius: 2, flexShrink: 0,
                  backgroundColor: `#${ZONE_COLORS[zone]?.toString(16).padStart(6, "0")}`,
                  border: "1px solid rgba(0,0,0,0.08)",
                }} />
                <span style={{ fontFamily: "monospace", fontSize: 9, color: "#6b7280" }}>{label}</span>
              </div>
            ))}
          </div>

          {/* Controls hint */}
          <div style={{
            position: "absolute", bottom: 12, left: 12, fontFamily: "monospace", fontSize: 9,
            color: "#c4c0bb", lineHeight: 1.8, pointerEvents: "none",
          }}>
            <div>ORBIT: drag · ZOOM: scroll · PAN: right-drag</div>
            <div style={{ color: "#d4d0cb" }}>THREE.JS · {spatialJson.rooms.length} ROOMS</div>
          </div>

          {/* Floor label overlay */}
          {activeFloor !== null && (
            <div style={{
              position: "absolute", top: 12, left: 12, fontFamily: "monospace", fontSize: 10,
              color: "#d97706", background: "rgba(255,255,255,0.88)", padding: "4px 8px",
              border: "1px solid #fde68a", borderRadius: 4,
            }}>
              {activeFloor === 1 ? "GROUND FLOOR" : `FLOOR ${activeFloor - 1}`}
            </div>
          )}
        </>
      )}
    </div>
  );
}
