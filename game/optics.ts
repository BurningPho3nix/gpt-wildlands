import * as T from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

// Reuse the main view's depth. No second geometry pass, and the mirror
// stays in linear light until it is composited into the main scene.
export function alpineOptics(
  renderer: T.WebGLRenderer,
  sun: T.Vector3,
  cinematic = false,
) {
  const rays = cinematic ? 48 : 28;
  const samples = cinematic ? 32 : 16;
  const downsample = cinematic ? 2 : 4;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const hdr =
    renderer.extensions.has("EXT_color_buffer_float") &&
    gl
      .getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)
      .includes(4);
  const target = new T.WebGLRenderTarget(1, 1, {
    type: hdr ? T.HalfFloatType : T.UnsignedByteType,
    colorSpace: hdr ? T.LinearSRGBColorSpace : T.SRGBColorSpace,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
    samples: 4,
  });
  const scatter = new T.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const size = new T.Vector2();
  const projection = new T.Vector2();
  const clip = new T.Vector2();
  const light = new T.Vector3();
  const uniforms = {
    picture: { value: target.texture },
    depth: { value: target.depthTexture },
    size: { value: size },
    focal: { value: projection },
    clip: { value: clip },
    light: { value: light },
  };
  const screen = {
    depthWrite: false,
    defines: cinematic ? { CINEMATIC: 1 } : {},
    depthTest: false,
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord = uv;
        gl_Position = vec4(position.xy,0.,1.);
      }`,
  };
  const common = `
    varying vec2 coord;
    uniform sampler2D picture, depth;
    uniform vec2 size, focal, clip;
    uniform vec3 light;
    float distanceAt(vec2 p) {
      return clip.x / (1. - texture2D(depth,p).r * clip.y);
    }
    float noise() {
      return fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
    }
  `;
  // Trace the unobstructed sky towards the sun at reduced resolution.
  // Bright cloud edges and sunlit snow also supply a soft highlight glow.
  const air = new T.ShaderMaterial({
    ...screen,
    uniforms,
    fragmentShader:
      common +
      `
      void main() {
        vec2 delta = light.xy - coord;
        float amount = light.z * (1.-smoothstep(.15,.83,length(delta)));
        float shaft = 0.;
        if (amount > 0.) {
          vec2 stepUV = delta * (.48/${rays}.);
          vec2 p = coord + stepUV * noise();
          for(int i=0; i<${rays}; i++, p+=stepUV) {
            if (any(lessThan(p,vec2(0.))) || any(greaterThan(p,vec2(1.)))) break;
            float sky = smoothstep(450.,2000.,distanceAt(p));
            shaft += sky * min(texture2D(picture,p).r,1.);
          }
        }
        vec3 glow = vec3(0.);
        for(int i=-1; i<=1; i++) for(int j=-1; j<=1; j++) {
          vec3 c = texture2D(picture,coord+vec2(float(i),float(j))*2./size).rgb;
          glow += max(min(c,vec3(3.))-vec3(.69),vec3(0.));
        }
        gl_FragColor = vec4(glow/9.,shaft*amount/${rays}.);
      }`,
  });
  const finish = new T.ShaderMaterial({
    ...screen,
    uniforms: { ...uniforms, scatter: { value: scatter.texture } },
    fragmentShader:
      common +
      `
      uniform sampler2D scatter;
      vec3 point(vec2 p) {
        return vec3((p*2.-1.)/focal,-1.)*distanceAt(p);
      }
      // Use the shallower depth discontinuity on each axis at silhouettes.
      vec3 slope(vec3 origin,vec2 d) {
        vec3 a = point(coord+d)-origin, b = origin-point(coord-d);
        return abs(a.z)<abs(b.z) ? a : b;
      }
      float occlusion() {
        vec3 origin = point(coord);
        float z = -origin.z;
        if (z>68.) return 0.;
        vec2 pixel = 1./size;
        vec3 n = normalize(cross(slope(origin,vec2(pixel.x,0.)), slope(origin,vec2(0.,pixel.y))));
        float scale = .5 * size.y * focal.y / z;
        float radius = min(58., .65 * scale);
        #ifdef CINEMATIC
          float broad = min(115., 1.65 * scale);
        #endif
        float angle = noise() * 6.283185;
        vec2 dir = vec2(cos(angle),sin(angle));
        float shade = 0.;
        for(int i=0; i<${samples}; i++) {
          float t=(float(i)+.5)/${samples}.;
          #ifdef CINEMATIC
            // Alternate fine contact shadows and softer occlusion under canopies.
            bool wide = i % 2 == 0;
            float radiusPx=wide ? broad : radius;
            vec3 v=point(coord + round(dir * (2.+radiusPx*t*t))*pixel)-origin;
          #else
            vec3 v=point(coord + round(dir * (2.+radius*t*t))*pixel)-origin;
          #endif
          float d2=max(dot(v,v),.000001);
          #ifdef CINEMATIC
            shade += max(0.,dot(n,v)*inversesqrt(d2)-.06)*(1.-smoothstep(.012,wide ? 2.8 : .49,d2));
          #else
            shade += max(0.,dot(n,v)*inversesqrt(d2)-.075)*(1.-smoothstep(.012,.49,d2));
          #endif
          dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
        }
        return min(.53,shade*${cinematic ? 0.056 : 0.091})*(1.-smoothstep(27.,68.,z));
      }
      void main() {
        vec3 rgb = texture2D(picture,coord).rgb;
        vec4 fog = texture2D(scatter,coord)*.2;
        for(int i=0; i<8; i++) {
          float a=float(i)*2.39996;
          fog+=texture2D(scatter,coord+vec2(cos(a),sin(a))*(5.+2.*float(i))/size)*.1;
        }
        rgb *= 1.-occlusion();
        rgb += .125*fog.rgb + vec3(1.,.72,.39)*fog.a*.24;
        // Hold midtones, roll bright surfaces off gradually and keep a little
        // cool skylight in the deepest shadows.
        #ifdef CINEMATIC
          // Compress highlights by luminance to preserve the hue of blue
          // snow shadows. Keep a little more contrast in the midtones.
          rgb = max(vec3(0.),rgb*1.075);
          float luma = dot(rgb,vec3(.2126,.7152,.0722));
          float peak = max(luma-.46,0.);
          rgb *= (min(luma,.46)+peak/(1.+peak/.63))/max(luma,.00001);
          rgb *= mix(vec3(.94,.97,1.02),vec3(1.035,1.,.96),smoothstep(.05,.75,luma));
        #else
        rgb = max(vec3(0.),rgb*1.14);
        vec3 shoulder = max(rgb-.48,0.);
        rgb = min(rgb,vec3(.48)) + shoulder / (1.+shoulder/.57);
        #endif
        rgb += vec3(.002,.003,.005);
        gl_FragColor = vec4(rgb,1.);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (noise()-.5)/255.;
      }`,
  });
  const quad = new FullScreenQuad(air);
  return {
    render(scene: T.Scene, camera: T.PerspectiveCamera) {
      renderer.getDrawingBufferSize(size);
      target.setSize(size.x, size.y);
      scatter.setSize(
        Math.ceil(size.x / downsample),
        Math.ceil(size.y / downsample),
      );
      clip.set(camera.near, 1 - camera.near / camera.far);
      projection.set(
        camera.projectionMatrix.elements[0],
        camera.projectionMatrix.elements[5],
      );
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      light.copy(sun).transformDirection(camera.matrixWorldInverse);
      const forward = Math.max(0.001, -light.z);
      light.set(
        0.5 + (0.5 * projection.x * light.x) / forward,
        0.5 + (0.5 * projection.y * light.y) / forward,
        T.MathUtils.smoothstep(forward, 0.4, 0.82),
      );
      renderer.setRenderTarget(scatter);
      quad.material = air;
      quad.render(renderer);
      renderer.setRenderTarget(null);
      quad.material = finish;
      quad.render(renderer);
    },
    dispose() {
      quad.dispose();
      air.dispose();
      finish.dispose();
      target.dispose();
      scatter.dispose();
    },
  };
}
