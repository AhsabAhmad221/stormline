import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2, V3 = THREE.Vector3;
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const touch = matchMedia('(pointer:coarse)').matches;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('stormline-' + k)) ?? d } catch { return d } }, set(k, v) { try { localStorage.setItem('stormline-' + k, JSON.stringify(v)) } catch {} } };

/* The six upgrades. Each one can be switched off to show the "before". */
const UP = [['inst', 'Instancing'], ['coat', 'Clearcoat'], ['hdri', 'HDRI lighting'], ['wet', 'Wet track'], ['fx', 'GPU particles'], ['blur', 'Motion blur']];
const on = { inst: true, coat: true, hdri: true, wet: true, fx: true, blur: !calm };

await Promise.race([document.fonts?.load('900 74px "Red Hat Display"').catch(() => 0), new Promise(r => setTimeout(r, 1500))]); // the trackside signs use it

/* ---------- renderer ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: false, powerPreference: 'high-performance' });
renderer.autoClear = true;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(66, 1, .3, 2500), mirror = new THREE.PerspectiveCamera();
camera.layers.enable(1); mirror.matrixAutoUpdate = false; mirror.matrixWorldAutoUpdate = false;

/* ---------- track: a closed spline with height. Everything hangs off (s, d) ---------- */
const HALF = 8, WALL = 13, LAPS = 3, LAMP = 60, G = 20;
const TRACKS = [
  { name: 'Neon Harbour', theme: 'city', text: 'A soaked city at night. Fly the broken harbour bridge, then dive through the tunnels under downtown.', ctl: [[-60, 0], [140, 0], [300, 8], [405, 70], [420, 185], [340, 262], [225, 235], [120, 180], [15, 215], [-30, 330], [-140, 400], [-290, 385], [-385, 290], [-350, 180], [-405, 85], [-340, 8], [-200, 0]].map(p => [p[0] * 1.45, p[1] * 1.45]) },
  { name: 'Canyon Drop', theme: 'canyon', text: 'Sunset in the desert. Fast sweepers between the mesas, river jumps and tunnels cut through the rock.', ctl: [[0, 0], [350, 0], [620, 40], [770, 190], [710, 370], [540, 440], [380, 540], [180, 600], [-60, 570], [-200, 440], [-370, 360], [-500, 200], [-400, 40], [-200, 0]] },
  { name: 'Storm Pass', theme: 'storm', text: 'A mountain road in a red storm. Tall pines, long straights and the biggest air of the three.', ctl: [[-100, 0], [220, 0], [500, 6], [650, 70], [705, 200], [630, 325], [470, 350], [320, 290], [180, 245], [50, 300], [-30, 430], [-180, 500], [-370, 475], [-490, 375], [-480, 250], [-560, 150], [-530, 40], [-400, 0]] }];
const N = 1200; let L, DS, pts, T, K, line, prof, trackId = TRACKS[store.get('track3', 0)] ? store.get('track3', 0) : 0;
let bridges = [], tunnels = [], kickers = [], pads = [], bottles = [];
const wrap = s => ((s % L) + L) % L, theme = () => THEMES[TRACKS[trackId].theme];
function layTrack() {
  const curve = new THREE.CatmullRomCurve3(TRACKS[trackId].ctl.map(p => new V3(p[0], 0, p[1])), true, 'centripetal'); curve.arcLengthDivisions = 4000;
  L = curve.getLength(); DS = L / N; pts = curve.getSpacedPoints(N).slice(0, N); T = []; K = [];
  for (let i = 0; i < N; i++) { const a = pts[(i + N - 1) % N], b = pts[(i + 1) % N]; T.push(new V3().subVectors(b, a).normalize()) }
  const raw = T.map((t, i) => { const a = T[(i + N - 2) % N], b = T[(i + 2) % N]; return (a.x * b.z - a.z * b.x) / (4 * DS) });
  for (let i = 0; i < N; i++) { let s = 0; for (let j = -6; j <= 6; j++) s += raw[(i + j + N) % N]; K.push(s / 13) }
  line = new Float32Array(N); prof = new Float32Array(N); // ideal line and speed for the rivals
  for (let i = 0; i < N; i++) { let s = 0; for (let j = -14; j <= 14; j++) s += K[(i + j + N) % N]; line[i] = clamp(s / 29 * 330, -5, 5) }
  for (let i = 0; i < N; i++) { const k = Math.abs(K[i]); prof[i] = k > .0101 ? Math.min(88, Math.sqrt(27 / (k - .0066))) : 88 }
  for (let n = 0; n < 2; n++) for (let i = N - 1; i >= 0; i--) prof[i] = Math.min(prof[i], Math.sqrt(prof[(i + 1) % N] ** 2 + 2 * 26 * DS));
  // place the set pieces wherever the road is straight enough for them
  seed = 11 + trackId; bridges = []; tunnels = []; kickers = []; pads = []; bottles = []; const used = [[-40, 110]];
  const find = (len, lim, from, tail = 0) => { for (let q = 0; q < L; q += 10) { const s = wrap(from + q); if (s + len > L - 110) continue; if (used.some(([a, b]) => s < b && s + len + tail > a)) continue; let ok = true; for (let a = 0; a <= len; a += 8) if (Math.abs(K[Math.floor((s + a) / DS) % N]) > lim) { ok = false; break } if (ok) { used.push([s, s + len + tail]); return s } } return -1 };
  for (const f of [.12, .6]) { const s = find(235, .0052, f * L, 20); if (s >= 0) bridges.push({ a: s + 30, lip: s + 105, land: s + 133, b: s + 215, h: 6.4, h2: 4.2 }) }
  for (const f of [.36, .78]) { const s = find(230, .014, f * L, 25); if (s >= 0) tunnels.push({ a: s, b: s + 230 }) }
  for (const f of [.25, .5, .7, .9]) { const s = find(40, .006, f * L, 125); if (s >= 0) { const n = kickers.length; kickers.push({ s: s + 12, len: 17, d: [-3.6, 3.6, 0, -3][n], w: 2.1, h: 1.55, roll: [1, 0, -1, 1][n] }) } }
  for (let q = .06; q < 1; q += .13) { const s = find(24, .008, q * L, 30); if (s >= 0) pads.push({ s, d: [-3.8, 3.8, 0][pads.length % 3] }) }
  for (let s = 150; s < L - 60; s += 95 + rnd() * 70) { if (bridges.some(b => s > b.a - 10 && s < b.land + 14) || kickers.some(k => s > k.s - 6 && s < k.s + 24)) continue; const d = (rnd() - .5) * 11; for (let i = 0; i < (rnd() < .5 ? 1 : 3); i++) bottles.push({ s: s + i * 7, d, off: 0 }) }
}
function hgt(s) { s = wrap(s); for (const b of bridges) if (s > b.a && s < b.b) { if (s <= b.lip) { const t = (s - b.a) / (b.lip - b.a); return b.h * (1.8 * t * t - .8 * t ** 3) } if (s < b.land) return 0; const t = (s - b.land) / (b.b - b.land); return b.h2 * (1 - t * t * (3 - 2 * t)) } return 0 }
const inGap = s => { s = wrap(s); return bridges.find(b => s > b.lip && s < b.land) }, inTunnel = (s, m = 0) => { s = wrap(s); return tunnels.some(t => s > t.a - m && s < t.b + m) };
function ramp(s, d) { s = wrap(s); for (const k of kickers) { const t = (s - k.s) / k.len; if (t > 0 && t < 1 && Math.abs(d - k.d) < k.w) return [k.h * (.35 * t + .65 * t * t), k] } return null }
function at(s, d, out = {}) { // world position, tangent, curvature at distance s and offset d (right is positive)
  const f = wrap(s) / DS, i = Math.floor(f) % N, j = (i + 1) % N, u = f - Math.floor(f), tx = lerp(T[i].x, T[j].x, u), tz = lerp(T[i].z, T[j].z, u);
  out.x = lerp(pts[i].x, pts[j].x, u) - tz * d; out.z = lerp(pts[i].z, pts[j].z, u) + tx * d; out.tx = tx; out.tz = tz; out.k = lerp(K[i], K[j], u); return out }
const clear = (x, z) => { let m = 1e9; for (let i = 0; i < N; i += 3) { const a = pts[i].x - x, b = pts[i].z - z; m = Math.min(m, a * a + b * b) } return Math.sqrt(m) };
const THEMES = {
  city: { hz: [1.0, .16, .75], hz2: [.25, .9, 1.5], top: [.008, .012, .04], cloud: [.35, .06, .55], gain: .5, sun: 0, fog: 0x0b0a1c, fogD: .0021, amb: [.34, .35, .55], pool: 1, verge: [.035, .036, .05], hemi: [0x8f90f0, 0x2a1838, .38], key: [0xcfd6ff, .55, [-.5, 1, -.7]], ground: 0x0a0b12, rain: 1, strips: 1, dust: [.30, .32, .42], ridge: [.006, .007, .016], rail: [0x18d8ff, 0xff2fa8] },
  canyon: { hz: [2.6, .95, .28], hz2: [3.6, 1.7, .55], top: [.10, .17, .42], cloud: [1.6, .55, .3], gain: .62, sun: 1, fog: 0x7a3b22, fogD: .00125, amb: [1.7, 1.12, .8], pool: 0, verge: [.24, .125, .07], hemi: [0xffc9a0, 0x7a4026, 1.0], key: [0xffb066, 3.4, [1, .42, .12]], ground: 0x6b452c, rain: 0, strips: 0, dust: [.62, .40, .26], ridge: [.16, .06, .045], rail: [0xffa02a, 0xff5a1c] },
  storm: { hz: [1.5, .24, .12], hz2: [1.9, .62, .22], top: [.008, .014, .038], cloud: [.95, .13, .09], gain: .42, sun: 0, fog: 0x0d0810, fogD: .0024, amb: [.32, .35, .48], pool: 1, verge: [.03, .034, .04], hemi: [0x8fa4e8, 0x2a1c22, .3], key: [0xcfdcff, .5, [-.5, 1, -.7]], ground: 0x0c1410, rain: 1, strips: 1, dust: [.30, .32, .40], ridge: [.006, .008, .012], rail: [0xff3a1c, 0xffb12e] } };
layTrack();

/* ---------- helpers ---------- */
function ribbon(d0, y0, d1, y1, { from = 0, to = L, tile = 1, flip = false, lift0 = 1, lift1 = 1 } = {}) {
  const n = Math.max(1, Math.round((to - from) / 3)), P = [], U = [], I = [], o = {};
  for (let i = 0; i <= n; i++) { const s = lerp(from, to, i / n), u = (flip ? -s : s) / tile, h = hgt(clamp(s, from + .01, to - .01));
    at(s, d0, o); P.push(o.x, y0 + h * lift0, o.z); U.push(u, 0); at(s, d1, o); P.push(o.x, y1 + h * lift1, o.z); U.push(u, 1);
    if (i < n) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}
const sweep = (prof, o) => mergeGeometries(prof.slice(1).map((p, i) => ribbon(prof[i][0], prof[i][1], p[0], p[1], o))); // a cross-section dragged along the road
const spans = () => { const out = []; let a = 0; for (const b of [...bridges].sort((x, y) => x.lip - y.lip)) { out.push([a, b.lip]); a = b.land } out.push([a, L]); return out }; // road without the gaps
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t }
const NOISE = `
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.5;}return s;}`;
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false;
const quadScene = new THREE.Scene(); quadScene.add(quad);
const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(quadScene, quadCam) };
const FSV = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';

/* ---------- 3. skies, baked once each to an HDR panorama that also lights the scene ---------- */
const skyM = new THREE.ShaderMaterial({ uniforms: { hz: { value: new V3() }, hz2: { value: new V3() }, top: { value: new V3() }, cl: { value: new V3() }, rg: { value: new V3() }, gain: { value: 1 }, sun: { value: 0 } }, vertexShader: FSV, fragmentShader: `varying vec2 vUv;uniform vec3 hz,hz2,top,cl,rg;uniform float gain,sun;${NOISE}
void main(){float az=(vUv.x-.5)*6.28318,el=(vUv.y-.5)*3.14159;vec3 d=vec3(cos(el)*sin(az),sin(el),cos(el)*cos(az));
float y=max(d.y,0.);vec2 p=d.xz/(y+.13);float w=fbm(p*.55+3.),c=fbm(p*.9+w*2.2),fine=fbm(p*2.6+w*3.);
float s=.42+.58*pow(.5+.5*cos(az-1.5),1.5);vec3 col=mix(top*5.+vec3(.01),top,smoothstep(0.,.55,y));float low=exp(-y*mix(7.5,4.,sun));
col+=hz*low*s*mix(smoothstep(.30,.72,1.-c)*1.15,.55,sun);col+=hz2*exp(-y*26.)*s*.55;
float k=smoothstep(.38,.72,c)*mix(.88,.55,sun);vec3 cc=mix(vec3(.012,.014,.028),vec3(.05,.052,.085),fine)*(1.+sun*7.);cc+=cl*exp(-y*mix(5.,3.,sun))*s*pow(fine,mix(2.2,1.3,sun))*1.3;col=mix(col,cc,k);
vec3 sd=normalize(vec3(sin(1.5),.17,cos(1.5)));float q=max(dot(d,sd),0.);col+=sun*(vec3(60.,34.,14.)*smoothstep(.9990,.9994,q)+vec3(2.6,1.2,.45)*pow(q,90.)+vec3(.8,.32,.1)*pow(q,9.));
float ridge=.028+.03*vn(vec2(az*5.+40.,1.))+.012*vn(vec2(az*70.,3.));ridge=mix(ridge,.03+.05*smoothstep(.45,.5,vn(vec2(az*6.,2.)))+.02*smoothstep(.5,.56,vn(vec2(az*17.,5.))),sun);
float r=smoothstep(ridge+.002,ridge-.002,d.y);col=mix(col,rg,r);col+=(1.-sun)*r*step(.985,h1(floor(vec2(az*150.,d.y*260.))))*vec3(1.6,1.,.5)*step(0.,d.y);gl_FragColor=vec4(col*gain,1.);}` });
for (const th of Object.values(THEMES)) { const u = skyM.uniforms; u.hz.value.set(...th.hz); u.hz2.value.set(...th.hz2); u.top.value.set(...th.top); u.cl.value.set(...th.cloud); u.rg.value.set(...th.ridge); u.gain.value = th.gain; u.sun.value = th.sun;
  th.rt = new THREE.WebGLRenderTarget(2048, 1024, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, depthBuffer: false }); th.rt.texture.wrapS = THREE.RepeatWrapping; pass(skyM, th.rt) }
const skyU = { map: { value: null }, night: { value: 1 }, flash: { value: 0 } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: skyU,
  vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `varying vec3 d;uniform sampler2D map;uniform float night,flash;void main(){vec3 n=normalize(d);
vec2 uv=vec2(atan(n.x,n.z)/6.28318+.5,asin(n.y)/3.14159+.5);vec3 c=textureLod(map,uv,0.).rgb;c+=flash*vec3(.5,.55,.9)*(.15+c*3.)*smoothstep(0.,.25,n.y);
vec3 day=mix(vec3(.42,.66,.86),vec3(.10,.33,.62),smoothstep(0.,.6,n.y));gl_FragColor=vec4(mix(day,min(c,vec3(40.)),night),1.);}` }));
sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
{ const es = new THREE.Scene(), dome = sky.clone(), bars = new THREE.Group(); dome.scale.setScalar(.04); es.add(dome, bars);
  for (const [x, z, w, r, i] of [[-26, 0, 60, Math.PI / 2, 16], [26, 0, 60, Math.PI / 2, 16], [0, 36, 16, 0, 9], [0, -36, 16, 0, 12]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, .9, .9), new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i * 1.03, i * 1.12) })); m.position.set(x, 17, z); m.rotation.y = r; bars.add(m) }
  const pm = new THREE.PMREMGenerator(renderer); for (const th of Object.values(THEMES)) { skyU.map.value = th.rt.texture; bars.visible = !!th.strips; th.env = pm.fromScene(es, 0, .1, 200).texture } }

const hemi = new THREE.HemisphereLight(0x9fb4ff, 0x20242c, .5), key = new THREE.DirectionalLight(0xdfe8ff, 1.3); scene.add(hemi, key);
const lampL = [new THREE.PointLight(0xdfeaff, 0, 70, 1.6), new THREE.PointLight(0xdfeaff, 0, 70, 1.6)]; scene.add(...lampL);
scene.fog = new THREE.FogExp2(0x140d18, .0022);

