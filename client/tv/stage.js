// Scale the fixed 1920x1080 stage to fit any screen, letterboxed and centered.

export const STAGE_W = 1920;
export const STAGE_H = 1080;

export function fitStage(stage) {
  const apply = () => {
    const k = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
    const x = (window.innerWidth - STAGE_W * k) / 2;
    const y = (window.innerHeight - STAGE_H * k) / 2;
    stage.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
  };
  window.addEventListener('resize', apply);
  apply();
  return apply;
}
