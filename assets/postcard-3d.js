/* RL-Align 404: the community postcard as a card you can pick up and turn over.
 * Rendered locally with WebGL. No remote scripts, models, or runtime dependencies.
 */
'use strict';

(() => {
  const figure = document.querySelector('.postcard-3d');
  const stage = figure?.querySelector('.postcard-stage');
  const canvas = figure?.querySelector('canvas');
  const flipButton = figure?.querySelector('.postcard-flip');
  const hint = figure?.querySelector('.postcard-hint');
  const status = figure?.querySelector('[role="status"]');
  const image = name => figure.querySelector(`[data-texture="${name}"]`);
  if (!stage || !canvas || !flipButton || !hint || !status) return;

  // Half extents in scene units: a 148 × 105 mm card with a little thickness.
  const HALF_WIDTH = 1.48, HALF_HEIGHT = 1.05, HALF_DEPTH = 0.016, CORNER = 0.035;
  const CAMERA = 10;
  // The canvas is larger than the stage, so a turning card is never clipped.
  const OVERSCAN = 1.36;
  const REST_YAW = -0.24, REST_PITCH = 0.1, ROLL = -0.035;
  const DRAG_THRESHOLD = 6;

  const vertexSource = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;
    attribute vec2 aUv;
    uniform mat3 uRotation;
    uniform mat4 uProjection;
    varying vec3 vPosition;
    varying vec3 vNormal;
    varying vec2 vUv;
    void main() {
      vPosition = uRotation * aPosition;
      vNormal = uRotation * aNormal;
      vUv = aUv;
      gl_Position = uProjection * vec4(vPosition - vec3(0.0, 0.0, ${CAMERA.toFixed(1)}), 1.0);
    }
  `;

  const fragmentSource = `
    precision highp float;
    varying vec3 vPosition;
    varying vec3 vNormal;
    varying vec2 vUv;
    uniform mat3 uRotation;
    uniform sampler2D uArt;
    uniform sampler2D uRelief;
    uniform float uSide; // 1 front, -1 back, 0 paper edge
    uniform float uWeave;

    // The same rectangular studio lights as the homepage infinity symbol.
    float softbox(vec3 ray, vec3 direction, vec2 size, float feather) {
      vec3 facing = normalize(direction);
      vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), facing));
      vec3 up = cross(facing, right);
      float forward = dot(ray, facing);
      vec2 point = abs(vec2(dot(ray, right), dot(ray, up))) / max(forward, 0.001);
      vec2 falloff = point / (size + feather);
      return exp(-2.0 * dot(falloff, falloff)) * step(0.0, forward);
    }

    vec3 environment(vec3 ray) {
      vec3 light = vec3(1.00, 0.98, 0.95) * softbox(ray, vec3(-0.75, 0.95, 1.2), vec2(0.70, 0.16), 0.14);
      light += vec3(0.80, 0.92, 1.10) * softbox(ray, vec3(1.15, 0.35, 1.0), vec2(0.10, 0.85), 0.12);
      light += vec3(0.30, 0.62, 1.10) * softbox(ray, vec3(-1.3, -0.4, 0.6), vec2(0.14, 0.90), 0.13);
      light += vec3(0.95, 0.46, 0.24) * softbox(ray, vec3(0.5, -1.2, 0.8), vec2(0.70, 0.14), 0.15);
      return light;
    }

    void main() {
      vec3 view = normalize(vec3(0.0, 0.0, ${CAMERA.toFixed(1)}) - vPosition);
      vec3 normal = normalize(vNormal);
      vec3 key = normalize(vec3(-0.45, 0.7, 1.0));
      if (uSide == 0.0) {
        float light = 0.16 + 0.55 * max(0.0, dot(normal, key));
        gl_FragColor = vec4(vec3(0.86, 0.85, 0.88) * light + 0.25 * environment(reflect(-view, normal)), 1.0);
        return;
      }

      // Relief is three stacked greyscale maps: normal x, normal y, varnish.
      vec2 cell = vec2(vUv.x, clamp(vUv.y, 0.002, 0.998) / 3.0);
      vec2 slope = vec2(texture2D(uRelief, cell).r, texture2D(uRelief, cell + vec2(0.0, 1.0 / 3.0)).r) * 2.0 - 1.0;
      float varnish = texture2D(uRelief, cell + vec2(0.0, 2.0 / 3.0)).r;
      slope *= step(0.012, abs(slope)) * 1.15;

      // The uncoated stock has a fine linen texture; the varnish fills it in.
      vec2 thread = vUv * vec2(170.0, 120.0) * 6.2831853;
      vec2 linen = vec2(cos(thread.x) * (0.6 + 0.4 * sin(thread.y * 0.5)), sin(thread.y)) * 0.10 * uWeave * (1.0 - varnish);
      vec2 bend = slope + linen;
      normal = normalize(normal + uRotation * vec3(bend.x * uSide, bend.y, 0.0));

      vec3 art = texture2D(uArt, vUv).rgb;
      vec3 light = environment(reflect(-view, normal));
      float fresnel = pow(1.0 - max(0.0, dot(normal, view)), 4.0);
      float diffuse = max(0.0, dot(normal, key));
      vec3 color = art * (0.70 + 0.38 * diffuse);
      color += light * mix(0.13, 0.62, varnish) * (1.0 + 1.5 * fresnel);
      color += vec3(0.10, 0.11, 0.15) * fresnel;
      // A hairline of light keeps the black card readable on a black page.
      vec2 border = min(vUv, 1.0 - vUv) * vec2(${(2 * HALF_WIDTH).toFixed(2)}, ${(2 * HALF_HEIGHT).toFixed(2)});
      color += vec3(0.16, 0.16, 0.19) * (1.0 - smoothstep(0.0, 0.012, min(border.x, border.y)));
      gl_FragColor = vec4(min(color, vec3(1.0)), 1.0);
    }
  `;

  function outline() {
    const points = [];
    const steps = 6;
    for (const [x, y, start] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) {
      for (let i = 0; i <= steps; i++) {
        const angle = (start + i / steps) * Math.PI / 2;
        points.push({
          x: x * (HALF_WIDTH - CORNER) + CORNER * Math.cos(angle),
          y: y * (HALF_HEIGHT - CORNER) + CORNER * Math.sin(angle),
          nx: Math.cos(angle), ny: Math.sin(angle)
        });
      }
    }
    return points;
  }

  // Interleaved position, normal, uv. Ranges: front face, back face, paper edge.
  function createMesh() {
    const data = [];
    const points = outline();
    const ranges = [];
    const face = side => {
      const start = data.length / 8;
      // Mirroring u on the back keeps its lettering the right way round.
      const vertex = p => data.push(p.x, p.y, side * HALF_DEPTH, 0, 0, side, 0.5 + side * p.x / (2 * HALF_WIDTH), 0.5 - p.y / (2 * HALF_HEIGHT));
      points.forEach((point, i) => {
        const next = points[(i + 1) % points.length];
        vertex({ x: 0, y: 0 });
        if (side > 0) { vertex(point); vertex(next); } else { vertex(next); vertex(point); }
      });
      ranges.push([start, data.length / 8 - start]);
    };
    face(1);
    face(-1);
    const start = data.length / 8;
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      const vertex = (p, z) => data.push(p.x, p.y, z * HALF_DEPTH, p.nx, p.ny, 0, 0, 0);
      vertex(a, -1); vertex(b, -1); vertex(b, 1);
      vertex(a, -1); vertex(b, 1); vertex(a, 1);
    });
    ranges.push([start, data.length / 8 - start]);
    return { data: new Float32Array(data), ranges };
  }

  // Column-major Rz(ROLL) · Rx(pitch) · Ry(yaw).
  function rotation(yaw, pitch) {
    const cx = Math.cos(pitch), sx = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw), cz = Math.cos(ROLL), sz = Math.sin(ROLL);
    return new Float32Array([
      cz * cy - sz * sx * sy, sz * cy + cz * sx * sy, -cx * sy,
      -sz * cx, cz * cx, sx,
      cz * sy + sz * sx * cy, sz * sy - cz * sx * cy, cx * cy
    ]);
  }

  function createRenderer(gl) {
    const resources = [];
    const keep = (item, remove) => { resources.push(() => gl[remove](item)); return item; };
    const dispose = () => resources.reverse().forEach(remove => remove());
    function shader(kind, source) {
      const item = keep(gl.createShader(kind), 'deleteShader');
      gl.shaderSource(item, source);
      gl.compileShader(item);
      if (!gl.getShaderParameter(item, gl.COMPILE_STATUS)) throw new Error('The postcard shader could not be compiled.');
      return item;
    }
    const mipmaps = 'WebGL2RenderingContext' in window && gl instanceof WebGL2RenderingContext;
    const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
    function texture(name) {
      const item = keep(gl.createTexture(), 'deleteTexture');
      gl.bindTexture(gl.TEXTURE_2D, item);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image(name));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      if (mipmaps) gl.generateMipmap(gl.TEXTURE_2D);
      if (anisotropy) gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      return item;
    }
    try {
      const program = keep(gl.createProgram(), 'deleteProgram');
      const highPrecision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)?.precision;
      gl.attachShader(program, shader(gl.VERTEX_SHADER, vertexSource));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, highPrecision ? fragmentSource : fragmentSource.replace('highp', 'mediump')));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('The postcard shader could not be linked.');
      gl.useProgram(program);

      const mesh = createMesh();
      gl.bindBuffer(gl.ARRAY_BUFFER, keep(gl.createBuffer(), 'deleteBuffer'));
      gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
      for (const [name, size, offset] of [['aPosition', 3, 0], ['aNormal', 3, 12], ['aUv', 2, 24]]) {
        const attribute = gl.getAttribLocation(program, name);
        gl.enableVertexAttribArray(attribute);
        gl.vertexAttribPointer(attribute, size, gl.FLOAT, false, 32, offset);
      }
      const uniform = Object.fromEntries(['uRotation', 'uProjection', 'uArt', 'uRelief', 'uSide', 'uWeave'].map(name => [name, gl.getUniformLocation(program, name)]));
      const sides = [['front', 1], ['back', -1]].map(([name, side]) => ({ side, art: texture(name), relief: texture(`${name}-relief`) }));
      gl.uniform1i(uniform.uArt, 0);
      gl.uniform1i(uniform.uRelief, 1);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.clearColor(0, 0, 0, 0);
      return {
        dispose,
        draw(yaw, pitch) {
          const bounds = canvas.getBoundingClientRect();
          if (!bounds.width || !bounds.height || gl.isContextLost()) return;
          const scale = Math.min(window.devicePixelRatio || 1, 2, 1900 / bounds.width);
          const width = Math.max(1, Math.round(bounds.width * scale));
          const height = Math.max(1, Math.round(bounds.height * scale));
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
          }
          gl.viewport(0, 0, width, height);
          const f = CAMERA / (HALF_HEIGHT * OVERSCAN * 1.05), near = 1, far = 20;
          gl.uniformMatrix4fv(uniform.uProjection, false, new Float32Array([
            f / (width / height), 0, 0, 0, 0, f, 0, 0,
            0, 0, (far + near) / (near - far), -1,
            0, 0, 2 * far * near / (near - far), 0
          ]));
          gl.uniformMatrix3fv(uniform.uRotation, false, rotation(yaw, pitch));
          // Fade the linen out before its threads get finer than the pixel grid.
          const threadPixels = width / OVERSCAN / 170 * Math.abs(Math.cos(yaw));
          gl.uniform1f(uniform.uWeave, Math.min(1, Math.max(0, (threadPixels - 2.2) / 2.5)));
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          sides.forEach(({ side, art, relief }, i) => {
            gl.uniform1f(uniform.uSide, side);
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, relief);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, art);
            gl.drawArrays(gl.TRIANGLES, ...mesh.ranges[i]);
          });
          gl.uniform1f(uniform.uSide, 0);
          gl.drawArrays(gl.TRIANGLES, ...mesh.ranges[2]);
        }
      };
    } catch (error) {
      dispose();
      throw error;
    }
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let renderer = null;
  let frame = 0;
  let lastFrame = null;
  let inView = true;
  // Even half turns show the front, odd half turns the back.
  let halfTurns = 0;
  let yaw = REST_YAW, pitch = REST_PITCH, yawSpeed = 0, pitchSpeed = 0;
  let turnOffset = 0, tiltOffset = 0;
  let hoverX = 0, hoverY = 0;
  let drag = null;

  const showsBack = () => Math.abs(halfTurns % 2) === 1;
  const targetYaw = () => halfTurns * Math.PI + REST_YAW + turnOffset + hoverX * 0.34;
  const targetPitch = () => REST_PITCH + tiltOffset + hoverY * 0.26;

  function describe(announce) {
    const back = showsBack();
    figure.dataset.side = back ? 'back' : 'front';
    if (announce) status.textContent = back ? 'Showing the back of the postcard.' : 'Showing the front of the postcard.';
    if (!renderer) {
      image('front').hidden = back;
      image('back').hidden = !back;
    }
  }

  function tick(now) {
    frame = 0;
    if (!renderer || !inView || document.hidden) { lastFrame = null; return; }
    const elapsed = Math.min((now - (lastFrame ?? now - 16)) / 1000, 0.05);
    lastFrame = now;
    let moving = Boolean(drag);
    if (!drag) {
      // A damped spring carries the release speed, then settles on a face.
      const steps = Math.max(1, Math.ceil(elapsed / 0.008));
      const dt = elapsed / steps;
      for (let i = 0; i < steps; i++) {
        yawSpeed += ((targetYaw() - yaw) * 26 - yawSpeed * 7.2) * dt;
        pitchSpeed += ((targetPitch() - pitch) * 26 - pitchSpeed * 7.2) * dt;
        yaw += yawSpeed * dt;
        pitch += pitchSpeed * dt;
      }
      moving = Math.abs(targetYaw() - yaw) + Math.abs(targetPitch() - pitch) > 0.0006 || Math.abs(yawSpeed) + Math.abs(pitchSpeed) > 0.002;
      if (!moving) { yaw = targetYaw(); pitch = targetPitch(); yawSpeed = pitchSpeed = 0; }
    }
    renderer.draw(yaw, pitch);
    // Nothing is drawn while the card is at rest.
    if (moving) frame = requestAnimationFrame(tick);
    else lastFrame = null;
  }
  function wake() {
    if (!renderer) return;
    if (reducedMotion.matches && !drag) {
      yaw = targetYaw();
      pitch = targetPitch();
      yawSpeed = pitchSpeed = 0;
    }
    if (!frame) frame = requestAnimationFrame(tick);
  }

  function flip() {
    halfTurns += 1;
    turnOffset = tiltOffset = 0;
    describe(true);
    wake();
  }
  function reset() {
    halfTurns = Math.round(yaw / (2 * Math.PI)) * 2;
    turnOffset = tiltOffset = 0;
    describe(true);
    wake();
  }
  // Pick the face nearest to where the card is heading.
  function settle(heading) {
    const before = showsBack();
    halfTurns = Math.round((heading - REST_YAW) / Math.PI);
    if (showsBack() !== before) describe(true);
  }

  function hover(event) {
    if (event.pointerType !== 'mouse' || reducedMotion.matches) return;
    const bounds = stage.getBoundingClientRect();
    hoverX = Math.max(-1, Math.min(1, (event.clientX - bounds.left) / bounds.width * 2 - 1));
    hoverY = Math.max(-1, Math.min(1, (event.clientY - bounds.top) / bounds.height * 2 - 1));
  }
  stage.addEventListener('pointerdown', event => {
    if (!renderer || event.button !== 0 || !event.isPrimary) return;
    stage.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, time: event.timeStamp, moved: false };
  });
  stage.addEventListener('pointermove', event => {
    if (!renderer) return;
    if (!drag) { hover(event); wake(); return; }
    if (event.pointerId !== drag.id) return;
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < DRAG_THRESHOLD) return;
      drag.moved = true;
      drag.x = event.clientX;
      drag.y = event.clientY;
      drag.time = event.timeStamp;
      yawSpeed = pitchSpeed = 0;
      figure.dataset.dragging = '';
      wake();
      return;
    }
    const radians = 3.4 / stage.clientWidth;
    const seconds = Math.max(event.timeStamp - drag.time, 4) / 1000;
    const turn = (event.clientX - drag.x) * radians;
    const nextPitch = Math.max(-1.1, Math.min(1.1, pitch + (event.clientY - drag.y) * radians));
    yawSpeed += (turn / seconds - yawSpeed) * 0.4;
    pitchSpeed += ((nextPitch - pitch) / seconds - pitchSpeed) * 0.4;
    yaw += turn;
    pitch = nextPitch;
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.time = event.timeStamp;
    wake();
  });
  function release(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const { moved, time } = drag;
    drag = null;
    delete figure.dataset.dragging;
    if (moved) {
      // A pause before letting go means the card was placed, not thrown.
      if (event.type !== 'pointerup' || event.timeStamp - time > 90) yawSpeed = pitchSpeed = 0;
      yawSpeed = Math.max(-14, Math.min(14, yawSpeed));
      pitchSpeed = Math.max(-6, Math.min(6, pitchSpeed));
      turnOffset = tiltOffset = 0;
      settle(yaw + yawSpeed * 0.4);
      wake();
    } else if (event.type === 'pointerup') flip();
  }
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('lostpointercapture', release);
  stage.addEventListener('pointerleave', () => { if (!drag) { hoverX = hoverY = 0; wake(); } });
  stage.addEventListener('dragstart', event => event.preventDefault());
  stage.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter' || event.key === ' ') { if (!event.repeat) flip(); }
    else if (event.key === 'Escape') reset();
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      turnOffset += event.key === 'ArrowRight' ? 0.35 : -0.35;
      if (Math.abs(turnOffset) > Math.PI / 2) {
        const direction = Math.sign(turnOffset);
        halfTurns += direction;
        turnOffset -= direction * Math.PI;
        describe(true);
      }
      wake();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      tiltOffset = Math.max(-0.9, Math.min(0.9, tiltOffset + (event.key === 'ArrowDown' ? 0.25 : -0.25)));
      wake();
    } else return;
    event.preventDefault();
  });
  flipButton.addEventListener('click', flip);

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    lastFrame = null;
  }
  function useFallback() {
    stop();
    renderer = null;
    drag = null;
    figure.classList.remove('has-3d');
    stage.removeAttribute('tabindex');
    stage.removeAttribute('role');
    stage.removeAttribute('aria-label');
    stage.removeAttribute('aria-describedby');
    hint.hidden = true;
    describe(false);
  }
  function initialize(entrance) {
    try {
      const options = { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' };
      const gl = canvas.getContext('webgl2', options) || canvas.getContext('webgl', options);
      if (!gl) { useFallback(); return; }
      renderer = createRenderer(gl);
      // The card drifts in from a turn away and comes to rest.
      if (entrance && !reducedMotion.matches) { yaw = REST_YAW - 2.4; pitch = 0.5; }
      renderer.draw(yaw, pitch);
      figure.classList.add('has-3d');
      image('front').hidden = false;
      image('back').hidden = true;
      stage.tabIndex = 0;
      stage.setAttribute('role', 'application');
      stage.setAttribute('aria-label', 'Interactive 3D postcard. Arrow keys turn it, Enter flips it, Escape resets it.');
      stage.setAttribute('aria-describedby', 'postcard-text');
      hint.hidden = false;
      describe(false);
      wake();
    } catch {
      useFallback();
    }
  }

  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); useFallback(); });
  canvas.addEventListener('webglcontextrestored', () => initialize(false));
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', wake);
  reducedMotion.addEventListener('change', wake);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => { inView = entries[0].isIntersecting; wake(); }).observe(stage);
  }
  if ('ResizeObserver' in window) new ResizeObserver(wake).observe(canvas);
  else window.addEventListener('resize', wake);

  flipButton.hidden = false;
  Promise.all(['front', 'back', 'front-relief', 'back-relief'].map(name => image(name).decode()))
    .then(() => initialize(true), useFallback);
})();
