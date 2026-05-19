import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

interface Room {
  x: number; y: number;
  width: number; height: number;
  floor: number;
  name: string;
  zone: string;
  type: string;
}

interface ThreeViewerProps {
  spatialJson: {
    rooms: Room[];
    buildableZone: { x: number; y: number; width: number; height: number };
    floors: number;
  };
}

const ZONE_COLORS: Record<string, number> = {
  porch:    0xd4870a,
  public:   0xb8820d,
  service:  0x0e8fa3,
  private:  0x2a8a50,
  stair:    0x7a5bba,
  corridor: 0x5a6a7a,
};

const FLOOR_H   = 3.0;  // metres per floor
const WALL_T    = 0.25; // wall thickness render (slightly thicker for 3D visibility)
const WALL_H    = FLOOR_H - 0.15; // interior wall height (minus slab thickness)
const SLAB_T    = 0.15; // floor/ceiling slab thickness

export function ThreeViewer({ spatialJson }: ThreeViewerProps) {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !spatialJson.rooms.length) return;

    const W = mount.clientWidth  || 800;
    const H = mount.clientHeight || 500;

    // ── Scene ──────────────────────────────────────────────────────────────
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0d08);
    scene.fog = new THREE.FogExp2(0x0a0d08, 0.018);

    // ── Camera ─────────────────────────────────────────────────────────────
    const camera = new THREE.PerspectiveCamera(48, W / H, 0.1, 300);
    const bz = spatialJson.buildableZone;
    const cx = bz.x + bz.width  / 2;
    const cz = bz.y + bz.height / 2;
    camera.position.set(cx - 18, 18, cz + 22);
    camera.lookAt(cx, 0, cz);

    // ── Renderer ───────────────────────────────────────────────────────────
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(W, H);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.appendChild(renderer.domElement);

    // ── Orbit controls ─────────────────────────────────────────────────────
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(cx, 2, cz);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI * 0.78;
    controls.minDistance   = 4;
    controls.maxDistance   = 80;

    // ── Lighting ───────────────────────────────────────────────────────────
    scene.add(new THREE.AmbientLight(0xfff5e0, 0.5));

    const sun = new THREE.DirectionalLight(0xfff0c0, 1.4);
    sun.position.set(15, 30, 15);
    sun.castShadow = true;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far  = 120;
    sun.shadow.camera.left = sun.shadow.camera.bottom = -40;
    sun.shadow.camera.right = sun.shadow.camera.top   =  40;
    sun.shadow.mapSize.setScalar(2048);
    scene.add(sun);

    const fill = new THREE.DirectionalLight(0x8899ff, 0.35);
    fill.position.set(-10, 10, -10);
    scene.add(fill);

    // ── Ground plane ───────────────────────────────────────────────────────
    const groundGeo = new THREE.PlaneGeometry(120, 120);
    const groundMat = new THREE.MeshLambertMaterial({ color: 0x0a120a });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.01;
    ground.receiveShadow = true;
    scene.add(ground);

    // Grid
    const grid = new THREE.GridHelper(120, 80, 0x1a2a1a, 0x121810);
    grid.position.y = 0.01;
    scene.add(grid);

    // ── Plot boundary outline ───────────────────────────────────────────────
    const plotOutline = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0,                 0.02, 0),
        new THREE.Vector3(spatialJson.buildableZone.x + bz.width + (bz.x - 0), 0.02, 0),
        new THREE.Vector3(spatialJson.buildableZone.x + bz.width + (bz.x - 0), 0.02, bz.y + bz.height + bz.y),
        new THREE.Vector3(0,                 0.02, bz.y + bz.height + bz.y),
      ]),
      new THREE.LineBasicMaterial({ color: 0x3a5a2a, transparent: true, opacity: 0.6 }),
    );
    scene.add(plotOutline);

    // ── Floor slabs ────────────────────────────────────────────────────────
    const totalFloors = spatialJson.floors;
    for (let f = 0; f <= totalFloors; f++) {
      const slabGeo = new THREE.BoxGeometry(bz.width, SLAB_T, bz.height);
      const slabMat = new THREE.MeshLambertMaterial({ color: f === 0 ? 0x1a1810 : 0x252010 });
      const slab = new THREE.Mesh(slabGeo, slabMat);
      slab.position.set(bz.x + bz.width / 2, f * FLOOR_H, bz.y + bz.height / 2);
      slab.receiveShadow = true;
      scene.add(slab);
    }

    // ── Room meshes ────────────────────────────────────────────────────────
    const wallMat  = new THREE.MeshLambertMaterial({ color: 0x2a2418 });
    const wallMatE = new THREE.MeshLambertMaterial({ color: 0x1e1a12 });

    for (const room of spatialJson.rooms) {
      const baseY  = (room.floor - 1) * FLOOR_H;
      const color  = ZONE_COLORS[room.zone] ?? 0xd4870a;
      const floorY = baseY + SLAB_T;

      // Floor fill (interior slab)
      const fGeo = new THREE.BoxGeometry(
        Math.max(0.1, room.width  - WALL_T * 2),
        0.04,
        Math.max(0.1, room.height - WALL_T * 2),
      );
      const fMat  = new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.22 });
      const fMesh = new THREE.Mesh(fGeo, fMat);
      fMesh.position.set(
        room.x + room.width  / 2,
        floorY + 0.02,
        room.y + room.height / 2,
      );
      scene.add(fMesh);

      // 4 walls per room
      const W2 = room.width;
      const D2 = room.height;
      const wDefs = [
        { w: W2,    h: WALL_H, d: WALL_T, ox: 0,                oz: -D2 / 2 + WALL_T / 2, ext: true  }, // N
        { w: W2,    h: WALL_H, d: WALL_T, ox: 0,                oz:  D2 / 2 - WALL_T / 2, ext: false }, // S
        { w: WALL_T, h: WALL_H, d: D2,   ox: -W2 / 2 + WALL_T / 2, oz: 0,                ext: true  }, // W
        { w: WALL_T, h: WALL_H, d: D2,   ox:  W2 / 2 - WALL_T / 2, oz: 0,                ext: false }, // E
      ];
      for (const wd of wDefs) {
        const geo  = new THREE.BoxGeometry(wd.w, wd.h, wd.d);
        const mesh = new THREE.Mesh(geo, wd.ext ? wallMatE : wallMat);
        mesh.position.set(
          room.x + W2 / 2 + wd.ox,
          floorY + wd.h / 2,
          room.y + D2 / 2 + wd.oz,
        );
        mesh.castShadow    = true;
        mesh.receiveShadow = true;
        scene.add(mesh);
      }

      // Window openings — cyan accent line on external walls (top of wall)
      if (room.zone !== "stair") {
        const winColor = new THREE.Color(0x22d3ee);
        const winGeo   = new THREE.BoxGeometry(W2 * 0.5, 0.06, 0.04);
        const winMat   = new THREE.MeshBasicMaterial({ color: winColor, transparent: true, opacity: 0.8 });
        const winMesh  = new THREE.Mesh(winGeo, winMat);
        winMesh.position.set(
          room.x + W2 / 2,
          floorY + WALL_H * 0.65,
          room.y,
        );
        scene.add(winMesh);
      }
    }

    // ── Staircase visual (diagonal lines in shaft) ──────────────────────────
    for (const room of spatialJson.rooms) {
      if (room.zone !== "stair") continue;
      const baseY = (room.floor - 1) * FLOOR_H;
      const STEPS = 10;
      const stepH = FLOOR_H / STEPS;
      const stepD = room.height / STEPS;
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= STEPS; s++) {
        pts.push(new THREE.Vector3(room.x + room.width / 2, baseY + s * stepH, room.y + s * stepD));
      }
      const stairLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0xa78bfa, linewidth: 2 }),
      );
      scene.add(stairLine);
    }

    // ── Animate ────────────────────────────────────────────────────────────
    let animId: number;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    // ── Resize ─────────────────────────────────────────────────────────────
    const onResize = () => {
      if (!mount) return;
      const W2 = mount.clientWidth;
      const H2 = mount.clientHeight;
      camera.aspect = W2 / H2;
      camera.updateProjectionMatrix();
      renderer.setSize(W2, H2);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement);
    };
  }, [spatialJson]);

  return (
    <div className="relative w-full h-full bg-[#0a0d08]">
      <div ref={mountRef} className="absolute inset-0" />
      {/* Controls hint */}
      <div className="absolute bottom-3 left-3 font-mono text-[9px] text-muted-foreground/40 space-y-0.5 pointer-events-none">
        <div>ORBIT: drag · ZOOM: scroll · PAN: right-drag</div>
        <div>THREE.JS ENGINE · REAL GEOMETRY</div>
      </div>
    </div>
  );
}
