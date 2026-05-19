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
  porch:    0x4ade80,
  parking:  0x94a3b8,
  public:   0xfcd34d,
  service:  0xc084fc,
  private:  0x93c5fd,
  stair:    0xfb923c,
  corridor: 0xe2e8f0,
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
    scene.background = new THREE.Color(0x111827);
    scene.fog = new THREE.FogExp2(0x111827, 0.008);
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

    scene.add(new THREE.AmbientLight(0xffffff, 0.80));
    scene.add(new THREE.AmbientLight(0xdde8ff, 0.35));

    const sun = new THREE.DirectionalLight(0xfff8e0, 1.6);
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
    const ground    = new THREE.Mesh(groundGeo, new THREE.MeshLambertMaterial({ color: 0x091209 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cx, -0.01, cz);
    ground.receiveShadow = true;
    scene.add(ground);

    const grid = new THREE.GridHelper(
      Math.max(plot.width, plot.depth) * 3,
      Math.ceil(Math.max(plot.width, plot.depth) * 3),
      0x1a2a1a, 0x101810,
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
      new THREE.LineBasicMaterial({ color: 0x2d5a1e, transparent: true, opacity: 0.7 }),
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
        new THREE.MeshLambertMaterial({ color: f === 0 ? 0x1a1710 : 0x20190c }));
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

    const wallMat  = new THREE.MeshLambertMaterial({ color: 0x2a2418 });
    const wallMatE = new THREE.MeshLambertMaterial({ color: 0x1c1810 });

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
        new THREE.MeshLambertMaterial({ color, transparent: true, opacity: room.zone === "corridor" ? 0.08 : 0.20 }));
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
    <div className="relative w-full h-full bg-[#08100a]">
      <div ref={mountRef} className="absolute inset-0" />

      {isReady && (
        <>
          {/* Floor switcher */}
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-1.5 bg-black/70 backdrop-blur-sm p-1.5 border border-border/40">
            <button
              onClick={() => setActiveFloor(null)}
              className={`px-3 py-1 font-mono text-[10px] uppercase tracking-widest transition-colors ${
                activeFloor === null
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}>
              All
            </button>
            {Array.from({ length: totalFloors }, (_, i) => i + 1).map((f) => (
              <button key={f}
                onClick={() => setActiveFloor(f)}
                className={`px-3 py-1 font-mono text-[10px] uppercase tracking-widest transition-colors ${
                  activeFloor === f
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}>
                {floorLabel(f)}
              </button>
            ))}
          </div>

          {/* Legend */}
          <div className="absolute top-3 right-3 bg-black/70 backdrop-blur-sm border border-border/40 p-2.5 space-y-1.5">
            {Object.entries(ZONE_LABELS).filter(([z]) => z !== "corridor").map(([zone, label]) => (
              <div key={zone} className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: `#${ZONE_COLORS[zone]?.toString(16).padStart(6, "0")}` }} />
                <span className="font-mono text-[9px] text-muted-foreground">{label}</span>
              </div>
            ))}
          </div>

          {/* Controls hint */}
          <div className="absolute bottom-3 left-3 font-mono text-[9px] text-muted-foreground/35 space-y-0.5 pointer-events-none">
            <div>ORBIT: drag · ZOOM: scroll · PAN: right-drag</div>
            <div className="text-muted-foreground/20">THREE.JS · REAL GEOMETRY · {spatialJson.rooms.length} ROOMS</div>
          </div>

          {/* Floor label overlay */}
          {activeFloor !== null && (
            <div className="absolute top-3 left-3 font-mono text-[10px] text-primary/70 bg-black/60 px-2 py-1 border border-primary/20">
              {activeFloor === 1 ? "GROUND FLOOR" : `FLOOR ${activeFloor - 1}`}
            </div>
          )}
        </>
      )}
    </div>
  );
}
