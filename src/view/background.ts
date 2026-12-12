// The Milky Way as a backdrop at infinity. The map (Solar System Scope, made from ESO's panorama) is in galactic
// coordinates: centre of the image = galactic centre, longitude growing to the left, south at the top (checked against
// the Magellanic Clouds: LMC at l 280°, b −33° sits at 72 % across, 31 % down).
import { BackSide, Matrix3, Mesh, ShaderMaterial, SphereGeometry, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import { OBLIQUITY } from '../astro/math';

const vertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }
`;
const fragment = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform sampler2D map;
  uniform mat3 toGalactic;
  uniform float brightness;
  varying vec3 vDir;
  void main() {
    #include <logdepthbuf_fragment>
    vec3 g = normalize(toGalactic * normalize(vDir));
    float l = atan(g.y, g.x);
    float b = asin(clamp(g.z, -1.0, 1.0));
    vec2 uv = vec2(0.5 - l / (2.0 * PI), 0.5 - b / PI);
    vec3 c = texture2D(map, uv).rgb;
    gl_FragColor = vec4(c * brightness, 1.0);
    #include <colorspace_fragment>
  }
`;

/** three (x, y = ecliptic north, z = −ecliptic y) → galactic (x to the centre, z to the north galactic pole). */
function threeToGalactic(): Matrix3 {
  const threeToEcl = new Matrix3().set(1, 0, 0, 0, 0, -1, 0, 1, 0);
  const c = Math.cos(OBLIQUITY), s = Math.sin(OBLIQUITY);
  const eclToEq = new Matrix3().set(1, 0, 0, 0, c, -s, 0, s, c);
  // IAU: equatorial J2000 → galactic (Hipparcos introduction, vol. 1, sec. 1.5.3).
  const eqToGal = new Matrix3().set(
    -0.0548755604, -0.873437090, -0.4838350155,
    0.4941094279, -0.4448296300, 0.7469822445,
    -0.8676661490, -0.1980763734, 0.4559837762);
  return eqToGal.multiply(eclToEq).multiply(threeToEcl);
}

export class MilkyWay {
  readonly mesh: Mesh;
  private material: ShaderMaterial;
  loaded = false;

  /** Loads a sharper map later (the small one shows at once). */
  upgrade(url: string) {
    new TextureLoader().load(url, t => {
      t.colorSpace = SRGBColorSpace;
      const old = this.material.uniforms.map.value as Texture | null;
      this.material.uniforms.map.value = t;
      old?.dispose();
    });
  }

  constructor(url: string) {
    this.material = new ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, side: BackSide, depthWrite: false,
      uniforms: { map: { value: null as Texture | null }, toGalactic: { value: threeToGalactic() }, brightness: { value: 0.9 } },
    });
    this.mesh = new Mesh(new SphereGeometry(1, 64, 32), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -2;
    this.mesh.visible = false;
    new TextureLoader().load(url, t => {
      t.colorSpace = SRGBColorSpace;
      this.material.uniforms.map.value = t;
      this.loaded = true;
    });
  }

  setBrightness(v: number) {
    this.material.uniforms.brightness.value = v;
  }

  /** Keeps the sphere around the camera, inside the far plane. */
  update(cameraPos: { x: number; y: number; z: number }, radius: number) {
    this.mesh.position.set(cameraPos.x, cameraPos.y, cameraPos.z);
    this.mesh.scale.setScalar(radius);
  }
}
