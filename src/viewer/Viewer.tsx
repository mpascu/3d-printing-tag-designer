import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  GridHelper,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShadowMaterial,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { LabelModel } from '../model/build';
import type { Theme } from '../brand';
import { usePalette } from '../state/palette';
import { previewColours } from './palette';

interface Stage {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  controls: OrbitControls;
  label: Group;
  grid: GridHelper | null;
  materials: { plate: MeshStandardMaterial; text: MeshStandardMaterial; floor: MeshStandardMaterial };
  /** Longest side of the model last framed, to refit only when the size changes. */
  framed: number;
  frame(size: LabelModel['size'], keepAngle: boolean): void;
}

function createStage(canvas: HTMLCanvasElement): Stage {
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;

  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.5, 4000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.1;
  controls.maxPolarAngle = Math.PI;

  scene.add(new AmbientLight(0xffffff, 0.55), new HemisphereLight(0xffffff, 0x8a8a8a, 0.7));
  const key = new DirectionalLight(0xffffff, 2.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0005;
  scene.add(key, key.target);
  const fill = new DirectionalLight(0xffffff, 0.6);
  fill.position.set(-60, 40, -50);
  scene.add(fill);

  const ground = new Mesh(new PlaneGeometry(4000, 4000), new ShadowMaterial({ opacity: 0.16 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);

  // Models are built z-up (as they print); the scene is y-up.
  const label = new Group();
  label.rotation.x = -Math.PI / 2;
  scene.add(label);

  const material = () => new MeshStandardMaterial({ roughness: 0.55, metalness: 0.02, flatShading: true });
  const materials = { plate: material(), text: material(), floor: material() };

  const stage: Stage = {
    renderer,
    scene,
    camera,
    controls,
    label,
    grid: null,
    materials,
    framed: 0,
    frame(size, keepAngle) {
      const longest = Math.max(size.x, size.y, 10);
      const target = new Vector3(0, size.z / 2, 0);
      // The opening view looks down from the front and a little from the right, so the tag's thickness shows.
      const direction = keepAngle ? camera.position.clone().sub(controls.target).normalize() : new Vector3(0.28, 0.82, 0.57).normalize();
      // Far enough that the longest side fits both the vertical and horizontal field of view.
      const fit = longest / 2 / Math.tan((camera.fov * Math.PI) / 360) / Math.min(1, camera.aspect);
      camera.position.copy(target).addScaledVector(direction, fit * 1.35);
      controls.target.copy(target);
      controls.minDistance = longest * 0.3;
      controls.maxDistance = longest * 8;
      key.position.set(longest * 0.6, longest * 1.4, longest * 0.9);
      const reach = longest * 1.2;
      Object.assign(key.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: longest * 5 });
      key.shadow.camera.updateProjectionMatrix();
      stage.framed = longest;
    },
  };
  return stage;
}

function geometryFrom(triangles: Float32Array): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(triangles, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** The viewer's own words. They are in English unless whoever shows the viewer passes others. */
export interface ViewerLabels {
  /** Read out for the canvas. */
  canvas: string;
  reset: string;
  /** Shown in place of the preview when WebGL is not available. */
  noWebgl: string;
}

const ENGLISH_LABELS: ViewerLabels = {
  canvas: '3D preview of the tag. Drag to rotate, scroll to zoom.',
  reset: 'Reset view',
  noWebgl: 'The 3D preview needs WebGL, which this browser has turned off. You can still download the STL.',
};

interface Props {
  model: LabelModel;
  theme: Theme;
  /** Colours of the model's two parts, as CSS hex strings. */
  plateColour: string;
  textColour: string;
  labels?: Partial<ViewerLabels>;
  /** Shown over the top left of the preview, beside the reset button. */
  children?: ReactNode;
}

export function Viewer({ model, theme, plateColour, textColour, labels, children }: Props) {
  const words = { ...ENGLISH_LABELS, ...labels };
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const modelRef = useRef(model);
  modelRef.current = model;
  const [failed, setFailed] = useState(false);

  // Set up the scene once.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let stage: Stage;
    try {
      stage = createStage(canvas);
    } catch {
      setFailed(true);
      return;
    }
    stageRef.current = stage;

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = canvas.parentElement!;
      if (w === 0 || h === 0) return;
      stage.renderer.setSize(w, h, false);
      stage.camera.aspect = w / h;
      stage.camera.updateProjectionMatrix();
      if (stage.framed === 0) stage.frame(modelRef.current.size, false);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas.parentElement!);
    resize();

    let raf = 0;
    const tick = () => {
      stage.controls.update();
      stage.renderer.render(stage.scene, stage.camera);
      raf = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      stage.controls.dispose();
      stage.label.children.forEach((child) => (child as Mesh).geometry.dispose());
      Object.values(stage.materials).forEach((m) => m.dispose());
      stage.renderer.dispose();
      stageRef.current = null;
    };
  }, []);

  // Colours follow the theme and the palette.
  const palette = usePalette((s) => s.palette);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const colours = previewColours(theme);
    stage.scene.background = new Color(colours.background);
    stage.materials.plate.color.set(plateColour);
    stage.materials.text.color.set(textColour);
    // The floor of engraved text is the plate's own colour in shadow.
    stage.materials.floor.color.set(plateColour).multiplyScalar(0.55);
    if (stage.grid) {
      stage.scene.remove(stage.grid);
      stage.grid.dispose();
    }
    stage.grid = new GridHelper(400, 40, colours.gridMajor, colours.grid);
    stage.grid.position.y = -0.03;
    stage.scene.add(stage.grid);
  }, [theme, palette, plateColour, textColour, failed]);

  // Swap in the new meshes whenever the model changes.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    for (const child of [...stage.label.children]) {
      stage.label.remove(child);
      (child as Mesh).geometry.dispose();
    }
    for (const body of model.bodies) {
      const mesh = new Mesh(geometryFrom(body.triangles), body.name === 'text' ? stage.materials.text : stage.materials.plate);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      stage.label.add(mesh);
    }
    if (model.overlay) stage.label.add(new Mesh(geometryFrom(model.overlay), stage.materials.floor));

    const longest = Math.max(model.size.x, model.size.y, 10);
    if (Math.abs(longest - stage.framed) > stage.framed * 0.02) stage.frame(model.size, stage.framed !== 0);
  }, [model, failed]);

  if (failed) {
    return (
      <>
        <div className="viewer-hud">
          <div className="viewer-hud-items">{children}</div>
        </div>
        <div className="viewer-fallback" role="status">
          {words.noWebgl}
        </div>
      </>
    );
  }
  return (
    <>
      <canvas ref={canvasRef} className="viewer-canvas" aria-label={words.canvas} />
      <div className="viewer-hud">
        <div className="viewer-hud-items">{children}</div>
        <button type="button" className="ghost viewer-reset" onClick={() => stageRef.current?.frame(model.size, false)}>
          {words.reset}
        </button>
      </div>
    </>
  );
}