/* ---------- 4. road with planar reflections, puddles and light pools ---------- */
const refRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
const roadU = { refl: { value: refRT.texture }, res: { value: new THREE.Vector2(1, 1) }, wet: { value: 1 }, rainy: { value: 1 }, night: { value: 1 }, time: { value: 0 }, fogC: { value: scene.fog.color }, fogD: { value: scene.fog.density }, len: { value: L }, flash: skyU.flash, amb: { value: new V3() }, verge: { value: new V3() }, poolK: { value: 1 }, tun: { value: [0, 1, 2].map(() => new THREE.Vector2(-9, -9)) } };
const roadFS = `varying vec2 u;varying vec3 w;uniform sampler2D refl;uniform vec2 res,tun[3];uniform float wet,rainy,night,time,fogD,len,flash,poolK;uniform vec3 fogC,amb,verge;${NOISE}
float box(float x,float a,float b,float e){return smoothstep(a-e,a+e,x)*smoothstep(b+e,b-e,x);}
void main(){float d=u.x,s=u.y,ad=abs(d);vec3 V=cameraPosition-w;float dist=length(V);V/=dist;float e=.01+dist*.0016;
float g=vn(w.xz*9.)*.5+vn(w.xz*31.)*.5;float big=fbm(w.xz*.09);g=mix(g,.5,smoothstep(12.,50.,dist));
float inT=0.;for(int i=0;i<3;i++)inT=max(inT,smoothstep(tun[i].x-6.,tun[i].x+4.,s)*smoothstep(tun[i].y+6.,tun[i].y-4.,s));
#ifdef WATER
vec3 lit=mix(vec3(.10,.34,.46),vec3(.006,.012,.018)+amb*.012,night);float pud=1.,paint=0.,off=0.;
#else
vec3 asp=mix(vec3(.125,.13,.145),vec3(.028+.03*g)*vec3(1.,1.02,1.12)*(.7+.6*big),night);
asp*=1.-exp(-pow((ad-2.4)*.9,2.))*.3*night;
float paint=box(ad,8.05,8.3,e);float lane=box(abs(ad-3.4),0.,.08,e)*step(.55,fract(s/11.))*smoothstep(160.,60.,dist);float mid=box(ad,.1,.24,e);
if(s<3.2){vec2 q=floor(vec2(d,s)/.8);paint=mod(q.x+q.y,2.)*step(ad,8.);mid=0.;}
float P=mix(1.2,.8*(.75+.25*g),night);asp=mix(asp,vec3(.62)*P,max(paint,lane)*.95);asp=mix(asp,vec3(.75,.44,.05)*P,mid*.95);paint=max(paint,mid);
float off=smoothstep(8.7-e,8.7+e,ad);asp=mix(asp,mix(vec3(.30,.31,.32),verge*(.6+.9*g),night),off);
float ph=mod(s,${LAMP}.)-${LAMP / 2}.;float pool=exp(-ph*ph/420.)*(exp(-pow(ad-12.,2.)/90.)+.22)*poolK*(1.-inT);
vec3 lit=asp*mix(vec3(1.05),mix(amb+pool*vec3(2.5,2.6,2.9)+flash*2.,vec3(1.9,1.55,1.2)*(.75+.35*sin(s*.262)),inT),night);
float wt=wet*step(w.y,.04);float pud=smoothstep(.47,.60,big+.05*sin(s*.05)+(1.-smoothstep(0.,6.,abs(ad-6.)))*.05);
if(wt>.5)
#endif
{vec2 rip=vec2(vn(w.xz*5.+time*2.3),vn(w.xz*5.+31.-time*2.1))-.5;vec2 mic=vec2(vn(w.xz*17.),vn(w.xz*17.+9.))-.5;
 float near=smoothstep(70.,4.,dist);vec2 uv=gl_FragCoord.xy/res;uv.x=1.-uv.x;
#ifdef WATER
 rip=(vec2(vn(w.xz*.9+time*.9),vn(w.xz*.9+31.-time))-.5)*3.;
#endif
 vec2 of=mix(mic*vec2(.028,.10),rip*vec2(.008,.02)*(.25+.75*rainy),pud)*near*(.35+.65*V.y*3.);
 float lod=mix(3.3,.6,pud);float sp=mix(.055,.008,pud);vec3 r=vec3(0.);
 for(int i=-2;i<=2;i++){vec3 q=textureLod(refl,clamp(uv+of+vec2(0.,float(i)*sp),.002,.998),lod).rgb;r+=min(q,vec3(9.))*(i==0?.32:abs(float(i))<1.5?.22:.12);}
 float F=.04+.96*pow(1.-clamp(V.y,0.,1.),4.);float m=mix(smoothstep(.15,.9,pud),1.,rainy);float k=mix(mix(.34,.55,F),mix(.5,.95,F),pud)*(1.-paint*.35)*(1.-off*.35)*m;
 lit*=mix(1.,mix(.62,.32,pud),m);lit+=r*k;}
float f=(1.-exp(-fogD*fogD*dist*dist))*(1.-inT*.7);gl_FragColor=vec4(mix(lit,fogC,f),1.);}`;
const roadVS = 'varying vec2 u;varying vec3 w;void main(){u=vec2((uv.y*2.-1.)*13.,uv.x);w=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}';
const mkRoad = defines => { const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: roadU, defines, vertexShader: roadVS, fragmentShader: roadFS })); m.frustumCulled = false; scene.add(m); return m };
const road = mkRoad({}), water = mkRoad({ WATER: 1 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x0c1410 })); ground.position.y = -.12; scene.add(ground);

/* ---------- 1. scenery: city blocks, mesas or forest, plus bridges, tunnels and ramps ---------- */
let glow = []; // [material, night strength, day strength, base colour, belongs to this track]
const basic = (n, d, o = {}) => { const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, ...o }); glow.push([m, n, d, m.color.clone()]); return m };
const FONT = '900 74px "Red Hat Display",Avenir,"Arial Black",sans-serif', o = {}, tmp = new THREE.Object3D(), col = new THREE.Color(), pxH = { value: 800 };
const ads = [['STORMLINE', '#ff5a1c', '#160500'], ['BIG AIR', '#0a1a3c', '#5fe0ff'], ['FULL SEND', '#ffcc2e', '#171000'], ['DRIFT CLUB', '#0d7f86', '#eafffb'], ['NIGHT SHIFT', '#2a0b4a', '#ff7bd0'], ['MORE NITRO', '#d8102f', '#fff']];
const adTex = canvasTex(3072, 128, (c, w, h) => ads.forEach(([t, b, f], i) => { const W = w / 6; c.fillStyle = b; c.fillRect(i * W, 0, W, h); c.fillStyle = f; c.font = FONT; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, (i + .5) * W, h / 2 + 5, W * .86) }));
const boardM = basic(1.35, .85, { map: adTex }), lampM = basic(4, 1, { color: 0xe6efff }), warmM = basic(5, 1, { color: 0xffd9a8 }), headM = basic(14, 1, { color: 0xeaf2ff });
const std = (color, roughness = .8, metalness = 0, x = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide, ...x });
const concrete = std(0x3b3f48), steel = std(0x23262d, .5, .6), girder = std(0xb8341a, .45, .3), tunM = std(0x4a4d55, .55), rockM = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), rampM = std(0x14161c, .4, .5);
const padM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, uniforms: { t: roadU.time, night: roadU.night }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
  fragmentShader: `varying vec2 u;uniform float t,night;void main(){float x=abs(u.y-.5)*2.;float c=fract(u.x/3.5+x*.45-t*2.2);float a=smoothstep(.5,.56,c)*smoothstep(1.,.94,c);float rim=smoothstep(.93,.96,x);vec3 k=mix(vec3(.1,.85,1.),vec3(1.,.2,.7),x);gl_FragColor=vec4(k*mix(1.,2.2,night)*max(a,rim),max(max(a,rim),.22));}` });
const chevM = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { t: roadU.time, night: roadU.night }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
  fragmentShader: `varying vec2 u;uniform float t,night;void main(){float x=abs(u.y-.5)*2.;float a=step(.5,fract(u.x/4.+x*.5-t*1.4));float rim=step(.9,x);gl_FragColor=vec4(mix(vec3(.02),vec3(1.,.62,.05)*mix(.9,2.,night),max(a*.9,rim)),1.);}` });
