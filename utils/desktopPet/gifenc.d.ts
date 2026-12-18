declare module 'gifenc' {
  export function GIFEncoder(): {
    writeFrame(indices: Uint8Array, width: number, height: number, options: {
      palette?: number[][]; delay: number; repeat: number;
      transparent: boolean; transparentIndex: number; dispose: number;
    }): void;
    finish(): void;
    bytesView(): Uint8Array<ArrayBuffer>;
  };
}
