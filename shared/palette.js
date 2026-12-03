// Player colors, team colors and the animal cast.
// Colors are warm and bright, and distinct enough to tell apart on a TV
// across the room. `ink` is a dark shade of the same hue for text/outlines.

export const PLAYER_COLORS = [
  { id: 'tomato', name: 'Tomato', hex: '#ff5a4e', ink: '#8f1d14' },
  { id: 'tangerine', name: 'Tangerine', hex: '#ff9a2e', ink: '#8a4500' },
  { id: 'sunny', name: 'Sunny', hex: '#ffd23f', ink: '#7a5a00' },
  { id: 'lime', name: 'Lime', hex: '#8ee04a', ink: '#2f6a07' },
  { id: 'mint', name: 'Mint', hex: '#3fe0b8', ink: '#0b6650' },
  { id: 'sky', name: 'Sky', hex: '#4cb8ff', ink: '#0b4f85' },
  { id: 'grape', name: 'Grape', hex: '#a77bff', ink: '#45219c' },
  { id: 'bubblegum', name: 'Bubblegum', hex: '#ff7ccf', ink: '#8c1663' },
];

// Index = team id = raft index. Extend for more teams.
export const TEAMS = [
  { id: 0, name: 'Red', hex: '#ff4d5e', ink: '#8a0f1d' },
  { id: 1, name: 'Blue', hex: '#3d8bff', ink: '#0d3c8a' },
];

// Original chunky animal characters. `emoji` is a lobby placeholder until
// the 3D characters arrive in the polish pass.
export const CHARACTERS = [
  { id: 'frog', name: 'Frog', emoji: '🐸' },
  { id: 'duck', name: 'Duck', emoji: '🦆' },
  { id: 'pig', name: 'Pig', emoji: '🐷' },
  { id: 'cat', name: 'Cat', emoji: '🐱' },
  { id: 'bear', name: 'Bear', emoji: '🐻' },
  { id: 'bunny', name: 'Bunny', emoji: '🐰' },
  { id: 'fox', name: 'Fox', emoji: '🦊' },
  { id: 'penguin', name: 'Penguin', emoji: '🐧' },
];

export const colorById = (id) => PLAYER_COLORS.find((c) => c.id === id) || PLAYER_COLORS[0];
export const characterById = (id) => CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