const cityM = new THREE.ShaderMaterial({ uniforms: { night: roadU.night, fogC: roadU.fogC, fogD: roadU.fogD }, vertexShader: `varying vec3 p,n,w;flat varying float r;void main(){vec3 s=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));p=position*s;n=normal;vec4 W=modelMatrix*instanceMatrix*vec4(position,1.);w=W.xyz;r=fract(instanceMatrix[3].x*.137+instanceMatrix[3].z*.071);gl_Position=projectionMatrix*viewMatrix*W;}`,
  fragmentShader: `varying vec3 p,n,w;flat varying float r;uniform float night,fogD;uniform vec3 fogC;${NOISE}void main(){float h=abs(n.x)>.5?p.z:p.x;vec2 q=vec2(h/2.1,p.y/3.1)+floor(r*40.);vec2 c=floor(q),f=fract(q);float dist=length(cameraPosition-w);
float win=step(.14,f.x)*step(f.x,.86)*step(.2,f.y)*step(f.y,.8)*step(abs(n.y),.5);float on=step(.62-.25*r,h1(c+r*9.));float fl=step(.86,h1(vec2(c.y,r*77.)));on=max(on,fl);
vec3 tint=mix(vec3(1.,.66,.34),mix(vec3(.45,.72,1.),vec3(1.,.4,.85),step(.7,r)),step(.5,fract(r*7.)));vec3 wall=mix(vec3(.012,.013,.022),vec3(.03,.03,.045),r)+.05*vec3(.35,.08,.45)*exp(-w.y*.05);
vec3 nightC=wall+win*on*tint*(.18+.95*pow(h1(c+3.),2.))*1.2+win*(1.-on)*vec3(.012,.016,.03);vec3 dayC=mix(vec3(.55,.58,.62)*(.75+.4*r),vec3(.28,.42,.55),win)*(abs(n.x)>.5?.8:1.);
gl_FragColor=vec4(mix(mix(dayC,nightC,night),fogC,1.-exp(-fogD*fogD*dist*dist)),1.);}` });
const paintV = (g, f) => { const p = g.attributes.position, a = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) a.set(f(p.getX(i), p.getY(i), p.getZ(i)), i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g };
const cone = (r, h, y, c) => paintV(new THREE.ConeGeometry(r, h, 7).translate(0, y, 0), () => c);
const treeG = mergeGeometries([cone(.35, 3, 1, [.12, .07, .04]), cone(2.6, 5, 4, [.05, .2, .08]), cone(2, 4.6, 6.4, [.06, .24, .09]), cone(1.3, 4.2, 8.8, [.07, .28, .11])]), treeM = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const strata = y => { const b = Math.sin(y * 19) * .5 + Math.sin(y * 43 + 1) * .5; return [.62 + b * .1, .27 + b * .06, .14 + b * .03] };
const mesaG = [0, 1, 2].map(k => { const g = new THREE.CylinderGeometry(.62, 1, 1, 11, 7).translate(0, .5, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), y = p.getY(i), m = 1 + .22 * Math.sin(a * 3 + k * 2) + .12 * Math.sin(a * 7 + y * 5 + k) - (y > .55 ? .08 : 0) + (Math.round(y * 7) % 2 ? .05 : 0); p.setX(i, p.getX(i) * m); p.setZ(i, p.getZ(i) * m) } g.computeVertexNormals(); return paintV(g, (x, y) => strata(y)) });
const sign = (t, bg, fg, chk) => canvasTex(1024, 128, (c, w, h) => { c.fillStyle = bg; c.fillRect(0, 0, w, h); if (chk) for (let x = 0; x < 6; x++) for (let y = 0; y < 4; y++) { c.fillStyle = (x + y) % 2 ? '#fff' : '#000'; c.fillRect(x * 32, y * 32, 32, 32); c.fillRect(w - 192 + x * 32, y * 32, 32, 32) } c.fillStyle = fg; c.font = FONT.replace('74', '92'); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, w / 2, h / 2 + 6, chk ? 580 : 960) });
const INNER = [[13.4, 0], [13.4, 3.4], [12.4, 5.8], [9.6, 7.9], [5.4, 9.2], [0, 9.7], [-5.4, 9.2], [-9.6, 7.9], [-12.4, 5.8], [-13.4, 3.4], [-13.4, 0]], OUTER = [[31, -.2], [28, 7], [23, 12], [16, 15.5], [8, 17.5], [0, 18], [-8, 17.5], [-16, 15.5], [-23, 12], [-28, 7], [-31, -.2]];
let world, rich, halo = null, bottleM, scatter = [];
const bottleG = mergeGeometries([new THREE.CylinderGeometry(.24, .24, .8, 14), new THREE.SphereGeometry(.24, 14, 8).translate(0, .4, 0), new THREE.CylinderGeometry(.09, .09, .3, 8).translate(0, .72, 0)]), bottleMat = basic(3.2, 1, { color: 0x28d6ff });
function faceQuad(s, d0, y0, d1, y1) { const g = new THREE.BufferGeometry(), P = []; for (const [d, y] of [[d0, y0], [d1, y0], [d0, y1], [d1, y1]]) { at(s, d, o); P.push(o.x, y, o.z) } g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2)); g.setIndex([0, 1, 2, 1, 3, 2]); g.computeVertexNormals(); return g }
function inst(geo, mat, list, tint) { const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((e, i) => { tmp.position.set(e.x, e.y || 0, e.z); tmp.rotation.set(0, e.r || 0, 0); tmp.scale.set(...e.s); tmp.updateMatrix(); m.setMatrixAt(i, tmp.matrix); if (tint) m.setColorAt(i, col.set(tint(e, i))) }); m.frustumCulled = false; return m }
const spot = (s, d, m) => { at(s, d, o); return clear(o.x, o.z) >= m ? { x: o.x, z: o.z, r: Math.atan2(o.tx, o.tz) } : null };
const nearGap = (s, m) => bridges.some(b => s > b.lip - m && s < b.land + m);
function buildWorld() {
  if (world) { scene.remove(world); world.traverse(m => { if (m.isInstancedMesh) m.dispose(); if (m.geometry && !m.geometry.userData.keep) m.geometry.dispose() }) }
  glow = glow.filter(g => !g[4]); const kept = glow.length, th = theme(), kind = TRACKS[trackId].theme; world = new THREE.Group(); rich = new THREE.Group(); scene.add(world); world.add(rich); seed = 7; scatter = [];
  const add = (g, m, to = world) => { const x = new THREE.Mesh(g, m); x.frustumCulled = false; to.add(x); return x }, both = f => [-1, 1].flatMap(f), sp = spans();
  road.geometry.dispose(); road.geometry = mergeGeometries(sp.map(([from, to]) => ribbon(-WALL, 0, WALL, 0, { from, to }))); roadU.len.value = L; roadU.tun.value.forEach((v, i) => tunnels[i] ? v.set(tunnels[i].a, tunnels[i].b) : v.set(-99, -99));
  water.geometry.dispose(); water.visible = !!bridges.length; if (bridges.length) water.geometry = mergeGeometries(bridges.map(b => ribbon(-70, -.03, 70, -.03, { from: b.lip - 22, to: b.land + 22, lift0: 0, lift1: 0 })));
  add(mergeGeometries(sp.flatMap(([from, to]) => both(q => [ribbon(q * WALL, .1, q * WALL, 1.05, { from, to, tile: 54, flip: q > 0 })]))), boardM);
  add(mergeGeometries(sp.flatMap(([from, to]) => both(q => [ribbon(q * WALL, 1.05, q * (WALL + .5), 1.05, { from, to }), ribbon(q * (WALL + .5), -.15, q * (WALL + .5), 1.05, { from, to, lift0: 0 })]))), concrete);
  [-1, 1].forEach((q, i) => add(mergeGeometries(sp.map(([from, to]) => ribbon(q * WALL, 1.06, q * WALL, 1.2, { from, to }))), basic(3, 1, { color: th.rail[i] })));
  // broken bridges: solid faces at the gap, trusses either side, a glowing lip
  if (bridges.length) { add(mergeGeometries(bridges.flatMap(b => [faceQuad(b.lip, -WALL - .5, -.1, WALL + .5, b.h), faceQuad(b.land, -WALL - .5, -.1, WALL + .5, b.h2)])), concrete);
    add(mergeGeometries(bridges.flatMap(b => [faceQuad(b.lip + .05, -WALL, b.h - .45, WALL, b.h), faceQuad(b.land - .05, -WALL, b.h2 - .45, WALL, b.h2)])), basic(4, 1, { color: 0xffa21a }));
    add(mergeGeometries(bridges.map(b => ribbon(-HALF, .025, HALF, .025, { from: b.lip - 16, to: b.lip }))), chevM);
    const bars = [], rails = []; for (const b of bridges) for (const [f, t] of [[b.a + 12, b.lip], [b.land, b.b - 12]]) for (const q of [-1, 1]) { rails.push(ribbon(q * (WALL + .3), 5.6, q * (WALL + .3), 6.1, { from: f, to: t }), ribbon(q * (WALL + .05), 5.6, q * (WALL + .55), 5.6, { from: f, to: t }));
      for (let s = f; s <= t; s += 7) { at(s, q * (WALL + .3), o); const r = Math.atan2(o.tx, o.tz); bars.push({ x: o.x, y: hgt(clamp(s, f, t - .1)) + 3, z: o.z, r, s: [.45, 6, .45] }) } } add(mergeGeometries(rails), girder); world.add(inst(new THREE.BoxGeometry(1, 1, 1), girder, bars)) }
  // tunnels: lined inside, a hill or a concrete deck outside, lit rings at intervals
  if (tunnels.length) { const face = s => { const P = [], I = []; INNER.forEach((p, i) => { for (const [d, y] of [p, OUTER[i]]) { at(s, d, o); P.push(o.x, y, o.z) } if (i) { const a = i * 2; I.push(a - 2, a - 1, a, a - 1, a + 1, a) } }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g };
    add(mergeGeometries(tunnels.map(t => sweep(INNER, { from: t.a, to: t.b }))), tunM); const shell = mergeGeometries(tunnels.flatMap(t => [sweep(OUTER, { from: t.a, to: t.b }), ...[t.a, t.b].map(face)].map(g => { g.deleteAttribute('uv'); return g })));
    add(paintV(shell, (x, y, z) => { const n = .8 + .3 * Math.sin(x * .7) * Math.sin(z * .6 + y); return kind === 'canyon' ? strata(y / 20).map(v => v * n) : kind === 'city' ? [.1 * n, .1 * n, .13 * n] : [.12 * n, .13 * n, .12 * n] }), rockM);
    add(mergeGeometries(tunnels.flatMap(t => both(q => [ribbon(q * 7.2, 8.45, q * 8, 8.2, { from: t.a, to: t.b })]))), warmM);
    const ring = (s, w) => sweep(INNER.map(([d, y]) => [d * .985, y * .985]), { from: s, to: s + w }), rs = [[], []]; for (const t of tunnels) { rs[0].push(ring(t.a - .6, 1.2), ring(t.b - .6, 1.2)); for (let s = t.a + 23, i = 0; s < t.b - 10; s += 23) rs[++i % 2].push(ring(s, .5)) } rs.forEach((g, i) => g.length && add(mergeGeometries(g), basic(3.4, 1, { color: th.rail[i] }))) }
  // stunt ramps, nitro pads and nitro bottles
  if (kickers.length) { const top = [], side = []; for (const k of kickers) { const y = t => k.h * (.35 * t + .65 * t * t), n = 8; for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n, P = [], S = []; for (const [t, d] of [[a, -1], [a, 1], [b, -1], [b, 1]]) { at(k.s + t * k.len, k.d + d * k.w, o); P.push(o.x, y(t) + .03, o.z); S.push([o.x, y(t) + .02, o.z]) } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([a * k.len, 0, a * k.len, 1, b * k.len, 0, b * k.len, 1], 2)); g.setIndex([0, 1, 2, 1, 3, 2]); top.push(g);
        for (const [u, v] of [[0, 2], [1, 3]]) { const h = new THREE.BufferGeometry(), p = S[u], q = S[v]; h.setAttribute('position', new THREE.Float32BufferAttribute([p[0], 0, p[2], ...p, q[0], 0, q[2], ...q], 3)); h.setIndex([0, 1, 2, 1, 3, 2]); h.computeVertexNormals(); side.push(h) } } const f = faceQuad(k.s + k.len, k.d - k.w, 0, k.d + k.w, k.h); f.deleteAttribute('uv'); side.push(f) } add(mergeGeometries(top), chevM); add(mergeGeometries(side), rampM) }
  if (pads.length) add(mergeGeometries(pads.map(p => ribbon(p.d - 1.9, .02, p.d + 1.9, .02, { from: p.s, to: p.s + 14 }))), padM).layers.set(1);
  bottleG.userData.keep = true; bottleM = new THREE.InstancedMesh(bottleG, bottleMat, bottles.length); bottleM.frustumCulled = false; world.add(bottleM); bottles.forEach(b => { at(b.s, b.d, o); b.x = o.x; b.z = o.z; b.y = hgt(b.s) + .85; b.off = 0 });
  // scenery by location
  const skip = (s, d, r) => (inTunnel(s, 8) && Math.abs(d) < 33 + r) || nearGap(s, 26 + r), list = [], trim = [], bills = [];
  const place = (n, f) => { for (let i = 0, t = 0; i < n && t < n * 30; t++) { const s = rnd() * L, q = rnd() < .5 ? -1 : 1, e = f(s, q); if (!e) continue; if (skip(s, e.d, e.m)) continue; const p = spot(s, e.d, WALL + 2 + e.m); if (!p) continue; if (e.gap && list.some(b => Math.hypot(b.x - p.x, b.z - p.z) < (b.m + e.m) * .82)) continue; list.push({ ...p, ...e, q, st: s }); i++ } };
  if (kind === 'city') { place(230, (s, q) => { const w = 14 + rnd() * 16, l = 14 + rnd() * 18, m = Math.max(w, l) * .62, near = rnd() < .62, d = q * (WALL + 4 + m + (near ? rnd() * 12 : 30 + rnd() ** 1.5 * 170)); return { d, m, gap: 1, s: [w, 22 + rnd() ** 2 * (near ? 85 : 150), l] } });
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0); const c = inst(box, cityM, list); rich.add(c); scatter.push([c, 26]);
    for (const b of list) { if (Math.abs(b.d) > 60) continue; const cs = Math.cos(b.r), sn = Math.sin(b.r), lx = b.q * b.s[0] / 2; for (const lz of [-b.s[2] / 2, b.s[2] / 2]) if (rnd() < .4) trim.push({ x: b.x + lx * cs + lz * sn, z: b.z - lx * sn + lz * cs, y: b.s[1] / 2, r: b.r, s: [.35, b.s[1], .35], c: rnd() < .5 ? th.rail[0] : [0xff2fa8, 0x9a4dff, 0xffa21a][rnd() * 3 | 0] });
      if (rnd() < .4 && b.s[1] > 24) { const g = new THREE.PlaneGeometry(b.s[2] * .82, 3.4), u = g.attributes.uv, k = rnd() * 6 | 0; for (let i = 0; i < 4; i++) u.setX(i, (k + u.getX(i)) / 6); g.rotateY(b.q * Math.PI / 2).translate(b.q * (b.s[0] / 2 + .3), 9 + rnd() * 9, 0).rotateY(b.r).translate(b.x, 0, b.z); bills.push(g) } }
    if (trim.length) rich.add(inst(new THREE.BoxGeometry(1, 1, 1), basic(2.6, 1, { color: 0xffffff }), trim, e => e.c)); if (bills.length) add(mergeGeometries(bills), boardM, rich) }
  else if (kind === 'canyon') { place(190, (s, q) => { const big = rnd() < .55, m = big ? 14 + rnd() * 26 : 3 + rnd() * 5, d = q * (WALL + 5 + m * 1.2 + rnd() ** 1.6 * (big ? 190 : 40)); return { d, m: m * 1.25, s: [m, big ? 22 + rnd() * 62 : 2 + rnd() * 7, m], r2: rnd() * 6 } });
    mesaG.forEach((g, k) => { g.userData.keep = true; const l = list.filter((_, i) => i % 3 === k); l.forEach(e => { e.r = e.r2; e.y = -1 }); const m = inst(g, rockM, l, () => col.setScalar(.75 + rnd() * .4).getHex()); rich.add(m); scatter.push([m, 8]) }) }
  if (kind !== 'city') { const n = kind === 'storm' ? 1500 : 0; list.length = 0; place(n, (s, q) => { const k = .8 + rnd() * .9; return { d: q * (WALL + 5 + rnd() ** 1.7 * 85), m: 2.5, y: -.2, s: [k, k * (.9 + rnd() * .4), k], r2: 0 } }); if (n) { treeG.userData.keep = true; const m = inst(treeG, treeM, list, () => col.setScalar(.6 + rnd() * .7).getHex()); world.add(m); scatter.push([m, 110]) } }
  if (kind === 'city') { /* street trees under the towers would be lost in the dark, so none */ }
  // street lights
  halo = null; if (th.pool) { const poles = [], heads = [], hp = []; for (let i = 0; i < Math.floor(L / LAMP) * 2; i++) { const q = i % 2 ? 1 : -1, s = ((i >> 1) + .5) * LAMP; if (inTunnel(s, 6) || nearGap(s, 3)) continue; const h = hgt(s); at(s, q * (WALL + 1.2), o); const r = Math.atan2(o.tx, o.tz); poles.push({ x: o.x, y: h, z: o.z, r, s: [1, 1, 1] }); at(s, q * (WALL - .4), o); heads.push({ x: o.x, y: h + 12, z: o.z, r, s: [2.6, .3, .7] }); hp.push(o.x, h + 12, o.z) }
    rich.add(inst(new THREE.CylinderGeometry(.11, .17, 12, 6).translate(0, 6, 0), steel, poles), inst(new THREE.BoxGeometry(1, 1, 1), headM, heads));
    const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); halo = new THREE.Points(hg, haloM); halo.frustumCulled = false; rich.add(halo) }
  [[0, 'STORMLINE', '#0a0a0e', '#ffb12e', 1], ...[.21, .47, .7, .93].map((f, i) => [f, ...ads[i + 1]])].forEach(([f, t, b, c, k]) => { let s = f * L; while (k !== 1 && (inTunnel(s, 25) || bridges.some(q => s > q.a - 20 && s < q.b + 60) || kickers.some(q => s > q.s - 20 && s < q.s + 150))) s += 20; if (s > L - 40) return;
    at(s, 0, o); const g = new THREE.Group(); g.position.set(o.x, 0, o.z); g.rotation.y = Math.atan2(o.tx, o.tz) + Math.PI; const p = new THREE.Mesh(new THREE.PlaneGeometry(17, 2.1), basic(1.25, .9, { map: sign(t, b, c, k), side: THREE.FrontSide })); p.position.set(0, 8.6, .42);
    g.add(p, new THREE.Mesh(mergeGeometries([new THREE.BoxGeometry(29, .35, .6).translate(0, 10, 0), new THREE.BoxGeometry(29, .35, .6).translate(0, 7.3, 0), new THREE.BoxGeometry(17, 2.4, .5).translate(0, 8.6, 0), new THREE.BoxGeometry(.6, 10.2, .6).translate(-14.3, 5.1, 0), new THREE.BoxGeometry(.6, 10.2, .6).translate(14.3, 5.1, 0)]), steel)); world.add(g) });
  for (let i = kept; i < glow.length; i++) glow[i][4] = true;
}
const haloM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { h: pxH }, vertexShader: 'uniform float h;varying float f;void main(){vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=min(9.*h/-m.z,h*.5);f=exp(m.z*.0035)*smoothstep(4.,30.,-m.z);}', fragmentShader: 'varying float f;void main(){float r=length(gl_PointCoord-.5)*2.;float a=pow(max(0.,1.-r),3.);gl_FragColor=vec4(vec3(.55,.66,.95)*a*f*.5,1.);}' });
buildWorld();
const dayClouds = new THREE.Group(); { const m = new THREE.MeshBasicMaterial({ color: 0xdfe6ee, fog: false }); for (let i = 0; i < 26; i++) { const a = rnd() * TAU, r = 500 + rnd() * 500, b = new THREE.Mesh(new THREE.BoxGeometry(50 + rnd() * 60, 12, 30), m); b.position.set(Math.cos(a) * r, 120 + rnd() * 120, Math.sin(a) * r); b.rotation.y = -a + Math.PI / 2; dayClouds.add(b) } } scene.add(dayClouds);

/* ---------- 2. cars: four original hypercar shapes, all customisable, plus the blocky "before" car ---------- */
function loft(S, cx = 0, n = 3, seg = 28) { // sections: [z, half width, bottom, top]
  const P = [], I = []; const ring = ([z, w, a, b]) => { for (let i = 0; i < seg; i++) { const t = i / seg * TAU, c = Math.cos(t), s = Math.sin(t); P.push(cx + w * Math.sign(c) * Math.abs(c) ** (2 / n), (a + b) / 2 + (b - a) / 2 * Math.sign(s) * Math.abs(s) ** (2 / n), z) } };
  S.forEach(ring); for (let r = 0; r < S.length - 1; r++) for (let i = 0; i < seg; i++) { const a = r * seg + i, b = r * seg + (i + 1) % seg, c = a + seg, d = b + seg; I.push(a, c, b, b, c, d) }
  for (const [q, f] of [[S[0], 0], [S[S.length - 1], 1]]) { const m = P.length / 3; ring(q); P.push(cx, (q[2] + q[3]) / 2, q[0]); const c = m + seg; for (let i = 0; i < seg; i++) { const j = (i + 1) % seg; f ? I.push(m + j, m + i, c) : I.push(m + i, m + j, c) } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}
const smooth = S => { const out = []; for (let i = 0; i < S.length - 1; i++) for (let j = 0; j < 5; j++) { const p = [S[Math.max(0, i - 1)], S[i], S[i + 1], S[Math.min(S.length - 1, i + 2)]], t = j / 5; out.push(S[0].map((_, k) => { const [a, b, c, d] = p.map(v => v[k]); return .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3) })) } out.push(S[S.length - 1]); return out };
const bx = (w, h, l, x, y, z, rx = 0) => { const g = new THREE.BoxGeometry(w, h, l); if (rx) g.rotateX(rx); g.translate(x, y, z); g.deleteAttribute('uv'); return g };
const tub = [[2.32, .3, .2, .34], [1.9, .46, .16, .47], [1.2, .5, .15, .62], [.4, .56, .15, .76], [-.5, .54, .16, .8], [-1.4, .42, .2, .72], [-2.15, .26, .3, .58]];
const pair = f => [f(-1), f(1)].flat();
const BODY = [
  { name: 'Vanta', text: 'Low wedge. Does everything well.', top: 1, acc: 1, grip: 1, nitro: 1 },
  { name: 'Halcyon', text: 'Longtail. Highest top speed, lazy in corners.', top: 1.07, acc: .94, grip: .93, nitro: 1.05 },
  { name: 'Kestrel', text: 'Featherweight track car. Turns hardest.', top: .96, acc: 1.05, grip: 1.12, nitro: .95 },
  { name: 'Brute', text: 'Front-engined muscle. Brutal launch and boost.', top: .99, acc: 1.12, grip: .95, nitro: 1.12 }];
