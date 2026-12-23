// Relative semitones above the final tonic, durations in eighth notes (6/8).
// Transposed from the Online Academy of Irish Music's D-major 6/8 melody:
// https://oaim.ie/wp-content/uploads/2017/11/Silent_Night_ABC_TCTfC.pdf
type Note = readonly [semitones: number, eighths: number];
const opening: Note[] = [[7, 1.5], [9, .5], [7, 1], [4, 3]];
const middle: Note[] = [[9, 2], [9, 1], [12, 1.5], [11, .5], [9, 1], ...opening];
export const phrases: Note[][] = [
  opening, opening,
  [[14, 2], [14, 1], [11, 3]], [[12, 2], [12, 1], [7, 3]],
  middle, middle,
  [[14, 2], [14, 1], [17, 1.5], [14, .5], [11, 1], [12, 3], [16, 3]],
  [[12, 1.5], [7, .5], [4, 1], [7, 1.5], [5, .5], [2, 1], [0, 6]],
];
export const eighthSeconds = 60 / (50 * 3);
