// The cloud of asteroids as points. The graphics card solves Kepler's equation for each; we only send the mean anomalies.
import { BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial } from 'three';
import type { Belt } from '../astro/belt';
import type { V3 } from '../astro/math';
import { relative } from './convert';

const vertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec3 axisQ;
  attribute float ecc;
  attribute float anomaly;
  attribute vec3 tint;
  uniform float px;
  varying vec3 vColor;
  void main() {
    float E = anomaly + ecc * sin(anomaly);
    for (int k = 0; k < 5; k++) E -= (E - ecc * sin(E) - anomaly) / (1.0 - ecc * cos(E));
    vec4 mv = modelViewMatrix * vec4(position * (cos(E) - ecc) + axisQ * sin(E), 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = px;
    vColor = tint;
    #include <logdepthbuf_vertex>
  }
`;
const fragment = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform float strength;
  varying vec3 vColor;
  void main() {
    #include <logdepthbuf_fragment>
    float r = length(gl_PointCoord - 0.5) * 2.0;
    gl_FragColor = vec4(vColor, strength * smoothstep(1.0, 0.4, r));
  }
`;

export class BeltView {
  readonly points: Points;
  private anomalies: Float32Array;
  private material: ShaderMaterial;
  private computed = NaN;

  constructor(readonly belt: Belt) {
    const n = belt.count;
    const p = new Float32Array(3 * n), q = new Float32Array(3 * n), tint = new Float32Array(3 * n);
    const main = new Color(0xc7a985), trojan = new Color(0xe08a5a);
    for (let k = 0; k < n; k++) {
      // three coordinates (x, z, -y)
      p.set([belt.P[k][0], belt.P[k][2], -belt.P[k][1]], 3 * k);
      q.set([belt.Q[k][0], belt.Q[k][2], -belt.Q[k][1]], 3 * k);
      (k < belt.trojansFrom ? main : trojan).toArray(tint, 3 * k);
    }
    this.anomalies = new Float32Array(n);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(p, 3));
    geo.setAttribute('axisQ', new BufferAttribute(q, 3));
    geo.setAttribute('ecc', new BufferAttribute(new Float32Array(belt.e), 1));
    geo.setAttribute('tint', new BufferAttribute(tint, 3));
    geo.setAttribute('anomaly', new BufferAttribute(this.anomalies, 1));
    this.material = new ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
      uniforms: { px: { value: 2 }, strength: { value: 0 } } });
    this.points = new Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  update(days: number, origin: V3, px: number, strength: number) {
    this.points.visible = strength > 0.01;
    if (!this.points.visible) return;
    // Two hours are less than a pixel.
    if (!(Math.abs(days - this.computed) < 0.1)) {
      this.computed = days;
      this.belt.anomalies(days, this.anomalies);
      this.points.geometry.attributes.anomaly.needsUpdate = true;
    }
    relative([0, 0, 0], origin, this.points.position);
    this.material.uniforms.px.value = px;
    this.material.uniforms.strength.value = strength;
  }
}