const tune = [['Speed', { top: 1.035, acc: 1, grip: .95 }], ['Balanced', { top: 1, acc: 1, grip: 1 }], ['Grip', { top: .975, acc: 1.02, grip: 1.07 }]];
const OPT = { finish: ['Gloss', 'Metallic', 'Pearl', 'Matte', 'Chrome'], stripe: ['None', 'Centre', 'Twin', 'Side'], wheels: ['Seven spoke', 'Split five', 'Turbine'], wing: ['None', 'Ducktail', 'GT wing', 'Twin deck'] };
const SW = { paint: ['#ff4a08', '#d3101c', '#ffc400', '#12b24a', '#0a6cff', '#5a1fd8', '#ff2f92', '#e9ecf0', '#15171c'], accent: ['#0c0d10', '#f4f4f4', '#ff5a1c', '#ffc400', '#18d8ff', '#ff2f92'], rim: ['#c8ccd4', '#17181c', '#c99a3a', '#ff4a08', '#18d8ff'], glow: ['#000000', '#18d8ff', '#ff2fa8', '#9a4dff', '#3dff7a', '#ff5a1c'], flame: ['#4fb4ff', '#b45cff', '#ff7a1c', '#38ff8a', '#ff3a6a'] };
const START = { body: 0, paint: '#ff4a08', finish: 1, accent: '#0c0d10', stripe: 1, wheels: 0, rim: '#c8ccd4', wing: 1, glow: '#18d8ff', flame: '#4fb4ff', tune: 1 };
const geo = {}, cached = (k, f) => geo[k] ||= f();
function shape(b) { return cached('body' + b, () => {
  const tail = [1, 1.13, .95, 1][b], up = [0, -.03, 0, .06][b], hood = [0, -.02, -.02, .13][b], cz = [0, -.05, .1, -.5][b], fen = [0, -.03, .05, .05][b], sq = [3.6, 2.8, 3.4, 4.6][b], fx = [.76, .76, .79, .77][b];
  const Z = a => a.map(([z, ...r]) => [z < 0 ? z * tail : z, ...r]), sm = (a, x = 0, n = 3) => loft(smooth(Z(a)), x, n);
  const main = [[2.28, .42, .22, .33 + hood * .5], [1.9, .6, .17, .45 + hood], [1.2, .64, .15, .58 + hood], [.5, .69, .14, .7 + hood * .6], [-.4, .7, .14, .79 + up], [-1.3, .66, .17, .81 + up], [-1.95, .6, .26, .76 + up], [-2.25, .52, .38, .7 + up]];
  const cab = [[1.22 + cz, .16, .5, .6 + hood * .4], [.68 + cz, .45, .55, .86 + up], [.08 + cz, .54, .56, 1.1 + up], [-.42 + cz, .52, .56, 1.12 + up], [-1.05 + cz * .7, .36, .56, .98 + up], [-1.65 + cz * .4, .14, .6, .83 + up]];
  const ff = [[2.24, .17, .2, .33 + hood * .5], [1.95, .25, .2, .54 + hood * .6], [1.38, .28, .43, .77 + fen], [.85, .26, .22, .67 + fen], [.3, .2, .16, .52]], rf = [[-.25, .18, .2, .55], [-.8, .28, .28, .76 + fen], [-1.38, .31, b === 1 ? .3 : .47, .9 + fen], [-1.9, .3, b === 1 ? .28 : .42, .84 + fen], [-2.28, .26, .42, .7 + fen]];
  const skirt = [[.95, .14, .14, .48], [.3, b === 2 ? .17 : .25, .13, .62], [-.4, b === 2 ? .19 : .27, .13, .65], [-1.02, .16, .14, .6]], R = -2.3 * tail;
  const roof = [[.2 + cz, .3, .98 + up, 1.105 + up], [-.15 + cz, .4, 1.0 + up, 1.135 + up], [-.5 + cz, .38, .98 + up, 1.13 + up], [-1.05 + cz * .7, .26, .86 + up, 1.0 + up], [-1.62 + cz * .4, .12, .78 + up, .855 + up]];
  const paint = mergeGeometries([sm(main, 0, sq), sm(roof, 0, 2.6), ...pair(q => [sm(ff, q * fx), sm(rf, q * fx), sm(skirt, q * .7, 3.4), loft([[.62 + cz, .05, .84, .93], [.5 + cz, .1, .82, .96], [.38 + cz, .09, .84, .95]], q * .78)])]);
  const vents = [0, 1, 2, 3].map(i => bx(.62 - i * .06, .018, .07, 0, .835 + up - i * .012, -1.32 * tail - i * .13, -.25));
  const carb = mergeGeometries([bx(1.78, .05, 3.8, 0, .12, .1), bx(1.94, .035, .42, 0, .13, 2.16), bx(1.52, .3, .3, 0, .31, R + .2), bx(1.0, .12, .08, 0, .3, 2.26), ...vents,
    ...pair(q => [bx(.05, .1, .62, q * .935, .3, -.02, .12), bx(.06, .2, .1, q * .95, .56, -.6, .5), bx(.24, .17, .05, q * .66, .33, 2.23), bx(.05, .05, 3.0, q * .97, .13, 0), bx(.03, .3, .36, q * .97, .24, 2.1), bx(.03, .13, .05, q * .7, .8, .5 + cz)]), ...[-.66, -.4, -.14, .14, .4, .66].map(x => bx(.022, .15, .4, x, .23, R + .12, .16))]);
  const exh = mergeGeometries(b === 3 ? pair(q => [.5, .64].map(x => new THREE.CylinderGeometry(.06, .06, .12, 14).rotateX(Math.PI / 2).translate(q * x, .36, R))) : b === 1 ? [-.11, .11].map(x => new THREE.CylinderGeometry(.09, .09, .14, 16).rotateX(Math.PI / 2).translate(x, .5, R)) : [-.2, 0, .2].map(x => new THREE.CylinderGeometry(.065, .065, .14, 14).rotateX(Math.PI / 2).translate(x, b === 2 ? .62 : .46, R)));
  const y = .63 + fen * .6, tl = b === 0 ? [bx(1.5, .035, .05, 0, y, R), ...pair(q => [bx(.05, .2, .06, q * .93, y - .06, R + .06), bx(.3, .03, .05, q * .8, y - .12, R)])] : b === 1 ? [bx(1.86, .028, .05, 0, y + .04, R + .02)] : b === 2 ? pair(q => [0, 1, 2].map(i => bx(.05, .16, .05, q * (.62 + i * .11), y - .02, R + .01 + i * .02))) : pair(q => [0, 1].map(i => bx(.24, .1, .05, q * (.56 + i * .29), y, R + .01 + i * .03)));
  const hy = .5 + hood * .5, hl = pair(q => b === 0 ? [bx(.3, .022, .06, q * .74, hy, 2.06), bx(.022, .12, .06, q * .9, hy - .05, 2.02)] : b === 1 ? [bx(.05, .05, .3, q * .84, hy + .06, 1.88, .35)] : b === 2 ? [0, 1, 2].map(i => bx(.07, .05, .05, q * (.66 + i * .1), hy + .02 + i * .03, 2.06 - i * .05)) : [bx(.13, .08, .05, q * .66, hy, 2.13), bx(.13, .08, .05, q * .84, hy, 2.09)]);
  return { paint, carb, exh, glass: sm(cab, 0, 2.5), tail: mergeGeometries([...tl, bx(.1, .06, .05, 0, .24, R - .04)]), head: mergeGeometries(hl), R, up, main, roof, rf, ff, fx, sm, z: tail }; }) }
const stripeG = (b, k) => cached('stripe' + b + k, () => { const s = shape(b), top = (a, w, x) => s.sm(a.map(([z, hw, y0, y1]) => [z, Math.max(.02, w), (y0 + y1) / 2, y1 + .011]), x, 6);
  if (k === 3) return mergeGeometries(pair(q => [bx(.012, .09, 1.5, q * .962, .33, -.05), bx(.012, .03, 1.5, q * .962, .43, -.05)]));
  const xs = k === 1 ? [[0, .2]] : [[-.19, .085], [.19, .085]]; return mergeGeometries(xs.flatMap(([x, w]) => [top(s.main, w, x), top(s.roof.slice(0, 4), w, x)])) });
const wingG = (b, k) => cached('wing' + b + k, () => { const { R, up } = shape(b), z = R + .12; if (!k) return null; if (k === 1) return { p: loft([[z + .3, .62, .7 + up, .8 + up], [z + .1, .8, .74 + up, .87 + up], [z - .06, .82, .84 + up, .92 + up]], 0, 5) };
  const h = k === 2 ? 1.2 : 1.12; return { p: mergeGeometries(pair(q => [bx(.03, .3, .56, q * .94, h - .06, z)])), c: mergeGeometries([bx(1.86, .035, .38, 0, h, z, .13), ...(k === 3 ? [bx(1.8, .03, .24, 0, h + .17, z - .16, .3)] : [bx(1.86, .03, .1, 0, h + .05, z - .23, .6)]), ...pair(q => [bx(.035, h - .72, .16, q * .4, (h + .74) / 2, z + .06, -.2)])]) } });
const tyreG = (() => { const g = new THREE.TorusGeometry(.265, .1, 10, 30).scale(1, 1, 1.45).rotateY(Math.PI / 2); g.deleteAttribute('uv'); return g })();
const rimG = k => cached('rim' + k, () => { const p = [new THREE.CylinderGeometry(.06, .06, .27, 12).rotateZ(Math.PI / 2), new THREE.TorusGeometry(.225, .018, 6, 28).rotateY(Math.PI / 2).translate(-.12, 0, 0), new THREE.TorusGeometry(.225, .018, 6, 28).rotateY(Math.PI / 2).translate(.12, 0, 0)], n = [7, 10, 16][k]; for (let i = 0; i < n; i++) for (const x of [-.115, .115]) { const a = (k === 1 ? (i >> 1) / 5 * TAU + (i % 2 ? .13 : -.13) : i / n * TAU); p.push(new THREE.BoxGeometry(.03, .21, [.045, .028, .05][k]).rotateY(k === 2 ? .7 : 0).translate(x, .115, 0).rotateX(a)) } return mergeGeometries(p.map(g => { g.deleteAttribute('uv'); return g })) });
const discG = new THREE.CylinderGeometry(.18, .18, .06, 20).rotateZ(Math.PI / 2);
const tyreM = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: .75 }), discM = new THREE.MeshStandardMaterial({ color: 0x55565c, roughness: .4, metalness: .8 }), carbM = new THREE.MeshPhysicalMaterial({ color: 0x0b0c0f, roughness: .45, metalness: .3, clearcoat: .6, clearcoatRoughness: .2, side: THREE.DoubleSide }), glassM = new THREE.MeshPhysicalMaterial({ color: 0x030406, roughness: .05, clearcoat: 1, clearcoatRoughness: .02 }), exhM = new THREE.MeshStandardMaterial({ color: 0x8a7a66, metalness: 1, roughness: .3, side: THREE.DoubleSide }), headLM = basic(9, 1.2, { color: 0xeaf4ff });
const radial = (w, h, stops) => canvasTex(w, h, c => { const g = c.createRadialGradient(32, 32, 2, 32, 32, 32); stops.forEach(([a, b]) => g.addColorStop(a, b)); c.scale(w / 64, h / 64); c.fillStyle = g; c.fillRect(0, 0, 64, 64) });
const shM = new THREE.MeshBasicMaterial({ map: radial(64, 128, [[0, 'rgba(0,0,0,.95)'], [.55, 'rgba(0,0,0,.6)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false, opacity: .8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), shG = new THREE.PlaneGeometry(2.9, 5.9).rotateX(-Math.PI / 2);
const glowTex = radial(64, 128, [[0, '#fff'], [.5, '#999'], [.75, '#333'], [1, '#000']]), glowG = new THREE.PlaneGeometry(4.2, 7.4).rotateX(-Math.PI / 2);
const lowG = [mergeGeometries([bx(1.9, .55, 4.2, 0, .52, 0), bx(1.2, .4, 1.4, 0, .98, -.3)]), mergeGeometries([bx(2.1, .1, .5, 0, 1.45, -2), bx(.12, .5, .3, -.6, 1.15, -2), bx(.12, .5, .3, .6, 1.15, -2), ...pair(q => [bx(.4, .7, .8, q * .9, .35, 1.4), bx(.4, .7, .8, q * .9, .35, -1.4)])])];
const lowDark = new THREE.MeshLambertMaterial({ color: 0x23262c }), lowRed = new THREE.MeshLambertMaterial({ color: 0xb01c20, emissive: 0x500508 }), lowRedG = bx(1.6, .18, .05, 0, .55, -2.12);
const flameG = new THREE.ConeGeometry(.13, 1, 12, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -.5);
const RIV = [['Vale', 1, '#0fa7b5', '#f2f2f2', 0], ['Okoro', 0, '#2540d8', '#ffd02e', 1], ['Lindqvist', 2, '#e9ecf0', '#d8142f', 1], ['Marchetti', 0, '#c9121f', '#ffffff', 0], ['Tanaka', 2, '#5a1fb8', '#4df0c0', 3], ['Brandt', 3, '#f2c21a', '#101114', 2], ['Silva', 1, '#128a4a', '#ffffff', 3]];
const noRefl = x => (x.layers.set(1), x);
function dress(c, g) { // build a car from its options
  c.cfg = g; c.stat = { ...BODY[g.body] }; const t = tune[g.tune ?? 1][1]; for (const k of ['top', 'acc', 'grip']) c.stat[k] *= t[k]; const s = shape(g.body), M = (geo, mat) => new THREE.Mesh(geo, mat);
  c.body.clear(); c.wing.clear(); for (const [h] of c.wheels) h.clear();
  const [metalness, roughness, clearcoat, iridescence] = [[0, .3, 1, 0], [.55, .33, 1, 0], [.35, .3, 1, 1], [.1, .62, 0, 0], [1, .07, 1, 0]][g.finish], pm = c.paintM; Object.assign(pm, { metalness, roughness, clearcoat, iridescence, clearcoatRoughness: .035, iridescenceIOR: 1.8, envMapIntensity: g.finish === 4 ? 1.6 : 1.2 }); pm.color.set(g.paint); pm.needsUpdate = true; c.trimM.color.set(g.accent); c.rimM.color.set(g.rim); c.lowM.color.set(g.paint);
  const hard = m => (m.userData.hard = true, m); c.body.add(M(s.paint, pm), M(s.carb, carbM), hard(M(s.glass, glassM)), hard(M(s.exh, exhM)), hard(M(s.tail, c.tailM)), hard(M(s.head, headLM))); if (g.stripe) c.body.add(M(stripeG(g.body, g.stripe), c.trimM));
  const w = wingG(g.body, g.wing); if (w) { c.wing.add(M(w.p, pm)); if (w.c) c.wing.add(M(w.c, carbM)) } c.body.add(c.wing);
  c.wheels.forEach(([h, sp]) => { sp.clear(); sp.add(M(tyreG, tyreM), M(rimG(g.wheels), c.rimM), M(discG, discM)); h.add(sp) }); c.wheels.forEach(([h], i) => { h.position.z = i < 2 ? 1.38 : -1.38 * s.z });
  c.glowM.color.set(g.glow); c.glow.visible = g.glow !== '#000000'; c.flameC = new THREE.Color(g.flame); const ex = g.body === 3 ? [-.57, .57] : g.body === 1 ? [-.11, .11] : [-.2, .2]; c.flames.forEach((f, i) => f.position.set(ex[i], g.body === 2 ? .62 : g.body === 3 ? .36 : .48, s.R)) }
const cars = [...RIV, ['You']].map(([name, body, paint, accent, wing], i) => {
  const root = new THREE.Group(), rig = new THREE.Group(), hi = new THREE.Group(), lo = new THREE.Group(), body3 = new THREE.Group(), me = i === 7; rig.position.y = .5; rig.rotation.order = 'YXZ'; hi.position.y = lo.position.y = -.5; rig.add(hi, lo);
  const c = { i, name, me, root, rig, hi, lo, body: body3, wing: new THREE.Group(), paintM: new THREE.MeshPhysicalMaterial(), trimM: new THREE.MeshPhysicalMaterial({ metalness: .2, roughness: .4, clearcoat: 1, clearcoatRoughness: .04 }), rimM: new THREE.MeshStandardMaterial({ metalness: .9, roughness: .25 }), tailM: new THREE.MeshBasicMaterial({ color: 0xff0a06 }), lowM: new THREE.MeshLambertMaterial({ flatShading: true }), glowM: new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: .75, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }) };
  c.wheels = [[-.84, 1.38], [.84, 1.38], [-.83, -1.38], [.83, -1.38]].map(([x, z]) => { const h = new THREE.Group(); h.position.set(x, .35, z); hi.add(h); return [h, new THREE.Group()] });
  c.flames = [0, 1].map(() => { const f = new THREE.Mesh(flameG, new THREE.MeshBasicMaterial({ transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); f.visible = false; hi.add(f); return f });
  hi.add(body3); lo.add(new THREE.Mesh(lowG[0], c.lowM), new THREE.Mesh(lowG[1], lowDark), new THREE.Mesh(lowRedG, lowRed)); c.sh = noRefl(new THREE.Mesh(shG, shM)); c.glow = noRefl(new THREE.Mesh(glowG, c.glowM)); root.add(rig, c.sh, c.glow); scene.add(root);
  Object.assign(c, { p: 0, d: 0, psi: 0, v: 0, steer: 0, yaw: 0, lane: 0, skill: 1, now: [0, 0, 0, 1], was: [0, 0, 0, 1], x: 0, z: 0, dx: 0, dz: 1, roll: 0, pitch: 0, dmg: 0, y: 0 });
  dress(c, me ? { ...START, ...store.get('car', {}) } : { body, paint, accent, wing, finish: [1, 0, 2, 1, 2, 0, 1][i], stripe: [2, 1, 1, 2, 3, 1, 2][i], wheels: i % 3, rim: SW.rim[i % 3], glow: SW.glow[1 + i % 5], flame: SW.flame[i % 5], tune: 1 }); return c });
const me = cars[7];

/* ---------- 5. GPU particles: spray, sparks and rain, all moved in the vertex shader ---------- */
const now = { value: 0 }, SP = 7000, KN = 500;
const buf = (n, k) => new THREE.BufferAttribute(new Float32Array(n * k), k).setUsage(THREE.DynamicDrawUsage);
const sprayG = new THREE.BufferGeometry(), sA = buf(SP, 3), sV = buf(SP, 3), sB = buf(SP, 3); sB.array.fill(-99); // birth, life, size
sprayG.setAttribute('position', sA); sprayG.setAttribute('vel', sV); sprayG.setAttribute('b', sB);
const sprayU = { tint: { value: new V3(.3, .32, .4) }, t: now, h: pxH, night: roadU.night };
const spray = noRefl(new THREE.Points(sprayG, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: sprayU,
  vertexShader: `attribute vec3 vel,b;uniform float t,h;varying float a,sd;void main(){float q=t-b.x,k=clamp(q/b.y,0.,1.);if(q<0.||q>b.y){gl_Position=vec4(9.);gl_PointSize=0.;return;}
float e=(1.-exp(-q*2.6))/2.6;vec3 p=position+vel*e;p.y=max(min(position.y,p.y),p.y-1.1*q*q);vec4 m=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*m;gl_PointSize=min(b.z*(.35+k*2.6)*h/-m.z,h*.35);a=(1.-k)*(1.-k)*smoothstep(0.,.06,k)*smoothstep(1.5,5.,-m.z);sd=fract(b.x*37.7);}`,
  fragmentShader: `varying float a,sd;uniform float night;uniform vec3 tint;${NOISE}void main(){vec2 p=gl_PointCoord-.5;float r=length(p)*2.;float s=smoothstep(1.,.1,r)*(.45+.9*vn(gl_PointCoord*5.+sd*50.));gl_FragColor=vec4(mix(vec3(.85),tint,night),s*a*.2);}` })));
spray.frustumCulled = false; scene.add(spray); let sn = 0;
function puff(x, y, z, vx, vy, vz, life, size) { const j = sn * 3; sA.array[j] = x; sA.array[j + 1] = y; sA.array[j + 2] = z; sV.array[j] = vx; sV.array[j + 1] = vy; sV.array[j + 2] = vz; sB.array[j] = now.value; sB.array[j + 1] = life; sB.array[j + 2] = size; sn = (sn + 1) % SP; sA.needsUpdate = sV.needsUpdate = sB.needsUpdate = true }
const spkG = new THREE.InstancedBufferGeometry(); spkG.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3)); spkG.setIndex([0, 1, 2, 1, 3, 2]);
const kP = new THREE.InstancedBufferAttribute(new Float32Array(KN * 4), 4), kV = new THREE.InstancedBufferAttribute(new Float32Array(KN * 4), 4); for (let i = 0; i < KN; i++) kP.array[i * 4 + 3] = -99; spkG.setAttribute('pb', kP); spkG.setAttribute('vl', kV); spkG.instanceCount = KN;
const sparks = new THREE.Mesh(spkG, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { t: now }, vertexShader: `attribute vec4 pb,vl;uniform float t;varying float a;vec3 at(float q){vec3 p=pb.xyz+vl.xyz*q;p.y=abs(p.y-4.9*q*q)*step(-.8,p.y-4.9*q*q);return p;}
void main(){float q=t-pb.w;if(q<0.||q>vl.w){gl_Position=vec4(9.);return;}a=1.-q/vl.w;vec4 A=viewMatrix*vec4(at(q),1.),B=viewMatrix*vec4(at(max(0.,q-.03)),1.);vec2 n=normalize(vec2(-(A.y-B.y),A.x-B.x)+1e-5);vec4 m=mix(A,B,position.x);m.xy+=n*position.y*.018;a*=smoothstep(2.,5.5,-A.z);gl_Position=projectionMatrix*m;}`, fragmentShader: 'varying float a;void main(){gl_FragColor=vec4(vec3(12.,4.2,.9)*a,1.);}' })); sparks.frustumCulled = false; scene.add(sparks); let kn = 0;
function spark(c, side, n) { if (!on.fx) return; for (let i = 0; i < n; i++) { const j = kn * 4, f = -2 + rnd() * 3; kP.array.set([c.x + c.dx * f - c.dz * side, c.y + .15 + rnd() * .4, c.z + c.dz * f + c.dx * side, now.value], j); const u = c.v * (.45 + rnd() * .4), w = -side * (1 + rnd() * 5); kV.array.set([c.dx * u - c.dz * w, 1 + rnd() * 5, c.dz * u + c.dx * w, .25 + rnd() * .5], j); kn = (kn + 1) % KN } kP.needsUpdate = kV.needsUpdate = true }
const RN = touch ? 1400 : 3000, rainG = new THREE.BufferGeometry(), rp = new Float32Array(RN * 6), re = new Float32Array(RN * 2); for (let i = 0; i < RN; i++) { const p = [rnd() * 44, rnd() * 18, rnd() * 44]; rp.set(p, i * 6); rp.set(p, i * 6 + 3); re[i * 2 + 1] = 1 } rainG.setAttribute('position', new THREE.BufferAttribute(rp, 3)); rainG.setAttribute('e', new THREE.BufferAttribute(re, 1));
const rainU = { t: now, cv: { value: new V3() }, night: roadU.night }, rain = noRefl(new THREE.LineSegments(rainG, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: rainU, vertexShader: `attribute float e;uniform float t;uniform vec3 cv;varying float a;void main(){vec3 B=vec3(44.,18.,44.),fall=vec3(2.,-17.,1.);vec3 p=mod(position+fall*t-cameraPosition+B*.5,B)-B*.5;p+=cameraPosition-e*(fall-cv*.75)*.022;vec4 m=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*m;a=smoothstep(1.5,5.,-m.z)*smoothstep(24.,9.,-m.z);}`, fragmentShader: 'varying float a;void main(){gl_FragColor=vec4(vec3(.34,.38,.48)*a*.42,1.);}' }))); rain.frustumCulled = false; scene.add(rain);

