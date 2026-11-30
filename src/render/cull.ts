/**
 * View culling for instanced objects (trees, people) that three.js can't cull per instance.
 * The test frustum is wider than the real view so that turning the camera between
 * (throttled) rebuilds doesn't show gaps, and so shadow casters just off screen stay.
 */
import * as THREE from 'three';

export class ViewCull {
  readonly frustum = new THREE.Frustum();
  private cam = new THREE.PerspectiveCamera();
  private m = new THREE.Matrix4();
  private sphere = new THREE.Sphere();
  /** camera position and forward direction at the last update */
  readonly pos = new THREE.Vector3();
  readonly dir = new THREE.Vector3();

  /** @param extraFov degrees added to the vertical field of view */
  update(view: THREE.PerspectiveCamera, extraFov: number) {
    view.updateMatrixWorld();
    this.cam.fov = Math.min(160, view.fov + extraFov);
    this.cam.aspect = view.aspect;
    this.cam.near = view.near;
    this.cam.far = view.far;
    this.cam.updateProjectionMatrix();
    this.m.multiplyMatrices(this.cam.projectionMatrix, view.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
    this.pos.copy(view.position);
    view.getWorldDirection(this.dir);
  }

  sees(x: number, y: number, z: number, r: number): boolean {
    this.sphere.center.set(x, y, z);
    this.sphere.radius = r;
    return this.frustum.intersectsSphere(this.sphere);
  }
}
