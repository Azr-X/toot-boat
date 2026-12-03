// Where seat `i` of `count` sits around a round raft, as an angle in radians.
// 0 = +x (screen right), angles grow clockwise on screen (y points down).
// Seat 0 starts on the left so a 2-player raft has a left and a right seat.
// Shared by the TV (preview + physics) and the phone sketch so they agree.

export function seatAngle(seat, count) {
  if (count <= 0) return Math.PI;
  return Math.PI + (seat * 2 * Math.PI) / count;
}

/** Unit vector pointing from the raft center out to the seat. */
export function seatDir(seat, count) {
  const a = seatAngle(seat, count);
  return { x: Math.cos(a), y: Math.sin(a) };
}