/* ---------- 6. post: per-object motion blur, bloom, grade ---------- */
const mk = (samples, depth) => { const r = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthBuffer: depth }); if (depth) { r.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) } return r };
const rtA = mk(touch ? 2 : 4, true), rtB = mk(0, false);
const blurU = { map: { value: rtA.texture }, dep: { value: rtA.depthTexture }, inv: { value: new THREE.Matrix4() }, prev: { value: new THREE.Matrix4() }, amt: { value: 0 }, near: { value: .3 }, far: { value: 2500 }, car: { value: cars.map(() => new THREE.Vector4()) }, old: { value: cars.map(() => new THREE.Vector4()) } };
const blurM = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: blurU, vertexShader: FSV, fragmentShader: `varying vec2 vUv;uniform sampler2D map,dep;uniform mat4 inv,prev;uniform float amt,near,far;uniform vec4 car[8],old[8];
float lin(float z){return near*far/(far-z*(far-near));}float h(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
void main(){vec3 c=texture2D(map,vUv).rgb;if(amt<=0.){gl_FragColor=vec4(c,1.);return;}
float z=texture2D(dep,vUv).r;vec4 w=inv*vec4(vec3(vUv,z)*2.-1.,1.);w/=w.w;vec3 p=w.xyz;
if(p.y<7.&&p.y>.05)for(int i=0;i<8;i++){vec2 r=p.xz-car[i].xy;float f=dot(r,car[i].zw),s=dot(r,vec2(-car[i].w,car[i].z));if(abs(f)<2.75&&abs(s)<1.2){p.xz=old[i].xy+f*old[i].zw+s*vec2(-old[i].w,old[i].z);break;}}
vec4 q=prev*vec4(p,1.);vec2 v=(vUv-(q.xy/q.w*.5+.5))*amt;float l=length(v);v*=min(1.,.075/max(l,1e-5));if(l<.0008){gl_FragColor=vec4(c,1.);return;}
float d0=lin(z),j=h(gl_FragCoord.xy)-.5,n=1.;for(int i=0;i<12;i++){vec2 u=vUv+v*((float(i)+.5+j)/12.-.5);float k=step(d0*.8-.4,lin(texture2D(dep,u).r));c+=min(texture2D(map,u).rgb,vec3(20.))*k;n+=k;}
gl_FragColor=vec4(c/n,1.);}` });
const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), .26, .55, 1.1);
const outU = { map: { value: rtB.texture }, night: roadU.night, t: now, sp: { value: 0 } };
const outM = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: outU, vertexShader: FSV, fragmentShader: `varying vec2 vUv;uniform sampler2D map;uniform float night,t,sp;
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){vec2 p=vUv-.5;float r=dot(p,p);vec2 o=p*r*.012*night*(.4+sp);vec3 c=vec3(texture2D(map,vUv+o).r,texture2D(map,vUv).g,texture2D(map,vUv-o).b);
vec3 n=aces(c*.82);n=mix(n,n*n*(3.-2.*n),.38);n=mix(vec3(dot(n,vec3(.3,.59,.11))),n,1.12);n*=1.-r*.85;n+=vec3(.004,.004,.012);
c=mix(min(c,1.),n,night);c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));
c+=(fract(sin(dot(gl_FragCoord.xy+t,vec2(12.9,78.2)))*43758.5)-.5)*.022*night;gl_FragColor=vec4(c,1.);}` });
let scale = Math.min(devicePixelRatio || 1, touch ? 1.2 : 1.5), W = 1, H = 1;
function size() { W = Math.max(2, innerWidth); H = Math.max(2, innerHeight); renderer.setPixelRatio(scale); renderer.setSize(W, H, false); const w = Math.floor(W * scale), h = Math.floor(H * scale); rtA.setSize(w, h); rtB.setSize(w, h); refRT.setSize(w >> 1, h >> 1); bloom.setSize(w, h); roadU.res.value.set(w, h); camera.aspect = W / H; pxH.value = h * .9 }
addEventListener('resize', size); size();

function look() { // apply the location's light and the six switches
  const n = on.hdri, th = theme(); roadU.night.value = skyU.night.value = n ? 1 : 0; roadU.wet.value = on.wet ? 1 : 0; roadU.rainy.value = th.rain; skyU.map.value = th.rt.texture; roadU.amb.value.set(...th.amb); roadU.verge.value.set(...th.verge); roadU.poolK.value = on.inst ? th.pool : 0;
  scene.environment = n ? th.env : null; hemi.intensity = n ? th.hemi[2] : 2.2; hemi.color.set(n ? th.hemi[0] : 0xffffff); hemi.groundColor.set(n ? th.hemi[1] : 0x8a9a80); key.intensity = n ? th.key[1] : 2.2; key.color.set(n ? th.key[0] : 0xfff4e0); key.position.set(...(n ? th.key[2] : [-.5, 1, -.7]));
  scene.fog.color.set(n ? th.fog : 0x8fb6d0); scene.fog.density = roadU.fogD.value = n ? th.fogD : .0013; ground.material.color.set(n ? th.ground : th.sun ? 0xd08a50 : 0x4c9a34); treeM.color.setScalar(n ? .45 : 1); sprayU.tint.value.set(...th.dust);
  for (const [m, a, b, c] of glow) m.color.copy(c).multiplyScalar(n ? a : b); if (halo) halo.visible = n; dayClouds.visible = !n;
  rich.visible = on.inst; for (const [m, few] of scatter) { m.userData.n ??= m.count; m.count = on.inst ? m.userData.n : few; if (m.parent === rich) world.add(m) } for (const c of cars) { c.hi.visible = on.coat; c.lo.visible = !on.coat } spray.visible = sparks.visible = on.fx;
  document.querySelectorAll('#ups button').forEach(b => b.setAttribute('aria-pressed', on[b.dataset.u]));
}

/* ---------- input ---------- */
const keys = {}, KEY = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', ShiftLeft: 'boost', ShiftRight: 'boost', Space: 'boost' };
addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey) return; const k = KEY[e.code];
  if (k && (mode === 'race' || mode === 'pause')) { keys[k] = true; e.preventDefault() } if (e.repeat) return;
  if (/^Digit[0-6]$/.test(e.code)) flip(+e.code[5]); if (e.code === 'KeyC') camMode = (camMode + 1) % 3; if (e.code === 'KeyP' || e.code === 'Escape') mode === 'race' ? pause() : mode === 'pause' && resume() });
addEventListener('keyup', e => { const k = KEY[e.code]; if (k) keys[k] = false });
document.querySelectorAll('#pad button').forEach(b => { const s = v => e => { e.preventDefault(); keys[b.dataset.k] = v; b.classList.toggle('on', v) }; b.onpointerdown = s(true); b.onpointerup = b.onpointercancel = b.onpointerleave = s(false); b.oncontextmenu = e => e.preventDefault() });
let toastT; function flip(n) { if (n === 0) { const v = !UP.every(([k]) => on[k]); UP.forEach(([k]) => on[k] = v); toast(v ? 'All six upgrades on' : 'All six upgrades off') } else { const [k, t] = UP[n - 1]; on[k] = !on[k]; toast(`${t} ${on[k] ? 'on' : 'off'}`) } look() }
function toast(t) { const e = $('toast'); e.textContent = t; e.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => e.style.opacity = 0, 1400) }

/* ---------- sound ---------- */
let AC, eng, snd = store.get('sound', true);
function audio() { if (AC || !snd) { AC?.resume(); return } try { AC = new AudioContext(); const out = AC.createGain(); out.gain.value = 0; out.connect(AC.destination); const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; const eg = AC.createGain(); eg.gain.value = .16; lp.connect(eg).connect(out);
  const os = [1, 1.5, 2.01].map((m, i) => { const x = AC.createOscillator(), g = AC.createGain(); x.type = i === 1 ? 'square' : 'sawtooth'; g.gain.value = [.6, .22, .3][i]; x.connect(g).connect(lp); x.start(); return [x, m] });
  const nb = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), a = nb.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1; const ns = AC.createBufferSource(); ns.buffer = nb; ns.loop = true; const bp = AC.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = .4; const ng = AC.createGain(); ng.gain.value = .05; ns.connect(bp).connect(ng).connect(out); ns.start(); eng = { out, lp, os, ng, bp } } catch { AC = null } }
function hum() { if (!eng) return; const t = AC.currentTime, v = me.v, gear = Math.min(6, Math.floor(v / 13)), f = (v - gear * 13) / (gear === 6 ? 20 : 13), hz = 62 + gear * 6 + f * 78; for (const [x, m] of eng.os) x.frequency.setTargetAtTime(hz * m, t, .03); eng.lp.frequency.setTargetAtTime(keys.brake ? 500 : 900 + v * 16 + (me.boost ? 900 : 0), t, .06); eng.ng.gain.setTargetAtTime(.03 + v * .0016 + (Math.abs(me.d) > 9 ? .1 : 0), t, .1); eng.out.gain.setTargetAtTime(mode === 'race' && snd ? .55 : 0, t, .08) }
function beep(f, d = .18) { if (!AC || !snd) return; const x = AC.createOscillator(), g = AC.createGain(); x.frequency.value = f; g.gain.setValueAtTime(.16, AC.currentTime); g.gain.exponentialRampToValueAtTime(.001, AC.currentTime + d); x.connect(g).connect(AC.destination); x.start(); x.stop(AC.currentTime + d) }

/* ---------- race ---------- */
const bestKey = () => 'rush-best-' + trackId;
let mode = 'menu', camMode = 0, clock = 0, count = 0, charge = .5, shock = 0, boostWas = false, lapStart = 0, best = store.get(bestKey(), 0), pace = store.get('pace', 1), shake = 0, bumpT = 0, endT = 0, tally = { air: 0, ko: 0, drift: 0, roll: 0 };
const PACE = [['Easy', .9], ['Medium', 1], ['Hard', 1.045]];
function grid() { cars.forEach((c, i) => { Object.assign(c, { p: -8 - i * 9, d: i % 2 ? 3.1 : -3.1, psi: 0, v: 0, steer: 0, yaw: 0, done: 0, roll: 0, pitch: 0, brake: false, boost: false, nitro: 0, lat: 0, slide: 0, tow: false, drift: 0, air: false, airT: 0, gv: 0, flip: 0, flipR: 0, ghost: 0, tilt: 0, lane: (rnd() - .5) * 3, skill: 1 - i * .011 }); repair(c); place(c); c.was = [...c.now] }); bottles.forEach(b => b.off = 0); clock = 0; charge = .5; shock = 0; lapStart = 0; endT = 0; tally = { air: 0, ko: 0, drift: 0, roll: 0 }; clearDebris(); camPos = null }
function place(c) { if (c.free) { c.now = [c.x, c.z, c.dx, c.dz]; return } at(c.p, c.d, o); const a = c.psi + (c.slide || 0), cs = Math.cos(a), sn = Math.sin(a); c.x = o.x; c.z = o.z; c.dx = o.tx * cs - o.tz * sn; c.dz = o.tz * cs + o.tx * sn; const l = Math.hypot(c.dx, c.dz); c.dx /= l; c.dz /= l; c.k = o.k; c.now = [c.x, c.z, c.dx, c.dz] }
const idx = s => Math.floor(wrap(s) / DS) % N, hot = c => c.boost || c.nitro > 0 || (c.me && shock > 0);
function ai(c, dt) { const i = idx(c.p + c.v * .25), lead = me.p - c.p, f = PACE[pace][1] * c.skill * (mode === 'menu' ? 1 : clamp(1 + lead * (lead > 0 ? .0006 : .0011), .87, 1.1));
  if (mode === 'race' && clock < 5) c.nitro = .3;
  if (!c.nitro && prof[i] > 85 && !c.air && rnd() < dt * .16) c.nitro = 1.6;
  let vt = (c.nitro > 0 && prof[i] > 84 ? 106 : prof[i]) * f * (1 - c.dmg * .08), lane = clamp(line[idx(c.p + c.v * .45)] + c.lane, -6, 6);
  for (const [j, p] of pads.entries()) { const g = p.s - wrap(c.p); if (g > 0 && g < 90 && (c.i + j) % 3) lane = p.d } for (const [j, p] of kickers.entries()) { const g = p.s - wrap(c.p); if (g > -20 && g < 110) lane = (c.i + j) % 3 ? p.d + (p.d > 0 ? -5 : 5) : p.d }
  for (const q of cars) if (q !== c) { const g = q.p - c.p; if (g > 0 && g < 6 + Math.max(c.v * .4, (c.v - q.v) * 1.4) && Math.abs(q.d - c.d) < 2.7) { if (c.v > q.v - 1) lane = q.d + (q.d > 0 ? -3.4 : 3.4); if (g < 7.5 + Math.max(0, c.v - q.v) * .8 && Math.abs(q.d - c.d) < 2.1) vt = Math.min(vt, q.v - 1) } }
  for (const q of cars) if (q !== c && Math.abs(q.p - c.p) < 6.5 + Math.abs(c.v - q.v) * .3) { const w = q.d - c.d; if (w > 0 && w < 4.5) lane = Math.min(lane, q.d - 2.7); else if (w <= 0 && w > -4.5) lane = Math.max(lane, q.d + 2.7) } // leave room alongside
  if (bridges.some(b => { const s = wrap(c.p); return s > b.a - 60 && s < b.lip })) vt = Math.max(vt, 60); // never crawl at a jump
  if (c.done) vt = Math.min(vt, 55); c.brake = c.v > vt + 1.5; if (!c.air) c.v += clamp(vt - c.v, -30 * dt, (16 * (1.08 - (c.v / 94) ** 2) + (c.nitro > 0 ? 16 : 0)) * dt);
  const w = clamp((lane - c.d) * 1.3, -7, 7) * Math.min(1, c.v / 20); c.lat = lerp(c.lat || 0, c.air ? 0 : w, 1 - Math.exp(-dt * 4)); c.d = clamp(c.d + c.lat * dt, -WALL + 1.6, WALL - 1.6); c.psi = Math.atan2(c.lat, Math.max(c.v, 8)); c.slide = 0; c.steer = clamp(c.k * 30 + c.psi, -1, 1); c.yaw = c.k * c.v; c.p += c.v * dt / (1 - c.k * c.d) }
