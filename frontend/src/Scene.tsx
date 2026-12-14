import { useEffect, useRef } from 'react';
import * as THREE from 'three';

const papers = [
  {
    color: 0x53c9c1,
    position: new THREE.Vector3(-0.2, -0.22, -0.35),
    rotation: new THREE.Euler(-0.02, 0, -0.08),
  },
  {
    color: 0x77a9ea,
    position: new THREE.Vector3(0, -0.04, -0.16),
    rotation: new THREE.Euler(0.01, 0, 0.04),
  },
  {
    color: 0xf0c568,
    position: new THREE.Vector3(0.12, 0.14, 0.03),
    rotation: new THREE.Euler(0.02, 0, -0.1),
  },
];

export default function Scene() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    } catch {
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0, 0, 8);

    const group = new THREE.Group();
    group.scale.setScalar(1.45);
    const geometry = new THREE.BoxGeometry(2.5, 1.65, 0.06);
    const meshes = papers.map((paper) => {
      const face = new THREE.MeshStandardMaterial({
        color: paper.color,
        roughness: 0.58,
        metalness: 0.02,
      });
      const edge = new THREE.MeshStandardMaterial({
        color: new THREE.Color(paper.color).multiplyScalar(0.78),
        roughness: 0.7,
      });
      const mesh = new THREE.Mesh(geometry, [edge, edge, edge, edge, face, face]);
      mesh.position.copy(paper.position);
      mesh.rotation.copy(paper.rotation);
      group.add(mesh);

      return {
        mesh,
        position: paper.position.clone(),
        rotation: paper.rotation.clone(),
        materials: [face, edge],
      };
    });

    scene.add(group);
    scene.add(new THREE.AmbientLight(0xffffff, 1.8));
    const light = new THREE.DirectionalLight(0xffffff, 2.4);
    light.position.set(4, 5, 7);
    scene.add(light);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    element.appendChild(renderer.domElement);
    element.classList.add('is-rendered');

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const startedAt = performance.now();
    let frame = 0;

    const draw = (elapsed: number) => {
      meshes.forEach(({ mesh, position, rotation }, index) => {
        const revealProgress = THREE.MathUtils.clamp((elapsed - index * 0.14) / 0.75, 0, 1);
        const easeOut = 1 - Math.pow(1 - revealProgress, 3);

        mesh.position.copy(position);
        mesh.position.y += -0.45 * (1 - easeOut)
          + Math.sin(elapsed * 0.85 + index * 0.9) * 0.026 * easeOut;
        mesh.rotation.copy(rotation);
        mesh.rotation.x += Math.sin(elapsed * 0.45 + index) * 0.035 * easeOut;
        mesh.rotation.y += Math.sin(elapsed * 0.38 + index * 0.8) * 0.025 * easeOut;
        mesh.rotation.z += 0.14 * (1 - easeOut)
          + Math.sin(elapsed * 0.55 + index * 0.7) * 0.018 * easeOut;
      });

      group.position.y = Math.sin(elapsed * 0.8) * 0.045;
      group.rotation.x = 0.04 + Math.sin(elapsed * 0.5) * 0.045;
      group.rotation.y = Math.sin(elapsed * 0.42) * 0.12;
      group.rotation.z = Math.sin(elapsed * 0.35) * 0.012;
      renderer.render(scene, camera);
    };

    const resize = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      draw(prefersReducedMotion ? 1 : (performance.now() - startedAt) / 1000);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();

    const animate = () => {
      draw((performance.now() - startedAt) / 1000);
      frame = requestAnimationFrame(animate);
    };
    if (!prefersReducedMotion) frame = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      geometry.dispose();
      meshes.forEach(({ materials }) => materials.forEach((material) => material.dispose()));
      renderer.dispose();
      renderer.domElement.remove();
      element.classList.remove('is-rendered');
    };
  }, []);

  return (
    <div className="scene" ref={host} aria-hidden="true">
      <div className="scene-fallback">
        <span className="scene-paper scene-paper-back" />
        <span className="scene-paper scene-paper-middle" />
        <span className="scene-paper scene-paper-front" />
      </div>
    </div>
  );
}
