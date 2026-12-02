import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { portfolioData } from '../data/portfolioData';
import {
  CellId,
  computeHomographyMatrix3d,
  computeLiveCutCells,
  createPanelMappedTopGeometry,
  createRectMappedTopGeometry,
  createRoundedShape,
  insetPolygonCCW,
  Point2D,
} from './hero/glassPattern';
import {
  createGlassCanvasTextures,
  NavDomMetrics,
  PanelDomMetrics,
} from './hero/glassCanvasTexture';

interface HeroSectionProps {
  introDone: boolean;
  onNavigate: (sectionId: string) => void;
}

type PieceId = 'nav' | CellId;
type IntroPhase = 'waiting_intro' | 'fly_in' | 'ready';

interface PieceRuntime {
  id: PieceId;
  group: THREE.Group;
  glassMesh: THREE.Mesh;
  topMesh: THREE.Mesh;
  material: THREE.MeshPhysicalMaterial;
  // Hover spring state
  liftZ: number;
  liftVel: number;
  tipX: number;
  tipXVel: number;
  tipY: number;
  tipYVel: number;
  targetTipX: number;
  targetTipY: number;
  hoverBlend: number;
  halfW: number;
  halfH: number;
  // Intro / Scroll-shatter parameters
  flyDelay: number;
  scrollStagger: number;
  velX: number;
  velY: number;
  velZ: number;
  rotAxis: THREE.Vector3;
  rotTotal: number;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function createGlassShaderPatch(sharedUniforms: {
  uCursorWorld: { value: THREE.Vector2 };
  uGlowRadius: { value: number };
  uGlowStrength: { value: number };
}) {
  return (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uCursorWorld = sharedUniforms.uCursorWorld;
    shader.uniforms.uGlowRadius = sharedUniforms.uGlowRadius;
    shader.uniforms.uGlowStrength = sharedUniforms.uGlowStrength;

    shader.vertexShader =
      'varying vec3 vCursorWorldPos;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vCursorWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader =
      `varying vec3 vCursorWorldPos;
      uniform vec2 uCursorWorld;
      uniform float uGlowRadius;
      uniform float uGlowStrength;\n` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float cursorDist = length(vCursorWorldPos.xy - uCursorWorld);
        float cursorGlow = 0.16 * exp(-1.6 * pow(cursorDist / max(uGlowRadius, 1.0), 2.0)) * uGlowStrength;
        totalEmissiveRadiance += vec3(0.42, 0.37, 0.62) * cursorGlow;`
      );
  };
}

export function HeroSection({ introDone, onNavigate }: HeroSectionProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const panelDomRef = useRef<HTMLDivElement | null>(null);
  const navDomRef = useRef<HTMLDivElement | null>(null);

  const [webglFallback, setWebglFallback] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [panelMetrics, setPanelMetrics] = useState<PanelDomMetrics | null>(null);
  const [navMetrics, setNavMetrics] = useState<NavDomMetrics | null>(null);
  const [panelBoxSize, setPanelBoxSize] = useState({ w: 0, h: 0 });
  const [navBoxSize, setNavBoxSize] = useState({ w: 0, h: 0 });

  const introDoneRef = useRef(introDone);
  introDoneRef.current = introDone;

  const hoverUiRef = useRef({
    pillHovered: false,
    hoveredNavLink: null as 'photography' | 'reels' | 'about' | 'book' | null,
    dirtyPanel: false,
    dirtyNav: false,
  });

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const host = canvasHostRef.current;
    const section = sectionRef.current;
    if (!host || !section) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      const probeCanvas = document.createElement('canvas');
      const probeGl = (probeCanvas.getContext('webgl2') ||
        probeCanvas.getContext('webgl')) as WebGLRenderingContext | null;
      let isSoftwareGl = false;
      if (probeGl) {
        const dbg = probeGl.getExtension('WEBGL_debug_renderer_info');
        const gpuName = dbg
          ? String(probeGl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
          : '';
        isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpuName);
      }

      const isMobileOrCoarse =
        window.innerWidth < 768 ||
        window.matchMedia('(pointer: coarse)').matches;

      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl && !isMobileOrCoarse,
        alpha: true,
        powerPreference: isMobileOrCoarse ? 'default' : 'high-performance',
      });
      renderer.setClearColor(0x000000, 0);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      const dprCap = isSoftwareGl ? 1 : isMobileOrCoarse ? 1.25 : 1.75;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      host.appendChild(renderer.domElement);

      const handleContextLost = (event: Event) => {
        event.preventDefault();
        setWebglFallback(true);
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

      const scene = new THREE.Scene();
      scene.background = null;

      let envTarget: THREE.WebGLRenderTarget | null = null;
      if (!isMobileOrCoarse) {
        scene.environmentIntensity = 0.42;
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        envTarget = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envTarget.texture;
        roomEnv.dispose();
        pmrem.dispose();
      } else {
        const hemi = new THREE.HemisphereLight(0xdde9ff, 0x240b11, 1.05);
        scene.add(hemi);
        const rimLight = new THREE.DirectionalLight(0xff2a3b, 0.65);
        rimLight.position.set(0.8, -0.4, 0.9);
        scene.add(rimLight);
      }

      // Soft white-blue key light from top-left
      const keyLight = new THREE.DirectionalLight(0xdde9ff, isMobileOrCoarse ? 1.9 : 1.65);
      keyLight.position.set(-0.7, 0.9, 1.35);
      scene.add(keyLight);

      const camera = new THREE.PerspectiveCamera(30, 1, 50, 6000);

      const sharedGlowUniforms = {
        uCursorWorld: { value: new THREE.Vector2(0, 0) },
        uGlowRadius: { value: 300 },
        uGlowStrength: { value: 0 },
      };

      const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      const textures = createGlassCanvasTextures(
        portfolioData.hero.backgroundImage,
        portfolioData.hero.portraitImage,
        maxAniso,
        () => {
          hoverUiRef.current.dirtyPanel = true;
        }
      );

      const slabGroup = new THREE.Group();
      scene.add(slabGroup);
      const navContainer = new THREE.Group();
      const panelContainer = new THREE.Group();
      slabGroup.add(navContainer);
      slabGroup.add(panelContainer);

      const createPieceMaterial = () => {
        const mat = new THREE.MeshPhysicalMaterial({
          color: 0x17171b,
          transparent: true,
          opacity: 0.85,
          roughness: 0.36,
          metalness: 0.0,
          clearcoat: 0.7,
          clearcoatRoughness: 0.12,
          specularIntensity: 0.7,
          iridescence: 0.55,
          iridescenceIOR: 1.3,
          iridescenceThicknessRange: [250, 650],
          envMapIntensity: 1.0,
        });
        mat.customProgramCacheKey = () => 'facet-glass-cursor-glow';
        mat.onBeforeCompile = createGlassShaderPatch(sharedGlowUniforms);
        return mat;
      };

      const panelTopMat = new THREE.MeshPhysicalMaterial({
        map: textures.panelTexture,
        transparent: true,
        roughness: 0.28,
        metalness: 0.0,
        clearcoat: 0.45,
        clearcoatRoughness: 0.14,
        specularIntensity: 0.55,
        envMapIntensity: 0.8,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });

      const navTopMat = new THREE.MeshPhysicalMaterial({
        map: textures.navTexture,
        transparent: true,
        roughness: 0.28,
        metalness: 0.0,
        clearcoat: 0.45,
        clearcoatRoughness: 0.14,
        specularIntensity: 0.55,
        envMapIntensity: 0.8,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });

      const pieceIds: PieceId[] = ['nav', 'A', 'B', 'C', 'D', 'E'];
      const pieces = new Map<PieceId, PieceRuntime>();

      pieceIds.forEach((id, idx) => {
        const group = new THREE.Group();
        const material = createPieceMaterial();
        const glassMesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
        const topMesh = new THREE.Mesh(
          new THREE.BufferGeometry(),
          id === 'nav' ? navTopMat : panelTopMat
        );
        topMesh.raycast = () => {};
        group.add(glassMesh);
        group.add(topMesh);

        if (id === 'nav') {
          navContainer.add(group);
        } else {
          panelContainer.add(group);
        }

        const dirAngle = (idx / pieceIds.length) * Math.PI * 2 + 0.4;
        const axis = new THREE.Vector3(
          Math.cos(dirAngle) * 0.7 + 0.25,
          Math.sin(dirAngle) * 0.65 - 0.35,
          (idx % 2 === 0 ? 1 : -1) * 0.55
        ).normalize();

        pieces.set(id, {
          id,
          group,
          glassMesh,
          topMesh,
          material,
          liftZ: 0,
          liftVel: 0,
          tipX: 0,
          tipXVel: 0,
          tipY: 0,
          tipYVel: 0,
          targetTipX: 0,
          targetTipY: 0,
          hoverBlend: 0,
          halfW: 100,
          halfH: 100,
          flyDelay: id === 'nav' ? 0 : 0.03 * idx,
          scrollStagger: id === 'nav' ? 0 : 0.042 * idx,
          velX: Math.cos(dirAngle) * (id === 'nav' ? 140 : 240),
          velY: (id === 'nav' ? 130 : -70) + Math.sin(dirAngle) * 150,
          velZ: id === 'nav' ? 520 : 520 + idx * 65,
          rotAxis: axis,
          rotTotal: id === 'nav' ? 2.1 : 2.35 + idx * 0.24,
        });
      });

      let W = 1280;
      let H = 720;
      let dpr = Math.min(window.devicePixelRatio || 1, dprCap);
      let blockW = 1100;
      let blockH = 560;
      let blockCenterY = 0;
      let scaleS = 1;
      let navW = 1100;
      let navH = 60;
      let panelW = 1100;
      let panelH = 486;
      let isPortrait = false;
      let frontZ = 9;
      let navFrontZ = 9;

      let introPhase: IntroPhase = introDoneRef.current ? 'fly_in' : 'waiting_intro';
      let flyTimer = 0;
      let scrollShatter = 0;

      let pointerInside = false;
      let pointerPxX = 0;
      let pointerPxY = 0;
      let pointerNormX = 0;
      let pointerNormY = 0;
      let slabRotX = (0.8 * Math.PI) / 180;
      let slabRotY = (-1.2 * Math.PI) / 180;
      let glowStrength = 0;
      let hoveredPieceId: PieceId | null = null;
      let lastPatternBuildMs = -1000;
      let isVisibleInViewport = true;

      const raycaster = new THREE.Raycaster();
      const pointerNdc = new THREE.Vector2();
      const rayTargets: THREE.Object3D[] = pieceIds.map(
        (id) => pieces.get(id)!.glassMesh
      );

      const applyWaitPose = () => {
        pieces.forEach((p) => {
          const zStart = (p.id === 'nav' ? 460 : 540) * Math.max(scaleS, 0.55);
          p.group.position.set(p.velX * 0.45, p.velY * 0.45, zStart);
          p.group.quaternion.setFromAxisAngle(p.rotAxis, p.rotTotal * 0.55);
          p.group.visible = false;
        });
      };

      const rebuildNavGeometry = () => {
        const cornerR = Math.max(7, 20 * scaleS);
        const depth = Math.max(4, 13 * scaleS);
        const bevel = Math.max(0.9, 2.6 * scaleS);
        navFrontZ = depth * 0.5 + bevel;

        const rectPts: Point2D[] = [
          { x: -navW * 0.5, y: -navH * 0.5 },
          { x: navW * 0.5, y: -navH * 0.5 },
          { x: navW * 0.5, y: navH * 0.5 },
          { x: -navW * 0.5, y: navH * 0.5 },
        ];
        const shape = createRoundedShape(rectPts, cornerR);
        const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
          depth,
          bevelEnabled: true,
          bevelThickness: bevel,
          bevelSize: bevel,
          bevelSegments: isMobileOrCoarse ? 1 : 2,
          curveSegments: isMobileOrCoarse ? 4 : 6,
        });
        extrudeGeo.translate(0, 0, -depth * 0.5);

        const topGeo = createRectMappedTopGeometry(shape, navW, navH);
        topGeo.translate(0, 0, navFrontZ + 0.35);

        const navPiece = pieces.get('nav')!;
        navPiece.glassMesh.geometry.dispose();
        navPiece.glassMesh.geometry = extrudeGeo;
        navPiece.topMesh.geometry.dispose();
        navPiece.topMesh.geometry = topGeo;
        navPiece.halfW = navW * 0.5;
        navPiece.halfH = navH * 0.5;
      };

      const rebuildPanelCells = (timeSec: number) => {
        const cornerR = Math.max(7, 20 * scaleS);
        const depth = Math.max(4, 13 * scaleS);
        const bevel = Math.max(0.9, 2.6 * scaleS);
        const halfGap = Math.max(2.6, 7 * scaleS);
        frontZ = depth * 0.5 + bevel;

        let panelPtr: Point2D | null = null;
        if (!isMobileOrCoarse && pointerInside && scrollShatter < 0.02) {
          const leftPx = (W - panelW) * 0.5;
          const topPx = H * 0.5 - (blockCenterY - blockH * 0.5 + panelH);
          const nx = (pointerPxX - leftPx) / Math.max(1, panelW);
          const ny = (pointerPxY - topPx) / Math.max(1, panelH);
          if (nx >= -0.1 && nx <= 1.1 && ny >= -0.1 && ny <= 1.1) {
            panelPtr = {
              x: THREE.MathUtils.clamp(nx, 0, 1),
              y: THREE.MathUtils.clamp(ny, 0, 1),
            };
          }
        }

        const cells = computeLiveCutCells(
          timeSec,
          panelPtr,
          isPortrait,
          prefersReduced
        );

        cells.forEach((cell) => {
          const piece = pieces.get(cell.id)!;
          const worldPts = cell.points.map((pt) => ({
            x: (pt.x - 0.5) * panelW,
            y: (0.5 - pt.y) * panelH,
          }));
          const insetPts = insetPolygonCCW(worldPts, halfGap);
          const shape = createRoundedShape(insetPts, cornerR);

          let minX = Infinity;
          let maxX = -Infinity;
          let minY = Infinity;
          let maxY = -Infinity;
          for (const p of insetPts) {
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
          }
          piece.halfW = Math.max(40, (maxX - minX) * 0.5);
          piece.halfH = Math.max(40, (maxY - minY) * 0.5);

          const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
            depth,
            bevelEnabled: true,
            bevelThickness: bevel,
            bevelSize: bevel,
            bevelSegments: isMobileOrCoarse ? 1 : 2,
            curveSegments: isMobileOrCoarse ? 4 : 5,
          });
          extrudeGeo.translate(0, 0, -depth * 0.5);

          const topGeo = createPanelMappedTopGeometry(shape, panelW, panelH);
          topGeo.translate(0, 0, frontZ + 0.35);

          piece.glassMesh.geometry.dispose();
          piece.glassMesh.geometry = extrudeGeo;
          piece.topMesh.geometry.dispose();
          piece.topMesh.geometry = topGeo;
        });
      };

      const redrawPanelAndMetrics = () => {
        const m = textures.drawPanel(panelW, panelH, dpr, {
          pillHovered: hoverUiRef.current.pillHovered,
          isPortrait,
          scaleS,
        });
        if (m) setPanelMetrics(m);
      };

      const redrawNavAndMetrics = () => {
        const m = textures.drawNav(navW, navH, dpr, {
          hoveredLink: hoverUiRef.current.hoveredNavLink,
          scaleS,
        });
        if (m) setNavMetrics(m);
      };

      const handleResize = () => {
        if (!renderer) return;
        const rect = section.getBoundingClientRect();
        W = Math.max(320, Math.round(rect.width));
        H = Math.max(520, Math.round(rect.height));
        dpr = Math.min(window.devicePixelRatio || 1, dprCap);

        renderer.setPixelRatio(dpr);
        renderer.setSize(W, H, false);

        const fovRad = (30 * Math.PI) / 180;
        const camZ = H / (2 * Math.tan(fovRad * 0.5));
        camera.aspect = W / H;
        camera.position.set(0, 0, camZ);
        camera.updateProjectionMatrix();

        const isPhone = W < 768;
        isPortrait = H > W * 1.05;

        const sideMargin = isPhone ? 16 : W * 0.055;
        const bottomMargin = isPhone ? 16 : H * 0.085;
        const topMargin = isPhone ? Math.max(H * 0.085, 80) : Math.max(H * 0.085, 88);

        blockW = Math.max(260, W - sideMargin * 2);
        blockH = Math.max(360, H - topMargin - bottomMargin);
        blockCenterY = H * 0.5 - (topMargin + blockH * 0.5);
        scaleS = blockW / 1730;

        navW = blockW;
        navH = Math.max(44, blockH * 0.108);
        const navGap = 14;
        panelW = blockW;
        panelH = Math.max(240, blockH - navH - navGap);

        slabGroup.position.set(0, blockCenterY, 0);
        navContainer.position.set(0, blockH * 0.5 - navH * 0.5, 0);
        panelContainer.position.set(0, -blockH * 0.5 + panelH * 0.5, 0);

        sharedGlowUniforms.uGlowRadius.value = 300 * Math.max(scaleS, 0.45);

        setPanelBoxSize({ w: panelW, h: panelH });
        setNavBoxSize({ w: navW, h: navH });

        rebuildNavGeometry();
        rebuildPanelCells(0);
        redrawPanelAndMetrics();
        redrawNavAndMetrics();

        if (introPhase === 'waiting_intro') {
          applyWaitPose();
        }
      };

      handleResize();

      const onPointerMove = (e: PointerEvent) => {
        const rect = section.getBoundingClientRect();
        const inside =
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom;

        pointerInside = inside;
        if (!inside) return;

        pointerPxX = e.clientX - rect.left;
        pointerPxY = e.clientY - rect.top;
        pointerNormX = (pointerPxX / Math.max(1, W)) * 2 - 1;
        pointerNormY = (pointerPxY / Math.max(1, H)) * 2 - 1;
      };

      const onPointerLeave = () => {
        pointerInside = false;
        hoveredPieceId = null;
      };

      window.addEventListener('pointermove', onPointerMove, { passive: true });
      section.addEventListener('pointerleave', onPointerLeave);

      const resizeObs = new ResizeObserver(handleResize);
      resizeObs.observe(section);

      const visObs = new IntersectionObserver(
        (entries) => {
          isVisibleInViewport = entries[0]?.isIntersecting ?? true;
        },
        { threshold: 0.01 }
      );
      visObs.observe(section);

      const projV = new THREE.Vector3();
      const projectCorners = (
        container: THREE.Group,
        w: number,
        h: number,
        zPlane: number
      ): [Point2D, Point2D, Point2D, Point2D] => {
        const corners: [number, number][] = [
          [-w * 0.5, h * 0.5],
          [w * 0.5, h * 0.5],
          [w * 0.5, -h * 0.5],
          [-w * 0.5, -h * 0.5],
        ];
        return corners.map(([cx, cy]) => {
          projV.set(cx, cy, zPlane);
          container.localToWorld(projV);
          projV.project(camera);
          return {
            x: (projV.x * 0.5 + 0.5) * W,
            y: (-projV.y * 0.5 + 0.5) * H,
          };
        }) as [Point2D, Point2D, Point2D, Point2D];
      };

      let rafId = 0;
      let disposed = false;
      let prevNow = performance.now();
      const startNow = prevNow;
      const maxStagger = 0.21;
      let tabHidden = document.hidden;

      const handleVisibility = () => {
        tabHidden = document.hidden;
        if (!tabHidden) {
          prevNow = performance.now();
        }
      };
      document.addEventListener('visibilitychange', handleVisibility);

      const stepFrame = (now: number) => {
        if (disposed || !renderer) return;

        if (tabHidden) {
          scheduleNext();
          return;
        }

        const dt = Math.min(0.05, Math.max(0.001, (now - prevNow) / 1000));
        prevNow = now;
        const elapsedSec = (now - startNow) / 1000;

        if (introPhase === 'waiting_intro' && introDoneRef.current) {
          introPhase = 'fly_in';
          flyTimer = 0;
          pieces.forEach((p) => {
            p.group.visible = true;
          });
        }

        // Compute scroll shatter target cleanly from hero section scroll offset
        const secRect = section.getBoundingClientRect();
        const scrolledPx = Math.max(0, -secRect.top);
        const shatterSpan = Math.max(240, H * 0.58);
        const targetScrollShatter = THREE.MathUtils.clamp(scrolledPx / shatterSpan, 0, 1);

        // Smooth scroll-driven shatter & reassembly (returns to 0 seamlessly when scrolling back up)
        const scrollAlpha = prefersReduced ? 1 : 1 - Math.exp(-dt / 0.065);
        scrollShatter += (targetScrollShatter - scrollShatter) * scrollAlpha;
        if (Math.abs(scrollShatter) < 0.0005 && targetScrollShatter === 0) {
          scrollShatter = 0;
        }

        if (!isVisibleInViewport && scrollShatter > 0.99 && targetScrollShatter >= 1) {
          scheduleNext();
          return;
        }

        if (hoverUiRef.current.dirtyPanel) {
          hoverUiRef.current.dirtyPanel = false;
          redrawPanelAndMetrics();
        }
        if (hoverUiRef.current.dirtyNav) {
          hoverUiRef.current.dirtyNav = false;
          redrawNavAndMetrics();
        }

        // 1. Global slab tilt (reduces smoothly toward neutral as shards shatter on scroll)
        const activeTiltScale = Math.max(0, 1 - scrollShatter * 2.5);
        const targetRotYDeg =
          pointerInside && activeTiltScale > 0
            ? (pointerNormX * 7 - 1.2) * activeTiltScale + -1.2 * (1 - activeTiltScale)
            : -1.2;
        const targetRotXDeg =
          pointerInside && activeTiltScale > 0
            ? (-pointerNormY * 5.5 + 0.8) * activeTiltScale + 0.8 * (1 - activeTiltScale)
            : 0.8;
        const tiltAlpha = prefersReduced ? 1 : 1 - Math.exp(-dt / 0.3);
        slabRotY += ((targetRotYDeg * Math.PI) / 180 - slabRotY) * tiltAlpha;
        slabRotX += ((targetRotXDeg * Math.PI) / 180 - slabRotX) * tiltAlpha;
        slabGroup.rotation.set(slabRotX, slabRotY, 0);

        // Cursor glow uniform
        const worldCursorX = pointerPxX - W * 0.5;
        const worldCursorY = H * 0.5 - pointerPxY;
        sharedGlowUniforms.uCursorWorld.value.set(worldCursorX, worldCursorY);
        const isInteractiveHero = introPhase === 'ready' && scrollShatter < 0.025;
        const targetGlow = pointerInside && isInteractiveHero ? 1 : 0;
        glowStrength += (targetGlow - glowStrength) * (1 - Math.exp(-dt / 0.16));
        sharedGlowUniforms.uGlowStrength.value = glowStrength;

        // 2. Raycast hovered piece when assembled at top
        if (isInteractiveHero && pointerInside && !prefersReduced) {
          pointerNdc.set(pointerNormX, -pointerNormY);
          raycaster.setFromCamera(pointerNdc, camera);
          const hits = raycaster.intersectObjects(rayTargets, false);
          if (hits.length > 0) {
            const hitMesh = hits[0].object;
            const found = pieceIds.find(
              (id) => pieces.get(id)!.glassMesh === hitMesh
            );
            hoveredPieceId = found ?? null;
            if (found) {
              const p = pieces.get(found)!;
              const localHit = p.group.worldToLocal(hits[0].point.clone());
              p.targetTipY = THREE.MathUtils.clamp(
                (localHit.x / Math.max(40, p.halfW)) * 0.24,
                -0.24,
                0.24
              );
              p.targetTipX = THREE.MathUtils.clamp(
                -(localHit.y / Math.max(40, p.halfH)) * 0.24,
                -0.24,
                0.24
              );
            }
          } else {
            hoveredPieceId = null;
          }
        } else {
          hoveredPieceId = null;
        }

        // 3. Live cut pattern rebuild (~24Hz on desktop, static geometry on mobile/touch to prevent lag/crashes)
        if (
          !isMobileOrCoarse &&
          isInteractiveHero &&
          !prefersReduced &&
          now - lastPatternBuildMs >= 42
        ) {
          lastPatternBuildMs = now;
          rebuildPanelCells(elapsedSec);
        }

        // 4. Piece transforms: Intro fly-in OR Scroll-driven shatter/reassembly OR Idle spring
        const flyMult = Math.max(scaleS, 0.55);

        if (introPhase === 'fly_in') {
          flyTimer += dt;
          let allDone = true;
          const dur = prefersReduced ? 0.01 : 0.72;

          pieces.forEach((p) => {
            const localT = THREE.MathUtils.clamp(
              (flyTimer - p.flyDelay) / dur,
              0,
              1
            );
            if (localT < 1) allDone = false;
            const e = easeOutBack(localT);
            const inv = 1 - e;

            const startZ = (p.id === 'nav' ? 460 : 540) * flyMult;
            p.group.position.set(
              p.velX * 0.45 * inv,
              p.velY * 0.45 * inv,
              startZ * inv
            );
            p.group.quaternion.setFromAxisAngle(
              p.rotAxis,
              p.rotTotal * 0.55 * inv
            );
            p.material.iridescence = 0.55;
            p.material.envMapIntensity = 1.0;
          });

          if (allDone) {
            introPhase = 'ready';
            pieces.forEach((p) => {
              p.group.position.set(0, 0, 0);
              p.group.rotation.set(0, 0, 0);
              p.liftZ = 0;
              p.liftVel = 0;
              p.tipX = 0;
              p.tipXVel = 0;
              p.tipY = 0;
              p.tipYVel = 0;
            });
          }
        } else if (introPhase === 'ready') {
          if (scrollShatter > 0.004) {
            // Scroll-driven shatter & reverse reassembly
            const kSpring = 170;
            const cDamp = 19;

            pieces.forEach((p) => {
              // Settle any active hover springs back to 0 cleanly
              const az = kSpring * -p.liftZ - cDamp * p.liftVel;
              p.liftVel += az * dt;
              p.liftZ += p.liftVel * dt;
              const ax = kSpring * -p.tipX - cDamp * p.tipXVel;
              p.tipXVel += ax * dt;
              p.tipX += p.tipXVel * dt;
              const ay = kSpring * -p.tipY - cDamp * p.tipYVel;
              p.tipYVel += ay * dt;
              p.tipY += p.tipYVel * dt;

              const localS = THREE.MathUtils.clamp(
                (scrollShatter - p.scrollStagger) / (1 - maxStagger),
                0,
                1
              );

              if (localS >= 0.995) {
                p.group.visible = false;
              } else {
                p.group.visible = true;
                const e = prefersReduced ? localS : easeInOutCubic(localS);
                const grav = prefersReduced ? 0 : -760 * flyMult * e * e;

                p.group.position.set(
                  p.velX * flyMult * e * 1.45,
                  p.velY * flyMult * e + grav,
                  p.velZ * flyMult * e + p.liftZ * (1 - e)
                );

                if (!prefersReduced) {
                  p.group.quaternion.setFromAxisAngle(p.rotAxis, p.rotTotal * e);
                } else {
                  p.group.rotation.set(0, 0, 0);
                }
              }

              p.hoverBlend += (0 - p.hoverBlend) * (1 - Math.exp(-dt / 0.12));
              p.material.iridescence = 0.55 + 0.45 * p.hoverBlend;
              p.material.envMapIntensity = 1.0 + 0.9 * p.hoverBlend;
            });
          } else {
            // Intact assembled hero with independent hover lift & tip springs
            const kSpring = 170;
            const cDamp = 19;

            pieces.forEach((p) => {
              p.group.visible = true;
              const isHovered = p.id === hoveredPieceId && !prefersReduced;
              const targetZ = isHovered
                ? (p.id === 'nav' ? 32 : 50) * flyMult
                : 0;
              const tTipX = isHovered ? p.targetTipX : 0;
              const tTipY = isHovered ? p.targetTipY : 0;

              const az = kSpring * (targetZ - p.liftZ) - cDamp * p.liftVel;
              p.liftVel += az * dt;
              p.liftZ += p.liftVel * dt;

              const ax = kSpring * (tTipX - p.tipX) - cDamp * p.tipXVel;
              p.tipXVel += ax * dt;
              p.tipX += p.tipXVel * dt;

              const ay = kSpring * (tTipY - p.tipY) - cDamp * p.tipYVel;
              p.tipYVel += ay * dt;
              p.tipY += p.tipYVel * dt;

              p.group.position.set(0, 0, p.liftZ);
              p.group.rotation.set(p.tipX, p.tipY, 0);

              const targetBlend = isHovered ? 1 : 0;
              p.hoverBlend += (targetBlend - p.hoverBlend) * (1 - Math.exp(-dt / 0.14));
              p.material.iridescence = 0.55 + 0.45 * p.hoverBlend;
              p.material.envMapIntensity = 1.0 + 0.9 * p.hoverBlend;
            });
          }
        }

        // 5. Sync CSS matrix3d homography overlays when assembled
        slabGroup.updateMatrixWorld(true);
        const domActive = introPhase === 'ready' && scrollShatter < 0.02;

        if (panelDomRef.current) {
          if (domActive) {
            const dst = projectCorners(panelContainer, panelW, panelH, frontZ + 0.5);
            panelDomRef.current.style.transform = computeHomographyMatrix3d(
              panelW,
              panelH,
              dst
            );
            panelDomRef.current.style.opacity = '1';
            panelDomRef.current.style.pointerEvents = 'auto';
          } else {
            panelDomRef.current.style.opacity = '0';
            panelDomRef.current.style.pointerEvents = 'none';
          }
        }

        if (navDomRef.current) {
          if (domActive) {
            const dst = projectCorners(navContainer, navW, navH, navFrontZ + 0.5);
            navDomRef.current.style.transform = computeHomographyMatrix3d(
              navW,
              navH,
              dst
            );
            navDomRef.current.style.opacity = '1';
            navDomRef.current.style.pointerEvents = 'auto';
          } else {
            navDomRef.current.style.opacity = '0';
            navDomRef.current.style.pointerEvents = 'none';
          }
        }

        renderer.render(scene, camera);
        scheduleNext();
      };

      const scheduleNext = () => {
        if (disposed) return;
        rafId = requestAnimationFrame(stepFrame);
      };

      scheduleNext();

      return () => {
        disposed = true;
        cancelAnimationFrame(rafId);
        document.removeEventListener('visibilitychange', handleVisibility);
        window.removeEventListener('pointermove', onPointerMove);
        section.removeEventListener('pointerleave', onPointerLeave);
        resizeObs.disconnect();
        visObs.disconnect();

        pieces.forEach((p) => {
          p.glassMesh.geometry.dispose();
          p.topMesh.geometry.dispose();
          p.material.dispose();
        });
        panelTopMat.dispose();
        navTopMat.dispose();
        textures.dispose();
        if (envTarget) envTarget.dispose();

        if (renderer) {
          renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
          renderer.dispose();
          renderer.domElement.remove();
        }
      };
    } catch {
      if (renderer) {
        renderer.dispose();
      }
      setWebglFallback(true);
      return;
    }
  }, [reducedMotion]);

  if (webglFallback) {
    return (
      <div id="hero" className="flex w-full flex-col overflow-hidden bg-transparent">
        <section
          ref={sectionRef}
          className="relative h-[100svh] min-h-[640px] w-full overflow-hidden bg-transparent"
          style={{ touchAction: 'pan-y', fontFamily: '"Inter", system-ui, sans-serif' }}
        >
          <div className="mx-auto flex h-full flex-col justify-between gap-3.5 px-4 pt-[max(8.5%,84px)] pb-[max(8.5%,16px)] md:px-[5.5%]">
            <div className="flex h-[10.8%] items-center justify-between rounded-[20px] border border-white/10 bg-[#17171b]/90 px-6">
              <div className="flex items-center gap-3">
                <span className="inline-block h-4 w-4 rounded bg-white/90" />
                <span className="text-sm font-semibold text-white">Preetham</span>
              </div>
              <div className="hidden items-center gap-8 text-sm text-white/65 md:flex">
                <button type="button" onClick={() => onNavigate('projects')} className="hover:text-white">
                  Photography
                </button>
                <button type="button" onClick={() => onNavigate('projects')} className="hover:text-white">
                  Reels
                </button>
                <button type="button" onClick={() => onNavigate('about')} className="hover:text-white">
                  About
                </button>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('contact')}
                className="text-sm text-white/75 hover:text-white"
              >
                Book via DM
              </button>
            </div>

            <div className="relative flex flex-1 items-center overflow-hidden rounded-[20px] border border-white/10 bg-[#17171b]">
              <img
                src={portfolioData.hero.backgroundImage}
                alt=""
                className="absolute inset-0 h-full w-full object-cover object-right opacity-55"
              />
              <img
                src={portfolioData.hero.portraitImage}
                alt={portfolioData.hero.portraitAlt}
                className="absolute right-0 bottom-0 h-full max-w-none object-contain object-right-bottom opacity-95"
              />
              <div className="relative z-10 max-w-xl px-8 md:px-14">
                <p className="text-[11px] font-medium tracking-[0.2em] text-white/45 uppercase">
                  VISUAL STORYTELLER · PHOTOGRAPHER · VIDEO EDITOR
                </p>
                <h1 className="mt-4 text-5xl leading-[0.97] font-medium tracking-[-0.045em] text-[#dcdce0] md:text-7xl">
                  Preetham
                  <br />
                  Kumar.
                </h1>
                <p className="mt-5 text-base leading-relaxed text-white/60">
                  Nature, wildlife, birds, portraits, travel &amp; landscapes. Cinematic reels and
                  visual storytelling in the browser.
                </p>
                <div className="mt-6 flex items-center gap-6">
                  <button
                    type="button"
                    onClick={() => onNavigate('projects')}
                    className="rounded-md bg-[#e6e6eb] px-5 py-2.5 text-sm font-medium text-[#07070a] transition-colors hover:bg-[#36d67e]"
                  >
                    Explore Work
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div id="hero" className="flex w-full flex-col overflow-hidden bg-transparent">
      <section
        ref={sectionRef}
        className="relative h-[100svh] min-h-[640px] w-full overflow-hidden bg-transparent"
        style={{ touchAction: 'pan-y', fontFamily: '"Inter", system-ui, sans-serif' }}
      >
        {/* Full-bleed WebGL Smoked Glass Canvas */}
        <div ref={canvasHostRef} className="absolute inset-0" />

        {/* Homography-aligned Selectable DOM Layer: Nav Slab */}
        <div
          ref={navDomRef}
          aria-hidden={!navMetrics}
          className="pointer-events-none absolute top-0 left-0 origin-top-left select-text [&_*::selection]:bg-[#3b82f6]/45 [&_*::selection]:text-transparent"
          style={{
            width: navBoxSize.w,
            height: navBoxSize.h,
            opacity: 0,
            willChange: 'transform',
          }}
        >
          {navMetrics && (
            <>
              <button
                type="button"
                aria-label="Preetham"
                onClick={() => onNavigate('hero')}
                className="absolute cursor-pointer bg-transparent text-left text-transparent"
                style={{
                  left: navMetrics.brand.x,
                  top: navMetrics.brand.y,
                  width: navMetrics.brand.w,
                  height: navMetrics.brand.h,
                  fontSize: navMetrics.brand.fontSize,
                }}
              >
                {navMetrics.brand.label}
              </button>

              {navMetrics.links.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() =>
                    onNavigate(item.key === 'about' ? 'about' : 'projects')
                  }
                  onMouseEnter={() => {
                    hoverUiRef.current.hoveredNavLink = item.key;
                    hoverUiRef.current.dirtyNav = true;
                  }}
                  onMouseLeave={() => {
                    hoverUiRef.current.hoveredNavLink = null;
                    hoverUiRef.current.dirtyNav = true;
                  }}
                  className="absolute cursor-pointer bg-transparent text-center text-transparent"
                  style={{
                    left: item.x,
                    top: item.y,
                    width: item.w,
                    height: item.h,
                    fontSize: item.fontSize,
                  }}
                >
                  {item.label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => onNavigate('contact')}
                onMouseEnter={() => {
                  hoverUiRef.current.hoveredNavLink = 'book';
                  hoverUiRef.current.dirtyNav = true;
                }}
                onMouseLeave={() => {
                  hoverUiRef.current.hoveredNavLink = null;
                  hoverUiRef.current.dirtyNav = true;
                }}
                className="absolute cursor-pointer bg-transparent text-right text-transparent"
                style={{
                  left: navMetrics.book.x,
                  top: navMetrics.book.y,
                  width: navMetrics.book.w,
                  height: navMetrics.book.h,
                  fontSize: navMetrics.book.fontSize,
                }}
              >
                {navMetrics.book.label}
              </button>
            </>
          )}
        </div>

        {/* Homography-aligned Selectable DOM Layer: Shard Panel */}
        <div
          ref={panelDomRef}
          aria-hidden={!panelMetrics}
          className="pointer-events-none absolute top-0 left-0 origin-top-left select-text [&_*::selection]:bg-[#3b82f6]/45 [&_*::selection]:text-transparent"
          style={{
            width: panelBoxSize.w,
            height: panelBoxSize.h,
            opacity: 0,
            willChange: 'transform',
          }}
        >
          {panelMetrics && (
            <>
              <p
                className="pointer-events-auto absolute m-0 font-medium whitespace-nowrap text-transparent"
                style={{
                  left: panelMetrics.eyebrow.x,
                  top: panelMetrics.eyebrow.y,
                  width: panelMetrics.eyebrow.w,
                  height: panelMetrics.eyebrow.h,
                  fontSize: panelMetrics.eyebrow.fontSize,
                  letterSpacing: `${panelMetrics.eyebrow.letterSpacing}px`,
                }}
              >
                {panelMetrics.eyebrow.text}
              </p>

              <h1
                className="pointer-events-auto absolute m-0 font-medium tracking-[-0.045em] text-transparent"
                style={{
                  left: panelMetrics.headline.x,
                  top: panelMetrics.headline.y,
                  width: panelMetrics.headline.w,
                  height: panelMetrics.headline.h,
                  fontSize: panelMetrics.headline.fontSize,
                  lineHeight: `${panelMetrics.headline.lineHeight}px`,
                }}
              >
                {panelMetrics.headline.lines[0]}
                <br />
                {panelMetrics.headline.lines[1]}
              </h1>

              <p
                className="pointer-events-auto absolute m-0 font-normal tracking-[-0.01em] text-transparent"
                style={{
                  left: panelMetrics.subcopy.x,
                  top: panelMetrics.subcopy.y,
                  width: panelMetrics.subcopy.w,
                  height: panelMetrics.subcopy.h,
                  fontSize: panelMetrics.subcopy.fontSize,
                  lineHeight: `${panelMetrics.subcopy.lineHeight}px`,
                }}
              >
                {panelMetrics.subcopy.lines[0]}
                <br />
                {panelMetrics.subcopy.lines[1]}
              </p>

              <button
                type="button"
                onClick={() => onNavigate('projects')}
                onMouseEnter={() => {
                  hoverUiRef.current.pillHovered = true;
                  hoverUiRef.current.dirtyPanel = true;
                }}
                onMouseLeave={() => {
                  hoverUiRef.current.pillHovered = false;
                  hoverUiRef.current.dirtyPanel = true;
                }}
                className="pointer-events-auto absolute cursor-pointer rounded-[6px] bg-transparent font-medium text-transparent"
                style={{
                  left: panelMetrics.pill.x,
                  top: panelMetrics.pill.y,
                  width: panelMetrics.pill.w,
                  height: panelMetrics.pill.h,
                  fontSize: panelMetrics.pill.fontSize,
                }}
              >
                {panelMetrics.pill.label}
              </button>

              <span
                className="pointer-events-auto absolute font-medium whitespace-nowrap text-transparent"
                style={{
                  left: panelMetrics.footLeft.x,
                  top: panelMetrics.footLeft.y,
                  width: panelMetrics.footLeft.w,
                  height: panelMetrics.footLeft.h,
                  fontSize: panelMetrics.footLeft.fontSize,
                }}
              >
                {panelMetrics.footLeft.label}
              </span>

              <span
                className="pointer-events-auto absolute font-medium whitespace-nowrap text-transparent"
                style={{
                  left: panelMetrics.footRight.x,
                  top: panelMetrics.footRight.y,
                  width: panelMetrics.footRight.w,
                  height: panelMetrics.footRight.h,
                  fontSize: panelMetrics.footRight.fontSize,
                }}
              >
                {panelMetrics.footRight.label}
              </span>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