function pilot() {
  const gp = navigator.getGamepads?.()[0]; let st = (keys.right ? 1 : 0) - (keys.left ? 1 : 0), gas = keys.gas || touch ? 1 : 0, br = keys.brake ? 1 : 0, bo = keys.boost;
  if (gp) { if (Math.abs(gp.axes[0]) > .12) st = gp.axes[0]; gas = Math.max(gas, gp.buttons[7]?.value || 0); br = Math.max(br, gp.buttons[6]?.value || 0); bo = bo || gp.buttons[0]?.pressed }
  return { st: clamp(st, -1, 1), gas, br, bo } }
const fill = n => charge = Math.min(1, charge + n * me.stat.nitro);
function drive(c, dt) {
  const { st, gas, br, bo } = pilot(), S = c.stat; c.steer += clamp(st - c.steer, -(st ? 4.8 : 7) * dt, (st ? 4.8 : 7) * dt);
  // tap the brake while turning at speed to break into a drift
  if (!c.drift && br && Math.abs(st) > .5 && c.v > 27 && !c.air) { c.drift = Math.sign(st) } else if (c.drift && (st * c.drift < .2 || c.v < 19 || c.air)) c.drift = 0;
  if (c.drift) { fill(dt * .14); tally.drift += dt }
  const off = Math.abs(c.d) > 9.6; let top = 86 * S.top - c.dmg * 5, pull = 17.5 * S.acc; c.tow = false;
  for (const q of cars) if (q !== c) { const g = q.p - c.p; if (g > 4 && g < 42 && Math.abs(q.d - c.d) < 1.8) c.tow = true } if (c.tow) { top += 5; pull += 2.5 }
  if (bo && !boostWas && charge > .985) { shock = 2.6; toast('Shockwave'); beep(180, .6); beep(540, .7); shake = .5 } boostWas = bo; shock = Math.max(0, shock - dt);
  c.boost = !!(bo && charge > .01) || shock > 0; if (c.boost) { top += (shock > 0 ? 23 : 14) * S.nitro; pull += (shock > 0 ? 25 : 14) * S.nitro; charge = Math.max(0, charge - dt * (shock > 0 ? .34 : .24)) } else charge = Math.min(1, charge + dt * .022);
  if (c.nitro > 0) { top += 24; pull += 24 }
  const go = Math.max(gas, c.boost ? 1 : 0), slow = c.drift ? 5 : 33 * br; let a = (br && !c.drift ? 0 : go) * pull * (1 - (c.v / top) ** 2); if (!go) a -= 3.5 + c.v * .03; a -= slow; if (off) a -= c.v * .2; if (c.air) a = c.boost ? 4 : -1; c.v = Math.max(0, c.v + a * dt); c.brake = br > .1; c.acc = a;
  const grip = (29 + c.v * c.v * .0068) * (off ? .75 : 1) * S.grip * (c.drift ? 1.32 : 1), v = Math.max(c.v, 6), lim = grip / v; const want = c.steer * Math.min(1.3, lim * .8) * Math.min(1, c.v / 9) + c.k * c.v * .6;
  c.yaw = lerp(c.yaw, clamp(want, -lim, lim), 1 - Math.exp(-dt * 11)); const ds = c.v * Math.cos(c.psi) / (1 - c.k * c.d);
  if (c.air) { c.psi *= Math.exp(-dt * .8); c.d += c.steer * 3.2 * dt; c.yaw = c.k * c.v } else { c.psi += (c.yaw - c.k * ds) * dt; c.psi *= Math.exp(-dt * 2.4 * (1 - Math.abs(c.steer))); c.psi = clamp(c.psi, -.95, .95) }
  c.slide = lerp(c.slide || 0, c.drift ? c.steer * .5 : c.steer * clamp(c.v / 85, 0, 1) * .07, 1 - Math.exp(-dt * (c.drift ? 5 : 6))); if (c.drift && on.fx && rnd() < dt * 50) puff(c.x - c.dx * 1.5, c.y + .2, c.z - c.dz * 1.5, c.dx * c.v * .4 + (rnd() - .5) * 5, 1.5, c.dz * c.v * .4 + (rnd() - .5) * 5, .9, 1.1);
  c.d += c.v * Math.sin(c.psi) * dt; c.p += ds * dt;
  const m = WALL - 1.15; if (Math.abs(c.d) > m) { const q = Math.sign(c.d), hit = c.v * Math.sin(c.psi) * q;
    if (hit > 7.5) { release(c); return } // a real impact: hand over to the rigid body
    c.d = q * m; c.v = Math.max(0, c.v - (3 + Math.max(0, hit) * 2) * dt); if (c.psi * q > 0) c.psi *= -.2; spark(c, q, 2); shake = Math.max(shake, .15) }
  if (off && !c.air && c.v > 15) shake = Math.max(shake, .1) }

const thud = h => { if (now.value - bumpT > .2) { bumpT = now.value; beep(70, .16 + Math.min(.2, h * .01)) } };
/* Height: follow the road, leave it when it drops away faster than gravity, land again. */
function vertical(c, dt) {
  const h = hgt(c.p); let r = ramp(c.p, c.d); c.ghost = Math.max(0, c.ghost - dt);
  if (r && !c.air && h + r[0] - c.y > .5) { const k = r[1], q = Math.sign(c.d - k.d) || 1; if (!c.free) c.d = k.d + q * (k.w + .1); r = null } // clipped the side of a ramp
  if (r) c.onRamp = r[1]; const g = h + (r ? r[0] : 0), pre = c.y;
  if (c.air) { c.vy -= G * dt; c.y += c.vy * dt; c.airT += dt; if (c.flipR) { c.flip += c.flipR * dt; if (Math.abs(c.flip) >= TAU) { c.flip = 0; c.flipR = 0; if (c.me && !c.free) { tally.roll++; toast('Barrel roll'); fill(.2) } } } if (c.me && !c.free) { fill(dt * .1); tally.air += dt }
    if (c.y <= g) { if (g - pre > .8) return rescue(c); const hard = -c.vy; c.air = false; c.y = g; c.vy = 0; c.gv = 0; c.flip = c.flipR = 0; c.tpV += hard * .11; if (on.fx) for (let i = 0; i < Math.min(26, hard * 2.2); i++) puff(c.x + (rnd() - .5) * 2, g + .15, c.z + (rnd() - .5) * 2, c.dx * c.v * .5 + (rnd() - .5) * 9, 1 + rnd() * 2, c.dz * c.v * .5 + (rnd() - .5) * 9, .6 + rnd() * .5, .9); if (hard > 6) { spark(c, 0, 8); if (c.me) { shake = Math.max(shake, .1 + hard * .03); thud(hard) } } if (c.me && c.airT > .75 && !c.free) toast(`Air ${c.airT.toFixed(1)} s`) } }
  else { const vs = (g - c.y) / dt; if (vs < c.gv - G * dt - 1 && g < c.y - .015) { c.air = true; c.airT = 0; c.vy = clamp(c.gv, 0, 13); c.y += c.vy * dt; if (c.onRamp && Math.abs(wrap(c.p) - c.onRamp.s - c.onRamp.len) < 4 && c.onRamp.roll && c.v > 38 && !c.free) { c.flip = 0; c.flipR = TAU * c.onRamp.roll / Math.max(.55, c.vy * 2 / G * .92) } c.onRamp = null } else { c.y = g; c.gv = vs } }
  if (inGap(c.p) && c.y < 1.4) rescue(c) }
function rescue(c) { const b = bridges.find(b => Math.abs(wrap(c.p) - b.land) < 45); if (!b) { c.y = hgt(c.p); c.air = false; return } const lap = Math.floor(c.p / L); if (c.me && mode === 'race') { toast('Fell short. Hit the jump faster'); shake = .8; crunch(.5) } if (on.fx) for (let i = 0; i < 40; i++) puff(c.x + (rnd() - .5) * 4, .2, c.z + (rnd() - .5) * 4, (rnd() - .5) * 9, 4 + rnd() * 7, (rnd() - .5) * 9, 1, 1.6);
  Object.assign(c, { free: false, reset: false, p: lap * L + b.land + 9, d: clamp(c.d, -5, 5), psi: 0, slide: 0, yaw: 0, lat: 0, v: 27, air: false, vy: 0, gv: 0, flip: 0, flipR: 0, ghost: 1.8, drift: 0 }); c.y = hgt(c.p); place(c); c.was = [...c.now]; if (c.me) { camPos = null; fresh = true } }

/* Crashes. A car normally follows the track's own coordinates; a hard hit turns it into a free
   rigid body with momentum, spin and tyre friction until it grips and points the right way again. */
const GYR = 1.9, AXLE = 1.4, CRN = [[.97, 2.25], [-.97, 2.25], [.97, -2.25], [-.97, -2.25]]; // yaw inertia / mass, axle distance, body corners
function release(c, w = 0) { if (c.free) return; place(c); at(c.p, c.d, o); const cs = Math.cos(c.psi), sn = Math.sin(c.psi); c.vx = (o.tx * cs - o.tz * sn) * c.v; c.vz = (o.tz * cs + o.tx * sn) * c.v; c.w = w || c.yaw * .4; c.free = true; c.drift = 0; c.reset = false; c.freeT = 0; c.still = 0; c.boost = false; c.nitro = 0 }
function rejoin(c) { at(c.p, c.d, o); const v = Math.hypot(c.vx, c.vz), h = v > 3 ? [c.vx / v, c.vz / v] : [c.dx, c.dz]; c.psi = Math.atan2(h[1] * o.tx - h[0] * o.tz, h[0] * o.tx + h[1] * o.tz); c.v = v; c.lat = v * Math.sin(c.psi); c.slide = Math.atan2(c.dz * h[0] - c.dx * h[1], c.dx * h[0] + c.dz * h[1]); c.yaw = clamp(c.w, -1, 1); c.steer *= .3; c.free = false }
function locate(c) { for (let i = 0; i < 2; i++) { at(c.p, 0, o); const x = c.x - o.x, z = c.z - o.z; c.d = -x * o.tz + z * o.tx; c.p += (x * o.tx + z * o.tz) / Math.max(.4, 1 - o.k * c.d) } }
function tumble(c, dt) {
  c.freeT += dt; const rx = -c.dz, rz = c.dx, vf = c.vx * c.dx + c.vz * c.dz, vr = c.vx * rx + c.vz * rz, sp = Math.hypot(c.vx, c.vz), slip = Math.atan2(vr, Math.abs(vf) + .5), off = Math.abs(c.d) > 9.3;
  const human = c.me && mode === 'race' && !c.done && !window.__auto, inp = human ? pilot() : { st: clamp(slip * 1.5, -1, 1), gas: Math.abs(slip) < .4 && sp < 30 ? .6 : 0, br: Math.abs(slip) > .5 ? 1 : 0 };
  c.steer = lerp(c.steer, inp.st, 1 - Math.exp(-dt * 9)); c.brake = inp.br > .1;
  if (!c.air) { // tyres only work on the ground; past their limit they slide
    const mu = (off ? 7.5 : 11.5) + sp * .05, dl = c.steer * .38 + clamp(slip, -.5, .5) * .45, clampF = (v, m) => clamp(-v * 7, -m, m);
    const fF = clampF(vr + c.w * AXLE - dl * vf, mu * .5), fR = clampF(vr - c.w * AXLE, mu * .53), fa = clamp(-vf * .8, -1, 1) * (inp.br ? 13 : 1.6 + Math.abs(slip) * 3) + inp.gas * 9 * (Math.abs(slip) < .9 ? 1 : .35);
    c.vx += (rx * (fF + fR) + c.dx * fa) * dt; c.vz += (rz * (fF + fR) + c.dz * fa) * dt; c.w += (fF - fR) * AXLE / GYR * dt; c.w *= Math.exp(-dt * .5) }
  c.w = clamp(c.w, -9, 9); c.x += c.vx * dt; c.z += c.vz * dt; const a = c.w * dt, cs = Math.cos(a), sn = Math.sin(a), dx = c.dx * cs - c.dz * sn; c.dz = c.dz * cs + c.dx * sn; c.dx = dx; const l = Math.hypot(c.dx, c.dz); c.dx /= l; c.dz /= l;
  locate(c); at(c.p, 0, o); const tx = o.tx, tz = o.tz; let hit = 0;
  for (const [cr, cf] of CRN) { // barrier, tested at each corner of the car
    const ox = c.dx * cf - c.dz * cr, oz = c.dz * cf + c.dx * cr, dc = c.d - ox * tz + oz * tx, q = Math.sign(dc), pen = Math.abs(dc) - (WALL - .06); if (pen <= 0) continue;
    const nx = q * tz, nz = -q * tx; c.x += nx * pen; c.z += nz * pen; c.d -= q * pen; const ux = c.vx - c.w * oz, uz = c.vz + c.w * ox, vn = ux * nx + uz * nz; if (vn >= 0) continue;
    const rn = -oz * nx + ox * nz, rt = -oz * tx + ox * tz, e = lerp(.32, .1, Math.min(1, -vn / 25)), j = -(1 + e) * vn / (1 + rn * rn / GYR), vt = ux * tx + uz * tz, f = clamp(-vt / (1 + rt * rt / GYR), -.32 * j, .32 * j);
    c.vx += nx * j + tx * f; c.vz += nz * j + tz * f; c.w += (rn * j + rt * f) / GYR; hit = Math.max(hit, j); if (j > 1) impact(c, cr, cf, j, ox, oz) }
  c.v = clamp(c.vx * c.dx + c.vz * c.dz, 0, 120); if (sp > 12 && Math.abs(slip) > .3 && on.fx && rnd() < dt * 60) puff(c.x - c.dx * 1.4, .15, c.z - c.dz * 1.4, c.vx * .35 + (rnd() - .5) * 4, 1 + rnd() * 2, c.vz * .35 + (rnd() - .5) * 4, .7 + rnd() * .5, 1);
  const face = c.dx * tx + c.dz * tz; c.still = sp < 5 ? c.still + dt : 0;
  if (c.still > (face > .8 ? .35 : .8) || c.freeT > 5) c.reset = true;
  if (c.reset) { // stopped or stuck: swing the car back round and let it go
    const side = c.dx * -tz + c.dz * tx, turn = Math.atan2(-side, face); c.w = clamp(turn * 5, -4, 4); c.vx = tx * 6; c.vz = tz * 6; const go = clamp(-c.d, -1, 1) * (Math.abs(c.d) > 8 ? 5 : 0); c.vx += -tz * go; c.vz += tx * go; if (Math.abs(turn) < .15 && !go) { c.vx = tx * 11; c.vz = tz * 11; c.w = 0; rejoin(c) } }
  else if (c.freeT > .35 && hit < 1 && !c.air && Math.abs(slip) < .16 && Math.abs(c.w) < .75 && face > .72 && vf > 4 && Math.abs(c.d) < WALL - 1.2) rejoin(c) }
