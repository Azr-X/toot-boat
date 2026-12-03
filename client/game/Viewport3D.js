// The WebGL renderer for one page, shared by the TV and the phones: checks
// WebGL 2, sizes the drawing buffer to the real pixels the canvas covers,
// and lowers the render scale when the frame rate drops (Quality).

import * as THREE from 'three';
import { Quality } from './view/Quality.js';

export class Viewport3D {
  /**
   * @param {{ canvas: HTMLCanvasElement, cssSize: () => { width: number, height: number, pxPerCss: number },
   *   antialias?: boolean, onResize?: () => void }} o
   *   pxPerCss = device pixels per CSS pixel of the canvas (stage scale × DPR on the TV)
   */
  constructor({ canvas, cssSize, antialias = false, onResize }) {
    this.canvas = canvas;
    this.cssSize = cssSize;
    this.antialias = antialias;
    this.onResize = onResize;
    this.renderer = null;
    this.width = 1;
    this.height = 1;
    this.error = null;
  }

  /** Create the renderer once. Returns false (with `error` set) if it can't. */
  ensure() {
    if (this.renderer) return true;
    if (this.error) return false;
    if (!document.createElement('canvas').getContext('webgl2')) {
      this.error = 'This browser can’t run the 3D game (it needs WebGL 2).';
      return false;
    }
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: this.antialias, powerPreference: 'high-performance' });
    } catch {
      this.error = 'Could not start 3D graphics on this screen.';
      return false;
    }
    this.renderer.setPixelRatio(1);
    const gl = this.renderer.getContext();
    this.maxPointSize = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)?.[1] || 64;
    this.quality = new Quality(() => this.resize());
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));
    this.resize();
    return true;
  }

  resize() {
    if (!this.renderer) return;
    const { width, height, pxPerCss } = this.cssSize();
    const s = pxPerCss * this.quality.scale;
    this.width = Math.max(160, Math.round(width * s));
    this.height = Math.max(90, Math.round(height * s));
    this.renderer.setSize(this.width, this.height, false);
    this.onResize?.();
  }

  /** Call once per frame with the real frame time. */
  frame(realDt) {
    this.quality?.frame(realDt);
  }

  /** What the screen is really doing, for the perf report (D panel, /debug/perf). */
  stats() {
    if (!this.renderer) return null;
    const gl = this.renderer.getContext();
    if (this.gpu == null) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      this.gpu = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '?');
    }
    const q = this.quality;
    return {
      fps: Math.round(q.fps), hz: q.hz, scale: q.scale, w: this.width, h: this.height,
      aa: Boolean(gl.getContextAttributes()?.antialias), gpu: this.gpu,
      css: `${window.innerWidth}x${window.innerHeight}`, dpr: Math.round((window.devicePixelRatio || 1) * 100) / 100,
    };
  }
}