function impact(c, cr, cf, j, ox, oz) { // j is the speed change in m/s
  const g = Math.min(1, j / 26); if (c.me) { shake = Math.max(shake, Math.min(1.6, .15 + g * 1.7)); crunch(g) }
  if (Math.hypot(c.x - me.x, c.z - me.z) < 200) { const q = Math.sign(cr) || 1; spark(c, q, 3 + Math.floor(g * 34)); if (j > 4) shards(c, ox, oz, Math.floor(2 + g * 14)) }
  if (j < 3.5) return; c.dmg = Math.min(1, c.dmg + (j - 3) * .017); if (j > 5 && !c.air) { const big = j > 19; c.air = true; c.airT = 0; c.vy = big ? 7.4 : Math.min(3.6, j * .2); if (big) { c.flip = 0; c.flipR = -Math.sign(cr) * TAU / .72 } } c.tpV += -Math.sign(cf) * g * 2.6; c.trV += Math.sign(cr) * g * 4.2; dent(c, cr, cf, g);
  if (c.wing.visible && c.wing.children.length && (j > 15 || c.dmg > .62)) { c.wing.visible = false; throwWing(c) } }
function dent(c, cr, cf, g) { // push nearby bodywork inwards, on this car's own copy of the mesh
  const lx = -cr, R = .75 + g * .75, dep = .07 + g * .34; for (const m of c.body.children) { if (!m.isMesh || m.userData.hard) continue; if (!m.userData.base) { m.userData.base = m.geometry; m.geometry = m.geometry.clone() }
    const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 - Math.hypot(x - lx, (y - .45) * .7, z - cf) / R; if (k <= 0) continue; const w = k * dep * (.65 + .7 * Math.abs(Math.sin(x * 23 + z * 17 + y * 31))); p.setXYZ(i, x - Math.sign(lx) * w * .7, y + (Math.sin(z * 19 + x * 13) * .3 - .15) * w, z - Math.sign(cf) * w * (Math.abs(cf) > 1 ? 1 : .2)) } p.needsUpdate = true; m.geometry.computeVertexNormals() } }
function repair(c) { Object.assign(c, { free: false, dmg: 0, y: 0, vy: 0, w: 0, vx: 0, vz: 0, tp: 0, tr: 0, tpV: 0, trV: 0, still: 0, freeT: 0 }); c.wing.visible = true; for (const m of c.body.children) if (m.userData.base) { m.geometry.dispose(); m.geometry = m.userData.base; m.userData.base = null } }
function bounce(c, dt) { const h = Math.min(dt, .02); c.tpV += (-c.tp * 130 - c.tpV * 7) * h; c.trV += (-c.tr * 110 - c.trV * 6) * h; c.tp = clamp(c.tp + c.tpV * dt, -.2, .2); c.tr = clamp(c.tr + c.trV * dt, -.32, .32) }
// loose parts: carbon shards and whole rear wings that bounce down the road
const SN = 140, shardM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: .4, metalness: .3 }), SN), shard = Array.from({ length: SN }, () => null), loose = []; shardM.frustumCulled = false; shardM.count = 0; scene.add(shardM); let shN = 0;
for (let i = 0; i < SN; i++) shardM.setColorAt(i, col.set(0x111318));
const fly = (c, k) => ({ vx: (c.free ? c.vx : c.dx * c.v) * k + (rnd() - .5) * 9, vy: 2 + rnd() * 5, vz: (c.free ? c.vz : c.dz * c.v) * k + (rnd() - .5) * 9, a: rnd() * 6, b: rnd() * 6, wa: (rnd() - .5) * 22, wb: (rnd() - .5) * 22, t: 0 });
function shards(c, ox, oz, n) { for (let i = 0; i < n; i++) { const k = shN++ % SN; shard[k] = { ...fly(c, .5 + rnd() * .4), x: c.x + ox * .9, y: c.y + .3 + rnd() * .5, gy: hgt(c.p), z: c.z + oz * .9, s: [.08 + rnd() * .34, .015 + rnd() * .03, .06 + rnd() * .22] }; shardM.setColorAt(k, col.set(rnd() < .55 ? 0x111318 : c.cfg.paint)) } shardM.instanceColor.needsUpdate = true }
function throwWing(c) { const g = c.wing.clone(); g.visible = true; g.children.forEach(m => m.position.set(0, -1.05, 2.2)); const p = new THREE.Group(); p.add(g); scene.add(p); loose.push({ ...fly(c, .75), g: p, x: c.x - c.dx * 2.2, y: c.y + 1.1, gy: hgt(c.p), z: c.z - c.dz * 2.2 }) }
function clearDebris() { shard.fill(null); loose.splice(0).forEach(q => scene.remove(q.g)) }
function fall(q, dt, r) { q.t += dt; q.vy -= 9.8 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.a += q.wa * dt; q.b += q.wb * dt; if (q.y < r) { q.y = r; q.vy = Math.abs(q.vy) > 1 ? -q.vy * .34 : 0; const f = q.vy ? .72 : Math.exp(-dt * 2.4); q.vx *= f; q.vz *= f; q.wa *= f * .8; q.wb *= f; if (!q.vy) q.a *= Math.exp(-dt * 8) } }
function moveDebris(dt) { shardM.count = SN; for (let i = 0; i < SN; i++) { const q = shard[i]; if (q) { fall(q, dt, q.gy + .03); if (q.t > 14) shard[i] = null; tmp.position.set(q.x, q.y, q.z); tmp.rotation.set(q.a, q.b, 0); tmp.scale.set(...q.s) } else { tmp.position.set(0, -9, 0); tmp.scale.setScalar(.001) } tmp.updateMatrix(); shardM.setMatrixAt(i, tmp.matrix) } shardM.instanceMatrix.needsUpdate = true; shardM.visible = shard.some(Boolean);
  for (const q of loose) { fall(q, dt, q.gy + .12); q.g.position.set(q.x, q.y, q.z); q.g.rotation.set(q.a, q.b, 0) } }
function crunch(g) { if (now.value - bumpT < .08 || !AC || !snd) return; bumpT = now.value; const t = AC.currentTime, n = Math.floor(AC.sampleRate * (.18 + g * .5)), b = AC.createBuffer(1, n, AC.sampleRate), a = b.getChannelData(0); for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3 * (Math.random() < .5 ? 1 : .35); const x = AC.createBufferSource(), f = AC.createBiquadFilter(), v = AC.createGain(); x.buffer = b; f.type = 'lowpass'; f.frequency.value = 700 + g * 2600; v.gain.value = .15 + g * .55; x.connect(f).connect(v).connect(AC.destination); x.start(t); beep(62, .12 + g * .25) }
// car to car: three circles along each body, equal masses, with spin from off-centre hits
function smash(c, jx, jz, ox, oz) { // hit a rival while boosting and they get launched, you barely slow down
  const l = Math.hypot(jx, jz) || 1, k = Math.max(l * 1.7, 9) / l; release(c); c.vx += jx * k; c.vz += jz * k; c.w += (-oz * jx + ox * jz) * k / GYR * .6 + (rnd() - .5) * 3; impact(c, -ox * c.dz + oz * c.dx, ox * c.dx + oz * c.dz, 21, ox, oz); me.v *= .97; shake = 1; crunch(.8); tally.ko++; if (mode === 'race') toast('Knockdown'); fill(.3) }
const vel = c => { if (c.free) return [c.vx, c.vz, c.w]; at(c.p, c.d, o); const a = Math.cos(c.psi), b = Math.sin(c.psi); return [(o.tx * a - o.tz * b) * c.v, (o.tz * a + o.tx * b) * c.v, c.yaw] };
function shove(c, dx, dz) { if (c.free) { c.x += dx; c.z += dz; locate(c) } else { at(c.p, c.d, o); c.p += dx * o.tx + dz * o.tz; c.d = clamp(c.d - dx * o.tz + dz * o.tx, -WALL + 1.1, WALL - 1.1); place(c) } }
function kick(c, v, jx, jz, ox, oz) { const dv = Math.hypot(jx, jz), dw = (-oz * jx + ox * jz) / GYR; if (!c.free && (dv > 3 || Math.abs(dw) > 1.1)) release(c); if (c.free) { c.vx += jx; c.vz += jz; c.w += dw }
  else { at(c.p, c.d, o); const nx = v[0] + jx, nz = v[1] + jz; c.v = Math.max(0, nx * o.tx + nz * o.tz); c.lat = -nx * o.tz + nz * o.tx; c.psi = clamp(Math.atan2(c.lat, Math.max(c.v, 6)), -.5, .5) }
  if (dv > .8) impact(c, -ox * c.dz + oz * c.dx, ox * c.dx + oz * c.dz, dv, ox, oz) }
function touchCars() { for (const c of cars) if (!c.free) place(c); for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) { const a = cars[i], b = cars[j], X = b.x - a.x, Z = b.z - a.z; if (X * X + Z * Z > 27 || Math.abs(a.y - b.y) > 1.3 || a.ghost > 0 || b.ghost > 0) continue; let bp = 0, bx, bz, nx, nz;
    for (const f of [-1.38, 0, 1.38]) for (const g of [-1.38, 0, 1.38]) { const ax = a.x + a.dx * f, az = a.z + a.dz * f, ex = b.x + b.dx * g - ax, ez = b.z + b.dz * g - az, l = Math.hypot(ex, ez) || 1e-3, pen = 1.94 - l; if (pen > bp) { bp = pen; nx = ex / l; nz = ez / l; bx = ax + ex / 2; bz = az + ez / 2 } } if (!bp) continue;
    const u = vel(a), v = vel(b), oax = bx - a.x, oaz = bz - a.z, obx = bx - b.x, obz = bz - b.z, wx = v[0] - v[2] * obz - u[0] + u[2] * oaz, wz = v[1] + v[2] * obx - u[1] - u[2] * oax, vn = wx * nx + wz * nz; shove(a, -nx * bp * .5, -nz * bp * .5); shove(b, nx * bp * .5, nz * bp * .5); if (vn >= 0) continue;
    const ra = -oaz * nx + oax * nz, rb = -obz * nx + obx * nz, J = -(1 + lerp(.3, .1, Math.min(1, -vn / 20))) * vn / (2 + (ra * ra + rb * rb) / GYR), tx = -nz, tz = nx, f = clamp(-(wx * tx + wz * tz) * .4, -.22 * J, .22 * J), jx = nx * J + tx * f, jz = nz * J + tz * f; if (b.me && hot(me) && !me.free && !a.free) { smash(a, -jx, -jz, oax, oaz, bx, bz); continue }
    kick(a, u, -jx, -jz, oax, oaz); kick(b, v, jx, jz, obx, obz) } }
const order = () => [...cars].sort((a, b) => a.done && b.done ? a.done - b.done : a.done ? -1 : b.done ? 1 : b.p - a.p);
function step(dt) {
  if (mode === 'race' && count > 0) { const c = Math.ceil(count); count -= dt; const n = Math.ceil(count); if (n !== c) { if (count <= 0) { beep(880, .5); $('msg').textContent = 'Go!'; setTimeout(() => { if (mode === 'race' && !me.done) $('msg').textContent = '' }, 900) } else { beep(440); $('msg').textContent = n } } if (count > 0) return }
  if (mode === 'race') clock += dt;
  for (const c of cars) { const lap = Math.floor(c.p / L); c.nitro = Math.max(0, c.nitro - dt); if (c.free) tumble(c, dt); else { c.me && mode === 'race' && !me.done && !window.__auto ? drive(c, dt) : ai(c, dt); collect(c) } vertical(c, dt);
    if (mode === 'race') { const l2 = Math.floor(c.p / L); if (l2 > lap && l2 >= 1 && l2 > (c.laps || 0)) { c.laps = l2; if (c.me && !c.done) { const t = clock - lapStart; lapStart = clock; if (!best || t < best) { best = t; store.set(bestKey(), best); toast('Best lap ' + fmt(t)) } else if (l2 === LAPS - 1) toast('Final lap') } if (l2 >= LAPS && !c.done) { c.done = clock; if (c.me) { $('msg').textContent = 'P' + (order().indexOf(me) + 1); c.boost = false; shock = 0; endT = 3.2 } } } } }
  touchCars(dt); if (endT > 0 && (endT -= dt) <= 0) finish() }
function collect(c) { const s = wrap(c.p); if (!c.air) for (const p of pads) { const g = s - p.s; if (g > 0 && g < 14 && Math.abs(c.d - p.d) < 2.2) { if (c.nitro < 1 && c.me && mode === 'race') { toast('Nitro pad'); beep(300, .35); beep(620, .5); fill(.1) } c.nitro = 1.7 } }
  if (c.me && mode === 'race') for (const b of bottles) if (!b.off && Math.abs(s - b.s) < 2.6 && Math.abs(c.d - b.d) < 1.7 && c.y - hgt(b.s) < 1.8) { b.off = 9; fill(.12); beep(760, .12); beep(1140, .2) } }
const fmt = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

/* ---------- per frame visuals ---------- */
let nitroFov = 0, camPos = null, camY = 0, camDir = new V3(), camV = new V3(), flashT = 6, spin = 2.4, spinV = 0; const tgt = new V3(), pv = new THREE.Matrix4(), old = new V3();
function visuals(dt) {
  for (const c of cars) { place(c); c.root.visible = (mode !== 'garage' || c.me) && !(c.ghost > 0 && c.ghost * 10 % 2 < 1); c.root.position.set(c.x, 0, c.z); c.root.rotation.y = Math.atan2(c.dx, c.dz); const e = 1 - Math.exp(-dt * 7); c.roll = lerp(c.roll, clamp(c.yaw * c.v * .0011, -.05, .05) + (c.drift || 0) * .03, e); c.pitch = lerp(c.pitch, c.brake ? .018 : hot(c) ? -.022 : -.006, e); const j = c.air ? 0 : c.v * .00006;
    c.tilt = lerp(c.tilt || 0, Math.atan2(c.air ? c.vy * .8 : c.gv, Math.max(c.v, 12)), 1 - Math.exp(-dt * (c.air ? 4 : 14))); c.rig.position.y = .5 + c.y + Math.abs(Math.sin(c.flip * .5)) * .5; c.rig.rotation.set(-c.tilt, 0, c.flip);
    const gy = hgt(c.p) + (ramp(c.p, c.d)?.[0] || 0), lift = clamp(1 - (c.y - gy) / 5, .15, 1); c.sh.position.y = gy + .03; c.sh.scale.setScalar(1 + (1 - lift) * .5); c.glow.position.y = gy + .035; c.sh.rotation.x = c.glow.rotation.x = c.air ? 0 : -c.tilt; c.glowM.opacity = (on.hdri ? .75 : .15) * lift; c.sh.visible = !inGap(c.p); c.glow.visible = c.cfg.glow !== '#000000' && c.sh.visible && on.coat;
    bounce(c, dt); c.body.rotation.set(c.pitch + c.tp, 0, c.roll + c.tr); c.body.position.y = (rnd() - .5) * j + Math.abs(c.tr) * .5 + Math.abs(c.tp) * .5;
    { const h = hot(c) && !c.free && mode !== 'garage'; for (const f of c.flames) { f.visible = h; if (h) { const k = shock > 0 && c.me ? 2.4 : c.nitro > 0 ? 1.9 : 1.3; f.scale.set(1 + k * .15, 1 + k * .15, k * (.6 + rnd() * .6)); f.material.color.copy(c.flameC).multiplyScalar(5) } } }
    if (on.fx && c.dmg > .4 && rnd() < dt * 26 * c.dmg) puff(c.x + c.dx * .9, .8 + c.y, c.z + c.dz * .9, c.dx * c.v * .5 + rnd() - .5, 2 + rnd() * 2, c.dz * c.v * .5 + rnd() - .5, 1.3 + rnd(), .8);
    c.wheels.forEach(([h, m], i) => { if (i < 2) h.rotation.y = -(c.drift ? -c.steer * .5 : c.steer * .28); m.rotation.x += Math.min(c.v / .35 * dt, 2.6) }); c.tailM.color.setRGB(...(on.hdri ? (c.brake ? [15, .5, .3] : [5, .1, .07]) : [1, .05, .04]));
    if (on.fx && c.v > 14 && dt > 0 && !c.air) { const wetK = !theme().rain ? .45 : on.wet && !inTunnel(c.p) ? 1 : .12, n = (c.me ? 3.2 : 5) * wetK * Math.min(1, dt * 60) * clamp(c.v / 60, .3, 1.2); let q = Math.floor(n + rnd()); if (Math.hypot(c.x - me.x, c.z - me.z) > 170) q = 0; while (q--) { const sd = rnd() < .5 ? -1 : 1, x = sd * (.75 + rnd() * .3), w = sd * (.6 + rnd() * 2.6), u = c.v * (c.me ? .3 : .38) * (.7 + rnd() * .6), f = -1.9 - rnd() * 1.4; puff(c.x + c.dx * f - c.dz * x, c.y + .1 + rnd() * .3, c.z + c.dz * f + c.dx * x, c.dx * u - c.dz * w, .8 + rnd() * (c.me ? 1.7 : 3.6), c.dz * u + c.dx * w, .5 + rnd() * .75, c.me ? .55 : .85) }
      if (c.v > 78 && rnd() < dt * (c.me ? 1.1 : .8)) spark(c, (rnd() - .5) * .9, 9) } }
  moveDebris(dt);
  bottles.forEach((b, i) => { b.off = Math.max(0, b.off - dt); tmp.position.set(b.x, b.y + Math.sin(now.value * 3 + i) * .12, b.z); tmp.rotation.set(.35, now.value * 2.5 + i, 0); tmp.scale.setScalar(b.off ? .001 : 1); tmp.updateMatrix(); bottleM.setMatrixAt(i, tmp.matrix) }); bottleM.instanceMatrix.needsUpdate = true;
  // street lights, and the tunnel lamps, light the bodywork as you pass under them
  const tn = inTunnel(me.p), gapL = tn ? 23 : LAMP, ph = Math.floor(wrap(me.p + 6) / gapL), fr = wrap(me.p + 6) / gapL - ph, pulse = Math.sin(fr * Math.PI) ** 2; lampL.forEach((l, i) => { at((ph + .5) * gapL, (i ? 1 : -1) * (tn ? 6 : 11), o); l.position.set(o.x, (tn ? 7 : 10) + hgt(me.p), o.z); l.color.set(tn ? 0xffd2a0 : 0xdfeaff); l.intensity = !on.hdri ? 0 : tn ? 60 + pulse * 130 : theme().pool && on.inst ? pulse * 420 : 0 }); if (mode === 'garage') lampL.forEach((l, i) => { l.position.set(me.x + (i ? 5 : -4), 5.5, me.z + (i ? -3 : 5)); l.intensity = on.hdri ? 210 : 0 });
  roadU.tun.value.forEach(() => 0); key.intensity = on.hdri ? theme().key[1] * (tn ? .12 : 1) : 2.2;
  // camera
  old.copy(camera.position); const v01 = me.v / 90;
  if (mode === 'menu' || mode === 'garage') { const gar = mode === 'garage'; if (gar) { spin += (spinV || (calm ? 0 : .22)) * dt; spinV *= Math.exp(-dt * 3); if (Math.abs(spinV) < .05) spinV = 0 } const a = gar ? spin : now.value * .16 + 2.6, r = gar ? (W < H ? 8.6 : 8.4) : 6.2 + Math.sin(now.value * .21) * 1.2, y = me.y; tgt.set(me.x, y + .62, me.z); camera.position.set(me.x + Math.cos(a) * me.dx * r - Math.sin(a) * me.dz * r, y + (gar ? 1.7 : 1.15 + .5 * Math.sin(now.value * .13)), me.z + Math.cos(a) * me.dz * r + Math.sin(a) * me.dx * r); camera.fov = W < H ? (gar ? 58 : 74) : gar ? 42 : 50; camera.up.set(0, 1, 0); camera.lookAt(tgt); if (W < H) camera.translateY(gar ? -1.75 : -.9); else { camera.translateY(gar ? -.1 : -.35); camera.translateX(gar ? Math.min(400 / W, .46) * r * .384 * W / H : -2.1) } camera.position.y = Math.max(camera.position.y, y + .3) }
  else { at(me.p + 9, me.d * .4, o); let hx = me.dx, hz = me.dz; if (me.free) { const q = Math.hypot(me.vx, me.vz); hx = q > 5 ? me.vx / q : o.tx; hz = q > 5 ? me.vz / q : o.tz } if (me.drift) { hx = lerp(hx, o.tx, .5); hz = lerp(hz, o.tz, .5) } const mx = hx * .55 + o.tx * .45, mz = hz * .55 + o.tz * .45; if (!camPos) { camPos = 1; camDir.set(me.dx, 0, me.dz); camY = me.y } camDir.lerp(tgt.set(mx, 0, mz), 1 - Math.exp(-dt * 7)).normalize(); camY = lerp(camY, me.y, 1 - Math.exp(-dt * (me.air ? 5 : 11)));
    const [bk, up, ah, ly] = [[5.7 - v01 * .4, 1.95, 9, .7], [8.4, 3.2, 9, .6], [-.35, 1.18, 14, .95]][camMode]; const sh = calm ? 0 : shake * .12 + v01 * v01 * .008; camera.position.set(me.x - camDir.x * bk + (rnd() - .5) * sh, Math.max(camY + up, hgt(me.p - bk) + .9) + (rnd() - .5) * sh, me.z - camDir.z * bk + (rnd() - .5) * sh); if (camMode === 2) { camera.position.x = me.x + me.dx * .9; camera.position.z = me.z + me.dz * .9; camera.position.y = me.y + 1.18 }
    tgt.set(me.x + camDir.x * ah, lerp(camY, me.y, .6) + ly + (me.air ? clamp(me.vy * .06, -.5, .3) : 0) + me.gv * .06, me.z + camDir.z * ah); camera.fov = (W < H ? 72 : 60) + v01 * 14 + (nitroFov = lerp(nitroFov, shock > 0 ? 16 : me.nitro > 0 ? 11 : me.boost ? 7 : 0, 1 - Math.exp(-dt * 6))); camera.up.set(0, 1, 0); camera.lookAt(tgt); if (!calm) camera.rotateZ(clamp(-(me.free ? 0 : me.yaw) * .022, -.035, .035)) }
  shake *= Math.exp(-dt * 6); camera.updateProjectionMatrix(); camera.updateMatrixWorld(); if (dt > 0) camV.subVectors(camera.position, old).divideScalar(dt); if (camV.length() > 140) camV.setScalar(0); rainU.cv.value.copy(camV); sky.position.copy(camera.position); rain.visible = on.fx && !!theme().rain && !inTunnel(me.p - 4, -3);
  if (!calm && on.hdri && TRACKS[trackId].theme === 'storm') { flashT -= dt; if (flashT < 0) { flashT = 11 + rnd() * 14; skyU.flash.value = .8 } } skyU.flash.value *= Math.exp(-dt * 3.2); outU.sp.value = v01 }
const FLIP = new THREE.Matrix4().makeScale(-1, 1, 1), DOWN = new THREE.Matrix4().makeScale(1, -1, 1); let fresh = true;
function draw(dt) {
  if (on.wet || water.visible) { // same view from under the road; x is flipped to keep face winding
    mirror.matrixWorld.multiplyMatrices(DOWN, camera.matrixWorld); mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert(); mirror.projectionMatrix.multiplyMatrices(FLIP, camera.projectionMatrix); mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert(); const wv = water.visible; road.visible = water.visible = ground.visible = false; renderer.setRenderTarget(refRT); renderer.render(scene, mirror); road.visible = ground.visible = true; water.visible = wv }
  renderer.setRenderTarget(rtA); renderer.render(scene, camera);
  pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); blurU.inv.value.copy(pv).invert(); if (fresh) { blurU.prev.value.copy(pv); fresh = false } cars.forEach((c, i) => { blurU.car.value[i].set(...c.now); blurU.old.value[i].set(...c.was); c.was = [...c.now] });
  blurU.amt.value = on.blur && dt > 0 ? .6 / Math.max(.5, dt * 60) : 0; pass(blurM, rtB); blurU.prev.value.copy(pv);
  if (on.hdri) bloom.render(renderer, null, rtB, 0, false); pass(outM, null) }

/* ---------- HUD, menus and garage ---------- */
const map = $('map'); let dots, hudT = 0;
function drawMap() { const xs = pts.map(p => p.x), zs = pts.map(p => p.z), a = Math.min(...xs) - 30, b = Math.min(...zs) - 30; map.setAttribute('viewBox', `${a} ${b} ${Math.max(...xs) - a + 30} ${Math.max(...zs) - b + 30}`); const seg = (f, t) => { let d = ''; for (let s = f; s <= t; s += 14) { at(s, 0, o); d += (d ? 'L' : 'M') + o.x.toFixed(0) + ' ' + o.z.toFixed(0) } return d }, d = seg(0, L) + 'Z', P = (d, c, w) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round"/>`;
  map.innerHTML = P(d, '#000a', 36) + P(d, '#fff', 14) + bridges.map(b => P(seg(b.a, b.b), '#ffb12e', 20)).join('') + tunnels.map(t => P(seg(t.a, t.b), '#7d8596', 20)).join('') + cars.map(c => `<circle r="${c.me ? 30 : 20}" fill="${c.me ? '#ff5a1c' : c.cfg.paint}" stroke="#000" stroke-width="7"/>`).join(''); dots = map.querySelectorAll('circle') }
drawMap();
function hud(dt) { if ((hudT += dt) < .06) return; hudT = 0; const r = order().indexOf(me) + 1; $('pos').firstChild.data = 'P' + r; $('pos').style.color = r <= 3 ? 'var(--y)' : ''; $('kmh').firstChild.data = Math.round(me.v * 3.6); $('lap').textContent = `Lap ${clamp(Math.floor(me.p / L) + 1, 1, LAPS)}/${LAPS}`; $('time').textContent = fmt(me.done || clock); $('best').textContent = best ? 'Best ' + fmt(best) : ''; $('bat').style.transform = `scaleX(${charge.toFixed(3)})`; $('bat').style.background = shock > 0 ? '#c07bff' : charge > .985 ? '#fff' : ''; $('state').textContent = me.drift ? 'Drifting' : me.tow ? 'Slipstream' : charge > .985 ? 'Shockwave ready' : ''; cars.forEach((c, i) => { dots[i].setAttribute('cx', c.x.toFixed(0)); dots[i].setAttribute('cy', c.z.toFixed(0)) }) }
const group = (id, names, get, set) => { $(id).innerHTML = names.map((t, i) => `<button id="${id}-${i}" data-i="${i}">${t}</button>`).join(''); const show = () => $(id).querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', i === get())); $(id).onclick = e => { const i = e.target.dataset?.i; if (i !== undefined) { set(+i); show() } }; show(); return show };
$('ups').innerHTML = UP.map(([k, t], i) => `<button data-u="${k}" id="up-${k}">${i + 1} ${t}</button>`).join(''); $('ups').onclick = e => { const k = e.target.dataset?.u; if (k) { on[k] = !on[k]; look() } };
function parade() { grid(); cars.forEach((c, i) => { c.p = 20 + (7 - i) * 11; c.v = 60 }); me.p = 60; fresh = true }
group('trk', TRACKS.map(t => t.name), () => trackId, i => { if (i === trackId || mode !== 'menu') return; trackId = i; store.set('track3', i); layTrack(); buildWorld(); best = store.get(bestKey(), 0); drawMap(); parade(); look(); home() });
group('diff', PACE.map(p => p[0] + ' rivals'), () => pace, i => { pace = i; store.set('pace', i) });
$('snd').setAttribute('aria-pressed', snd); $('snd').onclick = () => { snd = !snd; store.set('sound', snd); $('snd').setAttribute('aria-pressed', snd); if (snd) audio() };
const show = id => ['menu', 'garage', 'hud'].forEach(k => $(k).hidden = k !== id), letGo = () => { for (const k in keys) keys[k] = false; document.activeElement?.blur() };
function start() { letGo(); audio(); grid(); cars.forEach(c => c.laps = 0); mode = 'race'; count = 3.6; shake = 0; fresh = true; $('msg').textContent = ''; show('hud'); $('pad').hidden = !touch }
function menu(title, text, go) { letGo(); $('title').textContent = title; $('sub').textContent = text; $('go').textContent = go; const p = go === 'Resume'; $('restart').hidden = !p; $('trk').hidden = $('diff').hidden = $('gar').hidden = p; show('menu') }
const home = () => { $('res').hidden = true; menu('Stormline', TRACKS[trackId].text, 'Start race') };
function pause() { if (mode !== 'race') return; mode = 'pause'; $('res').hidden = true; menu('Paused', 'Open Graphics to compare the look with each upgrade on or off.', 'Resume') }
function resume() { mode = 'race'; audio(); letGo(); show('hud') }
function finish() { const r = order(), n = r.indexOf(me) + 1; $('res').innerHTML = r.map((c, i) => `<li class="${c.me ? 'me' : ''}"><span>${i + 1}</span><span>${c.name}</span><span>${c.done ? fmt(c.done) : 'racing'}</span></li>`).join(''); $('res').hidden = false; mode = 'menu'; menu(n === 1 ? 'You won' : `You finished P${n}`, `${tally.ko} knockdown${tally.ko === 1 ? '' : 's'}, ${tally.air.toFixed(1)} s in the air, ${tally.roll} barrel roll${tally.roll === 1 ? '' : 's'}, ${tally.drift.toFixed(1)} s drifting. Your fastest lap here is ${fmt(best)}.`, 'Race again') }
$('go').onclick = () => mode === 'pause' ? resume() : start(); $('restart').onclick = start; $('pauseb').onclick = pause;
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); if (AC) AC.suspend() } else AC?.resume() });
// garage
const cfg = me.cfg, redo = () => { repair(me); dress(me, cfg); store.set('car', cfg); look(); stats() };
function stats() { const s = me.stat; $('stats').innerHTML = [['Top speed', (s.top - .9) / .22], ['Acceleration', (s.acc - .85) / .32], ['Handling', (s.grip - .84) / .38], ['Nitro', (s.nitro - .85) / .32]].map(([t, v]) => `<div><span>${t}</span><i><b style="width:${clamp(v * 100, 6, 100).toFixed(0)}%"></b></i></div>`).join(''); $('about').textContent = BODY[cfg.body].text }
const RESETS = [group('g-body', BODY.map(b => b.name), () => cfg.body, i => { cfg.body = i; redo() }), group('g-tune', tune.map(t => t[0]), () => cfg.tune, i => { cfg.tune = i; redo() }), ...Object.entries(OPT).map(([k, v]) => group('g-' + k, v, () => cfg[k], i => { cfg[k] = i; redo() })),
  ...Object.entries(SW).map(([k, v]) => { const el = $('g-' + k); el.innerHTML = v.map(c => `<button data-c="${c}" style="--c:${c}" aria-label="${c === '#000000' && k === 'glow' ? 'Off' : 'Colour ' + c}" class="${c === '#000000' && k === 'glow' ? 'none' : ''}"></button>`).join('') + (k === 'glow' ? '' : `<label class="pick" title="Any colour"><input type="color" id="pick-${k}" aria-label="Any ${k} colour"></label>`); const sync = () => { el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === cfg[k])); const p = $('pick-' + k); if (p) p.value = cfg[k] }; el.onclick = e => { const c = e.target.dataset?.c; if (c) { cfg[k] = c; redo(); sync() } }; el.oninput = e => { if (e.target.type === 'color') { cfg[k] = e.target.value; redo(); sync() } }; sync(); return sync })]; stats();
$('gar').onclick = () => { parade(); sB.array.fill(-99); sB.needsUpdate = true; mode = 'garage'; me.v = 0; me.p = 45; me.d = 0; me.steer = .5; me.psi = me.slide = 0; spin = 2.45; fresh = true; show('garage') };
$('done').onclick = () => { mode = 'menu'; parade(); home() };
$('rand').onclick = () => { const R = n => Math.floor(Math.random() * n); cfg.body = R(4); for (const k in OPT) cfg[k] = R(OPT[k].length); for (const k in SW) cfg[k] = SW[k][R(SW[k].length)]; redo(); RESETS.forEach(f => f()) };
{ let x0 = null; $('c').onpointerdown = e => { x0 = e.clientX }; addEventListener('pointermove', e => { if (x0 !== null && mode === 'garage') { const d = e.clientX - x0; x0 = e.clientX; spin += d * .008; spinV = d * .25 } }); addEventListener('pointerup', () => x0 = null) }

/* ---------- loop ---------- */
let last = 0, slow = 0, quick = 0, manual = false;
function tick(dt, simOnly) { now.value += dt; roadU.time.value = now.value; if (dt > 0) { const n = Math.ceil(dt / .009); if (mode !== 'garage') for (let i = 0; i < n; i++) step(dt / n) } visuals(dt); if (simOnly) return; draw(dt); if (mode === 'race') hud(dt); hum() }
function frame(t) { if (manual) return; requestAnimationFrame(frame); const raw = (t - last) / 1000; last = t; if (!(raw > 0)) return; const dt = Math.min(raw, .05); tick(mode === 'pause' ? 0 : dt);
  if (raw < .3 && t > 3000) { slow = raw > .0215 ? slow + raw : Math.max(0, slow - raw * .5); quick = raw < .0125 ? quick + raw : 0; if (slow > 1 && scale > .55) { scale = Math.max(.55, scale * .82); slow = 0; size(); fresh = true } } }
parade(); look(); home();
window.__game = { tick, cars, me, on, look, start, get L() { return L }, keys, get prof() { return prof }, get K() { return K }, get pads() { return pads }, get feat() { return { bridges, tunnels, kickers, pads, bottles } }, get tally() { return tally }, get charge() { return charge }, set charge(v) { charge = v }, hgt, cfg, redo, home: () => { mode = 'menu'; home() }, setManual: v => manual = v, get mode() { return mode }, get clock() { return clock }, get scale() { return scale }, order, info: renderer.info };
$('go').disabled = $('gar').disabled = false;
if (!location.hash.includes('manual')) requestAnimationFrame(frame); else manual = true;
